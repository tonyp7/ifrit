"""A save or delete sent while the same draft is being issued. These go through the endpoints,
with a database session per request as in the running application, so that reading the invoice
before locking it shows up here."""

import asyncio
import uuid
from collections.abc import AsyncGenerator
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.db import get_db
from app.main import app
from app.models.invoice import Invoice, InvoiceLine
from app.models.project import Project
from app.pdf.errors import PdfEngineError
from app.pdf.odt import TemplateData
from app.services import invoice_service
from tests.invoice_helpers import login, make_project
from tests.pdf_helpers import fake_invoice_pdf

URL = "/api/invoices"
NOT_DRAFT = "Only a draft invoice can be changed or deleted"


@pytest.fixture
async def per_request_client(
    client: AsyncClient, db_session: AsyncSession
) -> AsyncClient:
    # The shared client hands every request the same session, which cannot run two requests
    # at once and would hide the row lock between them.
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)

    async def own_session() -> AsyncGenerator[AsyncSession]:
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = own_session
    return client


class HeldRender:
    """A PDF render that stops halfway, so another request can arrive during the issue."""

    def __init__(self, *, fails: bool = False) -> None:
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.fails = fails

    async def __call__(
        self, data: TemplateData, template: bytes | None = None
    ) -> bytes:
        self.started.set()
        await self.release.wait()
        if self.fails:
            raise PdfEngineError("down")
        return fake_invoice_pdf(data.values["invoice_number"])


def _body(project: Project, description: str, unit_price: str) -> dict[str, Any]:
    return {
        "project_id": str(project.id),
        "bill_from": {"name": "Ifrit"},
        "bill_to": {"name": "ACME"},
        "lines": [
            {
                "description": description,
                "quantity": "10",
                "uom": "hours",
                "unit_price": unit_price,
            }
        ],
    }


async def _draft(client: AsyncClient, project: Project) -> str:
    response = await client.post(URL, json=_body(project, "Work", "95"))
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


async def _during_issue(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    invoice_id: str,
    method: str,
    body: dict[str, Any] | None = None,
    *,
    issue_fails: bool = False,
) -> tuple[Response, Response]:
    """The issue's response and that of a request sent while the issue was under way."""
    render = HeldRender(fails=issue_fails)
    monkeypatch.setattr(invoice_service, "render_invoice_pdf", render)
    issue = asyncio.create_task(client.post(f"{URL}/{invoice_id}/issue"))
    try:
        await asyncio.wait_for(render.started.wait(), timeout=10)
        other = asyncio.create_task(
            client.request(method, f"{URL}/{invoice_id}", json=body)
        )
        done, _ = await asyncio.wait({other}, timeout=0.5)
        assert not done, "the request did not wait for the issue to finish"
    finally:
        render.release.set()
    return await asyncio.wait_for(issue, 10), await asyncio.wait_for(other, 10)


async def _stored(db_session: AsyncSession, invoice_id: str) -> Invoice | None:
    db_session.expire_all()
    return await db_session.get(Invoice, uuid.UUID(invoice_id))


async def test_a_save_during_an_issue_is_refused(
    per_request_client, db_session, monkeypatch: pytest.MonkeyPatch
) -> None:
    await login(per_request_client, db_session)
    project = await make_project(db_session)
    invoice_id = await _draft(per_request_client, project)

    # Only the lines change, so nothing on the invoice's own row would make this wait.
    issue, save = await _during_issue(
        per_request_client,
        monkeypatch,
        invoice_id,
        "PATCH",
        _body(project, "Rewritten", "999"),
    )

    assert issue.status_code == 200, issue.text
    assert save.status_code == 409, save.text
    assert save.json()["detail"] == NOT_DRAFT
    invoice = await _stored(db_session, invoice_id)
    assert invoice is not None and invoice.total == 950
    descriptions = (
        await db_session.execute(
            select(InvoiceLine.description).where(InvoiceLine.invoice_id == invoice.id)
        )
    ).scalars()
    assert list(descriptions) == ["Work"]


async def test_a_delete_during_an_issue_is_refused(
    per_request_client, db_session, monkeypatch: pytest.MonkeyPatch
) -> None:
    await login(per_request_client, db_session)
    project = await make_project(db_session)
    invoice_id = await _draft(per_request_client, project)

    issue, removal = await _during_issue(
        per_request_client, monkeypatch, invoice_id, "DELETE"
    )

    assert issue.status_code == 200, issue.text
    assert removal.status_code == 409, removal.text
    assert removal.json()["detail"] == NOT_DRAFT
    invoice = await _stored(db_session, invoice_id)
    assert invoice is not None and invoice.status == "issued"
    assert invoice.number == issue.json()["number"]
    assert invoice.pdf_file_id is not None


async def test_a_delete_goes_through_when_the_issue_fails(
    per_request_client, db_session, monkeypatch: pytest.MonkeyPatch
) -> None:
    await login(per_request_client, db_session)
    project = await make_project(db_session)
    invoice_id = await _draft(per_request_client, project)

    issue, removal = await _during_issue(
        per_request_client, monkeypatch, invoice_id, "DELETE", issue_fails=True
    )

    assert issue.status_code == 503, issue.text
    assert removal.status_code == 204, removal.text
    assert await _stored(db_session, invoice_id) is None


@pytest.mark.parametrize("method", ["PATCH", "DELETE"])
async def test_writing_to_a_missing_invoice_is_not_found(
    client, db_session, method: str
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)
    body = _body(project, "Work", "95") if method == "PATCH" else None

    response = await client.request(method, f"{URL}/{uuid.uuid4()}", json=body)

    assert response.status_code == 404, response.text


async def test_locking_reads_the_row_again(per_request_client, db_session) -> None:
    await login(per_request_client, db_session)
    project = await make_project(db_session)
    invoice_id = uuid.UUID(await _draft(per_request_client, project))
    loaded = await invoice_service.get_invoice(db_session, invoice_id)
    assert loaded is not None and loaded.bill_to_name == "ACME"

    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    async with factory() as other:
        await other.execute(
            update(Invoice)
            .where(Invoice.id == invoice_id)
            .values(bill_to_name="Changed elsewhere")
        )
        await other.commit()

    locked = await invoice_service._locked(db_session, invoice_id)

    assert locked is not None and locked.bill_to_name == "Changed elsewhere"
    await db_session.rollback()
