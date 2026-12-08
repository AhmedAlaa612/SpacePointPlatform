import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class ShopOrder(Base):
    """Ground Station store order (Step 7).

    Lifecycle: pending_payment → paid → fulfilled (failed/expired possible
    on the way). Created before the Stripe session so the webhook always
    has a row to settle — same row-first convention as LMS purchases.
    """

    __tablename__ = "shop_orders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_number = Column(String(32), nullable=False, unique=True)
    customer_name = Column(String(255), nullable=False)
    customer_email = Column(String(255), nullable=False)
    customer_phone = Column(String(50), nullable=True)
    shipping_address = Column(JSONB, nullable=False, default=dict, server_default="{}")
    status = Column(String(32), nullable=False, default="pending_payment")
    order_type = Column(String(32), nullable=False, default="standard")
    checkout_channel = Column(String(24), nullable=False, default="stripe", server_default="stripe")
    routing_reason = Column(Text, nullable=True)
    delivery_method = Column(String(24), nullable=True)
    is_remote_area = Column(Boolean, nullable=False, default=False, server_default="false")
    pickup_warehouse_id = Column(
        UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True
    )
    subtotal_aed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0.00")
    shipping_fee_aed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0.00")
    carrier_cost_aed = Column(Numeric(10, 2), nullable=True)
    dispatch_mode = Column(String(24), nullable=True)
    delivery_provider_id = Column(String(64), nullable=True)
    delivery_provider_name = Column(String(128), nullable=True)
    dispatch_details = Column(Text, nullable=True)
    tracking_number = Column(String(128), nullable=True)
    total_weight_kg = Column(Numeric(8, 2), nullable=False, default=0, server_default="0.00")
    total_amount_aed = Column(Numeric(10, 2), nullable=False, default=0)
    currency = Column(String(3), nullable=False, default="AED")
    contact_id = Column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    organization_name = Column(String(255), nullable=True)
    client_trn = Column(String(32), nullable=True)
    customer_notes = Column(Text, nullable=True)
    created_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    stripe_payment_intent_id = Column(String(255), nullable=True)
    stripe_checkout_session_id = Column(String(255), nullable=True)
    fulfilled_warehouse_id = Column(
        UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True
    )
    fulfilled_at = Column(DateTime(timezone=True), nullable=True)
    fulfillment_notes = Column(Text, nullable=True)
    labels = Column(JSONB, nullable=False, default=list, server_default="[]")
    internal_notes = Column(JSONB, nullable=False, default=list, server_default="[]")
    attachments = Column(JSONB, nullable=False, default=list, server_default="[]")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    items = relationship(
        "ShopOrderItem", back_populates="order", cascade="all, delete-orphan", lazy="selectin"
    )


class ShopOrderItem(Base):
    """Priced snapshot of one line on a shop order — prices are copied at
    checkout so later catalogue edits never rewrite history."""

    __tablename__ = "shop_order_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    order_id = Column(
        UUID(as_uuid=True), ForeignKey("shop_orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    shop_item_id = Column(
        UUID(as_uuid=True), ForeignKey("shop_items.id", ondelete="RESTRICT"), nullable=False
    )
    item_name = Column(String(255), nullable=False)
    product_type = Column(String(24), nullable=False, default="item", server_default="item")
    unit_price_aed = Column(Numeric(10, 2), nullable=False)
    quantity = Column(Integer, nullable=False, default=1)
    is_preorder = Column(Boolean, nullable=False, default=False)
    selected_options = Column(JSONB, nullable=False, default=dict, server_default="{}")
    care_plus_tier = Column(String(24), nullable=True)
    care_plus_fee_aed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0.00")
    assigned_kit_ids = Column(JSONB, nullable=False, default=list, server_default="[]")
    fulfillments = Column(JSONB, nullable=False, default=list, server_default="[]")

    order = relationship("ShopOrder", back_populates="items")
