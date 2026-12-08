"""M1: Add stock_levels par/damaged columns and vendors tables.

Revision ID: e9f0a1b2c3d4
Revises: h2b3c4d5e6f7
Create Date: 2026-11-28 17:05:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "e9f0a1b2c3d4"
down_revision: Union[str, Sequence[str], None] = "h2b3c4d5e6f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "stock_levels" in tables:
        cols = {c["name"] for c in insp.get_columns("stock_levels")}
        if "expected_amount" not in cols:
            op.add_column("stock_levels", sa.Column("expected_amount", sa.Integer(), nullable=True))
        if "damaged_qty" not in cols:
            op.add_column(
                "stock_levels",
                sa.Column("damaged_qty", sa.Integer(), nullable=False, server_default="0"),
            )

    if "vendors" not in tables:
        op.create_table(
            "vendors",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("name", sa.String(length=160), nullable=False),
            sa.Column("category", sa.String(length=64), nullable=True),
            sa.Column("country", sa.String(length=64), nullable=True),
            sa.Column("city", sa.String(length=64), nullable=True),
            sa.Column("address", sa.Text(), nullable=True),
            sa.Column("website_url", sa.String(length=512), nullable=True),
            sa.Column("contact_name", sa.String(length=128), nullable=True),
            sa.Column("contact_email", sa.String(length=255), nullable=True),
            sa.Column("contact_phone", sa.String(length=64), nullable=True),
            sa.Column("contact_whatsapp", sa.String(length=64), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column(
                "created_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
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
            sa.UniqueConstraint("name", name="uq_vendors_name"),
        )
        op.create_index("ix_vendors_name", "vendors", ["name"])

    if "vendor_items" not in tables:
        op.create_table(
            "vendor_items",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "vendor_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("vendors.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("items.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("vendor_sku", sa.String(length=64), nullable=True),
            sa.Column("product_url", sa.String(length=512), nullable=True),
            sa.Column("unit_price_aed", sa.Numeric(10, 2), nullable=False),
            sa.Column("currency", sa.String(length=8), nullable=False, server_default="AED"),
            sa.Column("lead_time_days", sa.Integer(), nullable=True),
            sa.Column("is_preferred", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column(
                "last_price_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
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
            sa.UniqueConstraint("vendor_id", "item_id", name="uq_vendor_item"),
        )
        op.create_index("ix_vendor_items_vendor_id", "vendor_items", ["vendor_id"])
        op.create_index("ix_vendor_items_item_id", "vendor_items", ["item_id"])

    if "vendor_item_price_logs" not in tables:
        op.create_table(
            "vendor_item_price_logs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "vendor_item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("vendor_items.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("old_price_aed", sa.Numeric(10, 2), nullable=True),
            sa.Column("new_price_aed", sa.Numeric(10, 2), nullable=False),
            sa.Column("source", sa.String(length=32), nullable=False, server_default="manual"),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column(
                "changed_by",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "changed_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text("NOW()"),
            ),
        )
        op.create_index(
            "ix_vendor_item_price_logs_vendor_item_id",
            "vendor_item_price_logs",
            ["vendor_item_id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "vendor_item_price_logs" in tables:
        op.drop_index("ix_vendor_item_price_logs_vendor_item_id", table_name="vendor_item_price_logs")
        op.drop_table("vendor_item_price_logs")

    if "vendor_items" in tables:
        op.drop_index("ix_vendor_items_item_id", table_name="vendor_items")
        op.drop_index("ix_vendor_items_vendor_id", table_name="vendor_items")
        op.drop_table("vendor_items")

    if "vendors" in tables:
        op.drop_index("ix_vendors_name", table_name="vendors")
        op.drop_table("vendors")

    if "stock_levels" in tables:
        cols = {c["name"] for c in insp.get_columns("stock_levels")}
        if "damaged_qty" in cols:
            op.drop_column("stock_levels", "damaged_qty")
        if "expected_amount" in cols:
            op.drop_column("stock_levels", "expected_amount")
