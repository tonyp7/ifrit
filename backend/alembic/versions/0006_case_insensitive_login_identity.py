"""users: login identities are unique ignoring letter case

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-07

Replaces the unique index on `users.name_id` (active users only) with one on its lowercase form.
No user row is changed. A database where two active users already differ only by letter case
cannot take the new index, and only an administrator knows which account is the real one, so the
upgrade stops and names them.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_index(expression: str) -> None:
    op.drop_index("uq_users_name_id_active", table_name="users")
    op.create_index(
        "uq_users_name_id_active",
        "users",
        [sa.text(expression)],
        unique=True,
        postgresql_where=sa.text("is_active IS true"),
    )


def upgrade() -> None:
    duplicates = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT string_agg(name_id, ' and ' ORDER BY name_id) FROM users "
                "WHERE is_active GROUP BY lower(name_id) HAVING count(*) > 1 ORDER BY 1"
            )
        )
        .scalars()
        .all()
    )
    if duplicates:
        raise RuntimeError(
            "Active users have login identities that differ only by letter case: "
            f"{'; '.join(duplicates)}. Rename or delete one of each on the previous "
            "version, then upgrade again."
        )
    _replace_index("lower(name_id)")


def downgrade() -> None:
    _replace_index("name_id")
