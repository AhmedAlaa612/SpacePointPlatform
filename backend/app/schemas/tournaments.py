"""Pydantic schemas for Cohort Tournament Management (Cup & League)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


TournamentFormat = Literal["cup", "league"]
TournamentStatus = Literal["draft", "active", "completed"]
MatchStatus = Literal["scheduled", "live", "paused", "completed"]
GoalSide = Literal["a", "b"]


class TournamentCreateIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    format: TournamentFormat = "league"
    match_duration_seconds: int = Field(default=120, ge=30, le=3600)
    sets_per_match: int = Field(default=2, ge=1, le=5)
    tiebreaker_duration_seconds: int = Field(default=60, ge=15, le=1800)
    points_win: int = Field(default=3, ge=0, le=100)
    points_draw: int = Field(default=1, ge=0, le=100)
    points_loss: int = Field(default=0, ge=0, le=100)
    rubric_criterion_key: str | None = Field(default=None, max_length=64)
    rank_points_config: dict[str, float] = Field(default_factory=dict)
    excluded_team_ids: list[uuid.UUID] = Field(default_factory=list)


class TournamentUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    format: TournamentFormat | None = None
    match_duration_seconds: int | None = Field(default=None, ge=30, le=3600)
    sets_per_match: int | None = Field(default=None, ge=1, le=5)
    tiebreaker_duration_seconds: int | None = Field(default=None, ge=15, le=1800)
    points_win: int | None = Field(default=None, ge=0, le=100)
    points_draw: int | None = Field(default=None, ge=0, le=100)
    points_loss: int | None = Field(default=None, ge=0, le=100)
    rubric_criterion_key: str | None = Field(default=None, max_length=64)
    clear_rubric_criterion: bool = False
    rank_points_config: dict[str, float] | None = None
    excluded_team_ids: list[uuid.UUID] | None = None
    status: TournamentStatus | None = None


class TournamentSummaryOut(BaseModel):
    id: uuid.UUID
    cohort_id: uuid.UUID
    name: str
    format: TournamentFormat
    match_duration_seconds: int
    sets_per_match: int = 1
    tiebreaker_duration_seconds: int = 60
    points_win: int
    points_draw: int
    points_loss: int
    rubric_criterion_key: str | None = None
    rank_points_config: dict[str, float] = Field(default_factory=dict)
    excluded_team_ids: list[uuid.UUID] = Field(default_factory=list)
    status: TournamentStatus
    total_matches: int = 0
    completed_matches: int = 0
    live_matches: int = 0
    created_at: datetime
    updated_at: datetime


class TournamentTeamOptionOut(BaseModel):
    id: uuid.UUID
    name: str
    roster_team_id: str | None = None
    is_observer: bool = False


class TournamentGoalOut(BaseModel):
    id: uuid.UUID
    match_id: uuid.UUID
    team_id: uuid.UUID
    team_name: str
    side: GoalSide
    set_number: int = 1
    elapsed_seconds: int
    remaining_seconds: int
    scored_at: datetime


class TournamentSetScoreOut(BaseModel):
    set_number: int = Field(..., ge=1, le=10)
    is_tiebreaker: bool = False
    score_a: int = Field(default=0, ge=0, le=999)
    score_b: int = Field(default=0, ge=0, le=999)
    winner_side: Literal["a", "b", "draw"] | None = None
    status: MatchStatus = "scheduled"


class TournamentMatchOut(BaseModel):
    id: uuid.UUID
    tournament_id: uuid.UUID
    round_number: int
    round_label: str
    match_order: int
    is_third_place: bool
    team_a_id: uuid.UUID | None = None
    team_a_name: str | None = None
    team_b_id: uuid.UUID | None = None
    team_b_name: str | None = None
    score_a: int
    score_b: int
    current_set: int = 1
    sets_data: list[TournamentSetScoreOut] = Field(default_factory=list)
    winner_team_id: uuid.UUID | None = None
    next_match_id: uuid.UUID | None = None
    next_match_slot: str | None = None
    status: MatchStatus
    duration_seconds: int
    remaining_seconds: int
    effective_remaining_seconds: int
    timer_started_at: datetime | None = None
    started_at: datetime | None = None
    ended_at: datetime | None = None
    goals: list[TournamentGoalOut] = Field(default_factory=list)


class TournamentStandingRowOut(BaseModel):
    rank: int
    team_id: uuid.UUID
    team_name: str
    played: int
    won: int
    drawn: int
    lost: int
    goals_for: int
    goals_against: int
    goal_diff: int
    sets_won: int = 0
    sets_lost: int = 0
    set_diff: int = 0
    points: int
    competition_points: float | None = None


class TournamentPodiumEntryOut(BaseModel):
    rank: int
    team_id: uuid.UUID
    team_name: str
    competition_points: float | None = None


class TournamentPodiumOut(BaseModel):
    # "none" | "winner_only" | "full"
    mode: Literal["none", "winner_only", "full"] = "none"
    first: TournamentPodiumEntryOut | None = None
    second: TournamentPodiumEntryOut | None = None
    third: TournamentPodiumEntryOut | None = None


class TournamentRubricCriterionOptionOut(BaseModel):
    key: str
    label: str
    max_points: int
    scored_by: str


class TournamentDetailOut(BaseModel):
    tournament: TournamentSummaryOut
    teams: list[TournamentTeamOptionOut]
    matches: list[TournamentMatchOut]
    standings: list[TournamentStandingRowOut]
    podium: TournamentPodiumOut
    rubric_criteria: list[TournamentRubricCriterionOptionOut] = Field(default_factory=list)
    played_pairs: list[list[str]] = Field(default_factory=list)


class GenerateCupBracketIn(BaseModel):
    team_ids: list[uuid.UUID] = Field(default_factory=list)
    include_third_place: bool = False
    shuffle_teams: bool = True
    reset: bool = True


class GenerateLeagueRoundsIn(BaseModel):
    num_rounds: int = Field(default=1, ge=1, le=20)
    team_ids: list[uuid.UUID] = Field(default_factory=list)


class MatchPairingIn(BaseModel):
    team_a_id: uuid.UUID
    team_b_id: uuid.UUID


class AddRoundMatchesIn(BaseModel):
    round_number: int | None = Field(default=None, ge=1)
    round_label: str | None = Field(default=None, max_length=64)
    pairings: list[MatchPairingIn] = Field(..., min_length=1)


class AddManualMatchIn(BaseModel):
    round_number: int = Field(default=1, ge=1)
    round_label: str | None = Field(default=None, max_length=64)
    team_a_id: uuid.UUID | None = None
    team_b_id: uuid.UUID | None = None
    duration_seconds: int | None = Field(default=None, ge=30, le=3600)
    is_third_place: bool = False


class OpsEditMatchIn(BaseModel):
    round_label: str | None = Field(default=None, max_length=64)
    team_a_id: uuid.UUID | None = None
    team_b_id: uuid.UUID | None = None
    clear_team_a: bool = False
    clear_team_b: bool = False
    score_a: int | None = Field(default=None, ge=0, le=999)
    score_b: int | None = Field(default=None, ge=0, le=999)
    sets_data: list[TournamentSetScoreOut] | None = None
    current_set: int | None = Field(default=None, ge=1, le=10)
    status: MatchStatus | None = None
    winner_team_id: uuid.UUID | None = None
    clear_winner: bool = False
    duration_seconds: int | None = Field(default=None, ge=30, le=3600)


class MatchGoalActionIn(BaseModel):
    side: GoalSide


class MatchEndIn(BaseModel):
    winner_team_id: uuid.UUID | None = None


class MatchExtraTimeIn(BaseModel):
    extra_seconds: int = Field(..., ge=15, le=1800)


class ApplyRubricResultOut(BaseModel):
    criterion_key: str
    criterion_label: str
    updated_teams: int
    scores_applied: dict[str, float]
