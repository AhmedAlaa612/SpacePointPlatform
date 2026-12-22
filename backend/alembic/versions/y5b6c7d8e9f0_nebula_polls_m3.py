"""nebula studio m3 live audience poll tables

Revision ID: y5b6c7d8e9f0
Revises: x4a5b6c7d8e9
Create Date: 2026-12-21 02:10:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "y5b6c7d8e9f0"
down_revision = "x4a5b6c7d8e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "nebula_poll_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "deck_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_decks.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("slide_id", sa.String(length=64), nullable=False),
        sa.Column("join_code", sa.String(length=12), nullable=False),
        sa.Column(
            "question_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("status", sa.String(length=16), server_default="open", nullable=False),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_poll_sessions_deck_id", "nebula_poll_sessions", ["deck_id"])
    op.create_index("ix_nebula_poll_sessions_slide_id", "nebula_poll_sessions", ["slide_id"])
    op.create_index("ix_nebula_poll_sessions_join_code", "nebula_poll_sessions", ["join_code"], unique=True)

    op.create_table(
        "nebula_poll_votes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "poll_session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_poll_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("voter_key", sa.String(length=64), nullable=False),
        sa.Column("voter_name", sa.String(length=80), nullable=True),
        sa.Column(
            "answer_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("poll_session_id", "voter_key", name="uq_nebula_poll_vote_session_voter"),
    )
    op.create_index("ix_nebula_poll_votes_poll_session_id", "nebula_poll_votes", ["poll_session_id"])


def downgrade() -> None:
    op.drop_table("nebula_poll_votes")
    op.drop_table("nebula_poll_sessions")
