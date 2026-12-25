"""orbit db catalog, lesson pass flag, daily_mission_used, and question attempts

Revision ID: d3e4f5a6b7c8
Revises: c2d3e4f5a6b7
Create Date: 2026-12-25 20:50:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d3e4f5a6b7c8"
down_revision = "c2d3e4f5a6b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "orbit_daily_fuel",
        sa.Column("daily_mission_used", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "orbit_lesson_completions",
        sa.Column("passed", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )

    op.create_table(
        "orbit_tracks",
        sa.Column("id", sa.String(length=80), primary_key=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("audience", sa.String(length=40), nullable=False, server_default="all"),
        sa.Column("fields", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("color", sa.String(length=32), nullable=False, server_default="#653f84"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "orbit_lessons",
        sa.Column("id", sa.String(length=80), primary_key=True),
        sa.Column("track_id", sa.String(length=80), sa.ForeignKey("orbit_tracks.id", ondelete="CASCADE"), nullable=False),
        sa.Column("unit_id", sa.String(length=80), nullable=True),
        sa.Column("unit_title", sa.String(length=200), nullable=True),
        sa.Column("unit_subtitle", sa.String(length=300), nullable=True),
        sa.Column("unit_sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("title", sa.String(length=240), nullable=False),
        sa.Column("level", sa.String(length=40), nullable=False, server_default="explorer"),
        sa.Column("minutes", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("draw_count", sa.Integer(), nullable=True),
        sa.Column("cards", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_orbit_lessons_track_id", "orbit_lessons", ["track_id"])
    op.create_index("ix_orbit_lessons_unit_id", "orbit_lessons", ["unit_id"])

    op.create_table(
        "orbit_questions",
        sa.Column("id", sa.String(length=120), primary_key=True),
        sa.Column("lesson_id", sa.String(length=80), sa.ForeignKey("orbit_lessons.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("explain", sa.Text(), nullable=False, server_default=""),
        sa.Column("hint", sa.Text(), nullable=True),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="{}"),
        sa.Column("in_daily_pool", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_orbit_questions_lesson_id", "orbit_questions", ["lesson_id"])

    op.create_table(
        "orbit_question_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question_id", sa.String(length=120), nullable=False),
        sa.Column("lesson_id", sa.String(length=80), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False, server_default="lesson"),
        sa.Column("correct", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_orbit_question_attempts_user_id", "orbit_question_attempts", ["user_id"])
    op.create_index("ix_orbit_question_attempts_question_id", "orbit_question_attempts", ["question_id"])
    op.create_index("ix_orbit_question_attempts_lesson_id", "orbit_question_attempts", ["lesson_id"])
    op.create_index("ix_orbit_question_attempts_created_at", "orbit_question_attempts", ["created_at"])


def downgrade() -> None:
    op.drop_table("orbit_question_attempts")
    op.drop_table("orbit_questions")
    op.drop_table("orbit_lessons")
    op.drop_table("orbit_tracks")
    op.drop_column("orbit_lesson_completions", "passed")
    op.drop_column("orbit_daily_fuel", "daily_mission_used")
