"""Add title and max_per_side to drone_soccer_matches.

Revision ID: e7f8a9b0c1d2
Revises: d4e9b2c1a7f3
Create Date: 2026-12-13 15:50:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "e7f8a9b0c1d2"
down_revision: Union[str, Sequence[str], None] = "d4e9b2c1a7f3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("drone_soccer_matches")}
    if "title" not in cols:
        op.add_column("drone_soccer_matches", sa.Column("title", sa.String(120), nullable=True))
    if "max_per_side" not in cols:
        op.add_column(
            "drone_soccer_matches",
            sa.Column("max_per_side", sa.Integer, nullable=False, server_default="3"),
        )


def downgrade() -> None:
    op.drop_column("drone_soccer_matches", "max_per_side")
    op.drop_column("drone_soccer_matches", "title")
