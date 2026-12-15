"""Add handling and sensitivity to drone_soccer_matches.

Revision ID: f8a9b0c1d2e3
Revises: e7f8a9b0c1d2
Create Date: 2026-12-15 11:45:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "f8a9b0c1d2e3"
down_revision: Union[str, Sequence[str], None] = "e7f8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("drone_soccer_matches")}
    if "handling" not in cols:
        op.add_column(
            "drone_soccer_matches",
            sa.Column("handling", sa.String(16), nullable=False, server_default="easy"),
        )
    if "sensitivity" not in cols:
        op.add_column(
            "drone_soccer_matches",
            sa.Column("sensitivity", sa.Float, nullable=False, server_default="1.0"),
        )


def downgrade() -> None:
    op.drop_column("drone_soccer_matches", "sensitivity")
    op.drop_column("drone_soccer_matches", "handling")
