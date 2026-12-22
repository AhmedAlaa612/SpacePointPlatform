"""add parent_comment_id to dev_ticket_comments

Revision ID: z6c7d8e9f0a1
Revises: v2e3f4a5b6c7
Create Date: 2026-12-22 14:25:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "z6c7d8e9f0a1"
down_revision = "v2e3f4a5b6c7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "dev_ticket_comments",
        sa.Column(
            "parent_comment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("dev_ticket_comments.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_dev_ticket_comments_parent_comment_id",
        "dev_ticket_comments",
        ["parent_comment_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_dev_ticket_comments_parent_comment_id",
        table_name="dev_ticket_comments",
    )
    op.drop_column("dev_ticket_comments", "parent_comment_id")
