"""invoices: keep a reference to the PDF an invoice was issued with

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-17

`invoices.pdf_file_id` is the invoice's current PDF, and voiding repoints it to a stamped copy.
Adds `invoices.issued_pdf_file_id`, which stays on the file that was issued, and fills it for the
invoices that already exist. For a void invoice nothing recorded which file that was, so it is
linked only where the file name and the order the files were made in leave exactly one answer;
the others are left empty and named in a warning.
"""

import logging
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

logger = logging.getLogger("alembic.runtime.migration")

_CHECKS = {
    "ck_invoices_issued_pdf_draft": "status <> 'draft' OR issued_pdf_file_id IS NULL",
    "ck_invoices_issued_pdf_current": (
        "status <> 'issued' OR issued_pdf_file_id IS NOT DISTINCT FROM pdf_file_id"
    ),
}

# Both sides of the pairing have to be unique: an invoice with two possible originals is as
# undecided as a file that could be the original of two invoices (two numbers can produce the
# same file name). A wrong link would present another document as the one that was sent.
_LINK_VOID_ORIGINALS = """
    WITH candidates AS (
        SELECT invoice.id AS invoice_id, original.id AS file_id
        FROM invoices invoice
        JOIN files stamped ON stamped.id = invoice.pdf_file_id
        JOIN files original
          ON original.kind = 'invoice'
         AND original.original_filename = stamped.original_filename
         AND original.created_at < stamped.created_at
        WHERE invoice.status = 'void'
          AND NOT EXISTS (
              SELECT 1 FROM invoices other WHERE other.pdf_file_id = original.id
          )
    ), counted AS (
        SELECT invoice_id, file_id,
               count(*) OVER (PARTITION BY invoice_id) AS files_for_invoice,
               count(*) OVER (PARTITION BY file_id) AS invoices_for_file
        FROM candidates
    )
    UPDATE invoices
    SET issued_pdf_file_id = counted.file_id
    FROM counted
    WHERE invoices.id = counted.invoice_id
      AND counted.files_for_invoice = 1
      AND counted.invoices_for_file = 1
"""


def upgrade() -> None:
    op.add_column("invoices", sa.Column("issued_pdf_file_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        "invoices_issued_pdf_file_id_fkey",
        "invoices",
        "files",
        ["issued_pdf_file_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.execute(
        "UPDATE invoices SET issued_pdf_file_id = pdf_file_id WHERE status = 'issued'"
    )
    op.execute(_LINK_VOID_ORIGINALS)
    unlinked = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT number FROM invoices WHERE status = 'void' "
                "AND pdf_file_id IS NOT NULL AND issued_pdf_file_id IS NULL "
                "ORDER BY number"
            )
        )
        .scalars()
        .all()
    )
    if unlinked:
        logger.warning(
            "The PDF these void invoices were issued with could not be identified with "
            "certainty and was not linked. No file was changed or removed: %s",
            ", ".join(unlinked),
        )

    op.create_index(
        "uq_invoices_issued_pdf_file_id",
        "invoices",
        ["issued_pdf_file_id"],
        unique=True,
    )
    for name, condition in _CHECKS.items():
        op.create_check_constraint(name, "invoices", condition)


def downgrade() -> None:
    for name in _CHECKS:
        op.drop_constraint(name, "invoices", type_="check")
    op.drop_index("uq_invoices_issued_pdf_file_id", table_name="invoices")
    op.drop_constraint(
        "invoices_issued_pdf_file_id_fkey", "invoices", type_="foreignkey"
    )
    op.drop_column("invoices", "issued_pdf_file_id")
