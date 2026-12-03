"""Add drone_bench_runs and drone_flight_logs tables.

Revision ID: f3a1b2c3d4e5
Revises: e7a3c5b91d24
Create Date: 2026-12-03 14:52:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f3a1b2c3d4e5"
down_revision: Union[str, Sequence[str], None] = "e7a3c5b91d24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "drone_bench_runs" not in tables:
        op.create_table(
            "drone_bench_runs",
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
            sa.Column("active_kit", sa.String(length=16), nullable=False, server_default="aio"),
            sa.Column("bench_name", sa.String(length=160), nullable=False, server_default="My Quadcopter"),
            sa.Column("active_step", sa.String(length=32), nullable=False, server_default="basics"),
            sa.Column("state", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("substeps_done", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("steps_valid", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("confirmed_steps", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column("pcb_waived", sa.Boolean(), nullable=False, server_default="false"),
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
        op.create_index("ix_drone_bench_runs_attempt_id", "drone_bench_runs", ["attempt_id"], unique=True)
        op.create_index("ix_drone_bench_runs_cohort_id", "drone_bench_runs", ["cohort_id"])

    if "drone_flight_logs" not in tables:
        op.create_table(
            "drone_flight_logs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "run_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("drone_bench_runs.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("mission_id_key", sa.String(length=32), nullable=False),
            sa.Column("kit", sa.String(length=16), nullable=False, server_default="aio"),
            sa.Column("passed", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("score", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("duration_s", sa.Float(), nullable=False, server_default="0"),
            sa.Column("metrics", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("telemetry_summary", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column(
                "logged_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        )
        op.create_index("ix_drone_flight_logs_run_id", "drone_flight_logs", ["run_id"])
        op.create_index("ix_drone_flight_logs_mission_id_key", "drone_flight_logs", ["mission_id_key"])


def downgrade() -> None:
    op.drop_table("drone_flight_logs")
    op.drop_table("drone_bench_runs")
