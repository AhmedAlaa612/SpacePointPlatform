"""Add multi-set tournament support: sets_per_match & tiebreaker_duration_seconds
on cohort_tournaments, current_set & sets_data on cohort_tournament_matches,
and set_number on cohort_tournament_goals.

Revision ID: d4e9f2a7c8b1
Revises: c3f8a1d6b4e9
Create Date: 2026-12-15 17:35:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d4e9f2a7c8b1"
down_revision = "c3f8a1d6b4e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "cohort_tournaments",
        sa.Column("sets_per_match", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "cohort_tournaments",
        sa.Column("tiebreaker_duration_seconds", sa.Integer(), nullable=False, server_default="60"),
    )
    op.add_column(
        "cohort_tournament_matches",
        sa.Column("current_set", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "cohort_tournament_matches",
        sa.Column(
            "sets_data",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "cohort_tournament_goals",
        sa.Column("set_number", sa.Integer(), nullable=False, server_default="1"),
    )


def downgrade() -> None:
    op.drop_column("cohort_tournament_goals", "set_number")
    op.drop_column("cohort_tournament_matches", "sets_data")
    op.drop_column("cohort_tournament_matches", "current_set")
    op.drop_column("cohort_tournaments", "tiebreaker_duration_seconds")
    op.drop_column("cohort_tournaments", "sets_per_match")
