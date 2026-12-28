"""add kit template photos, kit handover tables, and lms kit_handover fields

Revision ID: d0a1b2c3d4e5
Revises: c9f0a1b2c3d4
Create Date: 2026-12-28 11:25:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d0a1b2c3d4e5"
down_revision = "c9f0a1b2c3d4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kit_template_photos",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "template_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("kit_templates.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("caption", sa.String(length=160), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("image_bucket", sa.String(length=64), nullable=False),
        sa.Column("image_path", sa.String(length=512), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_kit_template_photos_template_id", "kit_template_photos", ["template_id"])

    op.add_column(
        "lms_program_items",
        sa.Column(
            "kit_template_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("kit_templates.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "lms_program_items",
        sa.Column("kit_allow_datasheets", sa.Boolean(), nullable=False, server_default="true"),
    )

    op.create_table(
        "cohort_kit_allocations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "cohort_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohorts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "kit_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("kits.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "team_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("learner_teams.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "assigned_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("current_state", sa.String(length=16), nullable=False, server_default="ok"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_cohort_kit_allocations_cohort_id", "cohort_kit_allocations", ["cohort_id"])
    op.create_index("ix_cohort_kit_allocations_kit_id", "cohort_kit_allocations", ["kit_id"])
    op.create_index("ix_cohort_kit_allocations_team_id", "cohort_kit_allocations", ["team_id"])
    op.create_index("ix_cohort_kit_allocations_user_id", "cohort_kit_allocations", ["user_id"])
    op.create_index(
        "uq_cohort_kit_alloc_team",
        "cohort_kit_allocations",
        ["cohort_id", "team_id"],
        unique=True,
        postgresql_where=sa.text("team_id IS NOT NULL"),
    )
    op.create_index(
        "uq_cohort_kit_alloc_user",
        "cohort_kit_allocations",
        ["cohort_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )

    op.create_table(
        "kit_handover_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "allocation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohort_kit_allocations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "cohort_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohorts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "kit_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("kits.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "program_item_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("lms_program_items.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("event_type", sa.String(length=24), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column(
            "photos",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "logged_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("ops_resolution", sa.String(length=24), nullable=True),
        sa.Column("ops_note", sa.Text(), nullable=True),
        sa.Column(
            "ops_resolved_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("ops_resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_kit_handover_logs_allocation_id", "kit_handover_logs", ["allocation_id"])
    op.create_index("ix_kit_handover_logs_cohort_id", "kit_handover_logs", ["cohort_id"])
    op.create_index("ix_kit_handover_logs_kit_id", "kit_handover_logs", ["kit_id"])
    op.create_index("ix_kit_handover_logs_program_item_id", "kit_handover_logs", ["program_item_id"])


def downgrade() -> None:
    op.drop_index("ix_kit_handover_logs_program_item_id", table_name="kit_handover_logs")
    op.drop_index("ix_kit_handover_logs_kit_id", table_name="kit_handover_logs")
    op.drop_index("ix_kit_handover_logs_cohort_id", table_name="kit_handover_logs")
    op.drop_index("ix_kit_handover_logs_allocation_id", table_name="kit_handover_logs")
    op.drop_table("kit_handover_logs")

    op.drop_index("uq_cohort_kit_alloc_user", table_name="cohort_kit_allocations")
    op.drop_index("uq_cohort_kit_alloc_team", table_name="cohort_kit_allocations")
    op.drop_index("ix_cohort_kit_allocations_user_id", table_name="cohort_kit_allocations")
    op.drop_index("ix_cohort_kit_allocations_team_id", table_name="cohort_kit_allocations")
    op.drop_index("ix_cohort_kit_allocations_kit_id", table_name="cohort_kit_allocations")
    op.drop_index("ix_cohort_kit_allocations_cohort_id", table_name="cohort_kit_allocations")
    op.drop_table("cohort_kit_allocations")

    op.drop_column("lms_program_items", "kit_allow_datasheets")
    op.drop_column("lms_program_items", "kit_template_id")

    op.drop_index("ix_kit_template_photos_template_id", table_name="kit_template_photos")
    op.drop_table("kit_template_photos")
