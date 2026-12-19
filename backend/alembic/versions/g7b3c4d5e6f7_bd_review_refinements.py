"""BD review refinements: Estimator offerings link & cleanup.

Revision ID: g7b3c4d5e6f7
Revises: f6a2b3c4d5e6
Create Date: 2026-12-18 17:30:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "g7b3c4d5e6f7"
down_revision = "f6a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE website_estimator_programs "
        "ADD COLUMN IF NOT EXISTS show_in_sales BOOLEAN NOT NULL DEFAULT TRUE"
    )
    op.drop_table("sales_lead_offerings")
    op.create_table(
        "sales_lead_offerings",
        sa.Column(
            "lead_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sales_leads.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "estimator_program_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("website_estimator_programs.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_table("sales_lead_offerings")
    op.create_table(
        "sales_lead_offerings",
        sa.Column(
            "lead_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sales_leads.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "website_program_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("website_programs.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
    )
