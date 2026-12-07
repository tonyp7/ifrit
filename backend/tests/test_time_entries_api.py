import csv
import io
import uuid
from datetime import date, datetime, timedelta
from typing import Any

import openpyxl
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.models.project import ServiceLine
from app.models.time_entry import TimeEntry
from app.models.user import User
from app.services import time_entry_service
from tests.conftest import _test_database_url
from tests.factories import create_company, create_currency, create_user


async def _login(client, db_session, *, name_id: str, role_name: str) -> None:
    await create_user(db_session, name_id=name_id, password="pw", role_name=role_name)
    response = await client.post(
        "/api/auth/login", json={"email": name_id, "password": "pw"}
    )
    assert response.status_code == 200


async def _setup_project_with_consultant(
    client, db_session, *, consultant_name_id: str
):
    await create_user(
        db_session, name_id=consultant_name_id, password="pw", role_name="consultant"
    )
    await client.post(
        "/api/auth/login",
        json={"email": "project_admin@example.com", "password": "project_admin-pw"},
    )
    vendor = await create_company(db_session, legal_name="Acme Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Beta Client")
    currency = await create_currency(db_session, alpha_code="USD", numeric_code="840")

    project = await client.post(
        "/api/projects",
        json={
            "name": "Acme Rollout",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency.alpha_code,
            "project_type": "time_and_material",
            "status": "active",
        },
    )
    project_id = project.json()["id"]

    consultants = await client.get("/api/users", params={"role": "consultant"})
    consultant_id = next(
        u["id"]
        for u in consultants.json()["items"]
        if u["name_id"] == consultant_name_id
    )

    line = await client.post(
        f"/api/projects/{project_id}/service-lines",
        json={
            "name": "Discovery",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [consultant_id],
        },
    )
    service_line_id = line.json()["id"]
    return project_id, service_line_id


async def _setup_project_with_consultant_and_pm(
    client,
    db_session,
    *,
    consultant_name_id: str,
    pm_name_id: str,
    project_name: str = "Acme Rollout",
):
    """Same as _setup_project_with_consultant, plus a project_manager assigned to
    the project: needed for the project_manager endpoints (GET
    /time-entries/report, PUT /time-entries/lock, and PUT /time-entries'
    override path)."""
    await create_user(
        db_session, name_id=consultant_name_id, password="pw", role_name="consultant"
    )
    await create_user(
        db_session, name_id=pm_name_id, password="pw", role_name="manager"
    )
    await client.post(
        "/api/auth/login",
        json={"email": "project_admin@example.com", "password": "project_admin-pw"},
    )
    vendor = await create_company(db_session, legal_name="Acme Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Beta Client")
    currency = await create_currency(db_session, alpha_code="USD", numeric_code="840")

    users = (await client.get("/api/users", params={"page": 1})).json()["items"]
    consultant_id = next(u["id"] for u in users if u["name_id"] == consultant_name_id)
    pm_id = next(u["id"] for u in users if u["name_id"] == pm_name_id)

    project = await client.post(
        "/api/projects",
        json={
            "name": project_name,
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency.alpha_code,
            "project_type": "time_and_material",
            "status": "active",
            "project_manager_ids": [pm_id],
        },
    )
    project_id = project.json()["id"]

    line = await client.post(
        f"/api/projects/{project_id}/service-lines",
        json={
            "name": "Discovery",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [consultant_id],
        },
    )
    service_line_id = line.json()["id"]
    return project_id, service_line_id, consultant_id, pm_id


async def _login_manager_first(client, db_session) -> None:
    await create_user(
        db_session,
        name_id="project_admin@example.com",
        password="project_admin-pw",
        role_name="manager",
    )


async def _login_as(client, name_id: str, password: str = "pw") -> None:
    response = await client.post(
        "/api/auth/login", json={"email": name_id, "password": password}
    )
    assert response.status_code == 200


async def test_time_entries_require_auth(client, db_session) -> None:
    response = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert response.status_code == 401


async def test_upsert_and_list_time_entry(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    upsert = await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "1.5"}
        ],
    )
    assert upsert.status_code == 200
    results = upsert.json()
    assert len(results) == 1
    assert results[0]["ok"] is True
    assert results[0]["service_line_id"] == service_line_id
    assert results[0]["date"] == "2026-08-05"
    entry = results[0]["entry"]
    assert entry["hours"] == "1.50"
    assert entry["is_locked"] is False
    assert entry["service_line_name"] == "Discovery"
    assert entry["project_name"] == "Acme Rollout"

    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert listing.status_code == 200
    items = listing.json()["items"]
    assert len(items) == 1
    assert items[0]["date"] == "2026-08-05"
    assert items[0]["hours"] == "1.50"


async def test_upsert_zero_deletes_existing_entry(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "2"}],
    )
    zero = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "0"}],
    )
    assert zero.status_code == 200
    results = zero.json()
    assert results == [
        {
            "service_line_id": service_line_id,
            "date": "2026-08-05",
            "ok": True,
            "entry": None,
            "error": None,
        }
    ]

    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert listing.json()["items"] == []


async def test_upsert_rejects_invalid_hours(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    # Malformed hours (out of range / not a half-step) fail Pydantic validation on the
    # request item itself, a 422 for the whole request, distinct from a per-item
    # {ok: false} outcome (which is for otherwise-valid items rejected by business
    # rules, locked, not eligible).
    too_high = await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "25"}
        ],
    )
    assert too_high.status_code == 422

    not_half_step = await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "1.3"}
        ],
    )
    assert not_half_step.status_code == 422


async def test_upsert_rejects_unassigned_service_line(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="assigned@example.com"
    )
    await create_user(
        db_session,
        name_id="outsider@example.com",
        password="pw",
        role_name="consultant",
    )
    await _login_as(client, "outsider@example.com")

    response = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "1"}],
    )
    assert response.status_code == 207
    results = response.json()
    assert results == [
        {
            "service_line_id": service_line_id,
            "date": "2026-08-05",
            "ok": False,
            "entry": None,
            "error": "not_eligible",
        }
    ]


async def test_upsert_rejects_locked_entry_regardless_of_direction(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    # Locks the row directly via the DB rather than through PUT /time-entries/lock,
    # to isolate this test to the upsert endpoint's own locked-row handling.
    from sqlalchemy import update

    from app.models.time_entry import TimeEntry

    await db_session.execute(
        update(TimeEntry)
        .where(TimeEntry.service_line_id == service_line_id)
        .values(is_locked=True)
    )
    await db_session.commit()

    # Attempting to overwrite a locked entry is rejected...
    overwrite = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "5"}],
    )
    assert overwrite.status_code == 207
    [refused] = overwrite.json()
    assert (refused["ok"], refused["error"]) == (False, "locked")
    assert refused["service_line_id"] == service_line_id
    assert refused["date"] == "2026-08-05"
    assert (refused["entry"]["hours"], refused["entry"]["is_locked"]) == ("3.00", True)

    # ...and so is attempting to delete (zero out) one: regardless of direction, a
    # locked row is immutable through this endpoint.
    delete_attempt = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "0"}],
    )
    assert delete_attempt.status_code == 207
    assert delete_attempt.json()[0]["ok"] is False
    assert delete_attempt.json()[0]["error"] == "locked"

    # The entry is untouched by either attempt.
    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    items = listing.json()["items"]
    assert len(items) == 1
    assert items[0]["hours"] == "3.00"
    assert items[0]["is_locked"] is True


async def test_bulk_upsert_processes_items_independently(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    from sqlalchemy import update

    from app.models.time_entry import TimeEntry

    await db_session.execute(
        update(TimeEntry)
        .where(TimeEntry.service_line_id == service_line_id)
        .values(is_locked=True)
    )
    await db_session.commit()

    # A single bulk request: one item clears a locked day (must fail), one clears an
    # untouched day (must succeed): this is exactly the shape the clear-on-remove
    # flow sends. Neither item's outcome should affect the other.
    response = await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "0"},
            {"service_line_id": service_line_id, "date": "2026-08-06", "hours": "4"},
        ],
    )
    assert response.status_code == 207
    results = {r["date"]: r for r in response.json()}
    assert results["2026-08-05"]["ok"] is False
    assert results["2026-08-05"]["error"] == "locked"
    assert results["2026-08-06"]["ok"] is True
    assert results["2026-08-06"]["entry"]["hours"] == "4.00"

    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    items = {i["date"]: i for i in listing.json()["items"]}
    assert items["2026-08-05"]["is_locked"] is True
    assert items["2026-08-06"]["hours"] == "4.00"


async def test_eligible_service_lines_lists_only_assigned_active_lines(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")

    eligible = await client.get("/api/time-entries/eligible-service-lines")
    assert eligible.status_code == 200
    items = eligible.json()["items"]
    assert len(items) == 1
    assert items[0]["service_line_id"] == service_line_id
    assert items[0]["project_name"] == "Acme Rollout"


async def test_entries_remain_visible_after_unassignment(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    # Manager unassigns the consultant from the service line entirely.
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    await client.patch(
        f"/api/projects/{project_id}/service-lines/{service_line_id}",
        json={
            "name": "Discovery",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [],
        },
    )

    await _login_as(client, "consultant@example.com")
    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert len(listing.json()["items"]) == 1

    eligible = await client.get("/api/time-entries/eligible-service-lines")
    assert eligible.json()["items"] == []

    blocked = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-06", "hours": "1"}],
    )
    assert blocked.status_code == 207
    assert blocked.json()[0]["ok"] is False
    assert blocked.json()[0]["error"] == "not_eligible"


# --- PUT /time-entries/lock (project_manager, via Reporting) -------------------------------------


async def test_lock_materializes_gaps_and_preserves_existing_value(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    await _login_as(client, "pm@example.com")
    lock = await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-04",
            "end_date": "2026-08-06",
            "locked": True,
        },
    )
    assert lock.status_code == 200
    by_date = {e["date"]: e for e in lock.json()}
    assert len(by_date) == 3
    assert by_date["2026-08-05"]["hours"] == "3.00"
    assert by_date["2026-08-05"]["is_locked"] is True
    assert by_date["2026-08-04"]["hours"] == "0.00"
    assert by_date["2026-08-04"]["is_locked"] is True
    assert by_date["2026-08-06"]["hours"] == "0.00"
    assert by_date["2026-08-06"]["is_locked"] is True

    # The consultant's own write path rejects all three now, regardless of which
    # ones were pre-existing vs. gap-filled.
    await _login_as(client, "c@example.com")
    blocked = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-04", "hours": "1"}],
    )
    assert blocked.status_code == 207
    assert blocked.json()[0]["error"] == "locked"


async def test_unlock_deletes_gap_rows_and_unlocks_real_ones(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    await _login_as(client, "pm@example.com")
    await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-04",
            "end_date": "2026-08-06",
            "locked": True,
        },
    )
    unlock = await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-04",
            "end_date": "2026-08-06",
            "locked": False,
        },
    )
    assert unlock.status_code == 200
    by_date = {e["date"]: e for e in unlock.json()}
    # The two gap-fill rows are gone entirely, not left as unlocked zeros.
    assert set(by_date.keys()) == {"2026-08-05"}
    assert by_date["2026-08-05"]["hours"] == "3.00"
    assert by_date["2026-08-05"]["is_locked"] is False

    # The consultant can edit it again now.
    await _login_as(client, "c@example.com")
    edit = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "5"}],
    )
    assert edit.status_code == 200
    assert edit.json()[0]["ok"] is True


async def test_lock_rejects_non_project_manager(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    response = await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "locked": True,
        },
    )
    assert response.status_code == 403


async def test_lock_allows_manager_not_listed_on_the_project(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await create_user(
        db_session, name_id="other-pm@example.com", password="pw", role_name="manager"
    )
    # Being listed as a project's manager is a view filter, not a permission.
    await _login_as(client, "other-pm@example.com")
    response = await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "locked": True,
        },
    )
    assert response.status_code == 200


async def test_lock_rejects_unassigned_consultant(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        _consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await create_user(
        db_session,
        name_id="not-assigned@example.com",
        password="pw",
        role_name="consultant",
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    not_assigned_id = next(
        u["id"]
        for u in (await client.get("/api/users", params={"page": 1})).json()["items"]
        if u["name_id"] == "not-assigned@example.com"
    )

    await _login_as(client, "pm@example.com")
    response = await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": not_assigned_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "locked": True,
        },
    )
    assert response.status_code == 403


# --- project_manager override via PUT /time-entries --------------------------------


async def test_override_allows_project_manager_to_edit_consultant_entry(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "4",
                "user_id": consultant_id,
            }
        ],
    )
    assert response.status_code == 200
    assert response.json()[0]["ok"] is True
    assert response.json()[0]["entry"]["hours"] == "4.00"

    await _login_as(client, "c@example.com")
    listing = await client.get(
        "/api/time-entries",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert listing.json()["items"][0]["hours"] == "4.00"


async def _audit_trail(db_session, service_line_id: str):
    """(last_updated_by, updated_at, time_entry) of the single entry on `service_line_id`,
    read straight from the database. Selects plain columns rather than the ORM
    object so the assertion never depends on the (shared) session's identity map."""
    from sqlalchemy import select

    from app.models.time_entry import TimeEntry

    row = (
        await db_session.execute(
            select(
                TimeEntry.last_updated_by, TimeEntry.updated_at, TimeEntry.time_entry
            ).where(TimeEntry.service_line_id == service_line_id)
        )
    ).one()
    return str(row.last_updated_by), row.updated_at, row.time_entry


async def test_resaving_unchanged_hours_does_not_touch_audit_trail(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    payload = [{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "4"}]
    first = await client.put("/api/time-entries", json=payload)
    assert first.status_code == 200
    before = await _audit_trail(db_session, service_line_id)
    assert before[0] == consultant_id

    second = await client.put("/api/time-entries", json=payload)

    # Still a normal success (with the entry), just with nothing written.
    assert second.status_code == 200
    assert second.json()[0]["ok"] is True
    assert second.json()[0]["entry"]["hours"] == "4.00"
    assert await _audit_trail(db_session, service_line_id) == before


async def test_override_with_unchanged_hours_keeps_original_last_updated_by(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "4"}],
    )
    before = await _audit_trail(db_session, service_line_id)

    # A project_manager re-saving the same value (what tabbing through a
    # consultant's row used to do) must not take over the audit trail.
    await _login_as(client, "pm@example.com")
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "4",
                "user_id": consultant_id,
            }
        ],
    )

    assert response.status_code == 200
    assert response.json()[0]["ok"] is True
    assert await _audit_trail(db_session, service_line_id) == before


async def test_override_with_changed_hours_records_project_manager(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "4"}],
    )
    before = await _audit_trail(db_session, service_line_id)
    assert before[0] == consultant_id

    await _login_as(client, "pm@example.com")
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "6",
                "user_id": consultant_id,
            }
        ],
    )

    assert response.status_code == 200
    assert response.json()[0]["ok"] is True
    assert response.json()[0]["entry"]["hours"] == "6.00"
    last_updated_by, updated_at, time_entry = await _audit_trail(
        db_session, service_line_id
    )
    assert time_entry == timedelta(hours=6)
    assert last_updated_by == pm_id
    assert updated_at > before[1]


async def test_overwrite_returns_saved_hours(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="c@example.com"
    )
    await _login_as(client, "c@example.com")
    day = {"service_line_id": service_line_id, "date": "2026-08-05"}
    first = await client.put("/api/time-entries", json=[{**day, "hours": "4"}])
    assert first.json()[0]["entry"]["hours"] == "4.00"

    second = await client.put("/api/time-entries", json=[{**day, "hours": "6"}])

    # The response must describe what was just saved, not the value it replaced.
    assert second.status_code == 200
    assert second.json()[0]["entry"]["hours"] == "6.00"
    assert (await _audit_trail(db_session, service_line_id))[2] == timedelta(hours=6)


async def test_bulk_upsert_same_cell_repeated_ends_on_last_value(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="c@example.com"
    )
    await _login_as(client, "c@example.com")
    day = {"service_line_id": service_line_id, "date": "2026-08-05"}
    await client.put("/api/time-entries", json=[{**day, "hours": "5"}])

    # Each item is judged against what the previous one actually stored: the third
    # (5 again) differs from the stored 6, so it must be written, not skipped as
    # "unchanged" against a stale copy of the original 5.
    response = await client.put(
        "/api/time-entries",
        json=[{**day, "hours": "5"}, {**day, "hours": "6"}, {**day, "hours": "5"}],
    )

    assert response.status_code == 200
    assert [r["entry"]["hours"] for r in response.json()] == ["5.00", "6.00", "5.00"]
    assert (await _audit_trail(db_session, service_line_id))[2] == timedelta(hours=5)


async def test_override_rejects_non_project_manager(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await create_user(
        db_session,
        name_id="other-consultant@example.com",
        password="pw",
        role_name="consultant",
    )
    await _login_as(client, "other-consultant@example.com")
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "4",
                "user_id": consultant_id,
            }
        ],
    )
    assert response.status_code == 207
    assert response.json()[0]["ok"] is False
    assert response.json()[0]["error"] == "not_authorized"


async def test_override_allows_manager_not_listed_on_the_project(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await create_user(
        db_session, name_id="other-pm2@example.com", password="pw", role_name="manager"
    )
    await _login_as(client, "other-pm2@example.com")
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "4",
                "user_id": consultant_id,
            }
        ],
    )
    assert response.status_code == 200
    assert response.json()[0]["ok"] is True


async def test_override_respects_lock(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    await client.put(
        "/api/time-entries/lock",
        json={
            "user_id": consultant_id,
            "service_line_id": service_line_id,
            "start_date": "2026-08-05",
            "end_date": "2026-08-05",
            "locked": True,
        },
    )
    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "4",
                "user_id": consultant_id,
            }
        ],
    )
    assert response.status_code == 207
    assert response.json()[0]["error"] == "locked"


# --- Reporting screen: GET /time-entries/report/filters and /report ---------------


async def _set_project_status(
    client, project_id: str, status: str, *, pm_id: str
) -> None:
    """PATCH a project's status, keeping its project_manager assignment."""
    current = (await client.get(f"/api/projects/{project_id}")).json()
    response = await client.patch(
        f"/api/projects/{project_id}",
        json={
            "name": current["name"],
            "vendor_company_id": current["vendor_company_id"],
            "client_company_id": current["client_company_id"],
            "invoicing_currency": current["invoicing_currency"],
            "project_type": current["project_type"],
            "status": status,
            "project_manager_ids": [pm_id],
        },
    )
    assert response.status_code == 200


async def _close_project(client, project_id: str, *, pm_id: str) -> None:
    """Used to exercise Reporting's "closed projects stay reachable" behavior."""
    await _set_project_status(client, project_id, "closed", pm_id=pm_id)


async def test_report_filters_requires_project_manager_role(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    response = await client.get("/api/time-entries/report/filters")
    assert response.status_code == 403


async def test_report_filters_includes_closed_project_and_inactive_line(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        _consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    await _close_project(client, project_id, pm_id=pm_id)

    await _login_as(client, "pm@example.com")
    response = await client.get("/api/time-entries/report/filters")
    assert response.status_code == 200
    body = response.json()
    assert [p["status"] for p in body["projects"] if p["project_id"] == project_id] == [
        "closed"
    ]
    assert service_line_id in {sl["service_line_id"] for sl in body["service_lines"]}


async def test_report_mine_only_excludes_projects_not_listed(
    client, db_session
) -> None:
    """A consultant on a project the manager is NOT listed on shows up in the report
    only without `mine_only`: the listing narrows the view, never the access."""
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        _consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await create_user(
        db_session, name_id="outside@example.com", password="pw", role_name="consultant"
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(db_session, legal_name="Other Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Other Client")
    currency = (await client.get("/api/currencies")).json()
    outside_id = next(
        u["id"]
        for u in (await client.get("/api/users", params={"page": 1})).json()["items"]
        if u["name_id"] == "outside@example.com"
    )
    other_project = await client.post(
        "/api/projects",
        json={
            "name": "Other Project",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency[0]["alpha_code"],
            "project_type": "time_and_material",
            "status": "active",
        },
    )
    await client.post(
        f"/api/projects/{other_project.json()['id']}/service-lines",
        json={
            "name": "Other Line",
            "quantity": "5",
            "uom": "hours",
            "unit_price": "50.00",
            "user_ids": [outside_id],
        },
    )

    await _login_as(client, "pm@example.com")
    period = {"start_date": "2026-08-01", "end_date": "2026-08-31"}
    mine = (
        await client.get(
            "/api/time-entries/report", params={**period, "mine_only": True}
        )
    ).json()["items"]
    assert {r["service_line_id"] for r in mine} == {service_line_id}
    assert outside_id not in {r["user_id"] for r in mine}

    everything = (await client.get("/api/time-entries/report", params=period)).json()[
        "items"
    ]
    assert outside_id in {r["user_id"] for r in everything}
    assert len({r["service_line_id"] for r in everything}) == 2


async def test_report_requires_project_manager_role(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert response.status_code == 403


async def test_report_default_includes_zero_data_assigned_row(
    client, db_session
) -> None:
    """No filters: the whole scope shows, including a currently-assigned pairing
    with nothing logged this period (row membership's core resolved rule)."""
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert response.status_code == 200
    rows = response.json()["items"]
    assert len(rows) == 1
    assert rows[0]["user_id"] == consultant_id
    assert rows[0]["service_line_id"] == service_line_id
    assert rows[0]["entries"] == []
    assert rows[0]["is_assigned"] is True


async def test_report_includes_historical_row_after_unassignment(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    await client.patch(
        f"/api/projects/{project_id}/service-lines/{service_line_id}",
        json={
            "name": "Discovery",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [],
        },
    )

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    rows = response.json()["items"]
    assert len(rows) == 1
    assert rows[0]["user_id"] == consultant_id
    assert len(rows[0]["entries"]) == 1
    # No longer assigned at all: is_assigned tracks the narrower, edit-predicting
    # rule, not the broader membership rule that still surfaces the row.
    assert rows[0]["is_assigned"] is False


async def test_report_is_assigned_false_on_closed_project(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        _consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    await _close_project(client, project_id, pm_id=pm_id)

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    rows = response.json()["items"]
    assert len(rows) == 1
    # Still visible with its real historical hours, but not "assigned": an edit
    # attempt through PUT /time-entries would still be rejected as not_eligible on
    # a closed project, so the UI's read-only signal has to agree.
    assert rows[0]["entries"][0]["hours"] == "3.00"
    assert rows[0]["is_assigned"] is False


# Each of these makes an hours save on the pair fail while leaving the assignment in place.
_NO_LONGER_FILLABLE = [
    "deactivated_consultant",
    "deleted_project",
    "draft_project",
    "closed_project",
    "inactive_service_line",
]


async def _make_unfillable(
    client,
    db_session,
    state: str,
    *,
    project_id: str,
    service_line_id: str,
    consultant_id: str,
    pm_id: str,
) -> None:
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    if state == "deactivated_consultant":
        await db_session.execute(
            update(User)
            .where(User.id == uuid.UUID(consultant_id))
            .values(is_active=False)
        )
        await db_session.commit()
    elif state == "inactive_service_line":
        await db_session.execute(
            update(ServiceLine)
            .where(ServiceLine.id == uuid.UUID(service_line_id))
            .values(is_active=False)
        )
        await db_session.commit()
    elif state == "deleted_project":
        response = await client.post(f"/api/projects/{project_id}/deactivate")
        assert response.status_code == 204
    else:
        status = state.removesuffix("_project")
        await _set_project_status(client, project_id, status, pm_id=pm_id)


async def _august_report(client, **params) -> list[dict[str, Any]]:
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31", **params},
    )
    assert response.status_code == 200
    return response.json()["items"]


@pytest.mark.parametrize("state", _NO_LONGER_FILLABLE)
async def test_report_omits_an_empty_row_nobody_can_fill_in(
    client, db_session, state
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    # Hours in July only: August must not inherit a row from them.
    await _login_as(client, "c@example.com")
    saved = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-07-05", "hours": "3"}],
    )
    assert saved.status_code == 200
    await _make_unfillable(
        client,
        db_session,
        state,
        project_id=project_id,
        service_line_id=service_line_id,
        consultant_id=consultant_id,
        pm_id=pm_id,
    )

    assert await _august_report(client) == []
    assert await _august_report(client, consultant_ids=consultant_id) == []
    assert await _august_report(client, statuses=["draft", "closed"]) == []


@pytest.mark.parametrize("state", _NO_LONGER_FILLABLE)
async def test_report_keeps_a_row_with_hours_read_only(
    client, db_session, state
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    saved = await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )
    assert saved.status_code == 200
    await _make_unfillable(
        client,
        db_session,
        state,
        project_id=project_id,
        service_line_id=service_line_id,
        consultant_id=consultant_id,
        pm_id=pm_id,
    )

    rows = await _august_report(client)
    assert len(rows) == 1
    assert rows[0]["user_id"] == consultant_id
    assert rows[0]["entries"][0]["hours"] == "3.00"
    assert rows[0]["is_assigned"] is False


async def test_report_keeps_a_locked_empty_period_so_it_can_be_unlocked(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    lock = {
        "user_id": consultant_id,
        "service_line_id": service_line_id,
        "start_date": "2026-08-01",
        "end_date": "2026-08-31",
    }
    await _login_as(client, "pm@example.com")
    response = await client.put("/api/time-entries/lock", json={**lock, "locked": True})
    assert response.status_code == 200
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    await _close_project(client, project_id, pm_id=pm_id)

    rows = await _august_report(client)
    assert len(rows) == 1
    assert len(rows[0]["entries"]) == 31
    assert all(entry["is_locked"] for entry in rows[0]["entries"])

    response = await client.put(
        "/api/time-entries/lock", json={**lock, "locked": False}
    )
    assert response.status_code == 200
    assert await _august_report(client) == []


async def test_report_filters_narrow_by_consultant_project_and_status(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        service_line_id,
        consultant_id,
        pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    # A second, unrelated project+consultant under the same pm.
    await create_user(
        db_session, name_id="c2@example.com", password="pw", role_name="consultant"
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(db_session, legal_name="Other Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Other Client")
    currency = (await client.get("/api/currencies")).json()
    c2_id = next(
        u["id"]
        for u in (await client.get("/api/users", params={"page": 1})).json()["items"]
        if u["name_id"] == "c2@example.com"
    )
    other_project = await client.post(
        "/api/projects",
        json={
            "name": "Other Project",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency[0]["alpha_code"],
            "project_type": "time_and_material",
            "status": "active",
            "project_manager_ids": [pm_id],
        },
    )
    other_project_id = other_project.json()["id"]
    other_line = await client.post(
        f"/api/projects/{other_project_id}/service-lines",
        json={
            "name": "Other Line",
            "quantity": "5",
            "uom": "hours",
            "unit_price": "50.00",
            "user_ids": [c2_id],
        },
    )
    other_line_id = other_line.json()["id"]

    await _login_as(client, "pm@example.com")

    # Unfiltered: both rows.
    unfiltered = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    assert {r["service_line_id"] for r in unfiltered.json()["items"]} == {
        service_line_id,
        other_line_id,
    }

    # Filtered to just the first consultant.
    by_consultant = await client.get(
        "/api/time-entries/report",
        params={
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "consultant_ids": [consultant_id],
        },
    )
    assert {r["service_line_id"] for r in by_consultant.json()["items"]} == {
        service_line_id
    }

    # Filtered to just the other project.
    by_project = await client.get(
        "/api/time-entries/report",
        params={
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "project_ids": [other_project_id],
        },
    )
    assert {r["service_line_id"] for r in by_project.json()["items"]} == {other_line_id}

    # A project_id outside this pm's scope is silently dropped, not a 403: combine
    # with a genuine one to prove the request still succeeds and just ignores it.
    with_bogus_id = await client.get(
        "/api/time-entries/report",
        params={
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "project_ids": [project_id, "00000000-0000-0000-0000-000000000000"],
        },
    )
    assert with_bogus_id.status_code == 200
    assert {r["service_line_id"] for r in with_bogus_id.json()["items"]} == {
        service_line_id
    }

    # Filtered by status=draft: neither project is draft, so nothing shows.
    by_status = await client.get(
        "/api/time-entries/report",
        params={
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "statuses": ["draft"],
        },
    )
    assert by_status.json()["items"] == []


async def test_report_sort_order(client, db_session) -> None:
    # create_user's default full_name is "Jane Doe" for every user unless given
    # explicitly: sort order needs two genuinely distinct names to be meaningful.
    await _login_manager_first(client, db_session)
    zack = await create_user(
        db_session,
        name_id="zack@example.com",
        password="pw",
        role_name="consultant",
        full_name="Zack Zephyr",
    )
    alice = await create_user(
        db_session,
        name_id="alice@example.com",
        password="pw",
        role_name="consultant",
        full_name="Alice Anderson",
    )
    pm = await create_user(
        db_session, name_id="pm@example.com", password="pw", role_name="manager"
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(db_session, legal_name="Acme Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Beta Client")
    currency = await create_currency(db_session, alpha_code="USD", numeric_code="840")
    project = await client.post(
        "/api/projects",
        json={
            "name": "Acme Rollout",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency.alpha_code,
            "project_type": "time_and_material",
            "status": "active",
            "project_manager_ids": [str(pm.id)],
        },
    )
    project_id = project.json()["id"]
    await client.post(
        f"/api/projects/{project_id}/service-lines",
        json={
            "name": "Discovery",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [str(zack.id), str(alice.id)],
        },
    )

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
    )
    rows = response.json()["items"]
    assert [r["user_id"] for r in rows] == [str(alice.id), str(zack.id)]


# --- Reporting screen: GET /time-entries/report/export -----------------------


async def test_export_requires_project_manager_role(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 403


async def test_export_pdf_returns_pdf_with_expected_headers(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        _consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert (
        'attachment; filename="august-2026.pdf"'
        == response.headers["content-disposition"]
    )
    assert response.content.startswith(b"%PDF")


async def test_export_unrecognized_format_returns_422(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "docx",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 422


async def test_export_xlsx_returns_workbook_with_expected_headers(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        _consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3.5"}
        ],
    )

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "xlsx",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 200
    assert (
        response.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert response.headers["x-content-type-options"] == "nosniff"
    assert (
        'attachment; filename="august-2026.xlsx"'
        == response.headers["content-disposition"]
    )

    workbook = openpyxl.load_workbook(io.BytesIO(response.content))
    assert workbook.sheetnames == ["Report", "Details"]

    report_ws = workbook["Report"]
    assert [c.value for c in report_ws[1][:3]] == [
        "Project",
        "Service Line",
        "Consultant",
    ]
    assert report_ws.cell(row=1, column=1).fill.start_color.rgb == "00F0FFFF"

    details_ws = workbook["Details"]
    assert [c.value for c in details_ws[1]] == [
        "Project Name",
        "Service Line",
        "Consultant",
        "Date",
        "Hours",
    ]
    assert details_ws.cell(row=2, column=1).value == "Acme Rollout"
    assert details_ws.cell(row=2, column=3).value == "Jane Doe"
    day = details_ws.cell(row=2, column=4).value
    assert isinstance(day, datetime) and day.date() == date(2026, 8, 5)
    assert details_ws.cell(row=2, column=5).value == 3.5


async def test_export_csv_returns_details_rows(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        _consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3.5"}
        ],
    )

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "csv",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert response.headers["x-content-type-options"] == "nosniff"
    assert (
        'attachment; filename="august-2026.csv"'
        == response.headers["content-disposition"]
    )

    # Plain UTF-8, no BOM.
    assert not response.content.startswith(b"\xef\xbb\xbf")
    lines = response.content.decode("utf-8").splitlines()
    assert lines[0] == "Project Name,Service Line,Consultant,Date,Hours"
    assert lines[1] == "Acme Rollout,Discovery,Jane Doe,2026-08-05,3.5"


async def test_export_details_omits_rows_with_no_entries_in_period(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    # No time entries logged at all: the row still exists for Report (current
    # assignment), but Details has nothing to flatten.
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "csv",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
        },
    )
    assert response.status_code == 200
    lines = response.content.decode("utf-8").splitlines()
    assert lines == ["Project Name,Service Line,Consultant,Date,Hours"]


async def test_export_escapes_formula_injection_in_project_service_line_consultant_names(
    client, db_session
) -> None:
    """A project/service-line/consultant name starting with =/+/-/@ is legal
    input (none of those fields restrict characters) and would otherwise open
    as a live formula in Excel/LibreOffice on export - CWE-1236. Covers all
    three name fields, and both the XLSX Report/Details sheets and CSV."""
    await _login_manager_first(client, db_session)
    consultant = await create_user(
        db_session,
        name_id="c@example.com",
        password="pw",
        role_name="consultant",
        full_name='=HYPERLINK("http://evil.example","click")',
    )
    pm = await create_user(
        db_session, name_id="pm@example.com", password="pw", role_name="manager"
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(db_session, legal_name="Acme Vendor", is_vendor=True)
    client_company = await create_company(db_session, legal_name="Beta Client")
    currency = await create_currency(db_session, alpha_code="USD", numeric_code="840")

    project = await client.post(
        "/api/projects",
        json={
            "name": "=cmd|'/c calc'!A1",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency.alpha_code,
            "project_type": "time_and_material",
            "status": "active",
            "project_manager_ids": [str(pm.id)],
        },
    )
    project_id = project.json()["id"]
    line = await client.post(
        f"/api/projects/{project_id}/service-lines",
        json={
            "name": "+SUM(1,1)",
            "quantity": "10",
            "uom": "hours",
            "unit_price": "100.00",
            "user_ids": [str(consultant.id)],
        },
    )
    service_line_id = line.json()["id"]

    await _login_as(client, "c@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"}],
    )

    await _login_as(client, "pm@example.com")
    export_params = {
        "period_type": "month",
        "start_date": "2026-08-01",
        "end_date": "2026-08-31",
    }

    csv_response = await client.get(
        "/api/time-entries/report/export", params={"format": "csv", **export_params}
    )
    assert csv_response.status_code == 200
    csv_row = list(csv.reader(io.StringIO(csv_response.content.decode("utf-8"))))[1]
    assert csv_row[:3] == [
        "'=cmd|'/c calc'!A1",
        "'+SUM(1,1)",
        '\'=HYPERLINK("http://evil.example","click")',
    ]

    xlsx_response = await client.get(
        "/api/time-entries/report/export", params={"format": "xlsx", **export_params}
    )
    assert xlsx_response.status_code == 200
    workbook = openpyxl.load_workbook(io.BytesIO(xlsx_response.content))

    report_ws = workbook["Report"]
    assert report_ws.cell(row=2, column=1).value == "'=cmd|'/c calc'!A1"
    assert report_ws.cell(row=2, column=2).value == "'+SUM(1,1)"
    assert (
        report_ws.cell(row=2, column=3).value
        == '\'=HYPERLINK("http://evil.example","click")'
    )

    details_ws = workbook["Details"]
    assert details_ws.cell(row=2, column=1).value == "'=cmd|'/c calc'!A1"
    assert details_ws.cell(row=2, column=2).value == "'+SUM(1,1)"
    assert (
        details_ws.cell(row=2, column=3).value
        == '\'=HYPERLINK("http://evil.example","click")'
    )


async def test_export_filename_single_project_and_consultant(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    (
        project_id,
        _service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
        project_name="Meridian Web App",
    )
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "project_ids": [project_id],
            "consultant_ids": [consultant_id],
        },
    )
    assert response.status_code == 200
    # create_user's default full_name (tests/factories.py) is "Jane Doe" for every
    # user unless given explicitly.
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="august-2026_meridian-web-app_jane-doe.pdf"'
    )


async def test_export_filename_names_a_project_the_caller_does_not_manage(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    # A second project this pm is NOT assigned to.
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(
        db_session, legal_name="Other Vendor 2", is_vendor=True
    )
    client_company = await create_company(db_session, legal_name="Other Client 2")
    currency = (await client.get("/api/currencies")).json()
    other_project = await client.post(
        "/api/projects",
        json={
            "name": "Outside Scope Project",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency[0]["alpha_code"],
            "project_type": "time_and_material",
            "status": "active",
        },
    )
    other_project_id = other_project.json()["id"]

    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "project_ids": [other_project_id],
        },
    )
    assert response.status_code == 200
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="august-2026_outside-scope-project.pdf"'
    )


async def test_export_week_period_filename_includes_iso_year(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "week",
            "start_date": "2026-08-03",  # a Monday, ISO week 32 of 2026
            "end_date": "2026-08-09",
        },
    )
    assert response.status_code == 200
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="2026-week-32.pdf"'
    )


# --- date-range bounds (an unbounded range would expand into an unbounded per-day write) ---------------------------------------------------------

_TOO_WIDE = {"start_date": "0001-01-01", "end_date": "9999-12-31"}
_INVERTED = {"start_date": "2026-09-20", "end_date": "2026-09-01"}


async def test_date_ranges_are_bounded_on_read_endpoints(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")

    for bad in (_TOO_WIDE, _INVERTED):
        assert (await client.get("/api/time-entries", params=bad)).status_code == 422
        assert (
            await client.get("/api/time-entries/report", params=bad)
        ).status_code == 422
        for fmt in ("pdf", "xlsx", "csv"):
            export = await client.get(
                "/api/time-entries/report/export",
                params={"format": fmt, "period_type": "month", **bad},
            )
            assert export.status_code == 422

    # The longest accepted span (366 days) still works.
    ok = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-01-01", "end_date": "2027-01-02"},
    )
    assert ok.status_code == 200
    just_over = await client.get(
        "/api/time-entries/report",
        params={"start_date": "2026-01-01", "end_date": "2027-01-03"},
    )
    assert just_over.status_code == 422


async def test_lock_rejects_unbounded_or_inverted_range(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    (
        _project_id,
        service_line_id,
        consultant_id,
        _pm_id,
    ) = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    for bad in (_TOO_WIDE, _INVERTED):
        response = await client.put(
            "/api/time-entries/lock",
            json={
                "user_id": consultant_id,
                "service_line_id": service_line_id,
                "locked": True,
                **bad,
            },
        )
        assert response.status_code == 422


# --- "Only see my projects" (mine_only) on Reporting and export ---------------------


async def _add_unlisted_project(client, db_session) -> tuple[str, str, str]:
    """A second project, with its own consultant and 2 hours logged in August 2026,
    that pm@example.com is NOT listed on. Leaves the client signed in as that
    consultant."""
    await create_user(
        db_session,
        name_id="outside@example.com",
        password="pw",
        role_name="consultant",
        full_name="Out Sider",
    )
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    vendor = await create_company(
        db_session, legal_name="Unlisted Vendor", is_vendor=True
    )
    client_company = await create_company(db_session, legal_name="Unlisted Client")
    currency = (await client.get("/api/currencies")).json()
    outside_id = next(
        u["id"]
        for u in (await client.get("/api/users", params={"page": 1})).json()["items"]
        if u["name_id"] == "outside@example.com"
    )
    project = await client.post(
        "/api/projects",
        json={
            "name": "Unlisted Project",
            "vendor_company_id": str(vendor.id),
            "client_company_id": str(client_company.id),
            "invoicing_currency": currency[0]["alpha_code"],
            "project_type": "time_and_material",
            "status": "active",
        },
    )
    project_id = project.json()["id"]
    line = await client.post(
        f"/api/projects/{project_id}/service-lines",
        json={
            "name": "Unlisted Line",
            "quantity": "5",
            "uom": "hours",
            "unit_price": "50.00",
            "user_ids": [outside_id],
        },
    )
    line_id = line.json()["id"]
    await _login_as(client, "outside@example.com")
    await client.put(
        "/api/time-entries",
        json=[{"service_line_id": line_id, "date": "2026-08-06", "hours": "2"}],
    )
    return project_id, line_id, outside_id


async def test_report_filters_mine_only_lists_only_listed_projects(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    listed_id, _line, consultant_id, _pm = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    _unlisted_id, _unlisted_line, _outside = await _add_unlisted_project(
        client, db_session
    )

    await _login_as(client, "pm@example.com")
    body = (
        await client.get("/api/time-entries/report/filters", params={"mine_only": True})
    ).json()
    assert [p["project_id"] for p in body["projects"]] == [listed_id]
    assert {sl["project_id"] for sl in body["service_lines"]} == {listed_id}
    assert [c["user_id"] for c in body["consultants"]] == [consultant_id]


async def test_report_filters_without_mine_only_include_every_project_even_deleted(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    listed_id, _line, _consultant, _pm = await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    unlisted_id, unlisted_line, outside_id = await _add_unlisted_project(
        client, db_session
    )
    # Reporting is a historical record: a deleted project stays reachable.
    await _login_as(client, "project_admin@example.com", "project_admin-pw")
    assert (
        await client.post(f"/api/projects/{unlisted_id}/deactivate")
    ).status_code == 204

    await _login_as(client, "pm@example.com")
    body = (await client.get("/api/time-entries/report/filters")).json()
    assert {p["project_id"] for p in body["projects"]} == {listed_id, unlisted_id}
    assert unlisted_line in {sl["service_line_id"] for sl in body["service_lines"]}
    assert outside_id in {c["user_id"] for c in body["consultants"]}

    rows = (
        await client.get(
            "/api/time-entries/report",
            params={"start_date": "2026-08-01", "end_date": "2026-08-31"},
        )
    ).json()["items"]
    assert unlisted_line in {r["service_line_id"] for r in rows}


async def test_report_mine_only_drops_an_unlisted_project_id(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    unlisted_id, unlisted_line, _outside = await _add_unlisted_project(
        client, db_session
    )

    await _login_as(client, "pm@example.com")
    params = {
        "start_date": "2026-08-01",
        "end_date": "2026-08-31",
        "project_ids": [unlisted_id],
    }
    mine = await client.get(
        "/api/time-entries/report", params={**params, "mine_only": True}
    )
    assert mine.status_code == 200
    assert mine.json()["items"] == []

    everything = (await client.get("/api/time-entries/report", params=params)).json()
    assert {r["service_line_id"] for r in everything["items"]} == {unlisted_line}


async def test_export_follows_mine_only(client, db_session) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _add_unlisted_project(client, db_session)

    await _login_as(client, "pm@example.com")
    params = {
        "format": "csv",
        "period_type": "month",
        "start_date": "2026-08-01",
        "end_date": "2026-08-31",
    }
    mine = await client.get(
        "/api/time-entries/report/export", params={**params, "mine_only": True}
    )
    assert "Unlisted Project" not in mine.content.decode("utf-8")

    everything = await client.get("/api/time-entries/report/export", params=params)
    assert "Unlisted Project,Unlisted Line,Out Sider,2026-08-06,2.0" in (
        everything.content.decode("utf-8").splitlines()
    )


async def test_export_filename_has_no_project_part_for_an_unknown_project(
    client, db_session
) -> None:
    await _login_manager_first(client, db_session)
    await _setup_project_with_consultant_and_pm(
        client,
        db_session,
        consultant_name_id="c@example.com",
        pm_name_id="pm@example.com",
    )
    await _login_as(client, "pm@example.com")
    response = await client.get(
        "/api/time-entries/report/export",
        params={
            "format": "pdf",
            "period_type": "month",
            "start_date": "2026-08-01",
            "end_date": "2026-08-31",
            "project_ids": ["00000000-0000-0000-0000-00000000dead"],
        },
    )
    assert response.status_code == 200
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="august-2026.pdf"'
    )


# --- A lock committed while a save is in flight --------------------------------------


def _interfere_after_read(monkeypatch, action) -> None:
    """Runs `action` on a second database session right after a save has read the cell
    and before it writes, which is the window a concurrent lock can land in."""
    original = time_entry_service._fetch_existing
    pending = [action]

    async def read_then_interfere(db, user_id, service_line_id, entry_date):
        found = await original(db, user_id, service_line_id, entry_date)
        if pending:
            engine = create_async_engine(_test_database_url())
            try:
                async with AsyncSession(engine) as other:
                    await pending.pop()(other, user_id, service_line_id, entry_date)
                    await other.commit()
            finally:
                await engine.dispose()
        return found

    monkeypatch.setattr(time_entry_service, "_fetch_existing", read_then_interfere)


async def _lock_cell(session, user_id, service_line_id, entry_date) -> None:
    await session.execute(
        pg_insert(TimeEntry)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            service_line_id=service_line_id,
            date=entry_date,
            time_entry=timedelta(0),
            is_locked=True,
        )
        .on_conflict_do_update(
            constraint="uq_time_entries_user_service_line_date",
            set_={"is_locked": True},
        )
    )


async def _delete_cell(session, user_id, service_line_id, entry_date) -> None:
    await session.execute(
        delete(TimeEntry).where(
            TimeEntry.user_id == user_id,
            TimeEntry.service_line_id == service_line_id,
            TimeEntry.date == entry_date,
        )
    )


async def _consultant_with_cell(client, db_session, hours: str | None) -> str:
    await _login_manager_first(client, db_session)
    _project_id, service_line_id = await _setup_project_with_consultant(
        client, db_session, consultant_name_id="consultant@example.com"
    )
    await _login_as(client, "consultant@example.com")
    if hours is not None:
        saved = await _save_cell(client, service_line_id, hours)
        assert saved.status_code == 200
    return service_line_id


async def _save_cell(client, service_line_id: str, hours: str):
    return await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": hours}
        ],
    )


async def _stored_cell(db_session) -> list[tuple[timedelta, bool]]:
    rows = await db_session.execute(select(TimeEntry.time_entry, TimeEntry.is_locked))
    return [(row[0], row[1]) for row in rows.all()]


@pytest.mark.parametrize(
    ("before", "attempt", "kept_hours"),
    [("8", "3", 8), ("8", "0", 8), (None, "3", 0)],
    ids=["overwrite", "delete", "empty_day"],
)
async def test_a_lock_landing_during_a_save_wins(
    client, db_session, monkeypatch, before, attempt, kept_hours
) -> None:
    service_line_id = await _consultant_with_cell(client, db_session, before)
    _interfere_after_read(monkeypatch, _lock_cell)

    response = await _save_cell(client, service_line_id, attempt)

    assert response.status_code == 207
    [result] = response.json()
    assert (result["ok"], result["error"]) == (False, "locked")
    assert result["entry"]["hours"] == f"{kept_hours}.00"
    assert result["entry"]["is_locked"] is True
    assert await _stored_cell(db_session) == [(timedelta(hours=kept_hours), True)]


async def test_deleting_a_cell_someone_else_just_deleted_succeeds(
    client, db_session, monkeypatch
) -> None:
    service_line_id = await _consultant_with_cell(client, db_session, "8")
    _interfere_after_read(monkeypatch, _delete_cell)

    response = await _save_cell(client, service_line_id, "0")

    assert response.status_code == 200
    assert response.json()[0]["ok"] is True
    assert await _stored_cell(db_session) == []


async def test_a_locked_refusal_carries_the_stored_entry_in_request_order(
    client, db_session
) -> None:
    service_line_id = await _consultant_with_cell(client, db_session, "8")
    await db_session.execute(update(TimeEntry).values(is_locked=True))
    await db_session.commit()

    response = await client.put(
        "/api/time-entries",
        json=[
            {"service_line_id": service_line_id, "date": "2026-08-06", "hours": "2"},
            {"service_line_id": service_line_id, "date": "2026-08-05", "hours": "3"},
        ],
    )

    assert response.status_code == 207
    saved, refused = response.json()
    assert saved["ok"] is True
    assert refused["error"] == "locked"
    assert (refused["date"], refused["entry"]["hours"]) == ("2026-08-05", "8.00")


async def test_a_stranger_learns_nothing_about_a_locked_entry(
    client, db_session
) -> None:
    service_line_id = await _consultant_with_cell(client, db_session, "8")
    await db_session.execute(update(TimeEntry).values(is_locked=True))
    await db_session.commit()
    owner_id = (await db_session.execute(select(TimeEntry.user_id))).scalar_one()
    await create_user(
        db_session, name_id="other@example.com", password="pw", role_name="consultant"
    )
    await _login_as(client, "other@example.com")

    response = await client.put(
        "/api/time-entries",
        json=[
            {
                "service_line_id": service_line_id,
                "date": "2026-08-05",
                "hours": "3",
                "user_id": str(owner_id),
            }
        ],
    )

    [result] = response.json()
    assert (result["error"], result["entry"]) == ("not_authorized", None)
