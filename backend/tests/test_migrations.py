"""The Alembic migration, run for real.

Every other test builds its schema from the models (`Base.metadata.create_all`), so the
migration that actually creates production databases is never exercised by them. This one
runs it on an empty scratch database and requires that it agrees with the models.

It is a plain (synchronous) test on purpose: Alembic's env.py drives the migration with
`asyncio.run`, which cannot be called from inside the event loop of an async test.
"""

import asyncio
import importlib.util
import logging
from collections.abc import Iterator
from pathlib import Path

import asyncpg
import pytest
from alembic.config import Config
from sqlalchemy import CheckConstraint, Table
from sqlalchemy.engine import URL, make_url

from alembic import command
from app.core.config import settings
from app.models.company import Company
from app.models.invoice import Invoice, InvoiceLine, InvoiceReference, InvoiceTax
from app.models.invoice_numbering import InvoiceNumberCounter, InvoiceNumberingFormat
from tests.conftest import _test_database_url

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _make_scratch_url() -> URL:
    """A database next to the test database, used only by this module and always dropped."""
    test_url = make_url(_test_database_url())
    return test_url.set(database=f"{test_url.database}_migrations")


# Worked out once, at import: the test database URL is derived from settings.database_url,
# which the fixture below points at this very database.
SCRATCH_URL = _make_scratch_url()


async def _admin(sql: str) -> None:
    """Runs one statement on the server's maintenance database (CREATE/DROP DATABASE)."""
    url = SCRATCH_URL
    conn = await asyncpg.connect(
        host=url.host,
        port=url.port,
        user=url.username,
        password=url.password,
        database="postgres",
    )
    try:
        await conn.execute(sql)
    finally:
        await conn.close()


async def _fetch(query: str) -> list[asyncpg.Record]:
    url = SCRATCH_URL
    conn = await asyncpg.connect(
        host=url.host,
        port=url.port,
        user=url.username,
        password=url.password,
        database=url.database,
    )
    try:
        return list(await conn.fetch(query))
    finally:
        await conn.close()


@pytest.fixture
def scratch_database(monkeypatch: pytest.MonkeyPatch) -> Iterator[Config]:
    """An empty database that Alembic is pointed at, and the Alembic config to drive it."""
    name = SCRATCH_URL.database
    try:
        asyncio.run(_admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        asyncio.run(_admin(f'CREATE DATABASE "{name}"'))
    except (
        asyncpg.PostgresError,
        OSError,
    ) as exc:  # pragma: no cover - environment-dependent
        pytest.skip(f"Postgres not reachable for the migration test: {exc}")

    # env.py takes its URL from the settings object, whatever the config says.
    monkeypatch.setattr(
        settings, "database_url", SCRATCH_URL.render_as_string(hide_password=False)
    )
    # No ini file: env.py would otherwise reconfigure logging for the rest of the session.
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    try:
        yield config
    finally:
        asyncio.run(_admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))


def _tables() -> set[str]:
    rows = asyncio.run(
        _fetch(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = 'public'"
        )
    )
    return {row["table_name"] for row in rows}


def test_the_migration_builds_a_schema_that_matches_the_models(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")

    # Raises CommandError, listing every difference, if the models and the migration drift.
    command.check(scratch_database)


def test_the_migration_seeds_its_reference_data(scratch_database) -> None:
    command.upgrade(scratch_database, "head")

    roles = asyncio.run(_fetch("SELECT name FROM roles"))
    assert {row["name"] for row in roles} == {
        "administrator",
        "manager",
        "consultant",
        "billing",
    }
    (currencies,) = asyncio.run(
        _fetch(
            "SELECT count(*) AS total, count(*) FILTER (WHERE is_enabled) AS enabled "
            "FROM currencies"
        )
    )
    assert currencies["total"] > 0
    assert currencies["enabled"] > 0
    (tags,) = asyncio.run(_fetch("SELECT count(*) AS total FROM file_tags"))
    assert tags["total"] > 0
    settings_rows = asyncio.run(
        _fetch(
            "SELECT key, value::text AS value FROM app_settings "
            "WHERE group_name = 'pdf-export'"
        )
    )
    assert {row["key"]: row["value"] for row in settings_rows} == {
        "export_logo": "true",
        "logo_height_mm": "20",
    }


def test_the_migration_can_be_undone_and_applied_again(scratch_database) -> None:
    command.upgrade(scratch_database, "head")
    assert {"app_settings", "billing_milestones", "project_references"} <= _tables()

    invoicing = {
        "invoices",
        "invoice_lines",
        "invoice_references",
        "invoice_taxes",
        "invoice_numbering_formats",
        "invoice_number_counters",
    }
    assert invoicing <= _tables()

    command.downgrade(scratch_database, "0002")
    assert not invoicing & _tables()
    roles = asyncio.run(_fetch("SELECT name FROM roles"))
    assert "billing" not in {row["name"] for row in roles}

    command.downgrade(scratch_database, "0001")
    assert not {"billing_milestones", "project_references"} & _tables()
    assert "app_settings" in _tables()

    command.downgrade(scratch_database, "base")
    assert _tables() == {"alembic_version"}

    command.upgrade(scratch_database, "head")
    assert {"app_settings", "billing_milestones", "project_references"} <= _tables()


# Users seeded on 0001 to check how 0002 folds the two project roles into `manager`.
_PA_ONLY = "10000000-0000-0000-0000-000000000001"
_PM_ONLY = "10000000-0000-0000-0000-000000000002"
_BOTH = "10000000-0000-0000-0000-000000000003"
_PROJECT = "20000000-0000-0000-0000-000000000001"
_ADMIN_ROLE = "00000000-0000-0000-0000-000000000001"
_PROJECT_ADMIN_ROLE = "00000000-0000-0000-0000-000000000002"
_CONSULTANT_ROLE = "00000000-0000-0000-0000-000000000003"
_PROJECT_MANAGER_ROLE = "00000000-0000-0000-0000-000000000004"


async def _execute(*statements: str) -> None:
    url = SCRATCH_URL
    conn = await asyncpg.connect(
        host=url.host,
        port=url.port,
        user=url.username,
        password=url.password,
        database=url.database,
    )
    try:
        for statement in statements:
            await conn.execute(statement)
    finally:
        await conn.close()


def _roles_by_user() -> dict[str, set[str]]:
    rows = asyncio.run(
        _fetch(
            "SELECT ur.user_id::text AS user_id, r.name FROM user_roles ur "
            "JOIN roles r ON r.id = ur.role_id"
        )
    )
    out: dict[str, set[str]] = {}
    for row in rows:
        out.setdefault(row["user_id"], set()).add(row["name"])
    return out


def test_the_role_merge_folds_both_project_roles_into_manager(scratch_database) -> None:
    command.upgrade(scratch_database, "0001")
    asyncio.run(
        _execute(
            f"""INSERT INTO users (id, name_id, full_name) VALUES
                ('{_PA_ONLY}', 'pa@example.com', 'PA'),
                ('{_PM_ONLY}', 'pm@example.com', 'PM'),
                ('{_BOTH}', 'both@example.com', 'Both')""",
            f"""INSERT INTO user_roles (user_id, role_id) VALUES
                ('{_PA_ONLY}', '{_PROJECT_ADMIN_ROLE}'),
                ('{_PA_ONLY}', '{_CONSULTANT_ROLE}'),
                ('{_PM_ONLY}', '{_PROJECT_MANAGER_ROLE}'),
                ('{_BOTH}', '{_PROJECT_ADMIN_ROLE}'),
                ('{_BOTH}', '{_PROJECT_MANAGER_ROLE}'),
                ('{_BOTH}', '{_ADMIN_ROLE}')""",
            f"""INSERT INTO projects (id, name, invoicing_currency, project_type)
                VALUES ('{_PROJECT}', 'P', 'EUR', 'time_and_material')""",
            f"""INSERT INTO project_managers (project_id, user_id) VALUES
                ('{_PROJECT}', '{_PM_ONLY}'), ('{_PROJECT}', '{_BOTH}')""",
        )
    )

    command.upgrade(scratch_database, "0002")

    assert _roles_by_user() == {
        _PA_ONLY: {"manager", "consultant"},
        _PM_ONLY: {"manager"},
        _BOTH: {"manager", "administrator"},
    }
    (count,) = asyncio.run(_fetch("SELECT count(*) AS n FROM user_roles"))
    assert count["n"] == 5  # one manager row each, nothing duplicated
    managers = asyncio.run(
        _fetch("SELECT user_id::text AS user_id FROM project_managers")
    )
    assert {row["user_id"] for row in managers} == {_PM_ONLY, _BOTH}

    # The downgrade can't tell who held which role, so every manager gets both back.
    command.downgrade(scratch_database, "0001")

    assert _roles_by_user() == {
        _PA_ONLY: {"project_admin", "project_manager", "consultant"},
        _PM_ONLY: {"project_admin", "project_manager"},
        _BOTH: {"project_admin", "project_manager", "administrator"},
    }


def _model_checks(model: type) -> dict[str, str]:
    table = model.__table__
    assert isinstance(table, Table)
    return {
        c.name: str(c.sqltext)
        for c in table.constraints
        if isinstance(c, CheckConstraint) and isinstance(c.name, str)
    }


def test_the_invoice_checks_match_the_models() -> None:
    # `alembic check` compares columns, indexes and foreign keys but not CHECK constraints,
    # so the invoicing tables' vocabularies and all-or-nothing rules are compared here.
    path = BACKEND_DIR / "alembic" / "versions" / "0003_invoices.py"
    spec = importlib.util.spec_from_file_location("migration_0003", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    # `0003` is released history, so it keeps the payment terms check it was written with;
    # `0005` widened that one check, and now owns it.
    path_0005 = (
        BACKEND_DIR / "alembic" / "versions" / "0005_add_net_45_payment_terms.py"
    )
    spec_0005 = importlib.util.spec_from_file_location("migration_0005", path_0005)
    assert spec_0005 is not None and spec_0005.loader is not None
    module_0005 = importlib.util.module_from_spec(spec_0005)
    spec_0005.loader.exec_module(module_0005)

    # `0007` added the two checks on the issued PDF, and owns them.
    path_0007 = BACKEND_DIR / "alembic" / "versions" / "0007_invoice_issued_pdf.py"
    spec_0007 = importlib.util.spec_from_file_location("migration_0007", path_0007)
    assert spec_0007 is not None and spec_0007.loader is not None
    module_0007 = importlib.util.module_from_spec(spec_0007)
    spec_0007.loader.exec_module(module_0007)

    model_invoice_checks = _model_checks(Invoice)
    for name, condition in module_0007._CHECKS.items():
        assert model_invoice_checks.pop(name) == condition
    assert (
        model_invoice_checks.pop("ck_invoices_payment_terms")
        == module_0005._PAYMENT_TERMS_CHECK
    )
    migrated_invoice_checks = dict(module._INVOICE_CHECKS)
    migrated_invoice_checks.pop("ck_invoices_payment_terms")
    assert migrated_invoice_checks == model_invoice_checks
    assert module._LINE_CHECKS == _model_checks(InvoiceLine)
    assert module._REFERENCE_CHECKS == _model_checks(InvoiceReference)
    assert module._TAX_CHECKS == _model_checks(InvoiceTax)
    assert module._FORMAT_CHECKS == _model_checks(InvoiceNumberingFormat)
    assert module._COUNTER_CHECKS == _model_checks(InvoiceNumberCounter)


def test_an_invoice_does_not_depend_on_payee_accounts(scratch_database) -> None:
    command.upgrade(scratch_database, "head")

    rows = asyncio.run(
        _fetch(
            "SELECT confrelid::regclass::text AS target FROM pg_constraint "
            "WHERE conrelid = 'invoices'::regclass AND contype = 'f'"
        )
    )
    assert {row["target"] for row in rows} == {
        "projects",
        "currencies",
        "users",
        "files",
    }


def _columns(table: str) -> set[str]:
    rows = asyncio.run(
        _fetch(
            "SELECT column_name FROM information_schema.columns "
            f"WHERE table_schema = 'public' AND table_name = '{table}'"
        )
    )
    return {row["column_name"] for row in rows}


def test_downgrading_below_invoicing_is_refused_once_an_invoice_is_issued(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")
    asyncio.run(
        _fetch(
            """
            WITH c AS (
                INSERT INTO companies (id, legal_name, country_of_registration, is_vendor)
                VALUES (gen_random_uuid(), 'C', 'BE', true) RETURNING id
            ), p AS (
                INSERT INTO projects (id, name, vendor_company_id, client_company_id,
                    invoicing_currency, project_type, status)
                SELECT gen_random_uuid(), 'P', c.id, c.id, 'EUR', 'time_and_material', 'active'
                FROM c RETURNING id
            )
            INSERT INTO invoices (id, status, number, project_id, currency_code,
                bill_from_name, bill_to_name, subtotal, total, invoice_date, issued_at,
                currency_minor_unit)
            SELECT gen_random_uuid(), 'issued', 'INV-1', p.id, 'EUR', 'F', 'T', 0, 0,
                current_date, now(), 2
            FROM p RETURNING id
            """
        )
    )

    with pytest.raises(RuntimeError, match="issued or void"):
        command.downgrade(scratch_database, "0002")
    assert "issued_at" in _columns("invoices")
    assert "invoice_taxes" in _tables()


_ISSUED_INVOICE = """
    WITH c AS (
        INSERT INTO companies (id, legal_name, country_of_registration, is_vendor)
        VALUES (gen_random_uuid(), 'C', 'BE', true) RETURNING id
    ), p AS (
        INSERT INTO projects (id, name, vendor_company_id, client_company_id,
            invoicing_currency, project_type, status)
        SELECT gen_random_uuid(), 'P', c.id, c.id, 'EUR', 'time_and_material', 'active'
        FROM c RETURNING id
    )
    INSERT INTO invoices (id, status, number, project_id, currency_code,
        bill_from_name, bill_to_name, subtotal, total, invoice_date, issued_at,
        currency_minor_unit)
    SELECT gen_random_uuid(), 'issued', 'INV-1', p.id, 'EUR', 'F', 'T', 0, 0,
        current_date, now(), 2
    FROM p RETURNING id
"""


def test_a_draft_cannot_have_a_pdf_and_an_issued_invoice_may_lack_one(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")
    invoice_id = asyncio.run(_fetch(_ISSUED_INVOICE))[0]["id"]
    file_id = asyncio.run(
        _fetch(
            """
            WITH s AS (
                INSERT INTO stored_files (id, checksum_sha256, size_bytes,
                    detected_content_type, bucket_key, status)
                VALUES (gen_random_uuid(), 'abc', 1, 'application/pdf', 'ab/cd/x.pdf', 'ready')
                RETURNING id
            )
            INSERT INTO files (id, stored_file_id, kind, original_filename)
            SELECT gen_random_uuid(), s.id, 'invoice', 'INV-1.pdf' FROM s RETURNING id
            """
        )
    )[0]["id"]

    # On an issued invoice the two references move together.
    for column in ("pdf_file_id", "issued_pdf_file_id"):
        with pytest.raises(
            asyncpg.CheckViolationError, match="ck_invoices_issued_pdf_current"
        ):
            asyncio.run(
                _fetch(
                    f"UPDATE invoices SET {column} = '{file_id}' "
                    f"WHERE id = '{invoice_id}'"
                )
            )
    asyncio.run(
        _fetch(
            f"UPDATE invoices SET pdf_file_id = '{file_id}', "
            f"issued_pdf_file_id = '{file_id}' WHERE id = '{invoice_id}'"
        )
    )
    with pytest.raises(
        asyncpg.CheckViolationError, match="ck_invoices_issued_pdf_draft"
    ):
        asyncio.run(
            _fetch(
                "UPDATE invoices SET status = 'draft', number = NULL, invoice_date = NULL,"
                " issued_at = NULL, currency_minor_unit = NULL, pdf_file_id = NULL "
                f"WHERE id = '{invoice_id}'"
            )
        )
    with pytest.raises(asyncpg.CheckViolationError):
        asyncio.run(
            _fetch(
                "UPDATE invoices SET status = 'draft', number = NULL, invoice_date = NULL,"
                " issued_at = NULL, currency_minor_unit = NULL "
                f"WHERE id = '{invoice_id}'"
            )
        )
    with pytest.raises(asyncpg.RestrictViolationError):
        asyncio.run(_fetch(f"DELETE FROM files WHERE id = '{file_id}'"))


def test_downgrading_invoicing_discards_an_uploaded_template_and_restores_the_older_checks(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")
    asyncio.run(
        _fetch(
            """
            WITH s AS (
                INSERT INTO stored_files (id, checksum_sha256, size_bytes,
                    detected_content_type, bucket_key, status)
                VALUES (gen_random_uuid(), 'tpl', 1,
                    'application/vnd.oasis.opendocument.text', 'ab/cd/t.odt', 'ready')
                RETURNING id
            ), f AS (
                INSERT INTO files (id, stored_file_id, kind, original_filename)
                SELECT gen_random_uuid(), s.id, 'setting', 'acme.odt' FROM s RETURNING id
            )
            INSERT INTO setting_files (file_id, kind, setting_key)
            SELECT f.id, 'setting', 'invoice_template' FROM f RETURNING file_id
            """
        )
    )

    command.downgrade(scratch_database, "0002")

    assert asyncio.run(_fetch("SELECT * FROM setting_files")) == []
    leftover = asyncio.run(
        _fetch(
            "INSERT INTO files (id, stored_file_id, kind, original_filename) "
            "SELECT gen_random_uuid(), id, 'setting', 'x.odt' FROM stored_files "
            "RETURNING id"
        )
    )[0]["id"]
    with pytest.raises(asyncpg.CheckViolationError):
        asyncio.run(
            _fetch(
                "INSERT INTO setting_files (file_id, kind, setting_key) "
                f"VALUES ('{leftover}', 'setting', 'invoice_template')"
            )
        )
    with pytest.raises(asyncpg.CheckViolationError):
        asyncio.run(
            _fetch(
                "INSERT INTO files (id, stored_file_id, kind, original_filename) "
                "SELECT gen_random_uuid(), id, 'invoice', 'x.pdf' FROM stored_files"
            )
        )
    command.upgrade(scratch_database, "head")


def test_the_template_slot_holds_one_file(scratch_database) -> None:
    command.upgrade(scratch_database, "head")
    stored = """
        INSERT INTO stored_files (id, checksum_sha256, size_bytes, detected_content_type,
            bucket_key, status)
        VALUES (gen_random_uuid(), '{n}', 1, 'x', 'k/{n}', 'ready') RETURNING id
    """
    ids = []
    for n in ("one", "two"):
        stored_id = asyncio.run(_fetch(stored.format(n=n)))[0]["id"]
        ids.append(
            asyncio.run(
                _fetch(
                    "INSERT INTO files (id, stored_file_id, kind, original_filename) "
                    f"VALUES (gen_random_uuid(), '{stored_id}', 'setting', '{n}.odt') RETURNING id"
                )
            )[0]["id"]
        )
    attach = (
        "INSERT INTO setting_files (file_id, kind, setting_key) "
        "VALUES ('{id}', 'setting', 'invoice_template')"
    )
    asyncio.run(_fetch(attach.format(id=ids[0])))
    with pytest.raises(asyncpg.UniqueViolationError):
        asyncio.run(_fetch(attach.format(id=ids[1])))


# One company with three accounts that share an identifier: the same number in two payment
# means in EUR, and in a second currency.
_SHARED_IDENTIFIER_ACCOUNTS = """
    WITH c AS (
        INSERT INTO companies (id, legal_name, country_of_registration, is_vendor)
        VALUES (gen_random_uuid(), 'C', 'BE', true) RETURNING id
    )
    INSERT INTO payee_accounts (id, company_id, payment_means_code, account_scheme,
        account_identifier, currency_code, is_primary)
    SELECT gen_random_uuid(), c.id, v.code, 'iban', 'BE71096123456769', v.currency, false
    FROM c, (VALUES ('30', 'EUR'), ('58', 'EUR'), ('58', 'USD')) AS v(code, currency)
    RETURNING id
"""


def _payee_account_indexes() -> set[str]:
    rows = asyncio.run(
        _fetch("SELECT indexname FROM pg_indexes WHERE tablename = 'payee_accounts'")
    )
    return {row["indexname"] for row in rows}


def test_payee_accounts_may_share_an_identifier_after_the_upgrade(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")

    inserted = asyncio.run(_fetch(_SHARED_IDENTIFIER_ACCOUNTS))

    assert len(inserted) == 3
    indexes = _payee_account_indexes()
    assert "uq_payee_accounts_identifier" not in indexes
    # What picks an invoice's default account stays: one primary per currency.
    assert "uq_payee_accounts_primary_per_currency" in indexes


def test_downgrading_is_refused_while_accounts_share_an_identifier(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")
    asyncio.run(_fetch(_SHARED_IDENTIFIER_ACCOUNTS))

    with pytest.raises(RuntimeError, match="more than one payee account"):
        command.downgrade(scratch_database, "0003")

    # Nothing was deleted or merged to make the old index fit.
    remaining = asyncio.run(_fetch("SELECT id FROM payee_accounts"))
    assert len(remaining) == 3
    assert "uq_payee_accounts_identifier" not in _payee_account_indexes()


def test_downgrading_restores_the_unique_identifier_index(scratch_database) -> None:
    command.upgrade(scratch_database, "head")

    command.downgrade(scratch_database, "0003")

    assert "uq_payee_accounts_identifier" in _payee_account_indexes()


# A draft that asks for one payment terms preset, on a project of its own.
_DRAFT_WITH_TERMS = """
    WITH c AS (
        INSERT INTO companies (id, legal_name, country_of_registration, is_vendor)
        VALUES (gen_random_uuid(), 'C', 'BE', true) RETURNING id
    ), p AS (
        INSERT INTO projects (id, name, vendor_company_id, client_company_id,
            invoicing_currency, project_type, status)
        SELECT gen_random_uuid(), 'P', c.id, c.id, 'EUR', 'time_and_material', 'active'
        FROM c RETURNING id
    )
    INSERT INTO invoices (id, status, project_id, currency_code, bill_from_name,
        bill_to_name, subtotal, total, payment_terms)
    SELECT gen_random_uuid(), 'draft', p.id, 'EUR', 'F', 'T', 0, 0, '{terms}'
    FROM p RETURNING id
"""


def _insert_draft_with(terms: str) -> list[asyncpg.Record]:
    return asyncio.run(_fetch(_DRAFT_WITH_TERMS.format(terms=terms)))


def test_an_invoice_may_use_net_45_after_the_upgrade(scratch_database) -> None:
    command.upgrade(scratch_database, "head")

    assert len(_insert_draft_with("net_45")) == 1
    # Only that one preset was added: the check still rejects anything else.
    with pytest.raises(asyncpg.CheckViolationError, match="ck_invoices_payment_terms"):
        _insert_draft_with("net_46")


def test_downgrading_is_refused_while_an_invoice_uses_net_45(scratch_database) -> None:
    command.upgrade(scratch_database, "head")
    _insert_draft_with("net_45")

    with pytest.raises(RuntimeError, match="1 invoice.*Net 45"):
        command.downgrade(scratch_database, "0004")

    # Nothing was rewritten to another preset to make the older check fit.
    kept = asyncio.run(_fetch("SELECT payment_terms FROM invoices"))
    assert [row["payment_terms"] for row in kept] == ["net_45"]


def test_downgrading_restores_the_older_payment_terms_check(scratch_database) -> None:
    command.upgrade(scratch_database, "head")

    command.downgrade(scratch_database, "0004")

    assert len(_insert_draft_with("net_30")) == 1
    with pytest.raises(asyncpg.CheckViolationError, match="ck_invoices_payment_terms"):
        _insert_draft_with("net_45")
    command.upgrade(scratch_database, "head")
    assert len(_insert_draft_with("net_45")) == 1


def _identity_index() -> str:
    (row,) = asyncio.run(
        _fetch(
            "SELECT indexdef FROM pg_indexes WHERE indexname = 'uq_users_name_id_active'"
        )
    )
    return str(row["indexdef"])


def test_case_only_duplicate_identities_stop_the_upgrade(scratch_database) -> None:
    command.upgrade(scratch_database, "0005")
    asyncio.run(
        _execute(
            """INSERT INTO users (id, name_id, full_name, is_active) VALUES
                (gen_random_uuid(), 'bob@x.com', 'A', true),
                (gen_random_uuid(), 'Bob@x.com', 'B', true),
                (gen_random_uuid(), 'BOB@x.com', 'Gone', false)"""
        )
    )

    with pytest.raises(RuntimeError, match="(?i)bob@x.com and bob@x.com"):
        command.upgrade(scratch_database, "head")

    assert "lower" not in _identity_index()
    names = asyncio.run(_fetch("SELECT name_id FROM users"))
    assert sorted(row["name_id"] for row in names) == [
        "BOB@x.com",
        "Bob@x.com",
        "bob@x.com",
    ]

    asyncio.run(
        _execute("UPDATE users SET name_id = 'robert@x.com' WHERE full_name = 'B'")
    )
    command.upgrade(scratch_database, "head")
    assert "lower" in _identity_index()

    command.downgrade(scratch_database, "0005")
    assert "lower" not in _identity_index()
    command.upgrade(scratch_database, "head")
    assert "lower" in _identity_index()


# --- 0007: linking existing invoices to the PDF they were issued with ---------------------------


def _seed_invoices_before_0007(
    invoices: list[tuple[str, str, str | None]], files: list[tuple[str, str, int]]
) -> None:
    """Invoices as `(number, status, label of its current file)` and invoice files as
    `(label, file name, minute it was made)`, inserted into a database still on `0006`.
    A file's label is also its checksum, which is how the assertions find it again."""
    statements = [
        """INSERT INTO companies (id, legal_name, country_of_registration, is_vendor)
           VALUES ('30000000-0000-0000-0000-000000000001', 'C', 'BE', true)""",
        f"""INSERT INTO projects (id, name, vendor_company_id, client_company_id,
                invoicing_currency, project_type, status)
            VALUES ('{_PROJECT}', 'P', '30000000-0000-0000-0000-000000000001',
                '30000000-0000-0000-0000-000000000001', 'EUR', 'time_and_material', 'active')""",
    ]
    for label, name, minute in files:
        statements.append(
            f"""WITH s AS (
                INSERT INTO stored_files (id, checksum_sha256, size_bytes,
                    detected_content_type, bucket_key, status)
                VALUES (gen_random_uuid(), '{label}', 1, 'application/pdf', 'k/{label}', 'ready')
                RETURNING id
            )
            INSERT INTO files (id, stored_file_id, kind, original_filename, created_at)
            SELECT gen_random_uuid(), s.id, 'invoice', '{name}',
                timestamptz '2026-12-01 10:00+00' + interval '{minute} minutes' FROM s"""
        )
    for number, status, label in invoices:
        file_id = (
            "NULL"
            if label is None
            else "(SELECT f.id FROM files f JOIN stored_files s ON s.id = f.stored_file_id"
            f" WHERE s.checksum_sha256 = '{label}')"
        )
        voided_at = "now()" if status == "void" else "NULL"
        statements.append(
            f"""INSERT INTO invoices (id, status, number, project_id, currency_code,
                bill_from_name, bill_to_name, subtotal, total, invoice_date, issued_at,
                currency_minor_unit, voided_at, pdf_file_id)
            VALUES (gen_random_uuid(), '{status}', '{number}', '{_PROJECT}', 'EUR', 'F', 'T',
                0, 0, current_date, now(), 2, {voided_at}, {file_id})"""
        )
    asyncio.run(_execute(*statements))


def _issued_links() -> dict[str, str | None]:
    """Invoice number to the label of the file recorded as the one it was issued with."""
    rows = asyncio.run(
        _fetch(
            "SELECT i.number, s.checksum_sha256 AS label FROM invoices i "
            "LEFT JOIN files f ON f.id = i.issued_pdf_file_id "
            "LEFT JOIN stored_files s ON s.id = f.stored_file_id"
        )
    )
    return {row["number"]: row["label"] for row in rows}


@pytest.mark.parametrize(
    ("invoices", "files", "links", "reported"),
    [
        pytest.param(
            [("INV-1", "issued", "a")],
            [("a", "INV-1.pdf", 0)],
            {"INV-1": "a"},
            [],
            id="issued",
        ),
        pytest.param(
            [("INV-1", "issued", None), ("INV-2", "void", None)],
            [],
            {"INV-1": None, "INV-2": None},
            [],
            id="never-had-a-pdf",
        ),
        pytest.param(
            [("INV-1", "void", "stamped"), ("INV-2", "issued", "other")],
            [
                ("original", "INV-1.pdf", 0),
                ("stamped", "INV-1.pdf", 5),
                ("other", "INV-2.pdf", 1),
            ],
            {"INV-1": "original", "INV-2": "other"},
            [],
            id="void-one-candidate",
        ),
        pytest.param(
            [("INV-1", "void", "stamped")],
            [("stamped", "INV-1.pdf", 5), ("unrelated", "INV-9.pdf", 0)],
            {"INV-1": None},
            ["INV-1"],
            id="void-no-candidate",
        ),
        pytest.param(
            [("INV-1", "void", "stamped")],
            [
                ("first", "INV-1.pdf", 0),
                ("second", "INV-1.pdf", 1),
                ("stamped", "INV-1.pdf", 5),
            ],
            {"INV-1": None},
            ["INV-1"],
            id="void-two-candidates",
        ),
        pytest.param(
            [("2026/1", "void", "stamped-1"), ("2026:1", "void", "stamped-2")],
            [
                ("original-1", "2026-1.pdf", 0),
                ("stamped-1", "2026-1.pdf", 5),
                ("original-2", "2026-1.pdf", 10),
                ("stamped-2", "2026-1.pdf", 15),
            ],
            {"2026/1": None, "2026:1": None},
            ["2026/1", "2026:1"],
            id="numbers-sharing-a-file-name",
        ),
        pytest.param(
            [("2026/1", "void", "stamped-1"), ("2026:1", "void", "stamped-2")],
            [
                ("original", "2026-1.pdf", 0),
                ("stamped-1", "2026-1.pdf", 5),
                ("stamped-2", "2026-1.pdf", 15),
            ],
            {"2026/1": None, "2026:1": None},
            ["2026/1", "2026:1"],
            id="one-file-for-two-invoices",
        ),
        pytest.param(
            [("INV-1", "void", "stamped")],
            [("stamped", "INV-1.pdf", 5), ("later", "INV-1.pdf", 10)],
            {"INV-1": None},
            ["INV-1"],
            id="same-name-made-later",
        ),
        pytest.param(
            [("2026/1", "void", "stamped"), ("2026:1", "issued", "current")],
            [("current", "2026-1.pdf", 0), ("stamped", "2026-1.pdf", 5)],
            {"2026/1": None, "2026:1": "current"},
            ["2026/1"],
            id="same-name-in-use-by-another-invoice",
        ),
    ],
)
def test_existing_invoices_are_linked_to_their_issued_pdf_only_when_certain(
    scratch_database,
    caplog: pytest.LogCaptureFixture,
    invoices: list[tuple[str, str, str | None]],
    files: list[tuple[str, str, int]],
    links: dict[str, str | None],
    reported: list[str],
) -> None:
    command.upgrade(scratch_database, "0006")
    _seed_invoices_before_0007(invoices, files)

    with caplog.at_level(logging.WARNING, logger="alembic.runtime.migration"):
        command.upgrade(scratch_database, "0007")

    assert _issued_links() == links
    warnings = [
        record.getMessage()
        for record in caplog.records
        if "could not be identified" in record.getMessage()
    ]
    if reported:
        (warning,) = warnings
        assert set(warning.rsplit(": ", 1)[1].split(", ")) == set(reported)
    else:
        assert warnings == []


def test_the_issued_pdf_link_survives_a_downgrade_and_a_new_upgrade(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "0006")
    _seed_invoices_before_0007(
        [("INV-1", "void", "stamped"), ("INV-2", "issued", "other")],
        [
            ("original", "INV-1.pdf", 0),
            ("stamped", "INV-1.pdf", 5),
            ("other", "INV-2.pdf", 1),
        ],
    )
    invoices_query = "SELECT id, number, status, pdf_file_id FROM invoices ORDER BY id"
    files_query = "SELECT * FROM files ORDER BY id"
    invoices = asyncio.run(_fetch(invoices_query))
    files = asyncio.run(_fetch(files_query))
    command.upgrade(scratch_database, "0007")
    links = _issued_links()
    assert links == {"INV-1": "original", "INV-2": "other"}

    command.downgrade(scratch_database, "0006")

    assert "issued_pdf_file_id" not in _columns("invoices")
    assert asyncio.run(_fetch(invoices_query)) == invoices
    assert asyncio.run(_fetch(files_query)) == files

    command.upgrade(scratch_database, "0007")
    assert _issued_links() == links


def test_the_company_payment_terms_check_matches_the_model() -> None:
    path_0008 = (
        BACKEND_DIR
        / "alembic"
        / "versions"
        / "0008_company_default_payment_terms.py"
    )
    spec_0008 = importlib.util.spec_from_file_location("migration_0008", path_0008)
    assert spec_0008 is not None and spec_0008.loader is not None
    module_0008 = importlib.util.module_from_spec(spec_0008)
    spec_0008.loader.exec_module(module_0008)

    assert _model_checks(Company) == {
        "ck_companies_default_payment_terms": module_0008._DEFAULT_PAYMENT_TERMS_CHECK
    }


def test_company_default_payment_terms_upgrade_check_and_downgrade(
    scratch_database,
) -> None:
    command.upgrade(scratch_database, "head")

    assert "default_payment_terms" in _columns("companies")
    asyncio.run(
        _execute(
            "INSERT INTO companies (id, legal_name, country_of_registration, default_payment_terms) "
            "VALUES (gen_random_uuid(), 'ACME', 'BE', 'net_30'), "
            "(gen_random_uuid(), 'No Terms', 'BE', NULL)"
        )
    )
    with pytest.raises(
        asyncpg.CheckViolationError, match="ck_companies_default_payment_terms"
    ):
        asyncio.run(
            _execute(
                "INSERT INTO companies (id, legal_name, country_of_registration, default_payment_terms) "
                "VALUES (gen_random_uuid(), 'Bad', 'BE', 'net_46')"
            )
        )

    command.downgrade(scratch_database, "0007")
    assert "default_payment_terms" not in _columns("companies")
    command.upgrade(scratch_database, "head")
    assert "default_payment_terms" in _columns("companies")
