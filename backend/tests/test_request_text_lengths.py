"""Every text a request can send is limited to what the column storing it holds. Without that,
a longer value reaches the database, which refuses it with an error the client sees as a 500."""

from collections.abc import Callable
from typing import Any

import pytest
from httpx import AsyncClient
from pydantic import BaseModel, ValidationError
from sqlalchemy import String, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.core.db import Base
from app.main import app
from app.models.company import Address, Company, PartyIdentifier, PayeeAccount
from app.models.invoice import Invoice, InvoiceLine, InvoiceTax
from app.models.project import (
    BillingMilestone,
    Project,
    ProjectReference,
    ServiceLine,
)
from app.models.user import User
from app.schemas.company import (
    AddressWrite,
    BankAddress,
    CompanyWrite,
    PartyIdentifierWrite,
    PayeeAccountWrite,
)
from app.schemas.invoice import (
    InvoiceLineWrite,
    InvoicePayeeWrite,
    InvoiceTaxWrite,
    PartyWrite,
    VoidWrite,
)
from app.schemas.project import (
    BillingMilestoneWrite,
    ProjectReferenceWrite,
    ProjectWrite,
    ServiceLineWrite,
)
from app.schemas.user import UserCreate, UserUpdate
from tests.invoice_helpers import login, make_project

_ID = "00000000-0000-0000-0000-000000000000"
_ADDRESS = {"line1": "a", "city": "b", "country_code": "FR"}
_PAYEE = {
    "payment_means_code": "30",
    "account_scheme": "other",
    "account_identifier": "1",
    "currency_code": "EUR",
}

# A payload each schema accepts, into which one field at a time is put.
_VALID: dict[type[BaseModel], dict[str, Any]] = {
    CompanyWrite: {"legal_name": "a", "country_of_registration": "FR"},
    PartyIdentifierWrite: {
        "id_type": "legal_registration",
        "scheme_id": "1",
        "id_value": "1",
    },
    AddressWrite: {"address_type": "postal", **_ADDRESS},
    BankAddress: _ADDRESS,
    PayeeAccountWrite: _PAYEE,
    InvoicePayeeWrite: _PAYEE,
    PartyWrite: {"name": "a"},
    InvoiceLineWrite: {
        "description": "a",
        "quantity": "1",
        "uom": "hours",
        "unit_price": "1",
    },
    InvoiceTaxWrite: {"label": "a", "base_mode": "subtotal", "rate": "1"},
    VoidWrite: {},
    ProjectWrite: {
        "name": "a",
        "vendor_company_id": _ID,
        "client_company_id": _ID,
        "invoicing_currency": "EUR",
        "project_type": "time_and_material",
    },
    ProjectReferenceWrite: {"kind": "custom", "label": "a", "value": "a"},
    ServiceLineWrite: {"quantity": "1", "uom": "hours", "unit_price": "1"},
    BillingMilestoneWrite: {"description": "a", "value": "1"},
    UserCreate: {
        "full_name": "a",
        "name_id": "a@b.c",
        "roles": ["consultant"],
        "password": "long-enough-password",
    },
    UserUpdate: {
        "full_name": "a",
        "name_id": "a@b.c",
        "is_sso": False,
        "roles": ["consultant"],
    },
}


def _letters(length: int) -> str:
    # Capitals only, so the same value also satisfies the fields that hold codes.
    return "X" * length


def _email(length: int) -> str:
    return "X" * (length - 4) + "@b.c"


_ADDRESS_FIELDS = (
    "line1",
    "line2",
    "line3",
    "city",
    "postal_zone",
    "country_subdivision",
    "country_code",
)

_LIMITED: list[tuple[type[BaseModel], str, InstrumentedAttribute[Any]]] = [
    (CompanyWrite, "legal_name", Company.legal_name),
    (CompanyWrite, "trading_name", Company.trading_name),
    (CompanyWrite, "legal_form", Company.legal_form),
    (CompanyWrite, "country_of_registration", Company.country_of_registration),
    (PartyIdentifierWrite, "scheme_id", PartyIdentifier.scheme_id),
    (PartyIdentifierWrite, "id_value", PartyIdentifier.id_value),
    *((AddressWrite, name, getattr(Address, name)) for name in _ADDRESS_FIELDS),
    # Stored on payee accounts and, with the same sizes, on invoices.
    *(
        (BankAddress, name, getattr(PayeeAccount, f"bank_{name}"))
        for name in _ADDRESS_FIELDS
    ),
    (PayeeAccountWrite, "account_identifier", PayeeAccount.account_identifier),
    (PayeeAccountWrite, "account_name", PayeeAccount.account_name),
    (PayeeAccountWrite, "bank_name", PayeeAccount.bank_name),
    (PayeeAccountWrite, "bic", PayeeAccount.bic),
    (InvoicePayeeWrite, "account_identifier", Invoice.payee_account_identifier),
    (InvoicePayeeWrite, "account_name", Invoice.payee_account_name),
    (InvoicePayeeWrite, "bank_name", Invoice.payee_bank_name),
    (InvoicePayeeWrite, "bic", Invoice.payee_bic),
    (InvoicePayeeWrite, "currency_code", Invoice.payee_currency_code),
    (PartyWrite, "name", Invoice.bill_to_name),
    (InvoiceLineWrite, "description", InvoiceLine.description),
    (InvoiceTaxWrite, "label", InvoiceTax.label),
    (VoidWrite, "reason", Invoice.void_reason),
    (ProjectWrite, "name", Project.name),
    (ProjectReferenceWrite, "label", ProjectReference.label),
    (ProjectReferenceWrite, "value", ProjectReference.value),
    (ServiceLineWrite, "name", ServiceLine.name),
    (BillingMilestoneWrite, "description", BillingMilestone.description),
    (UserCreate, "full_name", User.full_name),
    (UserCreate, "name_id", User.name_id),
    (UserUpdate, "full_name", User.full_name),
    (UserUpdate, "name_id", User.name_id),
]

# Request text that needs no column limit, with the reason.
_EXEMPT = {
    "LoginRequest.email": "only compared with stored identities, with its own limit",
    "LoginRequest.password": "only checked against a hash, with its own limit",
    "PasswordResetRequest.new_password": "stored as a hash, with its own limit",
    "UserCreate.password": "stored as a hash, with its own limit",
    "UserUpdate.password": "stored as a hash, with its own limit",
    "UserCreate.roles": "must be one of the role names",
    "UserUpdate.roles": "must be one of the role names",
    "PayeeAccountWrite.currency_code": "must be an existing currency",
    "ProjectWrite.invoicing_currency": "must be an existing currency",
    "TextToken.value": "limited by the length of the number the whole format produces",
}


@pytest.mark.parametrize(
    ("schema", "field", "column"),
    _LIMITED,
    ids=[f"{schema.__name__}.{field}" for schema, field, _ in _LIMITED],
)
def test_text_is_limited_to_its_column(
    schema: type[BaseModel], field: str, column: InstrumentedAttribute[Any]
) -> None:
    assert isinstance(column.type, String) and column.type.length
    length = column.type.length
    value: Callable[[int], str] = _email if field == "name_id" else _letters

    schema.model_validate({**_VALID[schema], field: value(length)})

    with pytest.raises(ValidationError):
        schema.model_validate({**_VALID[schema], field: value(length + 1)})


def _request_text_fields() -> set[str]:
    """`Schema.field` for every free text any endpoint accepts, read from the API's own
    description. Choices, ids, dates, numbers and files are not free text."""
    document = app.openapi()
    components = document["components"]["schemas"]
    seen: set[str] = set()
    found: set[str] = set()

    def walk(node: dict[str, Any], owner: str, name: str) -> None:
        if "$ref" in node:
            target = node["$ref"].rsplit("/", 1)[-1]
            if target not in seen:
                seen.add(target)
                walk(components[target], target, "")
            return
        alternatives = node.get("anyOf") or node.get("oneOf") or node.get("allOf")
        if alternatives:
            # A decimal is accepted as a number or as text.
            if not any(a.get("type") in ("number", "integer") for a in alternatives):
                for alternative in alternatives:
                    walk(alternative, owner, name)
        elif "properties" in node:
            for child, schema in node["properties"].items():
                walk(schema, owner, child)
        elif node.get("type") == "array":
            walk(node.get("items", {}), owner, name)
        elif node.get("type") == "string" and not node.keys() & {
            "enum",
            "const",
            "format",
            "contentMediaType",
        }:
            found.add(f"{owner}.{name}")

    for path, operations in document["paths"].items():
        for method, operation in operations.items():
            content = operation.get("requestBody", {}).get("content", {})
            for body in content.values():
                walk(body["schema"], f"{method} {path}", "")
    return found


def test_every_request_text_is_covered() -> None:
    covered = {f"{schema.__name__}.{field}" for schema, field, _ in _LIMITED}

    # A new text field must be added to the limited list above, or exempted with a reason.
    assert _request_text_fields() == covered | _EXEMPT.keys()


async def _count(db_session: AsyncSession, model: type[Base]) -> int:
    return (
        await db_session.execute(select(func.count()).select_from(model))
    ).scalar_one()


@pytest.mark.parametrize(
    "form",
    [
        "company",
        "identifier",
        "address",
        "payee account",
        "project",
        "service line",
        "user",
        "invoice",
    ],
)
async def test_an_over_long_value_is_invalid_input_and_saves_nothing(
    client: AsyncClient, db_session: AsyncSession, form: str
) -> None:
    project = await make_project(db_session)
    company = f"/api/companies/{project.vendor_company_id}"
    role, url, model, body = {
        "company": (
            "administrator",
            "/api/companies",
            Company,
            {**_VALID[CompanyWrite], "legal_name": _letters(256)},
        ),
        "identifier": (
            "administrator",
            f"{company}/identifiers",
            PartyIdentifier,
            {**_VALID[PartyIdentifierWrite], "scheme_id": _letters(11)},
        ),
        "address": (
            "administrator",
            f"{company}/addresses",
            Address,
            {**_VALID[AddressWrite], "postal_zone": _letters(21)},
        ),
        "payee account": (
            "administrator",
            f"{company}/payee-accounts",
            PayeeAccount,
            {**_PAYEE, "bank_address": {**_ADDRESS, "city": _letters(256)}},
        ),
        "project": (
            "manager",
            "/api/projects",
            Project,
            {
                **_VALID[ProjectWrite],
                "vendor_company_id": str(project.vendor_company_id),
                "client_company_id": str(project.client_company_id),
                "name": _letters(256),
            },
        ),
        "service line": (
            "manager",
            f"/api/projects/{project.id}/service-lines",
            ServiceLine,
            {**_VALID[ServiceLineWrite], "name": _letters(256)},
        ),
        "user": (
            "administrator",
            "/api/users",
            User,
            {**_VALID[UserCreate], "full_name": _letters(256)},
        ),
        "invoice": (
            "billing",
            "/api/invoices",
            Invoice,
            {
                "project_id": str(project.id),
                "bill_from": {"name": "a"},
                "bill_to": {"name": "b"},
                "payee": {**_PAYEE, "account_name": _letters(256)},
            },
        ),
    }[form]
    await login(client, db_session, role)
    before = await _count(db_session, model)

    response = await client.post(url, json=body)

    assert response.status_code == 422, response.text
    assert await _count(db_session, model) == before


async def test_spaces_around_a_trimmed_value_at_the_limit_are_accepted(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    project = await make_project(db_session)
    await login(client, db_session, "administrator")

    response = await client.post(
        f"/api/companies/{project.vendor_company_id}/payee-accounts",
        json={**_PAYEE, "account_name": f"  {_letters(255)}  "},
    )

    assert response.status_code == 201, response.text
    assert response.json()["account_name"] == _letters(255)
