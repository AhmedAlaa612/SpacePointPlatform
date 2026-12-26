"""nebula themes and icons tables

Revision ID: b8e9f0a1b2c3
Revises: a7d8e9f0a1b2
Create Date: 2026-12-26 14:35:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "b8e9f0a1b2c3"
down_revision = "a7d8e9f0a1b2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "nebula_themes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=48), server_default="Custom", nullable=False),
        sa.Column(
            "tokens_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("bg_image_bucket", sa.String(length=64), nullable=True),
        sa.Column("bg_image_path", sa.String(length=512), nullable=True),
        sa.Column("bg_image_url", sa.Text(), nullable=True),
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
    op.create_index("ix_nebula_themes_organization_id", "nebula_themes", ["organization_id"])

    op.create_table(
        "nebula_icons",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=48), server_default="SpacePoint", nullable=False),
        sa.Column(
            "tags",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("mime_type", sa.String(length=64), nullable=False),
        sa.Column("svg_content", sa.Text(), nullable=True),
        sa.Column("file_bucket", sa.String(length=64), nullable=True),
        sa.Column("file_path", sa.String(length=512), nullable=True),
        sa.Column("colorable", sa.Boolean(), server_default="true", nullable=False),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_icons_organization_id", "nebula_icons", ["organization_id"])


def downgrade() -> None:
    op.drop_index("ix_nebula_icons_organization_id", table_name="nebula_icons")
    op.drop_table("nebula_icons")
    op.drop_index("ix_nebula_themes_organization_id", table_name="nebula_themes")
    op.drop_table("nebula_themes")
