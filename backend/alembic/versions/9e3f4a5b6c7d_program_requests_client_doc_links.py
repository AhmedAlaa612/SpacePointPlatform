"""Link program requests (website_leads) with clients (contacts) and commercial_documents.

Revision ID: 9e3f4a5b6c7d
Revises: 9d2e3f4a5b6c
Create Date: 2026-12-08
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "9e3f4a5b6c7d"
down_revision = "9d2e3f4a5b6c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "website_leads",
        sa.Column(
            "contact_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("contacts.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_website_leads_contact_id", "website_leads", ["contact_id"])
    op.add_column(
        "website_leads",
        sa.Column(
            "labels",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
    )

    op.add_column(
        "commercial_documents",
        sa.Column(
            "website_lead_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("website_leads.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_commercial_documents_website_lead_id",
        "commercial_documents",
        ["website_lead_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_commercial_documents_website_lead_id", table_name="commercial_documents")
    op.drop_column("commercial_documents", "website_lead_id")
    op.drop_column("website_leads", "labels")
    op.drop_index("ix_website_leads_contact_id", table_name="website_leads")
    op.drop_column("website_leads", "contact_id")
