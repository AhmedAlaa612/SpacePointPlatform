"""Add website_events.timeline_timezone (defaults to Asia/Dubai).

Revision ID: b27d8e9f01a2
Revises: a16c7d8e9f01
Create Date: 2026-12-09 18:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b27d8e9f01a2"
down_revision = "a16c7d8e9f01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "website_events",
        sa.Column(
            "timeline_timezone",
            sa.String(length=64),
            nullable=False,
            server_default="Asia/Dubai",
        ),
    )


def downgrade() -> None:
    op.drop_column("website_events", "timeline_timezone")
