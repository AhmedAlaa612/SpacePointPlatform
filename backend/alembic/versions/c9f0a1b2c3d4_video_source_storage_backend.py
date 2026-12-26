"""add source_storage_backend to videos

Revision ID: c9f0a1b2c3d4
Revises: b8e9f0a1b2c3
Create Date: 2026-12-26 22:50:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "c9f0a1b2c3d4"
down_revision = "b8e9f0a1b2c3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "videos",
        sa.Column("source_storage_backend", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("videos", "source_storage_backend")
