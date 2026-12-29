"""add contacts and links jsonb columns to sales_leads

Revision ID: g3d4e5f6a7b8
Revises: f2c3d4e5a6b7
Create Date: 2026-12-30 01:12:00.000000
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "g3d4e5f6a7b8"
down_revision = "f2c3d4e5a6b7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "sales_leads",
        sa.Column(
            "contacts",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "sales_leads",
        sa.Column(
            "links",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )

    op.execute(
        sa.text(
            """
            UPDATE sales_leads
            SET contacts = jsonb_build_array(
                jsonb_strip_nulls(
                    jsonb_build_object(
                        'name', NULLIF(btrim(contact_name), ''),
                        'role', NULL,
                        'email', NULLIF(btrim(contact_email), ''),
                        'phone', NULLIF(btrim(contact_phone), '')
                    )
                )
            )
            WHERE (
                NULLIF(btrim(COALESCE(contact_name, '')), '') IS NOT NULL
                OR NULLIF(btrim(COALESCE(contact_email, '')), '') IS NOT NULL
                OR NULLIF(btrim(COALESCE(contact_phone, '')), '') IS NOT NULL
            )
            """
        )
    )

    op.execute(
        sa.text(
            """
            UPDATE sales_leads
            SET links = jsonb_build_array(
                jsonb_build_object(
                    'label', 'Website',
                    'url', btrim(website_url)
                )
            )
            WHERE NULLIF(btrim(COALESCE(website_url, '')), '') IS NOT NULL
            """
        )
    )


def downgrade() -> None:
    op.drop_column("sales_leads", "links")
    op.drop_column("sales_leads", "contacts")
