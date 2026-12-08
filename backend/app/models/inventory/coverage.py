"""Hardware Warranty, SpacePoint Care+ Coverage & Incident models (M5)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class HardwareCoverage(Base):
    """Warranty & Care+ protection contract tied to a sold Kit serial or order."""

    __tablename__ = "hardware_coverages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    coverage_number = Column(String(32), nullable=False, unique=True, index=True)
    kit_id = Column(
        UUID(as_uuid=True), ForeignKey("kits.id", ondelete="SET NULL"), nullable=True, index=True
    )
    serial_number = Column(String(64), nullable=False, index=True)
    product_name = Column(String(255), nullable=False)
    shop_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("shop_orders.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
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
    plan_tier = Column(
        String(64), nullable=False, default="warranty_only", server_default="warranty_only"
    )
    status = Column(String(24), nullable=False, default="active", server_default="active")
    purchase_date = Column(Date, nullable=False)
    warranty_expires_at = Column(Date, nullable=False)
    verification_deadline = Column(Date, nullable=False)
    care_plus_expires_at = Column(Date, nullable=True)
    max_incidents = Column(Integer, nullable=False, default=0, server_default="0")
    incidents_used = Column(Integer, nullable=False, default=0, server_default="0")
    service_fee_aed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0.00")
    annual_inspection_included = Column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    last_inspection_at = Column(Date, nullable=True)
    renewed_count = Column(Integer, nullable=False, default=0, server_default="0")
    notes = Column(Text, nullable=True)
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

    incidents = relationship(
        "CoverageIncident",
        back_populates="coverage",
        cascade="all, delete-orphan",
        order_by="CoverageIncident.created_at.desc()",
        lazy="selectin",
    )


class CoverageIncident(Base):
    """Recorded warranty claim, accidental damage Care+ incident, or inspection."""

    __tablename__ = "coverage_incidents"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    coverage_id = Column(
        UUID(as_uuid=True),
        ForeignKey("hardware_coverages.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("support_tickets.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    incident_type = Column(String(32), nullable=False)
    counts_toward_allowance = Column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    service_fee_aed = Column(Numeric(10, 2), nullable=False, default=0, server_default="0.00")
    summary = Column(String(255), nullable=False)
    resolution_notes = Column(Text, nullable=True)
    replacement_kit_id = Column(
        UUID(as_uuid=True), ForeignKey("kits.id", ondelete="SET NULL"), nullable=True
    )
    recorded_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    coverage = relationship("HardwareCoverage", back_populates="incidents")
