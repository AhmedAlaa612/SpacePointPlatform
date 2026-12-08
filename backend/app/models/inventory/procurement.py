import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class ProcurementRequest(Base):
    """Inventory or general purchasing request flowing through par-level auto-approval
    or COO/Admin review, Team/Self purchase + receipt, and partial/full warehouse receive."""

    __tablename__ = "procurement_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_number = Column(String(32), nullable=False, unique=True, index=True)
    title = Column(String(200), nullable=False)
    request_type = Column(String(24), nullable=False, default="inventory", server_default="inventory")
    category = Column(String(64), nullable=True)
    department = Column(String(64), nullable=True)
    priority = Column(String(16), nullable=False, default="medium", server_default="medium")

    target_warehouse_id = Column(
        UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True, index=True
    )
    delivery_location = Column(String(255), nullable=True)
    needed_by = Column(Date, nullable=True)

    justification = Column(Text, nullable=True)
    options_considered = Column(Text, nullable=True)

    fulfillment_mode = Column(String(16), nullable=False, default="team", server_default="team")
    payment_proof_url = Column(String(512), nullable=True)

    receipt_bucket = Column(String(64), nullable=True)
    receipt_path = Column(String(512), nullable=True)
    receipt_filename = Column(String(255), nullable=True)
    receipt_form_confirmed_at = Column(DateTime(timezone=True), nullable=True)
    receipt_form_confirmed_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    status = Column(
        String(32),
        nullable=False,
        default="pending_approval",
        server_default="pending_approval",
        index=True,
    )
    labels = Column(JSONB, nullable=False, default=list, server_default="[]")
    requires_approval = Column(Boolean, nullable=False, default=True, server_default="true")
    auto_approved = Column(Boolean, nullable=False, default=False, server_default="false")
    auto_approval_reason = Column(Text, nullable=True)

    estimated_total_aed = Column(Numeric(12, 2), nullable=False, default=0, server_default="0")
    actual_total_aed = Column(Numeric(12, 2), nullable=True)

    requested_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    reviewed_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    assigned_buyer_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    purchased_at = Column(DateTime(timezone=True), nullable=True)
    resolved_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at = Column(DateTime(timezone=True), nullable=True)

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
        "ProcurementRequestItem",
        back_populates="request",
        cascade="all, delete-orphan",
        order_by="ProcurementRequestItem.sort_order, ProcurementRequestItem.created_at",
    )
    notes = relationship(
        "ProcurementRequestNote",
        back_populates="request",
        cascade="all, delete-orphan",
        order_by="ProcurementRequestNote.created_at.asc()",
    )


class ProcurementRequestItem(Base):
    """Line item inside a procurement request (existing catalogue item, proposed new item, or general expense)."""

    __tablename__ = "procurement_request_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("procurement_requests.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    item_id = Column(
        UUID(as_uuid=True), ForeignKey("items.id", ondelete="SET NULL"), nullable=True, index=True
    )
    is_new_item = Column(Boolean, nullable=False, default=False, server_default="false")
    item_name = Column(String(160), nullable=False)
    proposed_category = Column(String(32), nullable=True)
    proposed_subcategory = Column(String(64), nullable=True)
    specification = Column(String(255), nullable=True)

    quantity = Column(Integer, nullable=False)
    received_qty = Column(Integer, nullable=False, default=0, server_default="0")
    estimated_unit_price_aed = Column(Numeric(10, 2), nullable=True)
    actual_unit_price_aed = Column(Numeric(10, 2), nullable=True)

    vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True, index=True
    )
    vendor_item_id = Column(
        UUID(as_uuid=True), ForeignKey("vendor_items.id", ondelete="SET NULL"), nullable=True
    )
    product_url = Column(String(512), nullable=True)

    shortfall_snapshot = Column(Integer, nullable=True)
    par_eligible = Column(Boolean, nullable=False, default=False, server_default="false")
    notes = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    request = relationship("ProcurementRequest", back_populates="items")


class ProcurementRequestNote(Base):
    """Chronological timeline of status transitions, clarifications, receipts, and comments."""

    __tablename__ = "procurement_request_notes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("procurement_requests.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    note_type = Column(String(32), nullable=False, default="comment", server_default="comment")
    body = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    request = relationship("ProcurementRequest", back_populates="notes")
