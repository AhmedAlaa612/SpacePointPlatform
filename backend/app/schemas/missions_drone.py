"""Pydantic schemas for Drone Bench (`kind = "drone"`) routes."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


DroneKit = Literal["aio", "bl", "br"]
DroneStepKey = Literal["basics", "electrical", "pcb", "mechanical", "software", "flight_lab"]


class DroneFlightLogIn(BaseModel):
    mission_id_key: str = Field(min_length=1, max_length=32)
    kit: DroneKit = "aio"
    passed: bool = False
    score: int = 0
    duration_s: float = 0.0
    metrics: dict = Field(default_factory=dict)
    telemetry_summary: list = Field(default_factory=list)


class DroneFlightLogOut(BaseModel):
    id: UUID
    mission_id_key: str
    kit: str
    passed: bool
    score: int
    duration_s: float
    metrics: dict = {}
    telemetry_summary: list = []
    logged_by: UUID | None = None
    created_at: datetime


class DroneRunPatchIn(BaseModel):
    active_kit: DroneKit | None = None
    bench_name: str | None = Field(default=None, max_length=160)
    active_step: DroneStepKey | None = None
    state: dict | None = None
    pcb_waived: bool | None = None
    points_earned: int | None = Field(default=None, ge=0)


class DroneRunStateOut(BaseModel):
    id: UUID
    attempt_id: UUID
    cohort_id: UUID | None = None
    mission_id: UUID
    variant_id: UUID
    attempt_status: str
    active_kit: str
    bench_name: str
    active_step: str
    state: dict = {}
    substeps_done: dict[str, dict[str, bool]] = {}
    steps_valid: dict[str, bool] = {}
    confirmed_steps: list[str] = []
    pcb_waived: bool = False
    points_earned: int = 0
    step_gates: dict[str, bool] = {}
    included_steps: dict[str, bool] = {}
    frozen_steps: list[str] = []
    flight_logs: list[DroneFlightLogOut] = []
    updated_at: datetime | None = None
    program_assignment_id: UUID | None = None


class DroneBriefingOut(BaseModel):
    mission_id: UUID
    mission_title: str
    mission_summary: str | None = None
    variant_id: UUID
    variant_label: str
    points: int
    team_policy: str


DroneMatchMode = Literal["team_vs_team", "individual_pickup"]
DroneMatchStatus = Literal["lobby", "live", "over"]
DroneMatchSide = Literal["A", "B"]
DroneMatchRole = Literal["S", "D"]


class DroneMatchCreateIn(BaseModel):
    cohort_id: UUID
    mode: DroneMatchMode = "team_vs_team"
    duration_s: int = Field(default=180, ge=60, le=300)


class DroneMatchJoinIn(BaseModel):
    side: DroneMatchSide = "A"
    role: DroneMatchRole = "S"
    callsign: str | None = Field(default=None, max_length=40)


class DroneMatchGoalIn(BaseModel):
    side: DroneMatchSide


class DroneMatchPlayerOut(BaseModel):
    id: UUID
    user_id: UUID
    team_id: UUID | None = None
    side: str
    role: str
    callsign: str
    goals: int
    joined_at: datetime


class DroneMatchOut(BaseModel):
    id: UUID
    cohort_id: UUID
    join_code: str
    mode: str
    status: str
    duration_s: int
    score_a: int
    score_b: int
    started_at: datetime | None = None
    ended_at: datetime | None = None
    created_at: datetime
    players: list[DroneMatchPlayerOut] = []
