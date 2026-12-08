"""Add split fulfillment records, dispatch mode/details, and order attachments.

Revision ID: 9b0c1d2e3f4a
Revises: 8a9b0c1d2e3f
Create Date: 2026-12-07
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "9b0c1d2e3f4a"
down_revision = "8a9b0c1d2e3f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "shop_orders",
        sa.Column("dispatch_mode", sa.String(length=24), nullable=True),
    )
    op.add_column(
        "shop_orders",
        sa.Column("dispatch_details", sa.Text(), nullable=True),
    )
    op.add_column(
        "shop_orders",
        sa.Column(
            "attachments",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )
    op.add_column(
        "shop_order_items",
        sa.Column(
            "fulfillments",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("shop_order_items", "fulfillments")
    op.drop_column("shop_orders", "attachments")
    op.drop_column("shop_orders", "dispatch_details")
    op.drop_column("shop_orders", "dispatch_mode")
