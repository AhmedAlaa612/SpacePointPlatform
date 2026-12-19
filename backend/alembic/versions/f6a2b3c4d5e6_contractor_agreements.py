"""Unified Independent Contractor Agreements (SP-ICA-YYYY-NNN).

Revision ID: f6a2b3c4d5e6
Revises: e5f1a2b3c4d5
Create Date: 2026-12-18 15:40:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "f6a2b3c4d5e6"
down_revision = "e5f1a2b3c4d5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "contractor_agreement_ref_counters",
        sa.Column("year", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("last_number", sa.Integer(), nullable=False, server_default="0"),
    )

    op.create_table(
        "contractor_agreements",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ref_number", sa.String(length=64), nullable=False),
        sa.Column(
            "schedules",
            postgresql.ARRAY(sa.String(length=16)),
            nullable=False,
            server_default="{}",
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="pending_signature",
        ),
        sa.Column("effective_date", sa.Date(), nullable=False),
        sa.Column("full_legal_name", sa.String(length=255), nullable=False),
        sa.Column("nationality", sa.String(length=120), nullable=True),
        sa.Column("id_type", sa.String(length=32), nullable=True),
        sa.Column("id_number", sa.String(length=120), nullable=True),
        sa.Column("residential_address", sa.String(length=300), nullable=True),
        sa.Column("country", sa.String(length=120), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("mobile", sa.String(length=80), nullable=True),
        sa.Column("photo_consent", sa.Boolean(), nullable=True),
        sa.Column(
            "compliance_checks",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("unsigned_pdf_path", sa.Text(), nullable=True),
        sa.Column("signed_pdf_path", sa.Text(), nullable=True),
        sa.Column("signature_data", sa.Text(), nullable=True),
        sa.Column("signed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "superseded_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("contractor_agreements.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "issued_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
        sa.UniqueConstraint("ref_number", name="uq_contractor_agreements_ref_number"),
    )
    op.create_index(
        "ix_contractor_agreements_user_id", "contractor_agreements", ["user_id"]
    )
    op.create_index(
        "ix_contractor_agreements_status", "contractor_agreements", ["status"]
    )


def downgrade() -> None:
    op.drop_index("ix_contractor_agreements_status", table_name="contractor_agreements")
    op.drop_index("ix_contractor_agreements_user_id", table_name="contractor_agreements")
    op.drop_table("contractor_agreements")
    op.drop_table("contractor_agreement_ref_counters")
