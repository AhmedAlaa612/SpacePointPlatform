"""sales crm lead library upgrade: visibility, labels, next action, parking, stage guidance

Revision ID: f2c3d4e5a6b7
Revises: e1b2c3d4f5a6
Create Date: 2026-12-29 23:35:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "f2c3d4e5a6b7"
down_revision = "e1b2c3d4f5a6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_leads",
        sa.Column(
            "visibility",
            sa.String(length=16),
            nullable=False,
            server_default="pool",
        ),
    )
    op.create_index("ix_sales_leads_visibility", "sales_leads", ["visibility"])

    op.add_column(
        "sales_leads",
        sa.Column(
            "labels",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "sales_leads",
        sa.Column("next_action_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_sales_leads_next_action_at", "sales_leads", ["next_action_at"])

    op.add_column(
        "sales_leads",
        sa.Column("next_action_note", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "sales_leads",
        sa.Column("parked_until", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_sales_leads_parked_until", "sales_leads", ["parked_until"])

    op.add_column(
        "sales_leads",
        sa.Column("park_reason", sa.Text(), nullable=True),
    )

    # Backfill visibility: anything not actively sitting in the BD Pool stays internal.
    op.execute(
        sa.text(
            "UPDATE sales_leads SET visibility = 'internal' WHERE pool_status != 'pool'"
        )
    )

    op.add_column(
        "sales_pipeline_stages",
        sa.Column("exit_criteria", sa.Text(), nullable=True),
    )
    op.add_column(
        "sales_pipeline_stages",
        sa.Column("playbook_hint", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("sales_pipeline_stages", "playbook_hint")
    op.drop_column("sales_pipeline_stages", "exit_criteria")

    op.drop_column("sales_leads", "park_reason")
    op.drop_index("ix_sales_leads_parked_until", table_name="sales_leads")
    op.drop_column("sales_leads", "parked_until")
    op.drop_column("sales_leads", "next_action_note")
    op.drop_index("ix_sales_leads_next_action_at", table_name="sales_leads")
    op.drop_column("sales_leads", "next_action_at")
    op.drop_column("sales_leads", "labels")
    op.drop_index("ix_sales_leads_visibility", table_name="sales_leads")
    op.drop_column("sales_leads", "visibility")
