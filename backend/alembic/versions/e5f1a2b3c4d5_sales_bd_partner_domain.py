"""Business Development Partner & Sales CRM domain.

Revision ID: e5f1a2b3c4d5
Revises: d4e9f2a7c8b1
Create Date: 2026-12-17 22:45:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "e5f1a2b3c4d5"
down_revision = "d4e9f2a7c8b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'bd_partner'")

    # ── Shared catalog & Spine extensions ─────────────────────────────────────
    op.execute(
        "ALTER TABLE website_programs "
        "ADD COLUMN IF NOT EXISTS show_on_website BOOLEAN NOT NULL DEFAULT TRUE"
    )
    op.execute(
        "ALTER TABLE website_programs "
        "ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE"
    )
    op.execute(
        "ALTER TABLE website_programs "
        "ADD COLUMN IF NOT EXISTS commission_category_key VARCHAR(64)"
    )

    op.execute("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS website_url VARCHAR(512)")
    op.execute("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS website_domain VARCHAR(255)")
    op.execute(
        "ALTER TABLE organizations "
        "ADD COLUMN IF NOT EXISTS aliases JSONB NOT NULL DEFAULT '[]'::jsonb"
    )
    op.execute(
        "ALTER TABLE organizations "
        "ADD COLUMN IF NOT EXISTS parent_organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL"
    )
    op.execute("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS source VARCHAR(64)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_organizations_website_domain ON organizations (website_domain)"
    )

    op.execute("ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source VARCHAR(64)")

    # ── Partner profiles & dedicated onboarding ───────────────────────────────
    op.create_table(
        "sales_partner_profiles",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "onboarding_status",
            sa.String(length=32),
            nullable=False,
            server_default="in_progress",
        ),
        sa.Column(
            "partner_status",
            sa.String(length=32),
            nullable=False,
            server_default="active",
        ),
        sa.Column("default_track_key", sa.String(length=64), nullable=True),
        sa.Column("active_cap_override", sa.Integer(), nullable=True),
        sa.Column("agreement_signed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signed_agreement_path", sa.Text(), nullable=True),
        sa.Column("country", sa.String(length=100), nullable=True),
        sa.Column("bio_notes", sa.Text(), nullable=True),
        sa.Column("admin_notes", sa.Text(), nullable=True),
        sa.Column("reviewed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewed_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("user_id"),
    )
    op.create_index(
        "ix_sales_partner_profiles_onboarding_status",
        "sales_partner_profiles",
        ["onboarding_status"],
    )
    op.create_index(
        "ix_sales_partner_profiles_partner_status",
        "sales_partner_profiles",
        ["partner_status"],
    )

    op.create_table(
        "sales_onboarding_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("item_type", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("duration_label", sa.String(length=64), nullable=True),
        sa.Column(
            "config",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "is_required", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column(
            "is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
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
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "sales_onboarding_submissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("item_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "status", sa.String(length=24), nullable=False, server_default="pending"
        ),
        sa.Column("score_pct", sa.Integer(), nullable=True),
        sa.Column(
            "response",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("reviewer_notes", sa.Text(), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["item_id"], ["sales_onboarding_items.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "item_id", name="uq_sales_onboarding_submission_user_item"
        ),
    )
    op.create_index(
        "ix_sales_onboarding_submissions_user_id",
        "sales_onboarding_submissions",
        ["user_id"],
    )
    op.create_index(
        "ix_sales_onboarding_submissions_item_id",
        "sales_onboarding_submissions",
        ["item_id"],
    )

    # ── Configurable stages & resources ───────────────────────────────────────
    op.create_table(
        "sales_pipeline_stages",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=128), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "partner_can_set", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column(
            "is_terminal", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column(
            "is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("key"),
    )
    op.create_index("ix_sales_pipeline_stages_key", "sales_pipeline_stages", ["key"])

    op.create_table(
        "sales_resources",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False, server_default="material"),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=True),
        sa.Column("format_label", sa.String(length=32), nullable=True),
        sa.Column(
            "body_items",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("bucket", sa.String(length=64), nullable=True),
        sa.Column("file_path", sa.Text(), nullable=True),
        sa.Column("external_url", sa.Text(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")
        ),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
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
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sales_resources_kind", "sales_resources", ["kind"])

    # ── Leads, offerings & assignments ────────────────────────────────────────
    op.create_table(
        "sales_leads",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="Team"),
        sa.Column("website_lead_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("primary_contact_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("submitted_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("internal_owner_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("requested_track_key", sa.String(length=64), nullable=True),
        sa.Column("org_name", sa.String(length=255), nullable=False),
        sa.Column("org_type", sa.String(length=64), nullable=False),
        sa.Column("country", sa.String(length=100), nullable=False),
        sa.Column("website_url", sa.String(length=512), nullable=True),
        sa.Column("website_domain", sa.String(length=255), nullable=True),
        sa.Column("contact_name", sa.String(length=255), nullable=True),
        sa.Column("contact_email", sa.String(length=255), nullable=True),
        sa.Column("contact_phone", sa.String(length=64), nullable=True),
        sa.Column(
            "pool_status",
            sa.String(length=32),
            nullable=False,
            server_default="pending_approval",
        ),
        sa.Column(
            "stage_key", sa.String(length=64), nullable=False, server_default="target_id"
        ),
        sa.Column("priority", sa.String(length=8), nullable=False, server_default="B"),
        sa.Column(
            "estimated_value_aed",
            sa.Numeric(precision=12, scale=2),
            nullable=False,
            server_default="0",
        ),
        sa.Column("business_case", sa.Text(), nullable=True),
        sa.Column("existing_connection", sa.String(length=255), nullable=True),
        sa.Column(
            "is_anonymized_in_pool",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("pool_label", sa.String(length=255), nullable=True),
        sa.Column("pool_fit_summary", sa.Text(), nullable=True),
        sa.Column("loss_reason", sa.String(length=128), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["website_lead_id"], ["website_leads.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["primary_contact_id"], ["contacts.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["submitted_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["internal_owner_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sales_leads_source", "sales_leads", ["source"])
    op.create_index("ix_sales_leads_organization_id", "sales_leads", ["organization_id"])
    op.create_index(
        "ix_sales_leads_primary_contact_id", "sales_leads", ["primary_contact_id"]
    )
    op.create_index(
        "ix_sales_leads_submitted_by_user_id", "sales_leads", ["submitted_by_user_id"]
    )
    op.create_index("ix_sales_leads_website_domain", "sales_leads", ["website_domain"])
    op.create_index("ix_sales_leads_pool_status", "sales_leads", ["pool_status"])
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_leads_website_lead_id "
        "ON sales_leads (website_lead_id) WHERE website_lead_id IS NOT NULL"
    )

    op.execute(
        "ALTER TABLE commercial_documents "
        "ADD COLUMN IF NOT EXISTS sales_lead_id UUID"
    )
    op.execute(
        "ALTER TABLE commercial_documents "
        "DROP CONSTRAINT IF EXISTS fk_commercial_documents_sales_lead_id"
    )
    op.create_foreign_key(
        "fk_commercial_documents_sales_lead_id",
        "commercial_documents",
        "sales_leads",
        ["sales_lead_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_commercial_documents_sales_lead_id "
        "ON commercial_documents (sales_lead_id)"
    )

    op.create_table(
        "sales_lead_offerings",
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("website_program_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["website_program_id"], ["website_programs.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("lead_id", "website_program_id"),
    )

    op.create_table(
        "sales_assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("partner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("intake_source", sa.String(length=32), nullable=False),
        sa.Column("track_key", sa.String(length=64), nullable=False),
        sa.Column(
            "commission_rate_pct",
            sa.Numeric(precision=5, scale=2),
            nullable=False,
            server_default="5.00",
        ),
        sa.Column(
            "status", sa.String(length=24), nullable=False, server_default="requested"
        ),
        sa.Column("close_outcome", sa.String(length=32), nullable=True),
        sa.Column("request_note", sa.Text(), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("approved_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("first_outreach_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_update_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("extension_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sla_warned_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["partner_user_id"], ["users.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["approved_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_sales_assignments_lead_id", "sales_assignments", ["lead_id"])
    op.create_index(
        "ix_sales_assignments_partner_user_id",
        "sales_assignments",
        ["partner_user_id"],
    )
    op.create_index("ix_sales_assignments_status", "sales_assignments", ["status"])
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_assignments_one_ongoing_per_lead "
        "ON sales_assignments (lead_id) WHERE status = 'ongoing'"
    )

    op.create_table(
        "sales_lead_activities",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("assignment_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_name", sa.String(length=255), nullable=False),
        sa.Column("event_type", sa.String(length=48), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "is_internal", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["sales_assignments.id"],
            ondelete="SET NULL",
            name="fk_sales_lead_activities_assignment_id",
        ),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_sales_lead_activities_lead_id", "sales_lead_activities", ["lead_id"]
    )
    op.create_index(
        "ix_sales_lead_activities_created_at", "sales_lead_activities", ["created_at"]
    )

    op.create_table(
        "sales_assignment_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("assignment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("request_type", sa.String(length=24), nullable=False),
        sa.Column("category", sa.String(length=64), nullable=True),
        sa.Column(
            "status", sa.String(length=24), nullable=False, server_default="open"
        ),
        sa.Column("requested_days", sa.Integer(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("response_text", sa.Text(), nullable=True),
        sa.Column("requested_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("resolved_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"], ["sales_assignments.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["requested_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resolved_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_sales_assignment_requests_assignment_id",
        "sales_assignment_requests",
        ["assignment_id"],
    )
    op.create_index(
        "ix_sales_assignment_requests_lead_id",
        "sales_assignment_requests",
        ["lead_id"],
    )
    op.create_index(
        "ix_sales_assignment_requests_status", "sales_assignment_requests", ["status"]
    )

    op.create_table(
        "sales_commissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("assignment_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("lead_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("partner_user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("commercial_document_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("receipt_number", sa.String(length=64), nullable=False),
        sa.Column(
            "eligible_collected_aed", sa.Numeric(precision=12, scale=2), nullable=False
        ),
        sa.Column("rate_pct", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column("commission_aed", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column(
            "status",
            sa.String(length=24),
            nullable=False,
            server_default="pending_approval",
        ),
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("payout_reference", sa.String(length=128), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["assignment_id"], ["sales_assignments.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["lead_id"], ["sales_leads.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["partner_user_id"], ["users.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["commercial_document_id"], ["commercial_documents.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_sales_commissions_assignment_id", "sales_commissions", ["assignment_id"]
    )
    op.create_index("ix_sales_commissions_lead_id", "sales_commissions", ["lead_id"])
    op.create_index(
        "ix_sales_commissions_partner_user_id",
        "sales_commissions",
        ["partner_user_id"],
    )
    op.create_index("ix_sales_commissions_status", "sales_commissions", ["status"])
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_sales_commissions_commercial_doc_id "
        "ON sales_commissions (commercial_document_id) "
        "WHERE commercial_document_id IS NOT NULL"
    )


def downgrade() -> None:
    pass
