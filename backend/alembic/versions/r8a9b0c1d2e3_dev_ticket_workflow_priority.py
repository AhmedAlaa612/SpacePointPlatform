"""add priority and workflow assignment metadata to developer tickets

Revision ID: r8a9b0c1d2e3
Revises: q7e8f9a0b1c2
Create Date: 2026-12-19 17:45:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "r8a9b0c1d2e3"
down_revision = "q7e8f9a0b1c2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_tickets",
        sa.Column("priority", sa.String(length=16), server_default="medium", nullable=False),
    )
    op.create_index("ix_dev_tickets_priority", "dev_tickets", ["priority"])
    op.create_check_constraint(
        "ck_dev_tickets_priority",
        "dev_tickets",
        "priority IN ('low', 'medium', 'high', 'urgent')",
    )
    op.add_column(
        "dev_tickets",
        sa.Column("reviewer_user_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index("ix_dev_tickets_reviewer_user_id", "dev_tickets", ["reviewer_user_id"])
    op.create_foreign_key(
        "fk_dev_tickets_reviewer_user_id_users",
        "dev_tickets",
        "users",
        ["reviewer_user_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "dev_tickets",
        sa.Column("review_request_note", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("dev_tickets", "review_request_note")
    op.drop_constraint(
        "fk_dev_tickets_reviewer_user_id_users", "dev_tickets", type_="foreignkey"
    )
    op.drop_index("ix_dev_tickets_reviewer_user_id", table_name="dev_tickets")
    op.drop_column("dev_tickets", "reviewer_user_id")
    op.drop_constraint("ck_dev_tickets_priority", "dev_tickets", type_="check")
    op.drop_index("ix_dev_tickets_priority", table_name="dev_tickets")
    op.drop_column("dev_tickets", "priority")
