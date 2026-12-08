"""Widen hardware_coverages.plan_tier and add support_tickets.labels JSONB.

Revision ID: 9c1d2e3f4a5b
Revises: 9b0c1d2e3f4a
Create Date: 2026-12-07
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "9c1d2e3f4a5b"
down_revision = "9b0c1d2e3f4a"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "hardware_coverages",
        "plan_tier",
        existing_type=sa.String(length=32),
        type_=sa.String(length=64),
        existing_nullable=False,
    )
    op.add_column(
        "support_tickets",
        sa.Column(
            "labels",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )


def downgrade() -> None:
    op.drop_column("support_tickets", "labels")
    op.alter_column(
        "hardware_coverages",
        "plan_tier",
        existing_type=sa.String(length=64),
        type_=sa.String(length=32),
        existing_nullable=False,
    )
