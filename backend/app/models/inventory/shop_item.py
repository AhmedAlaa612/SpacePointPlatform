import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class ShopItem(Base):
    """Ground Station storefront product (Step 7, extended M4 Shop 2.0).

    Supports individual catalogue `item`s, serialized `kit`s (via
    `kit_template_id`), and `training` add-ons, with soft warehouse
    allocations and optional Care+ protection pricing.
    """

    __tablename__ = "shop_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    item_id = Column(UUID(as_uuid=True), ForeignKey("items.id", ondelete="SET NULL"), nullable=True)
    product_type = Column(String(24), nullable=False, default="item", server_default="item")
    category = Column(String(64), nullable=True, index=True)
    kit_template_id = Column(
        UUID(as_uuid=True), ForeignKey("kit_templates.id", ondelete="SET NULL"), nullable=True, index=True
    )
    checkout_mode = Column(
        String(24), nullable=False, default="stripe_eligible", server_default="stripe_eligible"
    )
    slug = Column(String(128), nullable=False, unique=True, index=True)
    display_name = Column(String(255), nullable=False)
    subtitle = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    price_aed = Column(Numeric(10, 2), nullable=False, default=0)
    compare_at_price_aed = Column(Numeric(10, 2), nullable=True)
    weight_kg = Column(Numeric(6, 2), nullable=False, default=0.5, server_default="0.50")
    cover_image_url = Column(String(512), nullable=True)
    gallery_images = Column(JSONB, nullable=False, default=list, server_default="[]")
    specs = Column(JSONB, nullable=False, default=list, server_default="[]")
    customization_options = Column(JSONB, nullable=False, default=list, server_default="[]")
    care_plus_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    care_plus_price_aed = Column(Numeric(10, 2), nullable=True)
    care_plus_institutional_enabled = Column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    care_plus_institutional_price_aed = Column(Numeric(10, 2), nullable=True)
    is_published = Column(Boolean, nullable=False, default=False, index=True)
    is_preorder_enabled = Column(Boolean, nullable=False, default=True)
    preorder_message = Column(
        String(255),
        nullable=False,
        default="Pre-order available — Estimated dispatch within 2-3 weeks",
    )
    display_order = Column(Integer, nullable=False, default=0)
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

    allocations = relationship(
        "ShopItemWarehouse",
        back_populates="shop_item",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class ShopItemWarehouse(Base):
    """Per-warehouse soft sellable allocation for a ShopItem."""

    __tablename__ = "shop_item_warehouses"
    __table_args__ = (
        UniqueConstraint("shop_item_id", "warehouse_id", name="uq_shop_item_warehouse"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shop_item_id = Column(
        UUID(as_uuid=True), ForeignKey("shop_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    warehouse_id = Column(
        UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    allocation_mode = Column(
        String(24), nullable=False, default="all_available", server_default="all_available"
    )
    sellable_cap = Column(Integer, nullable=True)

    shop_item = relationship("ShopItem", back_populates="allocations")
