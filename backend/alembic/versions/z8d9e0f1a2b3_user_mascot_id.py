"""user mascot_id

Revision ID: z8d9e0f1a2b3
Revises: z7c8d9e0f1a2
Create Date: 2026-12-24 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "z8d9e0f1a2b3"
down_revision = "z7c8d9e0f1a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("mascot_id", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "mascot_id")
