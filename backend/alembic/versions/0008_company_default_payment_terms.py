"""companies: optional default payment terms preset

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-31

Adds nullable `companies.default_payment_terms` constrained to the same 12 payment terms
presets used on invoices, so invoice drafts can pre-fill payment terms from the project's
client company.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Spelled out here, not imported from the app, so this migration keeps meaning what it meant
# on the day it was written. tests/test_migrations.py compares `_DEFAULT_PAYMENT_TERMS_CHECK`
# with the model's check, since `alembic check` does not compare CHECK constraints.
_PRESETS = (
    "due_on_receipt",
    "net_7",
    "net_15",
    "net_30",
    "net_45",
    "net_60",
    "net_90",
    "eom",
    "eom_15",
    "eom_30",
    "eom_60",
    "eom_90",
)
_DEFAULT_PAYMENT_TERMS_CHECK = (
    "default_payment_terms IS NULL OR default_payment_terms IN ("
    + ", ".join(f"'{preset}'" for preset in _PRESETS)
    + ")"
)


def upgrade() -> None:
    op.add_column(
        "companies",
        sa.Column("default_payment_terms", sa.String(length=20), nullable=True),
    )
    op.create_check_constraint(
        "ck_companies_default_payment_terms",
        "companies",
        _DEFAULT_PAYMENT_TERMS_CHECK,
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_companies_default_payment_terms", "companies", type_="check"
    )
    op.drop_column("companies", "default_payment_terms")
