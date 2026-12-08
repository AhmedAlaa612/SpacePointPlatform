"""Add client_deleted_at column to contacts for soft-hiding deleted clients.

Revision ID: 9f4a5b6c7d8e
Revises: 9e3f4a5b6c7d
Create Date: 2026-12-08
"""

from alembic import op
import sqlalchemy as sa


revision = "9f4a5b6c7d8e"
down_revision = "9e3f4a5b6c7d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "contacts",
        sa.Column("client_deleted_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("contacts", "client_deleted_at")
