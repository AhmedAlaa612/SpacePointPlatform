"""store a dedicated developer ticket resolution message

Revision ID: s9b0c1d2e3f4
Revises: r8a9b0c1d2e3
Create Date: 2026-12-19 18:20:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "s9b0c1d2e3f4"
down_revision = "r8a9b0c1d2e3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_tickets",
        sa.Column("resolution_message", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("dev_tickets", "resolution_message")
