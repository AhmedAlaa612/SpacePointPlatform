"""Drone Bench mission persistence models (`kind = "drone"`)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DroneBenchRun(Base):
    """Per-attempt Drone Bench state (kits, wiring, PCB, mechanical, software, basics)."""

    __tablename__ = "drone_bench_runs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    attempt_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("mission_attempts.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    cohort_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cohorts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    active_kit: Mapped[str] = mapped_column(String(16), nullable=False, default="aio")
    bench_name: Mapped[str] = mapped_column(String(160), nullable=False, default="My Quadcopter")
    active_step: Mapped[str] = mapped_column(String(32), nullable=False, default="basics")
    state: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    substeps_done: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    steps_valid: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    confirmed_steps: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    pcb_waived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    points_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class DroneFlightLog(Base):
    """Individual flight or drone-soccer run recorded during a Drone Bench attempt."""

    __tablename__ = "drone_flight_logs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("drone_bench_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    mission_id_key: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    kit: Mapped[str] = mapped_column(String(16), nullable=False, default="aio")
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duration_s: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    metrics: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    telemetry_summary: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    logged_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc),
    )


class DroneSoccerMatch(Base):
    """Kahoot-style cohort live Drone Soccer match room + synchronized scoreboard."""

    __tablename__ = "drone_soccer_matches"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("cohorts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    join_code: Mapped[str] = mapped_column(String(12), nullable=False, unique=True, index=True)
    title: Mapped[str | None] = mapped_column(String(120), nullable=True)
    mode: Mapped[str] = mapped_column(String(32), nullable=False, default="team_vs_team")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="lobby")
    duration_s: Mapped[int] = mapped_column(Integer, nullable=False, default=180)
    max_per_side: Mapped[int] = mapped_column(Integer, nullable=False, default=3, server_default="3")
    handling: Mapped[str] = mapped_column(String(16), nullable=False, default="easy", server_default="easy")
    sensitivity: Mapped[float] = mapped_column(Float, nullable=False, default=1.0, server_default="1.0")
    score_a: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    score_b: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc),
    )


class DroneSoccerMatchPlayer(Base):
    """Roster entry for a student participating in a live Drone Soccer cohort match."""

    __tablename__ = "drone_soccer_match_players"
    __table_args__ = (UniqueConstraint("match_id", "user_id", name="uq_drone_soccer_match_player"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    match_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("drone_soccer_matches.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    team_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("learner_teams.id", ondelete="SET NULL"),
        nullable=True,
    )
    side: Mapped[str] = mapped_column(String(1), nullable=False, default="A")
    role: Mapped[str] = mapped_column(String(1), nullable=False, default="S")
    callsign: Mapped[str] = mapped_column(String(40), nullable=False, default="Pilot")
    goals: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc),
    )
