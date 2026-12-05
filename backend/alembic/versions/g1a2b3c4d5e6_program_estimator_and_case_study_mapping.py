"""program estimator and case study audience mapping

Revision ID: g1a2b3c4d5e6
Revises: f5a1b2c3d4e5
Create Date: 2026-12-04 20:30:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "g1a2b3c4d5e6"
down_revision = "f5a1b2c3d4e5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "website_audience_groups",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(64), nullable=False, unique=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("subtitle", sa.String(512), nullable=False, server_default=""),
        sa.Column("default_participants", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("default_age_group", sa.String(64), nullable=False, server_default="Mixed"),
        sa.Column(
            "goals",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_website_audience_groups_slug", "website_audience_groups", ["slug"])

    op.create_table(
        "website_estimator_programs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("tagline", sa.String(512), nullable=False, server_default=""),
        sa.Column("duration", sa.String(128), nullable=False, server_default=""),
        sa.Column("basis", sa.String(128), nullable=False, server_default="Per cohort"),
        sa.Column("pricing_mode", sa.String(32), nullable=False, server_default="fixed_cohort"),
        sa.Column("ladder_key", sa.String(64), nullable=True),
        sa.Column(
            "cohort_prices",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column("base_price", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("min_participants", sa.Integer(), nullable=False, server_default="15"),
        sa.Column("max_participants", sa.Integer(), nullable=False, server_default="300"),
        sa.Column("min_charge", sa.Integer(), nullable=True),
        sa.Column("min_cohorts_for_ladder", sa.Integer(), nullable=True),
        sa.Column("kit_ratio", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("kit_rule", sa.String(32), nullable=False, server_default="standard"),
        sa.Column("instructor_ratio", sa.Integer(), nullable=False, server_default="10"),
        sa.Column("min_instructors", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("instructor_rule", sa.String(32), nullable=False, server_default="standard"),
        sa.Column(
            "audience_slugs",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column(
            "default_location",
            sa.String(128),
            nullable=False,
            server_default="On-site at venue",
        ),
        sa.Column("display_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_website_estimator_programs_slug", "website_estimator_programs", ["slug"])

    op.create_table(
        "website_estimator_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("session_id", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("audience_slug", sa.String(64), nullable=True),
        sa.Column("goal_id", sa.String(64), nullable=True),
        sa.Column("program_slug", sa.String(64), nullable=True),
        sa.Column("participants", sa.Integer(), nullable=True),
        sa.Column("age_group", sa.String(64), nullable=True),
        sa.Column("cohorts", sa.Integer(), nullable=True),
        sa.Column("request_mode", sa.String(32), nullable=True),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_website_estimator_events_session_id", "website_estimator_events", ["session_id"])
    op.create_index("ix_website_estimator_events_event_type", "website_estimator_events", ["event_type"])
    op.create_index(
        "ix_website_estimator_events_audience_slug",
        "website_estimator_events",
        ["audience_slug"],
    )

    op.add_column(
        "website_case_studies",
        sa.Column(
            "audience_groups",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )
    op.add_column(
        "website_case_studies",
        sa.Column("mapped_program_slug", sa.String(64), nullable=True),
    )
    op.add_column(
        "website_case_studies",
        sa.Column("default_participants", sa.Integer(), nullable=True),
    )

    lead_cols = [
        ("reference_code", sa.String(32), True, None),
        ("request_mode", sa.String(32), True, None),
        ("contact_name", sa.String(255), True, None),
        ("organization_name", sa.String(255), True, None),
        ("phone", sa.String(64), True, None),
        ("audience_slug", sa.String(64), True, None),
        ("audience_label", sa.String(255), True, None),
        ("goal_text", sa.String(512), True, None),
        ("program_slug", sa.String(64), True, None),
        ("program_name", sa.String(255), True, None),
        ("participants", sa.Integer(), True, None),
        ("age_group", sa.String(64), True, None),
        ("language", sa.String(64), True, None),
        ("location_pref", sa.String(128), True, None),
        ("preferred_start", sa.String(64), True, None),
        ("schedule_pref", sa.String(128), True, None),
        ("cohorts", sa.Integer(), True, None),
        ("estimated_total_aed", sa.Integer(), True, None),
        ("per_participant_aed", sa.Integer(), True, None),
        ("estimated_list_total_aed", sa.Integer(), True, None),
        ("kits_needed", sa.Integer(), True, None),
        ("instructors_label", sa.String(128), True, None),
        ("session_id", sa.String(64), True, None),
        ("admin_notes", sa.Text(), True, None),
        ("snapshot", postgresql.JSONB(astext_type=sa.Text()), False, "{}"),
        ("updated_at", sa.DateTime(timezone=True), True, None),
    ]
    for name, col_type, nullable, server_default in lead_cols:
        op.add_column(
            "website_leads",
            sa.Column(name, col_type, nullable=nullable, server_default=server_default),
        )
    op.create_index("ix_website_leads_reference_code", "website_leads", ["reference_code"], unique=True)
    op.create_index("ix_website_leads_audience_slug", "website_leads", ["audience_slug"])


def downgrade() -> None:
    op.drop_index("ix_website_leads_audience_slug", table_name="website_leads")
    op.drop_index("ix_website_leads_reference_code", table_name="website_leads")
    for name in [
        "updated_at",
        "snapshot",
        "admin_notes",
        "session_id",
        "instructors_label",
        "kits_needed",
        "estimated_list_total_aed",
        "per_participant_aed",
        "estimated_total_aed",
        "cohorts",
        "schedule_pref",
        "preferred_start",
        "location_pref",
        "language",
        "age_group",
        "participants",
        "program_name",
        "program_slug",
        "goal_text",
        "audience_label",
        "audience_slug",
        "phone",
        "organization_name",
        "contact_name",
        "request_mode",
        "reference_code",
    ]:
        op.drop_column("website_leads", name)

    op.drop_column("website_case_studies", "default_participants")
    op.drop_column("website_case_studies", "mapped_program_slug")
    op.drop_column("website_case_studies", "audience_groups")

    op.drop_table("website_estimator_events")
    op.drop_table("website_estimator_programs")
    op.drop_table("website_audience_groups")
