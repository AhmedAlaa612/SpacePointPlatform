import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class VendorCategory(Base):
    """Editable grouping vocabulary for vendors (mirrors ItemCategory)."""

    __tablename__ = "vendor_categories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(64), nullable=False, unique=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class Vendor(Base):
    """Supplier or merchant from whom SpacePoint purchases inventory or supplies."""

    __tablename__ = "vendors"
    __table_args__ = (
        UniqueConstraint("name", name="uq_vendors_name"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(160), nullable=False, index=True)
    category = Column(String(64), nullable=True)
    country = Column(String(64), nullable=True)
    city = Column(String(64), nullable=True)
    address = Column(Text, nullable=True)
    website_url = Column(String(512), nullable=True)
    logo_url = Column(String(512), nullable=True)
    contact_name = Column(String(128), nullable=True)
    contact_email = Column(String(255), nullable=True)
    contact_phone = Column(String(64), nullable=True)
    contact_whatsapp = Column(String(64), nullable=True)
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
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

    items = relationship("VendorItem", back_populates="vendor", cascade="all, delete-orphan")


class VendorItem(Base):
    """Link between a Vendor and a Catalogue Item with current unit pricing and product URL."""

    __tablename__ = "vendor_items"
    __table_args__ = (
        UniqueConstraint("vendor_id", "item_id", name="uq_vendor_item"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id = Column(
        UUID(as_uuid=True), ForeignKey("items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    vendor_sku = Column(String(64), nullable=True)
    product_url = Column(String(512), nullable=True)
    unit_price_aed = Column(Numeric(10, 2), nullable=False)
    currency = Column(String(8), nullable=False, default="AED", server_default="AED")
    lead_time_days = Column(Integer, nullable=True)
    is_preferred = Column(Boolean, nullable=False, default=False, server_default="false")
    notes = Column(Text, nullable=True)
    last_price_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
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

    vendor = relationship("Vendor", back_populates="items")
    item = relationship("Item")
    price_logs = relationship(
        "VendorItemPriceLog",
        back_populates="vendor_item",
        cascade="all, delete-orphan",
        order_by="VendorItemPriceLog.changed_at.desc()",
    )


class VendorItemPriceLog(Base):
    """Immutable audit log of unit price updates for a vendor-item link."""

    __tablename__ = "vendor_item_price_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_item_id = Column(
        UUID(as_uuid=True), ForeignKey("vendor_items.id", ondelete="CASCADE"), nullable=False, index=True
    )
    old_price_aed = Column(Numeric(10, 2), nullable=True)
    new_price_aed = Column(Numeric(10, 2), nullable=False)
    source = Column(String(32), nullable=False, default="manual", server_default="manual")
    note = Column(Text, nullable=True)
    procurement_request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("procurement_requests.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    changed_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    changed_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    vendor_item = relationship("VendorItem", back_populates="price_logs")
