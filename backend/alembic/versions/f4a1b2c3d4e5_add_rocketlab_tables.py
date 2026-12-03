"""Add rocketlab_runs and rocketlab_flight_runs tables.

Revision ID: f4a1b2c3d4e5
Revises: f3a1b2c3d4e5
Create Date: 2026-12-03 15:15:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f4a1b2c3d4e5"
down_revision: Union[str, Sequence[str], None] = "f3a1b2c3d4e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "rocketlab_runs" not in tables:
        op.create_table(
            "rocketlab_runs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "attempt_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("mission_attempts.id", ondelete="CASCADE"),
                nullable=False,
                unique=True,
            ),
            sa.Column(
                "cohort_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("cohorts.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("rocket_class", sa.String(length=16), nullable=False, server_default="water"),
            sa.Column("rocket_name", sa.String(length=160), nullable=False, server_default="SpacePoint Rocket"),
            sa.Column("active_step", sa.String(length=32), nullable=False, server_default="basics"),
            sa.Column("design_state", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("substeps_done", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("steps_valid", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("confirmed_steps", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column("points_earned", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "updated_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_rocketlab_runs_attempt_id", "rocketlab_runs", ["attempt_id"])
        op.create_index("ix_rocketlab_runs_cohort_id", "rocketlab_runs", ["cohort_id"])

    if "rocketlab_flight_runs" not in tables:
        op.create_table(
            "rocketlab_flight_runs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "run_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("rocketlab_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("run_kind", sa.String(length=24), nullable=False, server_default="flight_campaign"),
            sa.Column("rocket_class", sa.String(length=16), nullable=False, server_default="water"),
            sa.Column("passed", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("max_alt_m", sa.Float(), nullable=False, server_default="0"),
            sa.Column("max_vel_ms", sa.Float(), nullable=False, server_default="0"),
            sa.Column("max_mach", sa.Float(), nullable=False, server_default="0"),
            sa.Column("apogee_t_s", sa.Float(), nullable=False, server_default="0"),
            sa.Column("stability_cal", sa.Float(), nullable=False, server_default="0"),
            sa.Column("peak_thrust_n", sa.Float(), nullable=False, server_default="0"),
            sa.Column("total_impulse_ns", sa.Float(), nullable=False, server_default="0"),
            sa.Column("anomalies", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column("predictions", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("telemetry_summary", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column(
                "logged_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_rocketlab_flight_runs_run_id", "rocketlab_flight_runs", ["run_id"])
        op.create_index("ix_rocketlab_flight_runs_run_kind", "rocketlab_flight_runs", ["run_kind"])


def downgrade() -> None:
    op.drop_table("rocketlab_flight_runs")
    op.drop_table("rocketlab_runs")
