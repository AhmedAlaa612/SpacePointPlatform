"""orbit daily completions

Revision ID: a9b0c1d2e3f4
Revises: z8d9e0f1a2b3
Create Date: 2026-12-25 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "a9b0c1d2e3f4"
down_revision = "z8d9e0f1a2b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "orbit_daily_completions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("activity_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "activity_date", name="uq_orbit_daily_user_date"),
    )
    op.create_index("ix_orbit_daily_completions_user_id", "orbit_daily_completions", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_orbit_daily_completions_user_id", table_name="orbit_daily_completions")
    op.drop_table("orbit_daily_completions")
