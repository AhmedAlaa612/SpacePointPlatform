"""Add cohort tournament management tables (cohort_tournaments, cohort_tournament_matches, cohort_tournament_goals).

Revision ID: a16c7d8e9f01
Revises: a05b6c7d8e9f
Create Date: 2026-12-09 13:38:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "a16c7d8e9f01"
down_revision = "a05b6c7d8e9f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cohort_tournaments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "cohort_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohorts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("format", sa.String(length=24), nullable=False, server_default="league"),
        sa.Column("match_duration_seconds", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("points_win", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("points_draw", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("points_loss", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rubric_criterion_key", sa.String(length=64), nullable=True),
        sa.Column(
            "rank_points_config",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "excluded_team_ids",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="active"),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_cohort_tournaments_cohort_id", "cohort_tournaments", ["cohort_id"])

    op.create_table(
        "cohort_tournament_matches",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "tournament_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohort_tournaments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("round_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("round_label", sa.String(length=64), nullable=False, server_default="Round 1"),
        sa.Column("match_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_third_place", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column(
            "team_a_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("learner_teams.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "team_b_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("learner_teams.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("score_a", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("score_b", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "winner_team_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("learner_teams.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "next_match_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohort_tournament_matches.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("next_match_slot", sa.String(length=8), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="scheduled"),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("remaining_seconds", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("timer_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "judged_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_cohort_tournament_matches_tournament_id", "cohort_tournament_matches", ["tournament_id"])
    op.create_index("ix_cohort_tournament_matches_team_a_id", "cohort_tournament_matches", ["team_a_id"])
    op.create_index("ix_cohort_tournament_matches_team_b_id", "cohort_tournament_matches", ["team_b_id"])

    op.create_table(
        "cohort_tournament_goals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "match_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohort_tournament_matches.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "team_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("learner_teams.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("side", sa.String(length=4), nullable=False),
        sa.Column("elapsed_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("remaining_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("scored_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column(
            "recorded_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_cohort_tournament_goals_match_id", "cohort_tournament_goals", ["match_id"])
    op.create_index("ix_cohort_tournament_goals_team_id", "cohort_tournament_goals", ["team_id"])


def downgrade() -> None:
    op.drop_index("ix_cohort_tournament_goals_team_id", table_name="cohort_tournament_goals")
    op.drop_index("ix_cohort_tournament_goals_match_id", table_name="cohort_tournament_goals")
    op.drop_table("cohort_tournament_goals")
    op.drop_index("ix_cohort_tournament_matches_team_b_id", table_name="cohort_tournament_matches")
    op.drop_index("ix_cohort_tournament_matches_team_a_id", table_name="cohort_tournament_matches")
    op.drop_index("ix_cohort_tournament_matches_tournament_id", table_name="cohort_tournament_matches")
    op.drop_table("cohort_tournament_matches")
    op.drop_index("ix_cohort_tournaments_cohort_id", table_name="cohort_tournaments")
    op.drop_table("cohort_tournaments")
