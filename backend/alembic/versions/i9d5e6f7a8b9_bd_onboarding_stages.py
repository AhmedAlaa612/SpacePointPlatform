"""Add BD Partner onboarding stages and per-stage approval state tracking.

Revision ID: i9d5e6f7a8b9
Revises: h8c4d5e6f7a8
Create Date: 2026-12-18 20:30:00.000000
"""

from __future__ import annotations

import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "i9d5e6f7a8b9"
down_revision = "h8c4d5e6f7a8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sales_onboarding_stages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "requires_approval",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
        sa.Column("deadline_days", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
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

    op.add_column(
        "sales_onboarding_items",
        sa.Column("stage_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index(
        "ix_sales_onboarding_items_stage_id",
        "sales_onboarding_items",
        ["stage_id"],
    )
    op.create_foreign_key(
        "fk_sales_onboarding_items_stage_id",
        "sales_onboarding_items",
        "sales_onboarding_stages",
        ["stage_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.create_table(
        "sales_onboarding_stage_states",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "stage_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sales_onboarding_stages.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="in_progress",
        ),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "reviewed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewer_notes", sa.Text(), nullable=True),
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
        sa.UniqueConstraint(
            "user_id", "stage_id", name="uq_sales_onboarding_stage_state_user_stage"
        ),
    )
    op.create_index(
        "ix_sales_onboarding_stage_states_user_id",
        "sales_onboarding_stage_states",
        ["user_id"],
    )
    op.create_index(
        "ix_sales_onboarding_stage_states_stage_id",
        "sales_onboarding_stage_states",
        ["stage_id"],
    )

    # Backfill existing orphan items into starter stages
    conn = op.get_bind()
    orphans = conn.execute(
        sa.text("SELECT id, item_type FROM sales_onboarding_items WHERE stage_id IS NULL")
    ).fetchall()
    if orphans:
        non_uploads = [r[0] for r in orphans if r[1] != "upload"]
        uploads = [r[0] for r in orphans if r[1] == "upload"]
        if non_uploads:
            s1_id = uuid.uuid4()
            conn.execute(
                sa.text(
                    "INSERT INTO sales_onboarding_stages (id, sort_order, title, description, requires_approval, deadline_days, is_active) "
                    "VALUES (:id, 1, :title, :desc, false, 5, true)"
                ),
                {
                    "id": str(s1_id),
                    "title": "Stage 1: Foundations & Playbook",
                    "desc": "Watch the introduction, review partner guidelines, and pass the qualification check.",
                },
            )
            for iid in non_uploads:
                conn.execute(
                    sa.text(
                        "UPDATE sales_onboarding_items SET stage_id = :sid WHERE id = :iid"
                    ),
                    {"sid": str(s1_id), "iid": str(iid)},
                )
        if uploads:
            s2_id = uuid.uuid4()
            conn.execute(
                sa.text(
                    "INSERT INTO sales_onboarding_stages (id, sort_order, title, description, requires_approval, deadline_days, is_active) "
                    "VALUES (:id, 2, :title, :desc, true, 3, true)"
                ),
                {
                    "id": str(s2_id),
                    "title": "Stage 2: Pitch Submission & Review",
                    "desc": "Submit your 2-minute pitch video or portfolio for SpacePoint team approval.",
                },
            )
            for iid in uploads:
                conn.execute(
                    sa.text(
                        "UPDATE sales_onboarding_items SET stage_id = :sid WHERE id = :iid"
                    ),
                    {"sid": str(s2_id), "iid": str(iid)},
                )


def downgrade() -> None:
    op.drop_index(
        "ix_sales_onboarding_stage_states_stage_id",
        table_name="sales_onboarding_stage_states",
    )
    op.drop_index(
        "ix_sales_onboarding_stage_states_user_id",
        table_name="sales_onboarding_stage_states",
    )
    op.drop_table("sales_onboarding_stage_states")
    op.drop_constraint(
        "fk_sales_onboarding_items_stage_id",
        "sales_onboarding_items",
        type_="foreignkey",
    )
    op.drop_index(
        "ix_sales_onboarding_items_stage_id",
        table_name="sales_onboarding_items",
    )
    op.drop_column("sales_onboarding_items", "stage_id")
    op.drop_table("sales_onboarding_stages")
