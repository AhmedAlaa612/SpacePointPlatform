import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.db.base import Base


class Announcement(Base):
    """Admin-authored email broadcast draft or published send.

    Structured content blocks (`sections`) and `audience_filter` live as JSONB
    alongside `rendered_html` / `rendered_text` snapshots stamped at publish time
    so historical sent broadcasts retain the exact markup delivered.
    """

    __tablename__ = "announcements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(255), nullable=False)
    subject = Column(String(500), nullable=False)
    theme = Column(String(16), nullable=False, default="dark", server_default="dark")
    eyebrow = Column(String(160), nullable=False, default="SPACEPOINT ANNOUNCEMENT", server_default="SPACEPOINT ANNOUNCEMENT")
    headline = Column(String(500), nullable=False)
    intro_text = Column(Text, nullable=False, default="", server_default="")
    banner_url = Column(Text, nullable=True)
    banner_alt = Column(String(255), nullable=True)
    sections = Column(JSONB, nullable=False, default=list, server_default="[]")
    cta_label = Column(String(160), nullable=True)
    cta_url = Column(String(1024), nullable=True)
    footer_note = Column(Text, nullable=False, default="", server_default="")
    audience_filter = Column(JSONB, nullable=False, default=dict, server_default="{}")

    # draft | sending | sent | partial_failed
    status = Column(String(24), nullable=False, default="draft", server_default="draft", index=True)
    rendered_html = Column(Text, nullable=True)
    rendered_text = Column(Text, nullable=True)

    created_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    published_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    published_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    recipients = relationship(
        "AnnouncementRecipient",
        back_populates="announcement",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class AnnouncementRecipient(Base):
    """Per-recipient delivery log row for a published announcement."""

    __tablename__ = "announcement_recipients"
    __table_args__ = (
        UniqueConstraint("announcement_id", "email", name="uq_announcement_recipients_ann_email"),
        Index("ix_announcement_recipients_ann_status", "announcement_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    announcement_id = Column(
        UUID(as_uuid=True), ForeignKey("announcements.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    email = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    roles = Column(JSONB, nullable=False, default=list, server_default="[]")

    # pending | sent | failed
    status = Column(String(24), nullable=False, default="pending", server_default="pending", index=True)
    error_message = Column(Text, nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )

    announcement = relationship("Announcement", back_populates="recipients")
