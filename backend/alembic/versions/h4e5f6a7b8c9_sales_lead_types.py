"""add lead_types jsonb column to sales_leads

Revision ID: h4e5f6a7b8c9
Revises: g3d4e5f6a7b8
Create Date: 2026-12-30 01:44:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "h4e5f6a7b8c9"
down_revision = "g3d4e5f6a7b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_leads",
        sa.Column(
            "lead_types",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )

    op.execute(
        sa.text(
            """
            UPDATE sales_leads l
            SET lead_types = lead_types || '["programs"]'::jsonb
            WHERE EXISTS (
                SELECT 1 FROM sales_lead_offerings o WHERE o.lead_id = l.id
            )
            AND NOT (lead_types @> '["programs"]'::jsonb)
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE sales_leads l
            SET lead_types = lead_types || '["products"]'::jsonb
            WHERE EXISTS (
                SELECT 1 FROM sales_lead_products p WHERE p.lead_id = l.id
            )
            AND NOT (lead_types @> '["products"]'::jsonb)
            """
        )
    )


def downgrade() -> None:
    op.drop_column("sales_leads", "lead_types")
