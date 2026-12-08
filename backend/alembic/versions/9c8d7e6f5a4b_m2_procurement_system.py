"""M2: Add procurement_requests, procurement_request_items, procurement_request_notes,
and vendor_item_price_logs.procurement_request_id.

Revision ID: 9c8d7e6f5a4b
Revises: e9f0a1b2c3d4
Create Date: 2026-11-28 20:00:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "9c8d7e6f5a4b"
down_revision: Union[str, Sequence[str], None] = "e9f0a1b2c3d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "procurement_requests" not in tables:
        op.create_table(
            "procurement_requests",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("request_number", sa.String(length=32), nullable=False),
            sa.Column("title", sa.String(length=200), nullable=False),
            sa.Column("request_type", sa.String(length=24), nullable=False, server_default="inventory"),
            sa.Column("category", sa.String(length=64), nullable=True),
            sa.Column("department", sa.String(length=64), nullable=True),
            sa.Column("priority", sa.String(length=16), nullable=False, server_default="medium"),
            sa.Column(
                "target_warehouse_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("warehouses.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("delivery_location", sa.String(length=255), nullable=True),
            sa.Column("needed_by", sa.Date(), nullable=True),
            sa.Column("justification", sa.Text(), nullable=True),
            sa.Column("options_considered", sa.Text(), nullable=True),
            sa.Column("fulfillment_mode", sa.String(length=16), nullable=False, server_default="team"),
            sa.Column("payment_proof_url", sa.String(length=512), nullable=True),
            sa.Column("receipt_bucket", sa.String(length=64), nullable=True),
            sa.Column("receipt_path", sa.String(length=512), nullable=True),
            sa.Column("receipt_filename", sa.String(length=255), nullable=True),
            sa.Column("receipt_form_confirmed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "receipt_form_confirmed_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "status",
                sa.String(length=32),
                nullable=False,
                server_default="pending_approval",
            ),
            sa.Column("requires_approval", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("auto_approved", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("auto_approval_reason", sa.Text(), nullable=True),
            sa.Column("estimated_total_aed", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("actual_total_aed", sa.Numeric(12, 2), nullable=True),
            sa.Column(
                "requested_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "reviewed_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "assigned_buyer_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("purchased_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "resolved_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
            sa.UniqueConstraint("request_number", name="uq_procurement_requests_number"),
        )
        op.create_index("ix_procurement_requests_request_number", "procurement_requests", ["request_number"])
        op.create_index("ix_procurement_requests_target_warehouse_id", "procurement_requests", ["target_warehouse_id"])
        op.create_index("ix_procurement_requests_status", "procurement_requests", ["status"])
        op.create_index("ix_procurement_requests_requested_by", "procurement_requests", ["requested_by"])

    if "procurement_request_items" not in tables:
        op.create_table(
            "procurement_request_items",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "request_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("procurement_requests.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column(
                "item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("items.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("is_new_item", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("item_name", sa.String(length=160), nullable=False),
            sa.Column("proposed_category", sa.String(length=32), nullable=True),
            sa.Column("proposed_subcategory", sa.String(length=64), nullable=True),
            sa.Column("specification", sa.String(length=255), nullable=True),
            sa.Column("quantity", sa.Integer(), nullable=False),
            sa.Column("received_qty", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("estimated_unit_price_aed", sa.Numeric(10, 2), nullable=True),
            sa.Column("actual_unit_price_aed", sa.Numeric(10, 2), nullable=True),
            sa.Column(
                "vendor_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("vendors.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "vendor_item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("vendor_items.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("product_url", sa.String(length=512), nullable=True),
            sa.Column("shortfall_snapshot", sa.Integer(), nullable=True),
            sa.Column("par_eligible", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_procurement_request_items_request_id", "procurement_request_items", ["request_id"])
        op.create_index("ix_procurement_request_items_item_id", "procurement_request_items", ["item_id"])
        op.create_index("ix_procurement_request_items_vendor_id", "procurement_request_items", ["vendor_id"])

    if "procurement_request_notes" not in tables:
        op.create_table(
            "procurement_request_notes",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "request_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("procurement_requests.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "author_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("note_type", sa.String(length=32), nullable=False, server_default="comment"),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index("ix_procurement_request_notes_request_id", "procurement_request_notes", ["request_id"])

    if "vendor_item_price_logs" in tables:
        cols = {c["name"] for c in insp.get_columns("vendor_item_price_logs")}
        if "procurement_request_id" not in cols:
            op.add_column(
                "vendor_item_price_logs",
                sa.Column(
                    "procurement_request_id",
                    postgresql.UUID(as_uuid=True),
                    sa.ForeignKey("procurement_requests.id", ondelete="SET NULL"),
                    nullable=True,
                ),
            )
            op.create_index(
                "ix_vendor_item_price_logs_procurement_request_id",
                "vendor_item_price_logs",
                ["procurement_request_id"],
            )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "vendor_item_price_logs" in tables:
        cols = {c["name"] for c in insp.get_columns("vendor_item_price_logs")}
        if "procurement_request_id" in cols:
            op.drop_index(
                "ix_vendor_item_price_logs_procurement_request_id",
                table_name="vendor_item_price_logs",
            )
            op.drop_column("vendor_item_price_logs", "procurement_request_id")

    if "procurement_request_notes" in tables:
        op.drop_index("ix_procurement_request_notes_request_id", table_name="procurement_request_notes")
        op.drop_table("procurement_request_notes")

    if "procurement_request_items" in tables:
        op.drop_index("ix_procurement_request_items_vendor_id", table_name="procurement_request_items")
        op.drop_index("ix_procurement_request_items_item_id", table_name="procurement_request_items")
        op.drop_index("ix_procurement_request_items_request_id", table_name="procurement_request_items")
        op.drop_table("procurement_request_items")

    if "procurement_requests" in tables:
        op.drop_index("ix_procurement_requests_requested_by", table_name="procurement_requests")
        op.drop_index("ix_procurement_requests_status", table_name="procurement_requests")
        op.drop_index("ix_procurement_requests_target_warehouse_id", table_name="procurement_requests")
        op.drop_index("ix_procurement_requests_request_number", table_name="procurement_requests")
        op.drop_table("procurement_requests")
