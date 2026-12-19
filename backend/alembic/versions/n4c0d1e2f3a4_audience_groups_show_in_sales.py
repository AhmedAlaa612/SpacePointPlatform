"""add show_in_sales column to website_audience_groups

Revision ID: n4c0d1e2f3a4
Revises: m3b9c0d1e2f3
Create Date: 2026-12-19 03:24:00.000000
"""

from alembic import op

revision = "n4c0d1e2f3a4"
down_revision = "m3b9c0d1e2f3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE website_audience_groups "
        "ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE website_audience_groups DROP COLUMN IF EXISTS show_in_sales")
