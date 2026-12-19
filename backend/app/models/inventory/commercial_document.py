"""Branded commercial documents (Quotations, Tax Invoices, Payment Receipts)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class CommercialDocument(Base):
    """A branded quotation, tax invoice, or payment receipt issued by SpacePoint FZC."""

    __tablename__ = "commercial_documents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    doc_type = Column(String(24), nullable=False, index=True)  # quotation | invoice | receipt
    doc_number = Column(String(64), nullable=False, unique=True, index=True)
    status = Column(String(24), nullable=False, default="draft", server_default="draft")
    title = Column(String(200), nullable=True)

    contact_id = Column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    shop_order_id = Column(
        UUID(as_uuid=True), ForeignKey("shop_orders.id", ondelete="SET NULL"), nullable=True, index=True
    )
    website_lead_id = Column(
        UUID(as_uuid=True), ForeignKey("website_leads.id", ondelete="SET NULL"), nullable=True, index=True
    )
    sales_lead_id = Column(
        UUID(as_uuid=True),
        ForeignKey(
            "sales_leads.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_commercial_documents_sales_lead_id",
        ),
        nullable=True,
        index=True,
    )
    parent_document_id = Column(
        UUID(as_uuid=True), ForeignKey("commercial_documents.id", ondelete="SET NULL"), nullable=True
    )

    client_name = Column(String(255), nullable=False)
    client_organization_name = Column(String(255), nullable=True)
    client_trn = Column(String(32), nullable=True)
    client_email = Column(String(255), nullable=True)
    client_phone = Column(String(64), nullable=True)
    client_address = Column(Text, nullable=True)

    issue_date = Column(Date, nullable=False)
    due_or_valid_date = Column(Date, nullable=True)
    currency = Column(String(8), nullable=False, default="AED", server_default="AED")
    vat_rate_pct = Column(Numeric(5, 2), nullable=False, default=5, server_default="5.00")
    subtotal_aed = Column(Numeric(12, 2), nullable=False, default=0, server_default="0.00")
    vat_amount_aed = Column(Numeric(12, 2), nullable=False, default=0, server_default="0.00")
    total_aed = Column(Numeric(12, 2), nullable=False, default=0, server_default="0.00")

    payment_method = Column(String(64), nullable=True)
    payment_reference = Column(String(128), nullable=True)
    intro_text = Column(Text, nullable=True)
    payment_terms = Column(Text, nullable=True)
    terms_conditions = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)

    include_stamp = Column(Boolean, nullable=False, default=True, server_default="true")
    include_signature = Column(Boolean, nullable=False, default=True, server_default="true")
    include_bank_details = Column(Boolean, nullable=False, default=True, server_default="true")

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

    lines = relationship(
        "CommercialDocumentLine",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="CommercialDocumentLine.sort_order",
        lazy="selectin",
    )


class CommercialDocumentLine(Base):
    """Line item belonging to a CommercialDocument."""

    __tablename__ = "commercial_document_lines"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    document_id = Column(
        UUID(as_uuid=True),
        ForeignKey("commercial_documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sort_order = Column(Integer, nullable=False, default=0)
    item_id = Column(UUID(as_uuid=True), ForeignKey("items.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    quantity = Column(Numeric(10, 2), nullable=False, default=1)
    unit_price_aed = Column(Numeric(12, 2), nullable=False, default=0)
    discount_aed = Column(Numeric(12, 2), nullable=False, default=0)
    vat_rate_pct = Column(Numeric(5, 2), nullable=False, default=5)
    line_subtotal_aed = Column(Numeric(12, 2), nullable=False, default=0)
    line_vat_aed = Column(Numeric(12, 2), nullable=False, default=0)
    line_total_aed = Column(Numeric(12, 2), nullable=False, default=0)

    document = relationship("CommercialDocument", back_populates="lines")
