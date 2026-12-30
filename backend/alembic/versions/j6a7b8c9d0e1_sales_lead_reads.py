"""create sales_lead_reads table for viewed-by tracking

Revision ID: j6a7b8c9d0e1
Revises: i5f6a7b8c9d0
Create Date: 2026-12-30 02:22:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "j6a7b8c9d0e1"
down_revision = "i5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sales_lead_reads",
        sa.Column(
            "lead_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("sales_leads.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "first_read_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "last_read_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_sales_lead_reads_lead_id", "sales_lead_reads", ["lead_id"])


def downgrade() -> None:
    op.drop_index("ix_sales_lead_reads_lead_id", table_name="sales_lead_reads")
    op.drop_table("sales_lead_reads")
