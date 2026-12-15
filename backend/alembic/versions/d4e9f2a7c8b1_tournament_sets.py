"""Add multi-set tournament support: sets_per_match & tiebreaker_duration_seconds
on cohort_tournaments, current_set & sets_data on cohort_tournament_matches,
and set_number on cohort_tournament_goals.

Revision ID: d4e9f2a7c8b1
Revises: f8a9b0c1d2e3
Create Date: 2026-12-15 17:35:00.000000
"""

from __future__ import annotations

from alembic import op

revision = "d4e9f2a7c8b1"
down_revision = "f8a9b0c1d2e3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE cohort_tournaments "
        "ADD COLUMN IF NOT EXISTS sets_per_match INTEGER NOT NULL DEFAULT 1"
    )
    op.execute(
        "ALTER TABLE cohort_tournaments "
        "ADD COLUMN IF NOT EXISTS tiebreaker_duration_seconds INTEGER NOT NULL DEFAULT 60"
    )
    op.execute(
        "ALTER TABLE cohort_tournament_matches "
        "ADD COLUMN IF NOT EXISTS current_set INTEGER NOT NULL DEFAULT 1"
    )
    op.execute(
        "ALTER TABLE cohort_tournament_matches "
        "ADD COLUMN IF NOT EXISTS sets_data JSONB NOT NULL DEFAULT '[]'::jsonb"
    )
    op.execute(
        "ALTER TABLE cohort_tournament_goals "
        "ADD COLUMN IF NOT EXISTS set_number INTEGER NOT NULL DEFAULT 1"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE cohort_tournament_goals DROP COLUMN IF EXISTS set_number")
    op.execute("ALTER TABLE cohort_tournament_matches DROP COLUMN IF EXISTS sets_data")
    op.execute("ALTER TABLE cohort_tournament_matches DROP COLUMN IF EXISTS current_set")
    op.execute("ALTER TABLE cohort_tournaments DROP COLUMN IF EXISTS tiebreaker_duration_seconds")
    op.execute("ALTER TABLE cohort_tournaments DROP COLUMN IF EXISTS sets_per_match")
