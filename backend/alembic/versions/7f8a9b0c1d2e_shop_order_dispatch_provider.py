"""Add delivery provider and tracking fields to shop_orders.

Revision ID: 7f8a9b0c1d2e
Revises: 6e7f8a9b0c1d
Create Date: 2026-12-06
"""

from alembic import op
import sqlalchemy as sa


revision = "7f8a9b0c1d2e"
down_revision = "6e7f8a9b0c1d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shop_orders", sa.Column("delivery_provider_id", sa.String(length=64), nullable=True))
    op.add_column("shop_orders", sa.Column("delivery_provider_name", sa.String(length=128), nullable=True))
    op.add_column("shop_orders", sa.Column("tracking_number", sa.String(length=128), nullable=True))


def downgrade() -> None:
    op.drop_column("shop_orders", "tracking_number")
    op.drop_column("shop_orders", "delivery_provider_name")
    op.drop_column("shop_orders", "delivery_provider_id")
