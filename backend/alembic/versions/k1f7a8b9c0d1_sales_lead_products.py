"""add sales_lead_products join table for BD product/kit leads

Revision ID: k1f7a8b9c0d1
Revises: j0e6f7a8b9c0
Create Date: 2026-12-19 01:20:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "k1f7a8b9c0d1"
down_revision = "j0e6f7a8b9c0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sales_lead_products",
        sa.Column(
            "lead_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sales_leads.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "shop_item_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("shop_items.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_table("sales_lead_products")
