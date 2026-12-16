"""Every list a request body can send has a maximum number of items. Without one, the only
bound is the body size limit sized for file uploads: a few MiB of `[{}, {}, ...]` is millions
of items, each validated and answered with its own errors, which exhausts memory."""

from datetime import date
from typing import Any

import pytest
from httpx import AsyncClient, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import app
from app.models.project import BillingMilestone, Project, ProjectReference, ServiceLine
from app.models.time_entry import TimeEntry
from app.models.user import User
from app.schemas.invoice import MAX_INVOICE_LINES, GenerateTimeRequest
from app.schemas.project import (
    MAX_BILLING_MILESTONE_ORDER_IDS,
    MAX_PROJECT_MANAGERS,
    MAX_PROJECT_REFERENCE_ORDER_IDS,
    MAX_SERVICE_LINE_CONSULTANTS,
    BillingMilestoneOrder,
    ProjectReferenceOrder,
    ProjectWrite,
    ServiceLineWrite,
)
from app.schemas.time_entry import MAX_TIME_ENTRIES_PER_REQUEST
from app.schemas.user import MAX_ROLES, UserCreate, UserUpdate
from tests.invoice_helpers import (
    add_milestone,
    add_service_line,
    log_hours,
    login,
    make_project,
)

_ID = "00000000-0000-0000-0000-000000000000"


def _assert_too_long(response: Response) -> None:
    # The type matters: several of these requests would answer 422 for another reason
    # (unknown ids, for one), which would let a test pass with no maximum at all.
    assert response.status_code == 422, response.text[:500]
    assert [error["type"] for error in response.json()["detail"]] == ["too_long"]


@pytest.mark.parametrize(
    "size", [MAX_TIME_ENTRIES_PER_REQUEST, MAX_TIME_ENTRIES_PER_REQUEST + 1]
)
async def test_time_entries_over_the_maximum_are_refused_as_a_whole(
    client: AsyncClient, db_session: AsyncSession, size: int
) -> None:
    user = await login(client, db_session, "consultant")
    line = await add_service_line(db_session, await make_project(db_session))
    day = date(2026, 3, 2)
    await log_hours(db_session, user, line, day, 8)
    clear = {"service_line_id": str(line.id), "date": day.isoformat(), "hours": "0"}

    response = await client.put("/api/time-entries", json=[clear] * size)

    remaining = (await db_session.execute(select(TimeEntry.id))).scalars().all()
    if size <= MAX_TIME_ENTRIES_PER_REQUEST:
        assert response.status_code == 200, response.text[:500]
        assert len(response.json()) == size
        assert remaining == []
    else:
        _assert_too_long(response)
        assert len(remaining) == 1


async def test_invalid_items_over_the_maximum_are_not_validated_one_by_one(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session, "consultant")
    items: list[dict[str, Any]] = [{}] * (MAX_TIME_ENTRIES_PER_REQUEST + 1)

    response = await client.put("/api/time-entries", json=items)

    _assert_too_long(response)


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_roles_over_the_maximum_are_refused(
    client: AsyncClient, db_session: AsyncSession, method: str
) -> None:
    admin = await login(client, db_session, "administrator")
    body = {
        "full_name": "Changed",
        "name_id": "new@example.com",
        "is_sso": False,
        "roles": ["administrator"] * (MAX_ROLES + 1),
        "password": "long-enough-password",
    }
    url = "/api/users" if method == "post" else f"/api/users/{admin.id}"

    response = await client.request(method, url, json=body)

    _assert_too_long(response)
    users = (await db_session.execute(select(User.name_id, User.full_name))).all()
    assert users == [("administrator@example.com", "Jane Doe")]


@pytest.mark.parametrize("schema", [UserCreate, UserUpdate])
def test_roles_at_the_maximum_are_accepted(
    schema: type[UserCreate | UserUpdate],
) -> None:
    user = schema.model_validate(
        {
            "full_name": "a",
            "name_id": "a@b.c",
            "is_sso": False,
            "roles": ["consultant"] * MAX_ROLES,
            "password": "long-enough-password",
        }
    )

    assert len(user.roles) == MAX_ROLES


_PROJECT = {
    "name": "Changed",
    "vendor_company_id": _ID,
    "client_company_id": _ID,
    "invoicing_currency": "EUR",
    "project_type": "time_and_material",
}
_SERVICE_LINE = {"name": "Changed", "quantity": "1", "uom": "hours", "unit_price": "1"}


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_project_managers_over_the_maximum_are_refused(
    client: AsyncClient, db_session: AsyncSession, method: str
) -> None:
    await login(client, db_session, "manager")
    project = await make_project(db_session)
    url = "/api/projects" if method == "post" else f"/api/projects/{project.id}"

    response = await client.request(
        method,
        url,
        json={**_PROJECT, "project_manager_ids": [_ID] * (MAX_PROJECT_MANAGERS + 1)},
    )

    _assert_too_long(response)
    names = select(Project.name).execution_options(populate_existing=True)
    assert (await db_session.execute(names)).scalars().all() == ["Website redesign"]


@pytest.mark.parametrize("method", ["post", "patch"])
async def test_consultants_over_the_maximum_are_refused(
    client: AsyncClient, db_session: AsyncSession, method: str
) -> None:
    await login(client, db_session, "manager")
    project = await make_project(db_session)
    line = await add_service_line(db_session, project)
    url = f"/api/projects/{project.id}/service-lines"
    if method == "patch":
        url += f"/{line.id}"

    response = await client.request(
        method,
        url,
        json={**_SERVICE_LINE, "user_ids": [_ID] * (MAX_SERVICE_LINE_CONSULTANTS + 1)},
    )

    _assert_too_long(response)
    names = select(ServiceLine.name)
    assert (await db_session.execute(names)).scalars().all() == ["Senior developer"]


async def test_milestone_reorder_over_the_maximum_is_refused(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session, "manager")
    project = await make_project(db_session, project_type="fixed_price")
    first = await add_milestone(db_session, project, "First", "1", position=0)
    second = await add_milestone(db_session, project, "Second", "1", position=1)

    response = await client.patch(
        f"/api/projects/{project.id}/billing-milestones/order",
        json={
            "ids": [str(second.id), str(first.id)]
            + [_ID] * (MAX_BILLING_MILESTONE_ORDER_IDS - 1)
        },
    )

    _assert_too_long(response)
    order = select(BillingMilestone.id).order_by(BillingMilestone.position)
    assert (await db_session.execute(order)).scalars().all() == [first.id, second.id]


async def test_reference_reorder_over_the_maximum_is_refused(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session, "manager")
    project = await make_project(db_session)
    first = ProjectReference(
        project_id=project.id, kind="custom", label="First", value="1", position=0
    )
    second = ProjectReference(
        project_id=project.id, kind="custom", label="Second", value="2", position=1
    )
    db_session.add_all([first, second])
    await db_session.commit()

    response = await client.patch(
        f"/api/projects/{project.id}/project-references/order",
        json={
            "ids": [str(second.id), str(first.id)]
            + [_ID] * (MAX_PROJECT_REFERENCE_ORDER_IDS - 1)
        },
    )

    _assert_too_long(response)
    order = select(ProjectReference.id).order_by(ProjectReference.position)
    assert (await db_session.execute(order)).scalars().all() == [first.id, second.id]


async def test_generating_from_too_many_service_lines_is_refused(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await login(client, db_session, "billing")

    response = await client.post(
        "/api/invoices/generate",
        json={
            "kind": "time",
            "project_id": _ID,
            "service_line_ids": [_ID] * (MAX_INVOICE_LINES + 1),
            "period_start": "2026-03-01",
            "period_end": "2026-03-31",
        },
    )

    _assert_too_long(response)


@pytest.mark.parametrize(
    ("schema", "field", "maximum", "payload"),
    [
        (ProjectWrite, "project_manager_ids", MAX_PROJECT_MANAGERS, _PROJECT),
        (ServiceLineWrite, "user_ids", MAX_SERVICE_LINE_CONSULTANTS, _SERVICE_LINE),
        (BillingMilestoneOrder, "ids", MAX_BILLING_MILESTONE_ORDER_IDS, {}),
        (ProjectReferenceOrder, "ids", MAX_PROJECT_REFERENCE_ORDER_IDS, {}),
        (
            GenerateTimeRequest,
            "service_line_ids",
            MAX_INVOICE_LINES,
            {
                "kind": "time",
                "project_id": _ID,
                "period_start": "2026-03-01",
                "period_end": "2026-03-31",
            },
        ),
    ],
    ids=["project managers", "consultants", "milestones", "references", "generate"],
)
def test_ids_at_the_maximum_are_accepted(
    schema: type[BaseModel], field: str, maximum: int, payload: dict[str, Any]
) -> None:
    value = schema.model_validate({**payload, field: [_ID] * maximum})

    assert len(getattr(value, field)) == maximum


def _unbounded_request_lists() -> list[str]:
    """Every list without a maximum that any endpoint accepts in a JSON body, as
    `METHOD path: field`, read from the API's own description."""
    document = app.openapi()
    components = document["components"]["schemas"]
    found: list[str] = []

    def walk(
        node: dict[str, Any], endpoint: str, field: str, seen: frozenset[str]
    ) -> None:
        if "$ref" in node:
            target = node["$ref"].rsplit("/", 1)[-1]
            if target not in seen:
                walk(components[target], endpoint, field, seen | {target})
            return
        for combinator in ("anyOf", "oneOf", "allOf"):
            for alternative in node.get(combinator, []):
                walk(alternative, endpoint, field, seen)
        if node.get("type") == "array":
            if "maxItems" not in node:
                found.append(f"{endpoint}: {field or '(body)'}")
            walk(node.get("items", {}), endpoint, f"{field}[]", seen)
        for name, child in node.get("properties", {}).items():
            walk(child, endpoint, f"{field}.{name}" if field else name, seen)
        if isinstance(values := node.get("additionalProperties"), dict):
            walk(values, endpoint, f"{field}{{}}", seen)

    for path, operations in document["paths"].items():
        for method, operation in operations.items():
            body = operation.get("requestBody", {}).get("content", {})
            media = body.get("application/json")
            if media is not None:
                walk(media["schema"], f"{method.upper()} {path}", "", frozenset())
    return found


def test_every_request_list_has_a_maximum_length() -> None:
    # A new list in a request body needs `max_length` on its field or its `Body`.
    assert _unbounded_request_lists() == []
