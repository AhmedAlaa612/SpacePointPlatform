"""Unified Independent Contractor Agreement models (SP-ICA-YYYY-NNN)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID

from app.db.base import Base


class ContractorAgreementRefCounter(Base):
    """Per-calendar-year row-locked sequence for SP-ICA-YYYY-NNN."""

    __tablename__ = "contractor_agreement_ref_counters"

    year = Column(Integer, primary_key=True)
    last_number = Column(Integer, nullable=False, default=0, server_default="0")


class ContractorAgreement(Base):
    """Role-modular Independent Contractor Agreement (Schedule A / Schedule B / both)."""

    __tablename__ = "contractor_agreements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ref_number = Column(String(64), nullable=False, unique=True, index=True)
    schedules = Column(
        ARRAY(String(16)), nullable=False, default=list
    )  # ["A"], ["B"], or ["A", "B"]
    # pending_signature | signed | superseded | voided
    status = Column(
        String(32),
        nullable=False,
        default="pending_signature",
        server_default="pending_signature",
        index=True,
    )
    effective_date = Column(Date, nullable=False)
    full_legal_name = Column(String(255), nullable=False)
    nationality = Column(String(120), nullable=True)
    # passport | emirates_id
    id_type = Column(String(32), nullable=True)
    id_number = Column(String(120), nullable=True)
    residential_address = Column(String(300), nullable=True)
    country = Column(String(120), nullable=True)
    email = Column(String(255), nullable=False)
    mobile = Column(String(80), nullable=True)
    photo_consent = Column(Boolean, nullable=True)
    # {key: {"received": bool, "verified_by": str | None, "verified_at": str | None}}
    compliance_checks = Column(JSONB, nullable=False, default=dict, server_default="{}")
    unsigned_pdf_path = Column(Text, nullable=True)
    signed_pdf_path = Column(Text, nullable=True)
    signature_data = Column(Text, nullable=True)
    signed_at = Column(DateTime(timezone=True), nullable=True)
    superseded_by_id = Column(
        UUID(as_uuid=True),
        ForeignKey("contractor_agreements.id", ondelete="SET NULL"),
        nullable=True,
    )
    issued_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
