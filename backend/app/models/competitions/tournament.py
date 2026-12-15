"""Cohort Tournament Management models (2026-12).

Supports cohort-scoped Drone Soccer & head-to-head tournaments in two formats:
- `cup`: Single-elimination knockout bracket with round-by-round progression,
  optional 3rd-place playoff, and Champion/Top-3 podium.
- `league`: Round-robin / manual points league table (+3 win / +1 draw / 0 loss,
  configurable per tournament) with repeat-avoiding round generation and
  optional rank-to-rubric competition points sync.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class CohortTournament(Base):
    """A cohort-scoped tournament (Cup or League) between a cohort's teams."""

    __tablename__ = "cohort_tournaments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id = Column(
        UUID(as_uuid=True),
        ForeignKey("cohorts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name = Column(String(255), nullable=False)
    # "cup" (loser out knockout) or "league" (points table)
    format = Column(String(24), nullable=False, default="league", server_default="league")
    match_duration_seconds = Column(Integer, nullable=False, default=120, server_default="300")
    sets_per_match = Column(Integer, nullable=False, default=2, server_default="1")
    tiebreaker_duration_seconds = Column(Integer, nullable=False, default=60, server_default="60")
    points_win = Column(Integer, nullable=False, default=3, server_default="3")
    points_draw = Column(Integer, nullable=False, default=1, server_default="1")
    points_loss = Column(Integer, nullable=False, default=0, server_default="0")
    # Optional link to an operations-graded CompetitionRubricCriterion key
    rubric_criterion_key = Column(String(64), nullable=True)
    # Map of rank string -> competition points, e.g. {"1": 25, "2": 20, "3": 15, "default": 5}
    rank_points_config = Column(JSONB, nullable=False, default=dict, server_default="{}")
    # List of cohort team UUID strings excluded from this tournament
    excluded_team_ids = Column(JSONB, nullable=False, default=list, server_default="[]")
    # "draft" | "active" | "completed"
    status = Column(String(24), nullable=False, default="active", server_default="active")
    created_by = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class CohortTournamentMatch(Base):
    """One head-to-head match inside a tournament (either a Cup bracket node or League fixture)."""

    __tablename__ = "cohort_tournament_matches"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tournament_id = Column(
        UUID(as_uuid=True),
        ForeignKey("cohort_tournaments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    round_number = Column(Integer, nullable=False, default=1, server_default="1")
    round_label = Column(String(64), nullable=False, default="Round 1", server_default="Round 1")
    match_order = Column(Integer, nullable=False, default=0, server_default="0")
    is_third_place = Column(Boolean, nullable=False, default=False, server_default="false")

    team_a_id = Column(
        UUID(as_uuid=True),
        ForeignKey("learner_teams.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    team_b_id = Column(
        UUID(as_uuid=True),
        ForeignKey("learner_teams.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    score_a = Column(Integer, nullable=False, default=0, server_default="0")
    score_b = Column(Integer, nullable=False, default=0, server_default="0")
    current_set = Column(Integer, nullable=False, default=1, server_default="1")
    # [{"set_number": 1, "is_tiebreaker": False, "score_a": 0, "score_b": 0, "winner_side": None, "status": "scheduled"}, ...]
    sets_data = Column(JSONB, nullable=False, default=list, server_default="[]")
    winner_team_id = Column(
        UUID(as_uuid=True),
        ForeignKey("learner_teams.id", ondelete="SET NULL"),
        nullable=True,
    )

    # Cup bracket linkage: winner advances into next_match_id at slot "a" or "b"
    next_match_id = Column(
        UUID(as_uuid=True),
        ForeignKey("cohort_tournament_matches.id", ondelete="SET NULL"),
        nullable=True,
    )
    next_match_slot = Column(String(8), nullable=True)

    # "scheduled" | "live" | "paused" | "completed"
    status = Column(String(24), nullable=False, default="scheduled", server_default="scheduled")
    duration_seconds = Column(Integer, nullable=False, default=300, server_default="300")
    remaining_seconds = Column(Integer, nullable=False, default=300, server_default="300")
    timer_started_at = Column(DateTime(timezone=True), nullable=True)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    judged_by = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class CohortTournamentGoal(Base):
    """Timestamped goal event recorded during a live match."""

    __tablename__ = "cohort_tournament_goals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    match_id = Column(
        UUID(as_uuid=True),
        ForeignKey("cohort_tournament_matches.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    team_id = Column(
        UUID(as_uuid=True),
        ForeignKey("learner_teams.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    side = Column(String(4), nullable=False)  # "a" or "b"
    set_number = Column(Integer, nullable=False, default=1, server_default="1")
    elapsed_seconds = Column(Integer, nullable=False, default=0, server_default="0")
    remaining_seconds = Column(Integer, nullable=False, default=0, server_default="0")
    scored_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    recorded_by = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
