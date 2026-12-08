"""Add pickup_allow_backorder to warehouses.

Revision ID: 6e7f8a9b0c1d
Revises: 5d4c3b2a1908
Create Date: 2026-12-06
"""

from alembic import op
import sqlalchemy as sa


revision = "6e7f8a9b0c1d"
down_revision = "5d4c3b2a1908"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "warehouses",
        sa.Column(
            "pickup_allow_backorder",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )


def downgrade() -> None:
    op.drop_column("warehouses", "pickup_allow_backorder")
