"""Each input of an invoice is limited on its own, but lines add up and taxes compound. An
amount that no longer fits its column must be refused as invalid input, not reach the
database or outgrow the precision of the calculation."""

import uuid
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.invoice import Invoice, InvoiceLine, TaxBaseMode
from app.schemas.invoice import AMOUNT_LIMIT
from app.services.invoice_service import (
    InvalidInvoiceDataError,
    TaxInput,
    compute_taxes,
)
from tests.factories import create_currency
from tests.invoice_helpers import login, make_project

URL = "/api/invoices"
_MAX_QUANTITY = "9999999.99999"
_MAX_UNIT_PRICE = "9999999999.9999"
# Ten lines at the maximum quantity and price stay just under the limit; eleven do not.
_MOST_MAX_LINES = 10


def _lines(count: int, unit_price: str = _MAX_UNIT_PRICE) -> list[dict[str, Any]]:
    line = {
        "description": "Work",
        "quantity": _MAX_QUANTITY,
        "uom": "hours",
        "unit_price": unit_price,
    }
    return [line] * count


def _compounding(count: int) -> list[dict[str, Any]]:
    return [{"label": "Tax", "base_mode": "cumulative", "rate": "100"}] * count


def _body(project, **overrides: Any) -> dict[str, Any]:
    return {
        "project_id": str(project.id),
        "bill_from": {"name": "Ifrit"},
        "bill_to": {"name": "ACME"},
        "lines": _lines(1, unit_price="95"),
        **overrides,
    }


async def _invoice_count(db_session: AsyncSession) -> int:
    return (
        await db_session.execute(select(func.count()).select_from(Invoice))
    ).scalar_one()


def _assert_refused(response: Response, detail: str) -> None:
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == detail


# --- the calculation -------------------------------------------------------------


def _rate(rate: str, mode: TaxBaseMode = "subtotal") -> TaxInput:
    return TaxInput(mode, Decimal(rate), None, amount_set_by_hand=False)


def _by_hand(amount: Decimal) -> TaxInput:
    return TaxInput("subtotal", None, amount, amount_set_by_hand=True)


@pytest.mark.parametrize("sign", [1, -1])
def test_a_subtotal_just_below_the_limit_is_accepted(sign: int) -> None:
    assert compute_taxes(sign * (AMOUNT_LIMIT - Decimal("0.01")), [], 2) == []


@pytest.mark.parametrize("sign", [1, -1])
def test_a_subtotal_at_the_limit_is_refused(sign: int) -> None:
    with pytest.raises(InvalidInvoiceDataError, match="The subtotal is too large"):
        compute_taxes(sign * AMOUNT_LIMIT, [], 2)


@pytest.mark.parametrize("sign", [1, -1])
def test_a_total_just_below_the_limit_is_accepted(sign: int) -> None:
    rows = [_by_hand(sign * Decimal("0.99"))]

    assert len(compute_taxes(sign * (AMOUNT_LIMIT - 1), rows, 2)) == 1


@pytest.mark.parametrize("sign", [1, -1])
def test_a_total_at_the_limit_is_refused(sign: int) -> None:
    with pytest.raises(InvalidInvoiceDataError, match="The total is too large"):
        compute_taxes(sign * (AMOUNT_LIMIT - 1), [_by_hand(Decimal(sign))], 2)


@pytest.mark.parametrize("sign", [1, -1])
def test_a_base_at_the_limit_is_refused(sign: int) -> None:
    rows = [_by_hand(sign * (AMOUNT_LIMIT - 1)), _rate("0", "cumulative")]

    with pytest.raises(
        InvalidInvoiceDataError, match="The base of tax row 2 is too large"
    ):
        compute_taxes(Decimal(sign), rows, 2)


@pytest.mark.parametrize("sign", [1, -1])
def test_an_amount_that_rounds_up_to_the_limit_is_refused(sign: int) -> None:
    # In a currency without decimals, the full rate on half a unit below the limit
    # rounds to the limit itself.
    with pytest.raises(
        InvalidInvoiceDataError, match="The amount of tax row 1 is too large"
    ):
        compute_taxes(sign * (AMOUNT_LIMIT - Decimal("0.5")), [_rate("100")], 0)


def test_a_running_sum_no_row_is_charged_on_may_pass_the_limit() -> None:
    rows = [_by_hand(Decimal(10)), _by_hand(Decimal(-10))]

    assert len(compute_taxes(AMOUNT_LIMIT - 1, rows, 2)) == 2


# --- saving ----------------------------------------------------------------------


@pytest.mark.parametrize(
    "unit_price", [_MAX_UNIT_PRICE, f"-{_MAX_UNIT_PRICE}"], ids=["positive", "negative"]
)
async def test_lines_that_add_up_past_the_limit_are_422(
    client: AsyncClient, db_session: AsyncSession, unit_price: str
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)

    response = await client.post(
        URL, json=_body(project, lines=_lines(_MOST_MAX_LINES + 1, unit_price))
    )

    _assert_refused(response, "The subtotal is too large")
    assert await _invoice_count(db_session) == 0


async def test_the_most_lines_that_fit_are_saved(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)

    response = await client.post(
        URL, json=_body(project, lines=_lines(_MOST_MAX_LINES))
    )

    assert response.status_code == 201, response.text


async def test_taxes_that_compound_past_the_limit_are_422(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)

    response = await client.post(
        URL,
        json=_body(
            project, lines=_lines(1, unit_price="100000"), taxes=_compounding(20)
        ),
    )

    _assert_refused(response, "The total is too large")
    assert await _invoice_count(db_session) == 0


async def test_a_base_past_the_limit_is_422_even_if_the_total_comes_back(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)
    taxes = [
        {"label": "Up", "base_mode": "subtotal", "rate": "20"},
        {"label": "On top", "base_mode": "cumulative", "rate": "0"},
        {
            "label": "Back down",
            "base_mode": "subtotal",
            "amount": "-500000000000000000",
            "amount_set_by_hand": True,
        },
    ]

    response = await client.post(URL, json=_body(project, lines=_lines(9), taxes=taxes))

    _assert_refused(response, "The base of tax row 2 is too large")
    assert await _invoice_count(db_session) == 0


async def test_amounts_far_past_the_limit_are_422(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # Large enough that, left to run, the rounding would need more digits than the
    # default decimal context has.
    await login(client, db_session)
    await create_currency(
        db_session, alpha_code="KWD", numeric_code="414", name="KWD", minor_unit=3
    )
    project = await make_project(db_session, currency="KWD")

    response = await client.post(
        URL, json=_body(project, lines=_lines(200), taxes=_compounding(20))
    )

    assert response.status_code == 422, response.text
    assert await _invoice_count(db_session) == 0


# --- the other ways an invoice is calculated --------------------------------------


async def test_an_update_past_the_limit_is_422_and_changes_nothing(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)
    created = await client.post(URL, json=_body(project))
    assert created.status_code == 201, created.text
    url = f"{URL}/{created.json()['id']}"
    # Read back from the database, as the comparison below is: the values still in the
    # session have the decimals they were typed with.
    db_session.expire_all()
    before = (await client.get(url)).json()

    response = await client.patch(
        url,
        json=_body(
            project, lines=_lines(1, unit_price="100000"), taxes=_compounding(20)
        ),
    )

    _assert_refused(response, "The total is too large")
    assert (await client.get(url)).json() == before


async def test_a_preview_past_the_limit_is_422(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session)
    project = await make_project(db_session)

    response = await client.post(
        f"{URL}/preview-pdf",
        json=_body(
            project, lines=_lines(1, unit_price="100000"), taxes=_compounding(20)
        ),
    )

    _assert_refused(response, "The total is too large")


async def _draft_that_no_longer_fits(
    client: AsyncClient, db_session: AsyncSession
) -> uuid.UUID:
    """A saved draft whose lines add up past the limit. A save refuses that, so the line
    that tips it over is added directly."""
    await login(client, db_session)
    project = await make_project(db_session)
    created = await client.post(URL, json=_body(project, lines=_lines(_MOST_MAX_LINES)))
    assert created.status_code == 201, created.text
    invoice_id = uuid.UUID(created.json()["id"])
    quantity, unit_price = Decimal(_MAX_QUANTITY), Decimal(_MAX_UNIT_PRICE)
    db_session.add(
        InvoiceLine(
            invoice_id=invoice_id,
            position=_MOST_MAX_LINES,
            description="One too many",
            quantity=quantity,
            uom="hours",
            unit_price=unit_price,
            amount=(quantity * unit_price).quantize(Decimal("0.01")),
        )
    )
    await db_session.commit()
    # So that the request reads the invoice with its new line.
    db_session.expire_all()
    return invoice_id


async def test_a_duplicate_past_the_limit_is_422_and_creates_nothing(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    invoice_id = await _draft_that_no_longer_fits(client, db_session)

    response = await client.post(f"{URL}/{invoice_id}/duplicate")

    _assert_refused(response, "The subtotal is too large")
    assert await _invoice_count(db_session) == 1


async def test_an_issue_past_the_limit_is_422_and_uses_no_number(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    invoice_id = await _draft_that_no_longer_fits(client, db_session)

    response = await client.post(f"{URL}/{invoice_id}/issue")

    _assert_refused(response, "The subtotal is too large")
    refused = (await client.get(f"{URL}/{invoice_id}")).json()
    assert refused["status"] == "draft"
    assert refused["number"] is None

    # The number was taken before the amounts were worked out. The next invoice getting
    # the first one shows that the refusal gave it back.
    project = await make_project(db_session, name="Another")
    other = await client.post(URL, json=_body(project))
    assert other.status_code == 201, other.text
    issued = await client.post(f"{URL}/{other.json()['id']}/issue")
    assert issued.status_code == 200, issued.text
    assert issued.json()["number"].endswith("-0001")
