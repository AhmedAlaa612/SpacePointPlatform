"""add attachments JSONB column to sales_leads

Revision ID: l2a8b9c0d1e2
Revises: k1f7a8b9c0d1
Create Date: 2026-12-19 01:45:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "l2a8b9c0d1e2"
down_revision = "k1f7a8b9c0d1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_leads",
        sa.Column(
            "attachments",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("sales_leads", "attachments")
