"""Add learner_teams.mission_name / mission_summary and
lms_program_items.mission_summary_max_words (competition judging: teams
present a mission whose name differs from the team name).

Revision ID: c3f8a1d6b4e9
Revises: b27d8e9f01a2
Create Date: 2026-12-10 10:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "c3f8a1d6b4e9"
down_revision = "b27d8e9f01a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("learner_teams", sa.Column("mission_name", sa.String(length=150), nullable=True))
    op.add_column("learner_teams", sa.Column("mission_summary", sa.Text(), nullable=True))
    op.add_column(
        "lms_program_items",
        sa.Column("mission_summary_max_words", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("lms_program_items", "mission_summary_max_words")
    op.drop_column("learner_teams", "mission_summary")
    op.drop_column("learner_teams", "mission_name")
