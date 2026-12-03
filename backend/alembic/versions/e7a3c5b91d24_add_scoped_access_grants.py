"""add scoped_access_grants table and backfill cohort_lms_editors

Revision ID: e7a3c5b91d24
Revises: c0a1b2d3e4f5
Create Date: 2026-12-03 14:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "e7a3c5b91d24"
down_revision: Union[str, Sequence[str], None] = "c0a1b2d3e4f5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "scoped_access_grants",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("program_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("cohort_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("mode", sa.String(length=24), server_default="lms", nullable=False),
        sa.Column("can_author_courses", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(program_id IS NOT NULL AND cohort_id IS NULL) OR (program_id IS NULL AND cohort_id IS NOT NULL)",
            name="ck_scoped_access_grants_single_target",
        ),
        sa.CheckConstraint("mode IN ('lms', 'operations')", name="ck_scoped_access_grants_mode"),
        sa.ForeignKeyConstraint(["cohort_id"], ["cohorts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["program_id"], ["programs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_scoped_access_grants_cohort_id", "scoped_access_grants", ["cohort_id"], unique=False)
    op.create_index("ix_scoped_access_grants_program_id", "scoped_access_grants", ["program_id"], unique=False)
    op.create_index("ix_scoped_access_grants_user_id", "scoped_access_grants", ["user_id"], unique=False)
    op.create_index(
        "uq_scoped_access_grants_program_user",
        "scoped_access_grants",
        ["program_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("program_id IS NOT NULL"),
    )
    op.create_index(
        "uq_scoped_access_grants_cohort_user",
        "scoped_access_grants",
        ["cohort_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("cohort_id IS NOT NULL"),
    )

    op.execute(
        """
        INSERT INTO scoped_access_grants (
            id, user_id, program_id, cohort_id, mode, can_author_courses,
            created_by_user_id, created_at, updated_at
        )
        SELECT
            id, user_id, NULL, cohort_id, 'lms', false,
            created_by_user_id, created_at, created_at
        FROM cohort_lms_editors
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("uq_scoped_access_grants_cohort_user", table_name="scoped_access_grants")
    op.drop_index("uq_scoped_access_grants_program_user", table_name="scoped_access_grants")
    op.drop_index("ix_scoped_access_grants_user_id", table_name="scoped_access_grants")
    op.drop_index("ix_scoped_access_grants_program_id", table_name="scoped_access_grants")
    op.drop_index("ix_scoped_access_grants_cohort_id", table_name="scoped_access_grants")
    op.drop_table("scoped_access_grants")
