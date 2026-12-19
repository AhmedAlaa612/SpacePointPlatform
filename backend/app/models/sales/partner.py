"""BD Partner profiles and dedicated onboarding pipeline models."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class SalesPartnerProfile(Base):
    """1:1 Business Development Partner record linked to users."""

    __tablename__ = "sales_partner_profiles"

    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # in_progress | under_review | approved | rejected
    onboarding_status = Column(
        String(32), nullable=False, default="in_progress", server_default="in_progress", index=True
    )
    # active | paused | suspended
    partner_status = Column(
        String(32), nullable=False, default="active", server_default="active", index=True
    )
    default_track_key = Column(String(64), nullable=True)
    active_cap_override = Column(Integer, nullable=True)
    agreement_signed_at = Column(DateTime(timezone=True), nullable=True)
    signed_agreement_path = Column(Text, nullable=True)
    country = Column(String(100), nullable=True)
    bio_notes = Column(Text, nullable=True)
    admin_notes = Column(Text, nullable=True)
    onboarding_started_at = Column(DateTime(timezone=True), nullable=True)
    onboarding_deadline = Column(DateTime(timezone=True), nullable=True, index=True)
    onboarding_extension_used = Column(Boolean, nullable=False, default=False, server_default="false")
    onboarding_submitted_at = Column(DateTime(timezone=True), nullable=True)
    reviewed_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesOnboardingStage(Base):
    """Ordered stage container grouping multiple onboarding items with optional approval gate."""

    __tablename__ = "sales_onboarding_stages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sort_order = Column(Integer, nullable=False, default=1)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    requires_approval = Column(Boolean, nullable=False, default=False, server_default="false")
    deadline_days = Column(Integer, nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesOnboardingItem(Base):
    """Configurable onboarding step (video | text | pdf | document | quiz | upload)."""

    __tablename__ = "sales_onboarding_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    stage_id = Column(
        UUID(as_uuid=True),
        ForeignKey("sales_onboarding_stages.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    sort_order = Column(Integer, nullable=False, default=1)
    # video | text | pdf | document | quiz | upload
    item_type = Column(String(24), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    duration_label = Column(String(64), nullable=True)
    config = Column(JSONB, nullable=False, default=dict, server_default="{}")
    is_required = Column(Boolean, nullable=False, default=True, server_default="true")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesOnboardingStageState(Base):
    """Per-applicant stage approval/submission state for approval-gated stages."""

    __tablename__ = "sales_onboarding_stage_states"
    __table_args__ = (
        UniqueConstraint("user_id", "stage_id", name="uq_sales_onboarding_stage_state_user_stage"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stage_id = Column(
        UUID(as_uuid=True),
        ForeignKey("sales_onboarding_stages.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # in_progress | pending_approval | approved | revision_requested
    status = Column(String(32), nullable=False, default="in_progress", server_default="in_progress")
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    reviewed_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    reviewer_notes = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesOnboardingSubmission(Base):
    """Applicant response/completion record for a single SalesOnboardingItem."""

    __tablename__ = "sales_onboarding_submissions"
    __table_args__ = (
        UniqueConstraint("user_id", "item_id", name="uq_sales_onboarding_submission_user_item"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_id = Column(
        UUID(as_uuid=True),
        ForeignKey("sales_onboarding_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # pending | completed | passed | failed | submitted
    status = Column(String(24), nullable=False, default="pending", server_default="pending")
    score_pct = Column(Integer, nullable=True)
    response = Column(JSONB, nullable=False, default=dict, server_default="{}")
    reviewer_notes = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
