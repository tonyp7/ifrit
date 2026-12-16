import uuid
from datetime import date as date_
from decimal import Decimal

from pydantic import BaseModel, model_validator

# A week or a month from the UI; a year is generous headroom. Bounds every endpoint that
# expands a caller-supplied [start_date, end_date] into a per-day list (list, report,
# export, lock), since `date` alone accepts years 1-9999. A span is `end_date - start_date`,
# so the longest accepted range covers one more calendar day than this.
MAX_PERIOD_SPAN_DAYS = 366

# Enough for one request to clear a service line over the longest period, both ends included.
MAX_TIME_ENTRIES_PER_REQUEST = MAX_PERIOD_SPAN_DAYS + 1


def period_error(start_date: date_, end_date: date_) -> str | None:
    """The reason [start_date, end_date] is not an acceptable period, or None if it is."""
    if end_date < start_date:
        return "end_date must not be before start_date"
    if (end_date - start_date).days > MAX_PERIOD_SPAN_DAYS:
        return f"date range must not exceed {MAX_PERIOD_SPAN_DAYS} days"
    return None


class TimeEntryUpsert(BaseModel):
    service_line_id: uuid.UUID
    date: date_
    hours: Decimal
    # None (the default, and the only value My Timesheet's own calls ever send) means
    # "the caller's own entry"; a manager overriding a consultant's entry sets
    # this to that consultant's id instead. Never resolved from anywhere but this field:
    # see time_entry_service._upsert_one's authorization check.
    user_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def check_hours(self) -> TimeEntryUpsert:
        if self.hours < 0 or self.hours > 24:
            raise ValueError("hours must be between 0 and 24")
        if (self.hours * 2) % 1 != 0:
            raise ValueError("hours must be in 0.5 increments")
        return self


class TimeEntryOut(BaseModel):
    id: uuid.UUID
    service_line_id: uuid.UUID
    service_line_name: str | None
    project_id: uuid.UUID
    project_name: str
    date: date_
    hours: Decimal
    is_locked: bool


class TimeEntryListResponse(BaseModel):
    items: list[TimeEntryOut]


class TimeEntryUpsertResult(BaseModel):
    """One request item's outcome from the bulk `PUT /time-entries`: every item in the
    request array is processed and reported independently, never all-or-nothing.
    When `ok` is `True`, `entry` is the saved entry, or `None` for a successful delete.
    When `ok` is `False`, `error` is `"locked"`, `"not_eligible"`, or
    `"not_authorized"` (an override sent by a user without the `manager` role); only a
    `"locked"` refusal also carries `entry`, holding what is stored."""

    service_line_id: uuid.UUID
    date: date_
    ok: bool
    entry: TimeEntryOut | None = None
    error: str | None = None


class EligibleServiceLineOut(BaseModel):
    service_line_id: uuid.UUID
    service_line_name: str | None
    project_id: uuid.UUID
    project_name: str


class EligibleServiceLineListResponse(BaseModel):
    items: list[EligibleServiceLineOut]


class TimeEntryLockRequest(BaseModel):
    """PUT /time-entries/lock. One (consultant, service line, period) action per call,
    not a bulk array: unlike the entry-upsert endpoint above, there's no batch of
    independent lock actions to report on individually."""

    user_id: uuid.UUID
    service_line_id: uuid.UUID
    start_date: date_
    end_date: date_
    locked: bool

    @model_validator(mode="after")
    def check_period(self) -> TimeEntryLockRequest:
        if (error := period_error(self.start_date, self.end_date)) is not None:
            raise ValueError(error)
        return self


class ReportFilterProjectOut(BaseModel):
    project_id: uuid.UUID
    name: str
    status: str


class ReportFilterServiceLineOut(BaseModel):
    service_line_id: uuid.UUID
    service_line_name: str | None
    project_id: uuid.UUID
    project_name: str


class ReportFilterConsultantOut(BaseModel):
    user_id: uuid.UUID
    full_name: str


class TimesheetReportFiltersOut(BaseModel):
    """GET /time-entries/report/filters. Populates the Reporting screen's four
    filter dropdowns: static, not period-scoped, and deliberately not restricted
    to active projects/service lines the way GET /time-entries/eligible-service-lines
    is, since Reporting needs closed-project/inactive-line history reachable too."""

    projects: list[ReportFilterProjectOut]
    service_lines: list[ReportFilterServiceLineOut]
    consultants: list[ReportFilterConsultantOut]


class TimesheetReportRowOut(BaseModel):
    """One row of GET /time-entries/report: a (consultant, service_line) pair, not
    grouped by consultant. `is_assigned` is
    deliberately the *narrower* existing eligibility rule (active consultant, current
    assignment, active service line, project that is active and not deleted): the same
    one PUT /time-entries' per-item handler enforces before accepting an hours > 0
    write: reused here so the UI's Unassigned/read-only cell state always matches what
    an edit would actually be accepted, even on a row that's visible only because it
    has entries in the period."""

    user_id: uuid.UUID
    full_name: str
    project_id: uuid.UUID
    project_name: str
    project_status: str
    service_line_id: uuid.UUID
    service_line_name: str | None
    entries: list[TimeEntryOut]
    is_assigned: bool


class TimesheetReportResponse(BaseModel):
    items: list[TimesheetReportRowOut]
