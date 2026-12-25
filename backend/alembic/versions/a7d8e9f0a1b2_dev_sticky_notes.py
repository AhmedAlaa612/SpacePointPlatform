"""add dev_sticky_notes table

Revision ID: a7d8e9f0a1b2
Revises: 01a2b3c4d5e9
Create Date: 2026-12-26 00:12:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "a7d8e9f0a1b2"
down_revision = "01a2b3c4d5e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "dev_sticky_notes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("body", sa.Text(), nullable=False, server_default=sa.text("''")),
        sa.Column("color", sa.String(length=16), nullable=False, server_default=sa.text("'lime'")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "color IN ('lime', 'green', 'red', 'blue')",
            name="ck_dev_sticky_notes_color",
        ),
    )


def downgrade() -> None:
    op.drop_table("dev_sticky_notes")
