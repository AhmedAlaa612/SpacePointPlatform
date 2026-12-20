"""separate developer ticket resolution attachments

Revision ID: t0c1d2e3f4a5
Revises: s9b0c1d2e3f4
Create Date: 2026-12-19 19:13:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "t0c1d2e3f4a5"
down_revision = "s9b0c1d2e3f4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_ticket_attachments",
        sa.Column(
            "is_resolution",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("dev_ticket_attachments", "is_resolution")
