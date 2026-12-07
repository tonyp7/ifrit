"""The report builders are CPU-bound, so the export runs them in a worker thread: on the event
loop a large export would stall every other request."""

import threading

import pytest

from app.services import report_export_service as svc
from tests.factories import create_user

EXPORT_URL = "/api/time-entries/report/export"
PARAMS = {"period_type": "month", "start_date": "2026-08-01", "end_date": "2026-08-31"}


@pytest.mark.parametrize(
    ("export_format", "builder"),
    [("pdf", "_build_pdf"), ("xlsx", "_build_xlsx"), ("csv", "_build_csv")],
)
async def test_each_builder_runs_off_the_event_loop_thread(
    client,
    db_session,
    monkeypatch: pytest.MonkeyPatch,
    export_format: str,
    builder: str,
) -> None:
    await create_user(
        db_session, name_id="pm@example.com", password="pw", role_name="manager"
    )
    login = await client.post(
        "/api/auth/login", json={"email": "pm@example.com", "password": "pw"}
    )
    assert login.status_code == 200

    original = getattr(svc, builder)
    ran_on: list[int] = []

    def spy(*args, **kwargs):
        ran_on.append(threading.get_ident())
        return original(*args, **kwargs)

    monkeypatch.setattr(svc, builder, spy)
    response = await client.get(EXPORT_URL, params={**PARAMS, "format": export_format})

    assert response.status_code == 200
    assert response.content
    assert ran_on, f"{builder} was never called"
    assert ran_on[0] != threading.get_ident()
