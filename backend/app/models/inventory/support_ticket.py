"""Support Tickets, Messages & Attachments models (M5)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class SupportTicket(Base):
    """After-sales support case & RMA ledger workflow."""

    __tablename__ = "support_tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_number = Column(String(32), nullable=False, unique=True, index=True)
    public_access_token = Column(String(64), nullable=False, unique=True)
    status = Column(
        String(24), nullable=False, default="submitted", server_default="submitted", index=True
    )
    priority = Column(String(16), nullable=False, default="medium", server_default="medium")
    category = Column(
        String(32), nullable=False, default="hardware_defect", server_default="hardware_defect"
    )
    subject = Column(String(200), nullable=False)
    customer_name = Column(String(255), nullable=False)
    customer_email = Column(String(255), nullable=False, index=True)
    customer_phone = Column(String(64), nullable=True)
    organization_name = Column(String(255), nullable=True)
    contact_id = Column(
        UUID(as_uuid=True),
        ForeignKey("contacts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    shop_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("shop_orders.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    order_number_ref = Column(String(64), nullable=True)
    coverage_id = Column(
        UUID(as_uuid=True),
        ForeignKey("hardware_coverages.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    kit_id = Column(
        UUID(as_uuid=True), ForeignKey("kits.id", ondelete="SET NULL"), nullable=True, index=True
    )
    serial_number_ref = Column(String(64), nullable=True)
    labels = Column(JSONB, nullable=False, default=list, server_default="[]")
    assigned_to_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    rma_warehouse_id = Column(
        UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True
    )
    rma_action = Column(String(32), nullable=True)
    rma_processed_at = Column(DateTime(timezone=True), nullable=True)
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

    messages = relationship(
        "SupportTicketMessage",
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="SupportTicketMessage.created_at.asc()",
        lazy="selectin",
    )
    attachments = relationship(
        "SupportTicketAttachment",
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="SupportTicketAttachment.created_at.asc()",
        lazy="selectin",
    )


class SupportTicketMessage(Base):
    """Reply or internal staff note on a support ticket."""

    __tablename__ = "support_ticket_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("support_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author_type = Column(String(16), nullable=False)  # client | staff | system
    author_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    author_name = Column(String(255), nullable=False)
    is_internal_note = Column(Boolean, nullable=False, default=False, server_default="false")
    body = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    ticket = relationship("SupportTicket", back_populates="messages")


class SupportTicketAttachment(Base):
    """Uploaded diagnostic photo or PDF document linked to a ticket."""

    __tablename__ = "support_ticket_attachments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("support_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    message_id = Column(
        UUID(as_uuid=True),
        ForeignKey("support_ticket_messages.id", ondelete="SET NULL"),
        nullable=True,
    )
    bucket = Column(String(64), nullable=False)
    path = Column(String(512), nullable=False)
    filename = Column(String(255), nullable=False)
    content_type = Column(String(128), nullable=False)
    size_bytes = Column(Integer, nullable=False)
    uploaded_by_type = Column(String(16), nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    ticket = relationship("SupportTicket", back_populates="attachments")
