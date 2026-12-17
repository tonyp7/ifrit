"""A search box matches what was typed. `%` and `_` are wildcards in a LIKE pattern, and `\\`
is PostgreSQL's default escape character, so text put into a pattern unescaped finds rows it
should not and misses rows it should."""

import ast
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories import create_company, create_user
from tests.invoice_helpers import login, make_issued_invoice, make_project

# The text searched for, a value that contains it, and a value that would also match if the
# text were read as a pattern. Every case asserts that the first value is found: a search
# that finds nothing at all would pass a test that only looked for extra rows.
_CASES = [
    pytest.param("100%", "Migration 100%", "Migration 1000", id="percent"),
    pytest.param("data_", "data_platform", "database", id="underscore"),
    pytest.param(r"R\D", r"R\D tooling", "RD tooling", id="backslash"),
]


@pytest.mark.parametrize(("search", "match", "other"), _CASES)
async def test_projects_search(
    client: AsyncClient, db_session: AsyncSession, search: str, match: str, other: str
) -> None:
    await login(client, db_session, "manager")
    await make_project(db_session, name=match)
    await make_project(db_session, name=other)

    response = await client.get("/api/projects", params={"search": search})

    assert response.status_code == 200
    assert [item["name"] for item in response.json()["items"]] == [match]
    assert response.json()["total"] == 1


@pytest.mark.parametrize(("search", "match", "other"), _CASES)
async def test_invoiceable_projects_search(
    client: AsyncClient, db_session: AsyncSession, search: str, match: str, other: str
) -> None:
    await login(client, db_session)
    await make_project(db_session, name=match)
    await make_project(db_session, name=other)

    response = await client.get("/api/invoices/projects", params={"search": search})

    assert response.status_code == 200
    assert [project["name"] for project in response.json()] == [match]


@pytest.mark.parametrize(("search", "match", "other"), _CASES)
async def test_invoiced_projects_search(
    client: AsyncClient, db_session: AsyncSession, search: str, match: str, other: str
) -> None:
    await login(client, db_session)
    for number, name in enumerate([match, other]):
        project = await make_project(db_session, name=name)
        await make_issued_invoice(db_session, f"INV-{number}", project=project)

    response = await client.get(
        "/api/invoices/projects", params={"search": search, "invoiced": "true"}
    )

    assert response.status_code == 200
    assert [project["name"] for project in response.json()] == [match]


@pytest.mark.parametrize("field", ["full_name", "name_id"])
@pytest.mark.parametrize(("search", "match", "other"), _CASES)
async def test_users_search(
    client: AsyncClient,
    db_session: AsyncSession,
    field: str,
    search: str,
    match: str,
    other: str,
) -> None:
    await login(client, db_session, "administrator")
    users = []
    for number, value in enumerate([match, other]):
        values = {"full_name": f"Person {number}", "name_id": f"person{number}"}
        values[field] = value
        users.append(
            await create_user(
                db_session, password="pw", role_name="consultant", **values
            )
        )

    response = await client.get("/api/users", params={"search": search})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [str(users[0].id)]
    assert response.json()["total"] == 1


@pytest.mark.parametrize("field", ["legal_name", "trading_name"])
@pytest.mark.parametrize(("search", "match", "other"), _CASES)
async def test_companies_search(
    client: AsyncClient,
    db_session: AsyncSession,
    field: str,
    search: str,
    match: str,
    other: str,
) -> None:
    await login(client, db_session, "administrator")
    companies = []
    for number, value in enumerate([match, other]):
        company = await create_company(db_session, legal_name=f"Company {number}")
        setattr(company, field, value)
        companies.append(company)
    await db_session.commit()

    response = await client.get("/api/companies", params={"search": search})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [str(companies[0].id)]
    assert response.json()["total"] == 1


_APP = Path(__file__).resolve().parents[1] / "app"


def _unescaped_matches() -> list[str]:
    found = []
    for path in sorted(_APP.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(), filename=str(path))):
            if not isinstance(node, ast.Call) or not isinstance(
                node.func, ast.Attribute
            ):
                continue
            escaped = any(
                keyword.arg == "autoescape"
                and isinstance(keyword.value, ast.Constant)
                and keyword.value.value is True
                for keyword in node.keywords
            )
            method = node.func.attr
            if method in {"like", "ilike"} or (method == "icontains" and not escaped):
                where = f"{path.relative_to(_APP.parent)}:{node.lineno}"
                found.append(f"{where}: .{method}()")
    return found


def test_every_substring_search_escapes_its_text() -> None:
    # Search with `column.icontains(text, autoescape=True)`. Without `autoescape`,
    # `icontains` reads the text as a pattern, exactly as `like` and `ilike` do.
    assert _unescaped_matches() == []
