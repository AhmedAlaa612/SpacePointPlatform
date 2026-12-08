"""M4: Shop 2.0 (product types, soft warehouse allocations, cart routing, kit sold status).

Revision ID: 6e5d4c3b2a19
Revises: 7f6e5d4c3b2a
Create Date: 2026-11-30 00:18:00.000000
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "6e5d4c3b2a19"
down_revision: Union[str, Sequence[str], None] = "7f6e5d4c3b2a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(insp: sa.Inspector, table: str) -> set[str]:
    if not insp.has_table(table):
        return set()
    return {c["name"] for c in insp.get_columns(table)}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1. shop_items M4 columns
    if "shop_items" in tables:
        cols = _col_names(insp, "shop_items")
        if "product_type" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("product_type", sa.String(24), nullable=False, server_default="item"),
            )
        if "category" not in cols:
            op.add_column("shop_items", sa.Column("category", sa.String(64), nullable=True))
            op.create_index("ix_shop_items_category", "shop_items", ["category"])
        if "kit_template_id" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("kit_template_id", postgresql.UUID(as_uuid=True), nullable=True),
            )
            op.create_foreign_key(
                "fk_shop_items_kit_template_id",
                "shop_items",
                "kit_templates",
                ["kit_template_id"],
                ["id"],
                ondelete="SET NULL",
            )
            op.create_index("ix_shop_items_kit_template_id", "shop_items", ["kit_template_id"])
        if "checkout_mode" not in cols:
            op.add_column(
                "shop_items",
                sa.Column(
                    "checkout_mode",
                    sa.String(24),
                    nullable=False,
                    server_default="stripe_eligible",
                ),
            )
        if "weight_kg" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("weight_kg", sa.Numeric(6, 2), nullable=False, server_default="0.50"),
            )
        if "specs" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("specs", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default="[]"),
            )
        if "customization_options" not in cols:
            op.add_column(
                "shop_items",
                sa.Column(
                    "customization_options",
                    postgresql.JSONB(astext_type=sa.Text()),
                    nullable=False,
                    server_default="[]",
                ),
            )
        if "care_plus_enabled" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("care_plus_enabled", sa.Boolean(), nullable=False, server_default="false"),
            )
        if "care_plus_price_aed" not in cols:
            op.add_column(
                "shop_items", sa.Column("care_plus_price_aed", sa.Numeric(10, 2), nullable=True)
            )
        if "care_plus_institutional_enabled" not in cols:
            op.add_column(
                "shop_items",
                sa.Column(
                    "care_plus_institutional_enabled",
                    sa.Boolean(),
                    nullable=False,
                    server_default="false",
                ),
            )
        if "care_plus_institutional_price_aed" not in cols:
            op.add_column(
                "shop_items",
                sa.Column("care_plus_institutional_price_aed", sa.Numeric(10, 2), nullable=True),
            )

    # 2. shop_item_warehouses table
    if "shop_item_warehouses" not in tables:
        op.create_table(
            "shop_item_warehouses",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "shop_item_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("shop_items.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "warehouse_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("warehouses.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "allocation_mode",
                sa.String(24),
                nullable=False,
                server_default="all_available",
            ),
            sa.Column("sellable_cap", sa.Integer(), nullable=True),
            sa.UniqueConstraint("shop_item_id", "warehouse_id", name="uq_shop_item_warehouse"),
        )
        op.create_index("ix_shop_item_warehouses_shop_item_id", "shop_item_warehouses", ["shop_item_id"])
        op.create_index("ix_shop_item_warehouses_warehouse_id", "shop_item_warehouses", ["warehouse_id"])

    # 3. shop_orders M4 columns
    if "shop_orders" in tables:
        so_cols = _col_names(insp, "shop_orders")
        if "checkout_channel" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("checkout_channel", sa.String(24), nullable=False, server_default="stripe"),
            )
        if "routing_reason" not in so_cols:
            op.add_column("shop_orders", sa.Column("routing_reason", sa.Text(), nullable=True))
        if "delivery_method" not in so_cols:
            op.add_column("shop_orders", sa.Column("delivery_method", sa.String(24), nullable=True))
        if "is_remote_area" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("is_remote_area", sa.Boolean(), nullable=False, server_default="false"),
            )
        if "pickup_warehouse_id" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("pickup_warehouse_id", postgresql.UUID(as_uuid=True), nullable=True),
            )
            op.create_foreign_key(
                "fk_shop_orders_pickup_warehouse_id",
                "shop_orders",
                "warehouses",
                ["pickup_warehouse_id"],
                ["id"],
                ondelete="SET NULL",
            )
        if "subtotal_aed" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("subtotal_aed", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            )
        if "shipping_fee_aed" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("shipping_fee_aed", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            )
        if "carrier_cost_aed" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("carrier_cost_aed", sa.Numeric(10, 2), nullable=True),
            )
        if "total_weight_kg" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("total_weight_kg", sa.Numeric(8, 2), nullable=False, server_default="0.00"),
            )
        if "customer_notes" not in so_cols:
            op.add_column("shop_orders", sa.Column("customer_notes", sa.Text(), nullable=True))
        if "organization_name" not in so_cols:
            op.add_column("shop_orders", sa.Column("organization_name", sa.String(255), nullable=True))
        if "client_trn" not in so_cols:
            op.add_column("shop_orders", sa.Column("client_trn", sa.String(32), nullable=True))
        if "created_by_user_id" not in so_cols:
            op.add_column(
                "shop_orders",
                sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
            )
            op.create_foreign_key(
                "fk_shop_orders_created_by_user_id",
                "shop_orders",
                "users",
                ["created_by_user_id"],
                ["id"],
                ondelete="SET NULL",
            )

    # 4. shop_order_items M4 columns
    if "shop_order_items" in tables:
        soi_cols = _col_names(insp, "shop_order_items")
        if "product_type" not in soi_cols:
            op.add_column(
                "shop_order_items",
                sa.Column("product_type", sa.String(24), nullable=False, server_default="item"),
            )
        if "selected_options" not in soi_cols:
            op.add_column(
                "shop_order_items",
                sa.Column(
                    "selected_options",
                    postgresql.JSONB(astext_type=sa.Text()),
                    nullable=False,
                    server_default="{}",
                ),
            )
        if "care_plus_tier" not in soi_cols:
            op.add_column("shop_order_items", sa.Column("care_plus_tier", sa.String(24), nullable=True))
        if "care_plus_fee_aed" not in soi_cols:
            op.add_column(
                "shop_order_items",
                sa.Column("care_plus_fee_aed", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            )
        if "assigned_kit_ids" not in soi_cols:
            op.add_column(
                "shop_order_items",
                sa.Column(
                    "assigned_kit_ids",
                    postgresql.JSONB(astext_type=sa.Text()),
                    nullable=False,
                    server_default="[]",
                ),
            )

    # 5. kits sold tracking columns
    if "kits" in tables:
        k_cols = _col_names(insp, "kits")
        if "sold_to_contact_id" not in k_cols:
            op.add_column(
                "kits", sa.Column("sold_to_contact_id", postgresql.UUID(as_uuid=True), nullable=True)
            )
            op.create_foreign_key(
                "fk_kits_sold_to_contact_id",
                "kits",
                "contacts",
                ["sold_to_contact_id"],
                ["id"],
                ondelete="SET NULL",
            )
            op.create_index("ix_kits_sold_to_contact_id", "kits", ["sold_to_contact_id"])
        if "sold_order_id" not in k_cols:
            op.add_column(
                "kits", sa.Column("sold_order_id", postgresql.UUID(as_uuid=True), nullable=True)
            )
            op.create_foreign_key(
                "fk_kits_sold_order_id",
                "kits",
                "shop_orders",
                ["sold_order_id"],
                ["id"],
                ondelete="SET NULL",
            )
            op.create_index("ix_kits_sold_order_id", "kits", ["sold_order_id"])
        if "sold_at" not in k_cols:
            op.add_column("kits", sa.Column("sold_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    pass
