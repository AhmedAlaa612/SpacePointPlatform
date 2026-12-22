"""nebula studio m2 custom layouts table

Revision ID: x4a5b6c7d8e9
Revises: w3f4a5b6c7d8
Create Date: 2026-12-21 02:00:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "x4a5b6c7d8e9"
down_revision = "w3f4a5b6c7d8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "nebula_layouts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "organization_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("organizations.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("format", sa.String(length=16), server_default="16:9", nullable=False),
        sa.Column("category", sa.String(length=48), server_default="Custom", nullable=False),
        sa.Column(
            "elements_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("bg", sa.String(length=32), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_nebula_layouts_organization_id", "nebula_layouts", ["organization_id"])
    op.create_index("ix_nebula_layouts_format", "nebula_layouts", ["format"])


def downgrade() -> None:
    op.drop_table("nebula_layouts")
