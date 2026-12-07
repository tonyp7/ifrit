import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import ColumnElement, delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.project import (
    Project,
    ServiceLine,
    project_manager_assignments,
    service_line_consultants,
)
from app.models.time_entry import TimeEntry
from app.models.user import User
from app.schemas.time_entry import (
    EligibleServiceLineOut,
    ReportFilterConsultantOut,
    ReportFilterProjectOut,
    ReportFilterServiceLineOut,
    TimeEntryLockRequest,
    TimeEntryOut,
    TimeEntryUpsert,
    TimeEntryUpsertResult,
    TimesheetReportFiltersOut,
    TimesheetReportRowOut,
)

REPORT_PROJECT_STATUSES = {"draft", "active", "closed"}


class NotAuthorizedError(Exception):
    """Raised by `set_service_line_lock` when the caller isn't a manager, or the
    target consultant isn't assigned to the service line. Unlike a bulk PUT /time-entries item's per-item {ok: false}, this
    is a single-action endpoint: any failing check rejects the whole request, not a
    partial success."""


def _hours_to_timedelta(hours: Decimal) -> timedelta:
    return timedelta(minutes=int(hours * 60))


def _timedelta_to_hours(delta: timedelta) -> Decimal:
    total_minutes = delta.days * 24 * 60 + delta.seconds // 60
    return (Decimal(total_minutes) / Decimal(60)).quantize(Decimal("0.01"))


def _eligibility_filters() -> tuple[ColumnElement[bool], ...]:
    return (
        ServiceLine.is_active.is_(True),
        Project.is_active.is_(True),
        Project.status == "active",
    )


def _is_manager(user: User) -> bool:
    return any(role.name == "manager" for role in user.roles)


async def _pm_project_ids(
    db: AsyncSession, project_manager_id: uuid.UUID
) -> set[uuid.UUID]:
    result = await db.execute(
        select(project_manager_assignments.c.project_id).where(
            project_manager_assignments.c.user_id == project_manager_id
        )
    )
    return {row[0] for row in result.all()}


async def _report_scope(
    db: AsyncSession, caller: User, mine_only: bool
) -> set[uuid.UUID] | None:
    """The project ids Reporting is limited to, or None for every project (deleted
    ones included: Reporting is a historical record). Narrowing to the caller's own
    projects is a view choice only; every manager may review every project."""
    if not mine_only:
        return None
    return await _pm_project_ids(db, caller.id)


async def _is_eligible(
    db: AsyncSession, user_id: uuid.UUID, service_line_id: uuid.UUID
) -> bool:
    stmt = (
        select(ServiceLine.id)
        .join(Project, ServiceLine.project_id == Project.id)
        .join(
            service_line_consultants,
            service_line_consultants.c.service_line_id == ServiceLine.id,
        )
        .join(User, User.id == service_line_consultants.c.user_id)
        .where(
            ServiceLine.id == service_line_id,
            service_line_consultants.c.user_id == user_id,
            # A deleted user can't accrue new/edited time, even while they remain on
            # the line (history): see _is_eligible_ignoring_active_status for the
            # lock/unlock path, which deliberately still works for them.
            User.is_active.is_(True),
            *_eligibility_filters(),
        )
    )
    result = await db.execute(stmt)
    return result.first() is not None


async def list_eligible_service_lines(
    db: AsyncSession, user_id: uuid.UUID
) -> list[tuple[ServiceLine, Project]]:
    stmt = (
        select(ServiceLine, Project)
        .join(Project, ServiceLine.project_id == Project.id)
        .join(
            service_line_consultants,
            service_line_consultants.c.service_line_id == ServiceLine.id,
        )
        .where(
            service_line_consultants.c.user_id == user_id,
            *_eligibility_filters(),
        )
        .order_by(Project.name, ServiceLine.name)
    )
    rows = (await db.execute(stmt)).all()
    return [(row[0], row[1]) for row in rows]


async def list_time_entries(
    db: AsyncSession, user_id: uuid.UUID, start_date: date, end_date: date
) -> list[tuple[TimeEntry, ServiceLine, Project]]:
    # Deliberately no is_active/status filtering here, unlike the eligibility query
    # above: historical entries must stay visible even after the user is later
    # unassigned or the line/project is deactivated.
    stmt = (
        select(TimeEntry, ServiceLine, Project)
        .join(ServiceLine, TimeEntry.service_line_id == ServiceLine.id)
        .join(Project, ServiceLine.project_id == Project.id)
        .where(
            TimeEntry.user_id == user_id,
            TimeEntry.date >= start_date,
            TimeEntry.date <= end_date,
        )
        .order_by(TimeEntry.date)
    )
    rows = (await db.execute(stmt)).all()
    return [(row[0], row[1], row[2]) for row in rows]


async def _fetch_entry_with_context(
    db: AsyncSession,
    user_id: uuid.UUID,
    service_line_id: uuid.UUID,
    entry_date: date,
) -> tuple[TimeEntry, ServiceLine, Project] | None:
    # populate_existing=True: writes here go through a core upsert
    # (pg_insert ... on_conflict_do_update), which changes the row without telling
    # the ORM. If _fetch_existing already loaded this row into the session's identity
    # map, SQLAlchemy would hand that object back on this re-read with its old
    # attribute values (and the session is expire_on_commit=False, so the commit
    # doesn't expire it either): the response would then describe the value that was
    # just replaced instead of the one that was saved.
    stmt = (
        select(TimeEntry, ServiceLine, Project)
        .join(ServiceLine, TimeEntry.service_line_id == ServiceLine.id)
        .join(Project, ServiceLine.project_id == Project.id)
        .where(
            TimeEntry.user_id == user_id,
            TimeEntry.service_line_id == service_line_id,
            TimeEntry.date == entry_date,
        )
        .execution_options(populate_existing=True)
    )
    row = (await db.execute(stmt)).first()
    return (row[0], row[1], row[2]) if row is not None else None


async def _fetch_existing(
    db: AsyncSession, user_id: uuid.UUID, service_line_id: uuid.UUID, entry_date: date
) -> TimeEntry | None:
    # populate_existing=True: see _fetch_entry_with_context. Today the re-read after
    # each write already refreshes the cached row, so this is belt and braces, but the
    # unchanged-hours skip in _upsert_one compares against this row (and a bulk request
    # can repeat the same cell), so it shouldn't depend on that side effect.
    result = await db.execute(
        select(TimeEntry)
        .where(
            TimeEntry.user_id == user_id,
            TimeEntry.service_line_id == service_line_id,
            TimeEntry.date == entry_date,
        )
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def _locked_result(
    db: AsyncSession, owner_id: uuid.UUID, item: TimeEntryUpsert
) -> TimeEntryUpsertResult:
    # The stored entry goes back with the refusal: the caller's screen may be out of
    # date, so it can't work out on its own what the cell holds now.
    context = await _fetch_entry_with_context(
        db, owner_id, item.service_line_id, item.date
    )
    return TimeEntryUpsertResult(
        service_line_id=item.service_line_id,
        date=item.date,
        ok=False,
        error="locked",
        entry=to_time_entry_out(*context) if context is not None else None,
    )


async def _upsert_one(
    db: AsyncSession, user: User, item: TimeEntryUpsert
) -> TimeEntryUpsertResult:
    """One item of the bulk `PUT /time-entries` request: this endpoint is always
    bulk, never a single-entry shape, even for a one-cell edit. hours == 0 deletes
    any existing row instead of saving a zero; hours > 0 upserts, always unlocked,
    only if the entry's owner is currently assigned to the service line, and only
    if the value actually differs from the stored one (an identical re-save writes
    nothing and leaves `last_updated_by`/`updated_at` untouched). **Every write
    here is itself conditional on the row being unlocked**: locked rows are immutable
    through this endpoint regardless of direction (delete or overwrite) or who's
    calling; unlocking is exclusively a manager's action via
    PUT /time-entries/lock, never this one. This is enforced here, server-side,
    independent of whatever the frontend believes the lock state is: a disabled
    input is a UI courtesy, not a security boundary; nothing stops a direct API call
    from attempting the same write.

    `item.user_id` is the entry's *owner*: `None` (the only value My Timesheet's
    own calls ever send) means the caller's own entry; a different id is a
    manager's override of a consultant's entry. Any manager may override on any
    project: being listed as one of a project's managers only decides what Reporting
    shows by default, not what may be changed."""
    owner_id = item.user_id if item.user_id is not None else user.id

    if owner_id != user.id and not _is_manager(user):
        return TimeEntryUpsertResult(
            service_line_id=item.service_line_id,
            date=item.date,
            ok=False,
            error="not_authorized",
        )

    existing = await _fetch_existing(db, owner_id, item.service_line_id, item.date)

    # This early check only answers the common case. A lock can be committed at any
    # point after it, so the delete and the upsert below test the flag again as they
    # write.
    if existing is not None and existing.is_locked:
        return await _locked_result(db, owner_id, item)

    if item.hours == 0:
        if existing is not None:
            deleted = await db.execute(
                delete(TimeEntry)
                .where(TimeEntry.id == existing.id, TimeEntry.is_locked.is_(False))
                .returning(TimeEntry.id)
            )
            removed = deleted.first() is not None
            await db.commit()
            # Nothing removed: either someone else already deleted the row, which is
            # the outcome asked for, or it has been locked and is still there.
            if not removed and await _fetch_existing(
                db, owner_id, item.service_line_id, item.date
            ):
                return await _locked_result(db, owner_id, item)
        return TimeEntryUpsertResult(
            service_line_id=item.service_line_id, date=item.date, ok=True
        )

    if not await _is_eligible(db, owner_id, item.service_line_id):
        return TimeEntryUpsertResult(
            service_line_id=item.service_line_id,
            date=item.date,
            ok=False,
            error="not_eligible",
        )

    time_value = _hours_to_timedelta(item.hours)

    if existing is not None and existing.time_entry == time_value:
        # Nothing changed: skip the write so `last_updated_by`/`updated_at` keep
        # recording who last actually changed the hours. Otherwise a manager
        # who merely re-saves (or tabs through) a consultant's cell would take over
        # the audit trail. Lock and eligibility were already checked above, so
        # rejections behave exactly as before; only the no-op write is dropped.
        context = await _fetch_entry_with_context(
            db, owner_id, item.service_line_id, item.date
        )
        assert context is not None
        entry, line, project = context
        return TimeEntryUpsertResult(
            service_line_id=item.service_line_id,
            date=item.date,
            ok=True,
            entry=to_time_entry_out(entry, line, project),
        )

    stmt = (
        pg_insert(TimeEntry)
        .values(
            id=uuid.uuid4(),
            user_id=owner_id,
            service_line_id=item.service_line_id,
            date=item.date,
            time_entry=time_value,
            last_updated_by=user.id,
            is_locked=False,
        )
        .on_conflict_do_update(
            constraint="uq_time_entries_user_service_line_date",
            set_={
                "time_entry": time_value,
                "is_locked": False,
                "last_updated_by": user.id,
                "updated_at": datetime.now(UTC),
            },
            # Evaluated against the latest committed row, and an insert that runs into
            # a lock's not-yet-committed row waits for it, so there is no gap left.
            where=TimeEntry.is_locked.is_(False),
        )
        .returning(TimeEntry.id)
    )
    written = (await db.execute(stmt)).first() is not None
    await db.commit()
    if not written:
        return await _locked_result(db, owner_id, item)
    context = await _fetch_entry_with_context(
        db, owner_id, item.service_line_id, item.date
    )
    assert context is not None
    entry, line, project = context
    return TimeEntryUpsertResult(
        service_line_id=item.service_line_id,
        date=item.date,
        ok=True,
        entry=to_time_entry_out(entry, line, project),
    )


async def upsert_time_entries(
    db: AsyncSession, user: User, items: list[TimeEntryUpsert]
) -> list[TimeEntryUpsertResult]:
    """Bulk blur-triggered save, a single cell edit sends a one-element list; the
    clear-on-remove-service-line flow sends one list covering every day being
    cleared in the current period, in one call. Each item is processed and persisted
    **independently**, one item's rejection (see _upsert_one above) never blocks or
    rolls back any other item in this same list; that's the API layer's job to report
    (207 vs 200), not this function's."""
    return [await _upsert_one(db, user, item) for item in items]


def to_time_entry_out(
    entry: TimeEntry, line: ServiceLine, project: Project
) -> TimeEntryOut:
    return TimeEntryOut(
        id=entry.id,
        service_line_id=entry.service_line_id,
        service_line_name=line.name,
        project_id=project.id,
        project_name=project.name,
        date=entry.date,
        hours=_timedelta_to_hours(entry.time_entry),
        is_locked=entry.is_locked,
    )


def to_eligible_service_line_out(
    line: ServiceLine, project: Project
) -> EligibleServiceLineOut:
    return EligibleServiceLineOut(
        service_line_id=line.id,
        service_line_name=line.name,
        project_id=project.id,
        project_name=project.name,
    )


async def set_service_line_lock(
    db: AsyncSession, caller: User, request: TimeEntryLockRequest
) -> list[TimeEntryOut]:
    """PUT /time-entries/lock. Locks or unlocks every day in
    [start_date, end_date] for one (consultant, service line) pair: never per
    cell, never per day as separate actions from the caller's perspective."""
    if not _is_manager(caller):
        raise NotAuthorizedError("Only a manager can lock or unlock a service line")

    if not await _is_eligible_ignoring_active_status(
        db, request.user_id, request.service_line_id
    ):
        raise NotAuthorizedError("This consultant is not assigned to this service line")

    # TimeEntryLockRequest already rejected an inverted or over-long range (422).
    day_count = (request.end_date - request.start_date).days
    days = [request.start_date + timedelta(days=i) for i in range(day_count + 1)]

    if request.locked:
        for day in days:
            # Single atomic upsert per day: the conflict branch touches is_locked
            # ONLY, never hours, so a consultant's value that lands moments before
            # this statement runs is locked as entered, never zeroed out by it.
            # Postgres's own row-level serialization on the unique key makes this
            # safe under concurrency, not application-level read-then-decide logic.
            stmt = (
                pg_insert(TimeEntry)
                .values(
                    id=uuid.uuid4(),
                    user_id=request.user_id,
                    service_line_id=request.service_line_id,
                    date=day,
                    time_entry=timedelta(0),
                    last_updated_by=caller.id,
                    is_locked=True,
                )
                .on_conflict_do_update(
                    constraint="uq_time_entries_user_service_line_date",
                    set_={
                        "is_locked": True,
                        "last_updated_by": caller.id,
                        "updated_at": datetime.now(UTC),
                    },
                )
            )
            await db.execute(stmt)
        await db.commit()
    else:
        existing_rows = (
            (
                await db.execute(
                    select(TimeEntry).where(
                        TimeEntry.user_id == request.user_id,
                        TimeEntry.service_line_id == request.service_line_id,
                        TimeEntry.date >= request.start_date,
                        TimeEntry.date <= request.end_date,
                    )
                )
            )
            .scalars()
            .all()
        )
        for row in existing_rows:
            if row.time_entry == timedelta(0):
                # A genuine consultant save of 0 hours is always translated to a
                # delete instead (see _upsert_one above), so any row with
                # time_entry == 0 that reaches this point must be one of lock's own
                # gap-fill rows: safe to remove entirely, restoring the true gap,
                # rather than leaving a 0 row unlocked.
                await db.delete(row)
            else:
                row.is_locked = False
                row.last_updated_by = caller.id
        await db.commit()

    result = await db.execute(
        select(TimeEntry, ServiceLine, Project)
        .join(ServiceLine, TimeEntry.service_line_id == ServiceLine.id)
        .join(Project, ServiceLine.project_id == Project.id)
        .where(
            TimeEntry.user_id == request.user_id,
            TimeEntry.service_line_id == request.service_line_id,
            TimeEntry.date >= request.start_date,
            TimeEntry.date <= request.end_date,
        )
        .order_by(TimeEntry.date)
        # populate_existing=True: same reason as _fetch_entry_with_context (the lock
        # branch above writes with a core upsert).
        .execution_options(populate_existing=True)
    )
    return [
        to_time_entry_out(entry, line, project) for entry, line, project in result.all()
    ]


async def _is_eligible_ignoring_active_status(
    db: AsyncSession, user_id: uuid.UUID, service_line_id: uuid.UUID
) -> bool:
    """Same consultant-assignment check `_is_eligible` makes, minus the active
    project/service-line filters: locking/unlocking a *historical* assignment
    must keep working even after the project's since closed or the line
    deactivated: history stays visible and, by extension, lockable, regardless of
    current status."""
    result = await db.execute(
        select(service_line_consultants.c.user_id).where(
            service_line_consultants.c.service_line_id == service_line_id,
            service_line_consultants.c.user_id == user_id,
        )
    )
    return result.first() is not None


async def list_report_filters(
    db: AsyncSession, caller: User, mine_only: bool = False
) -> TimesheetReportFiltersOut:
    """GET /time-entries/report/filters. Not period-scoped: one fetch on mount,
    covering every project status (unlike list_eligible_service_lines, which is
    restricted to active projects/lines via _eligibility_filters())."""
    scope = await _report_scope(db, caller, mine_only)
    if scope is not None and not scope:
        return TimesheetReportFiltersOut(projects=[], service_lines=[], consultants=[])

    project_stmt = select(Project).order_by(Project.name)
    service_line_stmt = (
        select(ServiceLine, Project)
        .join(Project, ServiceLine.project_id == Project.id)
        .order_by(Project.name, ServiceLine.name)
    )
    if scope is not None:
        project_stmt = project_stmt.where(Project.id.in_(scope))
        service_line_stmt = service_line_stmt.where(Project.id.in_(scope))
    projects = (await db.execute(project_stmt)).scalars().all()
    service_line_rows = (await db.execute(service_line_stmt)).all()

    # Two-part consultant roster: anyone currently assigned to a line under one of
    # these projects (regardless of active status), unioned with anyone holding
    # historical entries on such a line.
    eligible_ids_stmt = (
        select(service_line_consultants.c.user_id)
        .join(ServiceLine, ServiceLine.id == service_line_consultants.c.service_line_id)
        .distinct()
    )
    if scope is not None:
        eligible_ids_stmt = eligible_ids_stmt.where(ServiceLine.project_id.in_(scope))
    eligible_ids = {row[0] for row in (await db.execute(eligible_ids_stmt)).all()}

    historical_ids_stmt = (
        select(TimeEntry.user_id)
        .join(ServiceLine, ServiceLine.id == TimeEntry.service_line_id)
        .distinct()
    )
    if scope is not None:
        historical_ids_stmt = historical_ids_stmt.where(
            ServiceLine.project_id.in_(scope)
        )
    historical_ids = {row[0] for row in (await db.execute(historical_ids_stmt)).all()}

    consultant_ids = eligible_ids | historical_ids
    consultants: list[User] = []
    if consultant_ids:
        consultants = list(
            (
                await db.execute(
                    select(User)
                    .where(User.id.in_(consultant_ids))
                    .order_by(User.full_name)
                )
            )
            .scalars()
            .all()
        )

    return TimesheetReportFiltersOut(
        projects=[
            ReportFilterProjectOut(project_id=p.id, name=p.name, status=p.status)
            for p in projects
        ],
        service_lines=[
            ReportFilterServiceLineOut(
                service_line_id=line.id,
                service_line_name=line.name,
                project_id=project.id,
                project_name=project.name,
            )
            for line, project in service_line_rows
        ],
        consultants=[
            ReportFilterConsultantOut(user_id=c.id, full_name=c.full_name)
            for c in consultants
        ],
    )


async def list_time_entries_report(
    db: AsyncSession,
    caller: User,
    start_date: date,
    end_date: date,
    project_ids: list[uuid.UUID] | None,
    service_line_ids: list[uuid.UUID] | None,
    consultant_ids: list[uuid.UUID] | None,
    statuses: list[str] | None,
    mine_only: bool = False,
) -> list[TimesheetReportRowOut]:
    """GET /time-entries/report. Row membership: a (consultant, service_line) pair
    shows if it has a time_entries row in the requested period, whatever has happened
    since to the consultant, assignment, line or project, or if hours could be saved on
    it right now (the rule _is_eligible applies). Anything else would be an empty row
    nobody can fill in, and deleted consultants and projects keep their assignments, so
    such rows would otherwise pile up in every period for good. Every filter param
    narrows this set further; with `mine_only`, an id outside the caller's own projects
    contributes nothing: never a 403, a GET shouldn't hard-fail on a stale/tampered
    filter id."""
    scope = await _report_scope(db, caller, mine_only)
    if project_ids:
        scope = set(project_ids) if scope is None else scope & set(project_ids)
    if scope is not None and not scope:
        return []

    effective_statuses = set(statuses) if statuses else REPORT_PROJECT_STATUSES

    project_stmt = select(Project).where(Project.status.in_(effective_statuses))
    if scope is not None:
        project_stmt = project_stmt.where(Project.id.in_(scope))
    project_rows = (await db.execute(project_stmt)).scalars().all()
    projects_by_id = {p.id: p for p in project_rows}
    if not projects_by_id:
        return []

    service_line_stmt = select(ServiceLine).where(
        ServiceLine.project_id.in_(projects_by_id.keys())
    )
    if service_line_ids:
        service_line_stmt = service_line_stmt.where(
            ServiceLine.id.in_(service_line_ids)
        )
    service_lines = (await db.execute(service_line_stmt)).scalars().all()
    service_lines_by_id = {line.id: line for line in service_lines}
    if not service_lines_by_id:
        return []

    # Pair membership part 1: pairs an hours save would be accepted for. These get a
    # row even with nothing logged, so the period can be reviewed, filled in and locked.
    # The same set drives is_assigned below, so what looks editable really is.
    eligible_stmt = (
        select(
            service_line_consultants.c.user_id,
            service_line_consultants.c.service_line_id,
        )
        .join(ServiceLine, ServiceLine.id == service_line_consultants.c.service_line_id)
        .join(Project, Project.id == ServiceLine.project_id)
        .join(User, User.id == service_line_consultants.c.user_id)
        .where(
            ServiceLine.id.in_(service_lines_by_id.keys()),
            User.is_active.is_(True),
            *_eligibility_filters(),
        )
    )
    if consultant_ids:
        eligible_stmt = eligible_stmt.where(
            service_line_consultants.c.user_id.in_(consultant_ids)
        )
    eligible_pairs = {
        (row[0], row[1]) for row in (await db.execute(eligible_stmt)).all()
    }

    # Pair membership part 2: entries in the requested period, whether or not hours
    # can still be saved on the pair: history stays visible.
    historical_stmt = (
        select(TimeEntry.user_id, TimeEntry.service_line_id)
        .where(
            TimeEntry.service_line_id.in_(service_lines_by_id.keys()),
            TimeEntry.date >= start_date,
            TimeEntry.date <= end_date,
        )
        .distinct()
    )
    if consultant_ids:
        historical_stmt = historical_stmt.where(TimeEntry.user_id.in_(consultant_ids))
    historical_pairs = {
        (row[0], row[1]) for row in (await db.execute(historical_stmt)).all()
    }

    pairs = eligible_pairs | historical_pairs
    if not pairs:
        return []

    pair_user_ids = {p[0] for p in pairs}
    consultants_by_id = {
        c.id: c
        for c in (await db.execute(select(User).where(User.id.in_(pair_user_ids))))
        .scalars()
        .all()
    }

    # All in-scope entries for the whole pair set, in one query: one indexed query
    # beats N round trips.
    entries_stmt = (
        select(TimeEntry, ServiceLine, Project)
        .join(ServiceLine, TimeEntry.service_line_id == ServiceLine.id)
        .join(Project, ServiceLine.project_id == Project.id)
        .where(
            TimeEntry.service_line_id.in_(service_lines_by_id.keys()),
            TimeEntry.user_id.in_(pair_user_ids),
            TimeEntry.date >= start_date,
            TimeEntry.date <= end_date,
        )
        .order_by(TimeEntry.date)
    )
    entries_by_pair: dict[tuple[uuid.UUID, uuid.UUID], list[TimeEntryOut]] = (
        defaultdict(list)
    )
    for entry, line, project in (await db.execute(entries_stmt)).all():
        entries_by_pair[(entry.user_id, entry.service_line_id)].append(
            to_time_entry_out(entry, line, project)
        )

    rows = []
    for user_id, service_line_id in pairs:
        consultant = consultants_by_id.get(user_id)
        line = service_lines_by_id.get(service_line_id)
        project = projects_by_id.get(line.project_id) if line else None
        if consultant is None or line is None or project is None:
            continue
        rows.append(
            TimesheetReportRowOut(
                user_id=consultant.id,
                full_name=consultant.full_name,
                project_id=project.id,
                project_name=project.name,
                project_status=project.status,
                service_line_id=line.id,
                service_line_name=line.name,
                entries=entries_by_pair.get((user_id, service_line_id), []),
                is_assigned=(user_id, service_line_id) in eligible_pairs,
            )
        )

    rows.sort(
        key=lambda r: (
            r.full_name,
            r.project_name,
            r.service_line_name or "",
            str(r.service_line_id),
        )
    )
    return rows
