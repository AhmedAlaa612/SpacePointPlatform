"""RocketLab mission persistence models (`kind = "rocketlab"`)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RocketLabRun(Base):
    """Per-attempt RocketLab state across all 7 curriculum modules."""

    __tablename__ = "rocketlab_runs"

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
    rocket_class: Mapped[str] = mapped_column(String(16), nullable=False, default="water")
    rocket_name: Mapped[str] = mapped_column(String(160), nullable=False, default="SpacePoint Rocket")
    active_step: Mapped[str] = mapped_column(String(32), nullable=False, default="basics")
    design_state: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    substeps_done: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    steps_valid: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    confirmed_steps: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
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


class RocketLabFlightRun(Base):
    """Simulated launch or Race 2 Space hot/cold test run logged during a RocketLab attempt."""

    __tablename__ = "rocketlab_flight_runs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("rocketlab_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    run_kind: Mapped[str] = mapped_column(String(24), nullable=False, default="flight_campaign", index=True)
    rocket_class: Mapped[str] = mapped_column(String(16), nullable=False, default="water")
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    max_alt_m: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    max_vel_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    max_mach: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    apogee_t_s: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    stability_cal: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    peak_thrust_n: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_impulse_ns: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    anomalies: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    predictions: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    telemetry_summary: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    logged_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc),
    )
