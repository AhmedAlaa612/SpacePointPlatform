"""orbit full persistence (fuel, lessons, spaced repetition, email reminders)

Revision ID: b1c2d3e4f5a6
Revises: a9b0c1d2e3f4
Create Date: 2026-12-25 18:00:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "b1c2d3e4f5a6"
down_revision = "a9b0c1d2e3f4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "orbit_daily_fuel",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("activity_date", sa.Date(), nullable=False),
        sa.Column("fuel", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("refueled_today", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "activity_date", name="uq_orbit_fuel_user_date"),
    )
    op.create_index("ix_orbit_daily_fuel_user_id", "orbit_daily_fuel", ["user_id"])

    op.create_table(
        "orbit_lesson_completions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("lesson_id", sa.String(80), nullable=False),
        sa.Column("track_id", sa.String(80), nullable=False),
        sa.Column("best_correct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("best_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("attempts_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_attempted_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "lesson_id", name="uq_orbit_lesson_user_lesson"),
    )
    op.create_index("ix_orbit_lesson_completions_user_id", "orbit_lesson_completions", ["user_id"])
    op.create_index("ix_orbit_lesson_completions_track_id", "orbit_lesson_completions", ["track_id"])

    op.create_table(
        "orbit_review_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question_id", sa.String(120), nullable=False),
        sa.Column("box", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("lapses", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "question_id", name="uq_orbit_review_user_question"),
    )
    op.create_index("ix_orbit_review_items_user_id", "orbit_review_items", ["user_id"])
    op.create_index("ix_orbit_review_items_due_date", "orbit_review_items", ["due_date"])

    op.create_table(
        "orbit_reminder_prefs",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("mode", sa.String(16), nullable=False, server_default="auto"),
        sa.Column("reminder_minute", sa.Integer(), nullable=False, server_default="1200"),
        sa.Column("last_reminded_date", sa.Date(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("orbit_reminder_prefs")
    op.drop_index("ix_orbit_review_items_due_date", table_name="orbit_review_items")
    op.drop_index("ix_orbit_review_items_user_id", table_name="orbit_review_items")
    op.drop_table("orbit_review_items")
    op.drop_index("ix_orbit_lesson_completions_track_id", table_name="orbit_lesson_completions")
    op.drop_index("ix_orbit_lesson_completions_user_id", table_name="orbit_lesson_completions")
    op.drop_table("orbit_lesson_completions")
    op.drop_index("ix_orbit_daily_fuel_user_id", table_name="orbit_daily_fuel")
    op.drop_table("orbit_daily_fuel")
