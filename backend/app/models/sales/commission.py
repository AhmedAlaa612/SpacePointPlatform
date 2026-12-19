"""Collections-backed BD partner commission ledger."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Index, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base


class SalesCommission(Base):
    """Partner commission triggered by eligible customer cash collected (ex. VAT)."""

    __tablename__ = "sales_commissions"
    __table_args__ = (
        Index(
            "uq_sales_commissions_commercial_doc_id",
            "commercial_document_id",
            unique=True,
            postgresql_where=text("commercial_document_id IS NOT NULL"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    assignment_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_assignments.id", ondelete="SET NULL"), nullable=True, index=True
    )
    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    partner_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    commercial_document_id = Column(
        UUID(as_uuid=True), ForeignKey("commercial_documents.id", ondelete="SET NULL"), nullable=True
    )
    receipt_number = Column(String(64), nullable=False)
    eligible_collected_aed = Column(Numeric(12, 2), nullable=False)
    rate_pct = Column(Numeric(5, 2), nullable=False)
    commission_aed = Column(Numeric(12, 2), nullable=False)
    # pending_approval | approved | paid | voided
    status = Column(
        String(24),
        nullable=False,
        default="pending_approval",
        server_default="pending_approval",
        index=True,
    )
    collected_at = Column(DateTime(timezone=True), nullable=True)
    paid_at = Column(DateTime(timezone=True), nullable=True)
    payout_reference = Column(String(128), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
