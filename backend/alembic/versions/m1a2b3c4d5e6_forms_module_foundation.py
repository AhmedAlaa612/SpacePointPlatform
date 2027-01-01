"""Create standalone forms_module foundation tables

Revision ID: m1a2b3c4d5e6
Revises: k7b8c9d0e1f2
Create Date: 2027-01-01 16:35:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "m1a2b3c4d5e6"
down_revision = "k7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "forms_forms",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("slug", sa.String(128), nullable=False, unique=True),
        sa.Column("title", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("description", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("status", sa.String(24), nullable=False, server_default="draft"),
        sa.Column("presentation_style", sa.String(24), nullable=False, server_default="classic"),
        sa.Column("language_mode", sa.String(16), nullable=False, server_default="both"),
        sa.Column("default_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("draft_schema", postgresql.JSONB, nullable=False, server_default=sa.text("'{\"schema_version\": 1, \"blocks\": []}'::jsonb")),
        sa.Column("theme", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("settings", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("published_version_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_forms_forms_tenant_id", "forms_forms", ["tenant_id"])
    op.create_index("ix_forms_forms_created_by_id", "forms_forms", ["created_by_id"])
    op.create_index("ix_forms_forms_slug", "forms_forms", ["slug"])
    op.create_index("ix_forms_forms_status", "forms_forms", ["status"])
    op.create_index("ix_forms_forms_deleted_at", "forms_forms", ["deleted_at"])

    op.create_table(
        "forms_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "form_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_forms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version_number", sa.Integer, nullable=False),
        sa.Column("schema_snapshot", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("theme_snapshot", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("settings_snapshot", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("published_by_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("form_id", "version_number", name="uq_forms_versions_form_num"),
    )
    op.create_index("ix_forms_versions_form_id", "forms_versions", ["form_id"])

    op.create_foreign_key(
        "fk_forms_published_version",
        "forms_forms",
        "forms_versions",
        ["published_version_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "forms_submissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "form_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_forms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "form_version_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_versions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("respondent_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="completed"),
        sa.Column("resume_token", sa.String(128), nullable=True, unique=True),
        sa.Column("submitted_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("answers", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("computed", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("metadata", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_forms_submissions_form_id", "forms_submissions", ["form_id"])
    op.create_index("ix_forms_submissions_form_version_id", "forms_submissions", ["form_version_id"])
    op.create_index("ix_forms_submissions_tenant_id", "forms_submissions", ["tenant_id"])
    op.create_index("ix_forms_submissions_status", "forms_submissions", ["status"])
    op.create_index("ix_forms_submissions_submitted_at", "forms_submissions", ["submitted_at"])
    op.create_index("ix_forms_submissions_form_submitted", "forms_submissions", ["form_id", "submitted_at"])

    op.create_table(
        "forms_templates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tenant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_by_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("description", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("category", sa.String(64), nullable=False, server_default="general"),
        sa.Column("presentation_style", sa.String(24), nullable=False, server_default="classic"),
        sa.Column("language_mode", sa.String(16), nullable=False, server_default="both"),
        sa.Column("default_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("schema_snapshot", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("theme", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("settings", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("is_featured", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_forms_templates_tenant_id", "forms_templates", ["tenant_id"])
    op.create_index("ix_forms_templates_category", "forms_templates", ["category"])

    op.create_table(
        "forms_views",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "form_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_forms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("session_key", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(24), nullable=False),
        sa.Column("block_id", sa.String(64), nullable=True),
        sa.Column("language", sa.String(8), nullable=True),
        sa.Column("utm_source", sa.String(128), nullable=True),
        sa.Column("utm_medium", sa.String(128), nullable=True),
        sa.Column("utm_campaign", sa.String(128), nullable=True),
        sa.Column("referrer", sa.String(512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_forms_views_form_id", "forms_views", ["form_id"])
    op.create_index("ix_forms_views_session_key", "forms_views", ["session_key"])
    op.create_index("ix_forms_views_event_type", "forms_views", ["event_type"])
    op.create_index("ix_forms_views_created_at", "forms_views", ["created_at"])
    op.create_index("ix_forms_views_form_event_created", "forms_views", ["form_id", "event_type", "created_at"])

    op.create_table(
        "forms_delivery_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "form_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_forms.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "submission_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("forms_submissions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("job_type", sa.String(48), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="pending"),
        sa.Column("payload", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text, nullable=True),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_forms_delivery_jobs_form_id", "forms_delivery_jobs", ["form_id"])
    op.create_index("ix_forms_delivery_jobs_submission_id", "forms_delivery_jobs", ["submission_id"])
    op.create_index("ix_forms_delivery_jobs_status_next", "forms_delivery_jobs", ["status", "next_run_at"])


def downgrade() -> None:
    op.drop_table("forms_delivery_jobs")
    op.drop_table("forms_views")
    op.drop_table("forms_templates")
    op.drop_table("forms_submissions")
    op.drop_constraint("fk_forms_published_version", "forms_forms", type_="foreignkey")
    op.drop_table("forms_versions")
    op.drop_table("forms_forms")
