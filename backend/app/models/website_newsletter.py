import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class Newsletter(Base):
    """Past newsletter issue backing the marketing site's archive."""

    __tablename__ = "newsletters"
    __table_args__ = (
        UniqueConstraint("display_order", name="uq_newsletters_display_order"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(255), nullable=False)
    issue_date = Column(String(64), nullable=False)
    cover_url = Column(String(512), nullable=True)
    file_url = Column(String(512), nullable=False)
    display_order = Column(Integer, nullable=False, default=1)
    is_active = Column(Boolean, nullable=False, default=True)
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


class WebsiteLead(Base):
    """Lead captured from the public site (newsletter subscribe and
    Program Estimator proposal/call requests)."""

    __tablename__ = "website_leads"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), nullable=False)
    lead_type = Column(String(32), nullable=False, default="newsletter")
    status = Column(String(32), nullable=False, default="new")

    # Program Estimator fields (nullable for legacy newsletter leads)
    contact_id = Column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    labels = Column(JSONB, nullable=False, default=list, server_default="[]")
    reference_code = Column(String(32), nullable=True, unique=True, index=True)
    request_mode = Column(String(32), nullable=True)  # proposal | call
    contact_name = Column(String(255), nullable=True)
    organization_name = Column(String(255), nullable=True)
    phone = Column(String(64), nullable=True)
    audience_slug = Column(String(64), nullable=True, index=True)
    audience_label = Column(String(255), nullable=True)
    goal_text = Column(String(512), nullable=True)
    program_slug = Column(String(64), nullable=True)
    program_name = Column(String(255), nullable=True)
    participants = Column(Integer, nullable=True)
    age_group = Column(String(255), nullable=True)
    language = Column(String(64), nullable=True)
    location_pref = Column(String(128), nullable=True)
    preferred_start = Column(String(64), nullable=True)
    schedule_pref = Column(String(128), nullable=True)
    cohorts = Column(Integer, nullable=True)
    estimated_total_aed = Column(Integer, nullable=True)
    per_participant_aed = Column(Integer, nullable=True)
    estimated_list_total_aed = Column(Integer, nullable=True)
    kits_needed = Column(Integer, nullable=True)
    instructors_label = Column(String(128), nullable=True)
    session_id = Column(String(64), nullable=True)
    admin_notes = Column(Text, nullable=True)
    snapshot = Column(JSONB, nullable=False, default=dict, server_default="{}")
    updated_at = Column(
        DateTime(timezone=True),
        nullable=True,
        onupdate=lambda: datetime.now(timezone.utc),
    )

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
