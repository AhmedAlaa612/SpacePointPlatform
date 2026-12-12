"""Add source_rules, config, condition to apply_questions and create user_prompt_state.

Revision ID: d4e9b2c1a7f3
Revises: c3f8a1d6b4e9
Create Date: 2026-12-12 16:15:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d4e9b2c1a7f3"
down_revision = "c3f8a1d6b4e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "apply_questions",
        sa.Column("source_rules", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.add_column(
        "apply_questions",
        sa.Column("config", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.add_column(
        "apply_questions",
        sa.Column("condition", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )

    op.create_table(
        "user_prompt_state",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("prompt_key", sa.String(length=100), nullable=False),
        sa.Column("first_shown_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("answer", sa.String(length=50), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "prompt_key", name="uq_user_prompt_state_user_key"),
    )
    op.create_index("ix_user_prompt_state_user_id", "user_prompt_state", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_user_prompt_state_user_id", table_name="user_prompt_state")
    op.drop_table("user_prompt_state")
    op.drop_column("apply_questions", "condition")
    op.drop_column("apply_questions", "config")
    op.drop_column("apply_questions", "source_rules")
