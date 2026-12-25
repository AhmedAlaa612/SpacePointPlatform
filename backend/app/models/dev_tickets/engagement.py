"""Engagement tables for technical tickets: assignees, comments, attachments, reads."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base

MAX_TICKET_ATTACHMENT_BYTES = 100 * 1024 * 1024  # 100 MB per ticket (SUM size_bytes)


class DevTicketAssignee(Base):
    """Multi-assignee join — the ticket keeps one shared status."""

    __tablename__ = "dev_ticket_assignees"

    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    assigned_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    assigned_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class DevTicketComment(Base):
    __tablename__ = "dev_ticket_comments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    author_name = Column(String(255), nullable=False)
    author_role = Column(String(32), nullable=False)
    is_internal = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    parent_comment_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_ticket_comments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    body = Column(Text, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        index=True,
    )


class DevTicketAttachment(Base):
    """Ticket-level or per-comment attachment. Stored as (bucket, path) like A2 rows."""

    __tablename__ = "dev_ticket_attachments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    comment_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_ticket_comments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    uploaded_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    file_name = Column(String(255), nullable=False)
    content_type = Column(String(128), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    bucket = Column(String(64), nullable=False)
    path = Column(String(512), nullable=False)
    label = Column(String(100), nullable=True)
    is_resolution = Column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class DevTicketRead(Base):
    """Per-user last-read marker for unread highlighting and read receipts."""

    __tablename__ = "dev_ticket_reads"

    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    last_read_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class DevTicketTimeEntry(Base):
    """Editable manual time buckets logged per ticket (e.g. Planning, Design, Coding, Testing)."""

    __tablename__ = "dev_ticket_time_entries"
    __table_args__ = (
        CheckConstraint("minutes > 0", name="ck_dev_ticket_time_entries_minutes_pos"),
        UniqueConstraint(
            "ticket_id", "category_label", name="uq_dev_ticket_time_entries_ticket_label"
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category_label = Column(String(40), nullable=False)
    minutes = Column(Integer, nullable=False)
    logged_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


STICKY_NOTE_COLORS = ("lime", "green", "red", "blue")
MAX_STICKY_NOTES = 12


class DevStickyNote(Base):
    """Shared paperclipped scratch notes displayed on the Dev Backlog dashboard."""

    __tablename__ = "dev_sticky_notes"
    __table_args__ = (
        CheckConstraint(
            "color IN ('lime', 'green', 'red', 'blue')",
            name="ck_dev_sticky_notes_color",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    body = Column(Text, nullable=False, default="", server_default=text("''"))
    color = Column(String(16), nullable=False, default="lime", server_default=text("'lime'"))
    sort_order = Column(Integer, nullable=False, default=0, server_default=text("0"))
    created_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
