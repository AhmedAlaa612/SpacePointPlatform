"""Add BD Partner onboarding time limits and submission timestamps.

Revision ID: h8c4d5e6f7a8
Revises: g7b3c4d5e6f7
Create Date: 2026-12-18 19:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "h8c4d5e6f7a8"
down_revision = "g7b3c4d5e6f7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_partner_profiles",
        sa.Column("onboarding_started_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "sales_partner_profiles",
        sa.Column("onboarding_deadline", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "sales_partner_profiles",
        sa.Column(
            "onboarding_extension_used",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    op.add_column(
        "sales_partner_profiles",
        sa.Column("onboarding_submitted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_sales_partner_profiles_onboarding_deadline",
        "sales_partner_profiles",
        ["onboarding_deadline"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_sales_partner_profiles_onboarding_deadline",
        table_name="sales_partner_profiles",
    )
    op.drop_column("sales_partner_profiles", "onboarding_submitted_at")
    op.drop_column("sales_partner_profiles", "onboarding_extension_used")
    op.drop_column("sales_partner_profiles", "onboarding_deadline")
    op.drop_column("sales_partner_profiles", "onboarding_started_at")
