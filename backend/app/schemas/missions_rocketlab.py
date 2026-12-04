"""Pydantic schemas for RocketLab (`kind = "rocketlab"`) routes."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


RocketClass = Literal["water", "model", "hpr"]
RocketStepKey = Literal[
    "basics",
    "dynamics",
    "propulsion_lab",
    "engines_vehicles",
    "vehicle_design",
    "flight_campaign",
    "r2s",
]
RocketFlightKind = Literal["flight_campaign", "r2s_cold", "r2s_hot", "propulsion_sim", "orbit"]


class RocketLabFlightIn(BaseModel):
    run_kind: RocketFlightKind = "flight_campaign"
    rocket_class: RocketClass = "water"
    passed: bool = False
    max_alt_m: float = 0.0
    max_vel_ms: float = 0.0
    max_mach: float = 0.0
    apogee_t_s: float = 0.0
    stability_cal: float = 0.0
    peak_thrust_n: float = 0.0
    total_impulse_ns: float = 0.0
    anomalies: list = Field(default_factory=list)
    predictions: dict = Field(default_factory=dict)
    telemetry_summary: list = Field(default_factory=list)


class RocketLabFlightOut(BaseModel):
    id: UUID
    run_kind: str
    rocket_class: str
    passed: bool
    max_alt_m: float
    max_vel_ms: float
    max_mach: float
    apogee_t_s: float
    stability_cal: float
    peak_thrust_n: float
    total_impulse_ns: float
    anomalies: list = []
    predictions: dict = {}
    telemetry_summary: list = []
    logged_by: UUID | None = None
    created_at: datetime


class RocketLabPatchIn(BaseModel):
    rocket_class: RocketClass | None = None
    rocket_name: str | None = Field(default=None, max_length=160)
    active_step: RocketStepKey | None = None
    design_state: dict | None = None
    points_earned: int | None = Field(default=None, ge=0)


class RocketLabStateOut(BaseModel):
    id: UUID
    attempt_id: UUID
    mission_id: UUID
    variant_id: UUID
    attempt_status: str
    rocket_class: str
    rocket_name: str
    active_step: str
    design_state: dict = {}
    substeps_done: dict[str, dict[str, bool]] = {}
    steps_valid: dict[str, bool] = {}
    confirmed_steps: list[str] = []
    points_earned: int = 0
    step_gates: dict[str, bool] = {}
    included_steps: dict[str, bool] = {}
    frozen_steps: list[str] = []
    flight_runs: list[RocketLabFlightOut] = []
    updated_at: datetime | None = None
    program_assignment_id: UUID | None = None


class RocketLabBriefingOut(BaseModel):
    mission_id: UUID
    mission_title: str
    mission_summary: str | None = None
    variant_id: UUID
    variant_label: str
    points: int
    team_policy: str
