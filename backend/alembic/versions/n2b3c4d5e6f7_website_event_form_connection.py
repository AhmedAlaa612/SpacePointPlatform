"""Add form connection columns to website_events

Revision ID: n2b3c4d5e6f7
Revises: m1a2b3c4d5e6
Create Date: 2027-01-02 01:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "n2b3c4d5e6f7"
down_revision = "m1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "website_events",
        sa.Column("registration_cta_label", sa.String(120), nullable=True),
    )
    op.add_column(
        "website_events",
        sa.Column("form_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "website_events",
        sa.Column(
            "form_display_mode",
            sa.String(16),
            nullable=False,
            server_default="link",
        ),
    )
    op.add_column(
        "website_events",
        sa.Column(
            "form_hide_header",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.create_index("ix_website_events_form_id", "website_events", ["form_id"])


def downgrade() -> None:
    op.drop_index("ix_website_events_form_id", table_name="website_events")
    op.drop_column("website_events", "form_hide_header")
    op.drop_column("website_events", "form_display_mode")
    op.drop_column("website_events", "form_id")
    op.drop_column("website_events", "registration_cta_label")
