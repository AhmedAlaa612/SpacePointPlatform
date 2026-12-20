"""add optional labels to dev ticket attachments

Revision ID: q7e8f9a0b1c2
Revises: p6e2f3a4b5c6
Create Date: 2026-12-19 16:40:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "q7e8f9a0b1c2"
down_revision = "p6e2f3a4b5c6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_ticket_attachments",
        sa.Column("label", sa.String(length=100), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("dev_ticket_attachments", "label")
