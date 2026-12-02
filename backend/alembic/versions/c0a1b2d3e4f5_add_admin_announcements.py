"""Add announcements and announcement_recipients tables.

Revision ID: c0a1b2d3e4f5
Revises: d8e9f0a1b2c3
Create Date: 2026-12-02 17:42:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "c0a1b2d3e4f5"
down_revision: Union[str, Sequence[str], None] = "d8e9f0a1b2c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "announcements" not in tables:
        op.create_table(
            "announcements",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("subject", sa.String(length=500), nullable=False),
            sa.Column("theme", sa.String(length=16), nullable=False, server_default="dark"),
            sa.Column(
                "eyebrow",
                sa.String(length=160),
                nullable=False,
                server_default="SPACEPOINT ANNOUNCEMENT",
            ),
            sa.Column("headline", sa.String(length=500), nullable=False),
            sa.Column("intro_text", sa.Text(), nullable=False, server_default=""),
            sa.Column("banner_url", sa.Text(), nullable=True),
            sa.Column("banner_alt", sa.String(length=255), nullable=True),
            sa.Column("sections", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column("cta_label", sa.String(length=160), nullable=True),
            sa.Column("cta_url", sa.String(length=1024), nullable=True),
            sa.Column("footer_note", sa.Text(), nullable=False, server_default=""),
            sa.Column("audience_filter", postgresql.JSONB(), nullable=False, server_default="{}"),
            sa.Column("status", sa.String(length=24), nullable=False, server_default="draft"),
            sa.Column("rendered_html", sa.Text(), nullable=True),
            sa.Column("rendered_text", sa.Text(), nullable=True),
            sa.Column(
                "created_by_user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "published_by_user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
        )
        op.create_index("ix_announcements_status", "announcements", ["status"])

    if "announcement_recipients" not in tables:
        op.create_table(
            "announcement_recipients",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "announcement_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("announcements.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "user_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("email", sa.String(length=255), nullable=False),
            sa.Column("full_name", sa.String(length=255), nullable=False),
            sa.Column("roles", postgresql.JSONB(), nullable=False, server_default="[]"),
            sa.Column("status", sa.String(length=24), nullable=False, server_default="pending"),
            sa.Column("error_message", sa.Text(), nullable=True),
            sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint("announcement_id", "email", name="uq_announcement_recipients_ann_email"),
        )
        op.create_index(
            "ix_announcement_recipients_announcement_id",
            "announcement_recipients",
            ["announcement_id"],
        )
        op.create_index(
            "ix_announcement_recipients_user_id",
            "announcement_recipients",
            ["user_id"],
        )
        op.create_index(
            "ix_announcement_recipients_status",
            "announcement_recipients",
            ["status"],
        )
        op.create_index(
            "ix_announcement_recipients_ann_status",
            "announcement_recipients",
            ["announcement_id", "status"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "announcement_recipients" in tables:
        op.drop_table("announcement_recipients")
    if "announcements" in tables:
        op.drop_table("announcements")
