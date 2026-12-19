"""add hide_contact_details boolean to sales_leads

Revision ID: m3b9c0d1e2f3
Revises: l2a8b9c0d1e2
Create Date: 2026-12-19 02:08:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "m3b9c0d1e2f3"
down_revision = "l2a8b9c0d1e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_leads",
        sa.Column(
            "hide_contact_details",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )


def downgrade() -> None:
    op.drop_column("sales_leads", "hide_contact_details")
