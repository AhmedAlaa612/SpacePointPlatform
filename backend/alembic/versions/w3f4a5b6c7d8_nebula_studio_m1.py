"""nebula studio m1 tables and organization grants

Revision ID: w3f4a5b6c7d8
Revises: z6c7d8e9f0a1
Create Date: 2026-12-21 01:35:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "w3f4a5b6c7d8"
down_revision = "z6c7d8e9f0a1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "organizations",
        sa.Column("nebula_enabled", sa.Boolean(), server_default="true", nullable=False),
    )
    op.add_column(
        "organizations",
        sa.Column("deck_scope", sa.String(length=20), server_default="own", nullable=False),
    )
    op.add_column(
        "organizations",
        sa.Column(
            "allowed_deck_ids",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )

    op.create_table(
        "nebula_brand_kits",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("logo_bucket", sa.String(length=64), nullable=True),
        sa.Column("logo_path", sa.String(length=512), nullable=True),
        sa.Column("logo_url", sa.Text(), nullable=True),
        sa.Column(
            "tokens_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("is_default", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_brand_kits_organization_id", "nebula_brand_kits", ["organization_id"])

    op.create_table(
        "nebula_folders",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column(
            "default_brand_kit_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_brand_kits.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_folders_organization_id", "nebula_folders", ["organization_id"])

    op.create_table(
        "nebula_decks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "source_deck_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_decks.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "folder_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_folders.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "brand_kit_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_brand_kits.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("format", sa.String(length=16), server_default="16:9", nullable=False),
        sa.Column("theme_key", sa.String(length=48), server_default="workshop", nullable=False),
        sa.Column("show_logo", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("logo_pos", sa.String(length=8), server_default="bl", nullable=False),
        sa.Column("status", sa.String(length=24), server_default="draft", nullable=False),
        sa.Column(
            "reviewer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("is_locked", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("is_template", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("template_category", sa.String(length=48), nullable=True),
        sa.Column("slide_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("version", sa.Integer(), server_default="1", nullable=False),
        sa.Column(
            "slides_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("team_access", sa.String(length=32), server_default="private", nullable=False),
        sa.Column("public_share_token", sa.String(length=64), nullable=True),
        sa.Column("public_share_enabled", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("student_access_enabled", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "updated_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_decks_organization_id", "nebula_decks", ["organization_id"])
    op.create_index("ix_nebula_decks_source_deck_id", "nebula_decks", ["source_deck_id"])
    op.create_index("ix_nebula_decks_folder_id", "nebula_decks", ["folder_id"])
    op.create_index("ix_nebula_decks_status", "nebula_decks", ["status"])
    op.create_index("ix_nebula_decks_is_template", "nebula_decks", ["is_template"])
    op.create_index("ix_nebula_decks_created_by", "nebula_decks", ["created_by"])
    op.create_index("ix_nebula_decks_public_share_token", "nebula_decks", ["public_share_token"], unique=True)

    op.create_table(
        "nebula_deck_attachments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "deck_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_decks.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("scope_type", sa.String(length=16), nullable=False),
        sa.Column(
            "program_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("programs.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "cohort_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cohorts.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sessions.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("instructor_access", sa.String(length=16), server_default="fixed", nullable=False),
        sa.Column("sort_order", sa.Integer(), server_default="1", nullable=False),
        sa.Column(
            "attached_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("attached_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN cohort_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN session_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="ck_nebula_attachment_exactly_one_owner",
        ),
        sa.UniqueConstraint("deck_id", "program_id", name="uq_nebula_attach_deck_program"),
        sa.UniqueConstraint("deck_id", "cohort_id", name="uq_nebula_attach_deck_cohort"),
        sa.UniqueConstraint("deck_id", "session_id", name="uq_nebula_attach_deck_session"),
    )
    op.create_index("ix_nebula_deck_attachments_deck_id", "nebula_deck_attachments", ["deck_id"])
    op.create_index("ix_nebula_deck_attachments_program_id", "nebula_deck_attachments", ["program_id"])
    op.create_index("ix_nebula_deck_attachments_cohort_id", "nebula_deck_attachments", ["cohort_id"])
    op.create_index("ix_nebula_deck_attachments_session_id", "nebula_deck_attachments", ["session_id"])

    op.create_table(
        "nebula_assets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "deck_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_decks.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("bucket", sa.String(length=64), nullable=False),
        sa.Column("file_path", sa.String(length=512), nullable=False),
        sa.Column("mime_type", sa.String(length=120), nullable=False),
        sa.Column("size_bytes", sa.Integer(), server_default="0", nullable=False),
        sa.Column("width", sa.Integer(), nullable=True),
        sa.Column("height", sa.Integer(), nullable=True),
        sa.Column(
            "uploaded_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_assets_organization_id", "nebula_assets", ["organization_id"])
    op.create_index("ix_nebula_assets_deck_id", "nebula_assets", ["deck_id"])

    op.create_table(
        "nebula_comments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "deck_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("nebula_decks.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("slide_id", sa.String(length=64), nullable=False),
        sa.Column(
            "author_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("is_resolved", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "resolved_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_comments_deck_id", "nebula_comments", ["deck_id"])
    op.create_index("ix_nebula_comments_slide_id", "nebula_comments", ["slide_id"])


def downgrade() -> None:
    op.drop_table("nebula_comments")
    op.drop_table("nebula_assets")
    op.drop_table("nebula_deck_attachments")
    op.drop_table("nebula_decks")
    op.drop_table("nebula_folders")
    op.drop_table("nebula_brand_kits")
    op.drop_column("organizations", "allowed_deck_ids")
    op.drop_column("organizations", "deck_scope")
    op.drop_column("organizations", "nebula_enabled")
