"""Temporary partner assignment locks, extension requests, and info requests."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base


class SalesAssignment(Base):
    """Temporary partner or team ownership on a single SalesLead."""

    __tablename__ = "sales_assignments"
    __table_args__ = (
        Index(
            "uq_sales_assignments_one_ongoing_per_lead",
            "lead_id",
            unique=True,
            postgresql_where=text("status = 'ongoing'"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    partner_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # curated_pool | partner_submission | admin_assigned
    intake_source = Column(String(32), nullable=False, default="curated_pool")
    track_key = Column(String(64), nullable=False, default="active_bd")
    commission_rate_pct = Column(Numeric(5, 2), nullable=False, default=5, server_default="5.00")

    # requested | ongoing | closed
    status = Column(
        String(24), nullable=False, default="requested", server_default="requested", index=True
    )
    # won | lost | handed_off | expired | released | rejected | reassigned
    close_outcome = Column(String(32), nullable=True)

    request_note = Column(Text, nullable=True)
    decision_reason = Column(Text, nullable=True)
    approved_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    approved_at = Column(DateTime(timezone=True), nullable=True)
    first_outreach_at = Column(DateTime(timezone=True), nullable=True)
    last_update_at = Column(DateTime(timezone=True), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    extension_count = Column(Integer, nullable=False, default=0, server_default="0")
    sla_warned_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesAssignmentRequest(Base):
    """Structured extension or information request attached to a SalesAssignment."""

    __tablename__ = "sales_assignment_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    assignment_id = Column(
        UUID(as_uuid=True),
        ForeignKey("sales_assignments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # extension | information
    request_type = Column(String(24), nullable=False)
    category = Column(String(64), nullable=True)
    # open | approved | rejected | answered
    status = Column(String(24), nullable=False, default="open", server_default="open", index=True)
    requested_days = Column(Integer, nullable=True)
    message = Column(Text, nullable=False)
    response_text = Column(Text, nullable=True)
    requested_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
