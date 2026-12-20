"""add links column to dev_tickets

Revision ID: v2e3f4a5b6c7
Revises: u1d2e3f4a5b6
Create Date: 2026-12-20 21:30:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "v2e3f4a5b6c7"
down_revision = "u1d2e3f4a5b6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_tickets",
        sa.Column(
            "links",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("dev_tickets", "links")
