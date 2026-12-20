"""add dev_ticket_time_entries table

Revision ID: u1d2e3f4a5b6
Revises: t0c1d2e3f4a5
Create Date: 2026-12-20 00:40:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "u1d2e3f4a5b6"
down_revision = "t0c1d2e3f4a5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "dev_ticket_time_entries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "ticket_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("dev_tickets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("category_label", sa.String(length=40), nullable=False),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column(
            "logged_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("minutes > 0", name="ck_dev_ticket_time_entries_minutes_pos"),
        sa.UniqueConstraint(
            "ticket_id",
            "category_label",
            name="uq_dev_ticket_time_entries_ticket_label",
        ),
    )
    op.create_index(
        "ix_dev_ticket_time_entries_ticket_id",
        "dev_ticket_time_entries",
        ["ticket_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_dev_ticket_time_entries_ticket_id", table_name="dev_ticket_time_entries")
    op.drop_table("dev_ticket_time_entries")
