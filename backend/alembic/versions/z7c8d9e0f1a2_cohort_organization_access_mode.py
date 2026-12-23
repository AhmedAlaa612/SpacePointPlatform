"""cohort organization access mode

Revision ID: z7c8d9e0f1a2
Revises: y5b6c7d8e9f0
Create Date: 2026-12-23 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "z7c8d9e0f1a2"
down_revision = "y5b6c7d8e9f0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "cohorts",
        sa.Column(
            "organization_access_mode",
            sa.String(length=16),
            nullable=False,
            server_default="manage",
        ),
    )


def downgrade() -> None:
    op.drop_column("cohorts", "organization_access_mode")
