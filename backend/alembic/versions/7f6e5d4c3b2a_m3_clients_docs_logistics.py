"""M3: Extend Spine contacts/organizations with TRN & billing fields, add pickup config
to warehouses, store_visible to website_settings, contact/org links to shop_orders,
and create commercial_documents & commercial_document_lines.

Revision ID: 7f6e5d4c3b2a
Revises: 8d7e6f5a4b3c
Create Date: 2026-11-29 19:30:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "7f6e5d4c3b2a"
down_revision: Union[str, Sequence[str], None] = "8d7e6f5a4b3c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(insp: sa.Inspector, table: str) -> set[str]:
    if not insp.has_table(table):
        return set()
    return {c["name"] for c in insp.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    # 1. contacts.trn, contacts.billing_address
    contact_cols = _col_names(insp, "contacts")
    if "trn" not in contact_cols:
        op.add_column("contacts", sa.Column("trn", sa.String(32), nullable=True))
    if "billing_address" not in contact_cols:
        op.add_column("contacts", sa.Column("billing_address", sa.Text(), nullable=True))

    # 2. organizations commercial/billing columns
    org_cols = _col_names(insp, "organizations")
    if "trn" not in org_cols:
        op.add_column("organizations", sa.Column("trn", sa.String(32), nullable=True))
    if "billing_address" not in org_cols:
        op.add_column("organizations", sa.Column("billing_address", sa.Text(), nullable=True))
    if "billing_email" not in org_cols:
        op.add_column("organizations", sa.Column("billing_email", sa.String(255), nullable=True))
    if "billing_phone" not in org_cols:
        op.add_column("organizations", sa.Column("billing_phone", sa.String(64), nullable=True))
    if "commercial_notes" not in org_cols:
        op.add_column("organizations", sa.Column("commercial_notes", sa.Text(), nullable=True))

    # 3. warehouses pickup columns
    wh_cols = _col_names(insp, "warehouses")
    if "pickup_enabled" not in wh_cols:
        op.add_column(
            "warehouses",
            sa.Column("pickup_enabled", sa.Boolean(), nullable=False, server_default="false"),
        )
    if "pickup_hours" not in wh_cols:
        op.add_column("warehouses", sa.Column("pickup_hours", sa.String(255), nullable=True))
    if "pickup_address" not in wh_cols:
        op.add_column("warehouses", sa.Column("pickup_address", sa.Text(), nullable=True))

    # 4. website_settings.store_visible
    ws_cols = _col_names(insp, "website_settings")
    if "store_visible" not in ws_cols:
        op.add_column(
            "website_settings",
            sa.Column("store_visible", sa.Boolean(), nullable=False, server_default="true"),
        )

    # 5. shop_orders.contact_id, shop_orders.organization_id
    so_cols = _col_names(insp, "shop_orders")
    if "contact_id" not in so_cols:
        op.add_column(
            "shop_orders",
            sa.Column("contact_id", postgresql.UUID(as_uuid=True), nullable=True),
        )
        op.create_foreign_key(
            "fk_shop_orders_contact_id",
            "shop_orders",
            "contacts",
            ["contact_id"],
            ["id"],
            ondelete="SET NULL",
        )
        op.create_index("ix_shop_orders_contact_id", "shop_orders", ["contact_id"])
    if "organization_id" not in so_cols:
        op.add_column(
            "shop_orders",
            sa.Column("organization_id", postgresql.UUID(as_uuid=True), nullable=True),
        )
        op.create_foreign_key(
            "fk_shop_orders_organization_id",
            "shop_orders",
            "organizations",
            ["organization_id"],
            ["id"],
            ondelete="SET NULL",
        )
        op.create_index("ix_shop_orders_organization_id", "shop_orders", ["organization_id"])

    # 6. commercial_documents & commercial_document_lines
    if not insp.has_table("commercial_documents"):
        op.create_table(
            "commercial_documents",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("doc_type", sa.String(24), nullable=False),
            sa.Column("doc_number", sa.String(64), nullable=False),
            sa.Column("status", sa.String(24), nullable=False, server_default="draft"),
            sa.Column("title", sa.String(200), nullable=True),
            sa.Column(
                "contact_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("contacts.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "organization_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("organizations.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "shop_order_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("shop_orders.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "parent_document_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("commercial_documents.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("client_name", sa.String(255), nullable=False),
            sa.Column("client_organization_name", sa.String(255), nullable=True),
            sa.Column("client_trn", sa.String(32), nullable=True),
            sa.Column("client_email", sa.String(255), nullable=True),
            sa.Column("client_phone", sa.String(64), nullable=True),
            sa.Column("client_address", sa.Text(), nullable=True),
            sa.Column("issue_date", sa.Date(), nullable=False),
            sa.Column("due_or_valid_date", sa.Date(), nullable=True),
            sa.Column("currency", sa.String(8), nullable=False, server_default="AED"),
            sa.Column("vat_rate_pct", sa.Numeric(5, 2), nullable=False, server_default="5.00"),
            sa.Column("subtotal_aed", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("vat_amount_aed", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("total_aed", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("payment_method", sa.String(64), nullable=True),
            sa.Column("payment_reference", sa.String(128), nullable=True),
            sa.Column("intro_text", sa.Text(), nullable=True),
            sa.Column("payment_terms", sa.Text(), nullable=True),
            sa.Column("terms_conditions", sa.Text(), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("include_stamp", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("include_signature", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("include_bank_details", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column(
                "created_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("doc_number", name="uq_commercial_documents_doc_number"),
        )
        op.create_index("ix_commercial_documents_doc_type", "commercial_documents", ["doc_type"])
        op.create_index("ix_commercial_documents_doc_number", "commercial_documents", ["doc_number"])
        op.create_index("ix_commercial_documents_contact_id", "commercial_documents", ["contact_id"])
        op.create_index("ix_commercial_documents_organization_id", "commercial_documents", ["organization_id"])
        op.create_index("ix_commercial_documents_shop_order_id", "commercial_documents", ["shop_order_id"])

    if not insp.has_table("commercial_document_lines"):
        op.create_table(
            "commercial_document_lines",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "document_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("commercial_documents.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("items.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("title", sa.String(200), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("quantity", sa.Numeric(10, 2), nullable=False, server_default="1"),
            sa.Column("unit_price_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("discount_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("vat_rate_pct", sa.Numeric(5, 2), nullable=False, server_default="5"),
            sa.Column("line_subtotal_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("line_vat_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("line_total_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
        )
        op.create_index(
            "ix_commercial_document_lines_document_id",
            "commercial_document_lines",
            ["document_id"],
        )


def downgrade() -> None:
    op.drop_table("commercial_document_lines")
    op.drop_table("commercial_documents")
    op.drop_index("ix_shop_orders_organization_id", table_name="shop_orders")
    op.drop_constraint("fk_shop_orders_organization_id", "shop_orders", type_="foreignkey")
    op.drop_column("shop_orders", "organization_id")
    op.drop_index("ix_shop_orders_contact_id", table_name="shop_orders")
    op.drop_constraint("fk_shop_orders_contact_id", "shop_orders", type_="foreignkey")
    op.drop_column("shop_orders", "contact_id")
    op.drop_column("website_settings", "store_visible")
    op.drop_column("warehouses", "pickup_address")
    op.drop_column("warehouses", "pickup_hours")
    op.drop_column("warehouses", "pickup_enabled")
    op.drop_column("organizations", "commercial_notes")
    op.drop_column("organizations", "billing_phone")
    op.drop_column("organizations", "billing_email")
    op.drop_column("organizations", "billing_address")
    op.drop_column("organizations", "trn")
    op.drop_column("contacts", "billing_address")
    op.drop_column("contacts", "trn")
