"""Add drone_soccer_matches and drone_soccer_match_players tables.

Revision ID: f5a1b2c3d4e5
Revises: f4a1b2c3d4e5
Create Date: 2026-12-03 19:30:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f5a1b2c3d4e5"
down_revision: Union[str, Sequence[str], None] = "f4a1b2c3d4e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "drone_soccer_matches" not in tables:
        op.create_table(
            "drone_soccer_matches",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "cohort_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("cohorts.id", ondelete="CASCADE"),
                nullable=False,
                index=True,
            ),
            sa.Column(
                "created_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("join_code", sa.String(12), nullable=False, unique=True, index=True),
            sa.Column("mode", sa.String(32), nullable=False, server_default="team_vs_team"),
            sa.Column("status", sa.String(16), nullable=False, server_default="lobby"),
            sa.Column("duration_s", sa.Integer, nullable=False, server_default="180"),
            sa.Column("score_a", sa.Integer, nullable=False, server_default="0"),
            sa.Column("score_b", sa.Integer, nullable=False, server_default="0"),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )

    if "drone_soccer_match_players" not in tables:
        op.create_table(
            "drone_soccer_match_players",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "match_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("drone_soccer_matches.id", ondelete="CASCADE"),
                nullable=False,
                index=True,
            ),
            sa.Column(
                "user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=False,
                index=True,
            ),
            sa.Column(
                "team_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("learner_teams.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("side", sa.String(1), nullable=False, server_default="A"),
            sa.Column("role", sa.String(1), nullable=False, server_default="S"),
            sa.Column("callsign", sa.String(40), nullable=False, server_default="Pilot"),
            sa.Column("goals", sa.Integer, nullable=False, server_default="0"),
            sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("match_id", "user_id", name="uq_drone_soccer_match_player"),
        )


def downgrade() -> None:
    op.drop_table("drone_soccer_match_players")
    op.drop_table("drone_soccer_matches")
