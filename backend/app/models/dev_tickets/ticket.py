"""Technical tickets (developer role backlog) — `dev_tickets`.

Standalone from inventory hardware RMA tickets (`support_tickets`) and interns
projects. Two zero-cost seams (`department`, `delegated_from_ticket_id`) leave
room for future ops/inventory/interns boards without a rewrite.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base

TICKET_TYPES = ("problem", "feature", "task")
TICKET_STATUSES = ("submitted", "queue", "under_dev", "under_review", "resolved")
TICKET_VISIBILITIES = ("general", "private")
REVIEW_STATES = ("pending", "changes_required", "approved")
TICKET_PRIORITIES = ("low", "medium", "high", "urgent")


class DevTicket(Base):
    __tablename__ = "dev_tickets"
    __table_args__ = (
        CheckConstraint(
            "type IN ('problem', 'feature', 'task')", name="ck_dev_tickets_type"
        ),
        CheckConstraint(
            "status IN ('submitted', 'queue', 'under_dev', 'under_review', 'resolved')",
            name="ck_dev_tickets_status",
        ),
        CheckConstraint(
            "visibility IN ('general', 'private')", name="ck_dev_tickets_visibility"
        ),
        CheckConstraint(
            "review_state IS NULL OR review_state IN ('pending', 'changes_required', 'approved')",
            name="ck_dev_tickets_review_state",
        ),
        CheckConstraint(
            "priority IN ('low', 'medium', 'high', 'urgent')",
            name="ck_dev_tickets_priority",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_number = Column(String(24), nullable=False, unique=True, index=True)
    department = Column(
        String(32), nullable=False, default="tech", server_default="tech", index=True
    )
    delegated_from_ticket_id = Column(
        UUID(as_uuid=True), ForeignKey("dev_tickets.id", ondelete="SET NULL"), nullable=True
    )
    type = Column(String(16), nullable=False, index=True)
    status = Column(
        String(16), nullable=False, default="submitted", server_default="submitted", index=True
    )
    priority = Column(
        String(16), nullable=False, default="medium", server_default="medium", index=True
    )
    visibility = Column(
        String(16), nullable=False, default="general", server_default="general", index=True
    )
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False)
    labels = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    links = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    queue_position = Column(Integer, nullable=True, index=True)
    needed_by_date = Column(Date, nullable=True)
    expected_date = Column(Date, nullable=True)
    needs_clarification = Column(
        Boolean, nullable=False, default=False, server_default=text("false"), index=True
    )
    review_state = Column(String(24), nullable=True)
    reviewer_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    review_request_note = Column(Text, nullable=True)
    # Review feedback does not block the developer from continuing work.
    review_feedback = Column(Text, nullable=True)
    reviewed_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    reporter_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reporter_role = Column(String(32), nullable=False)
    context_meta = Column(JSONB, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True, index=True)
    resolved_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolution_message = Column(Text, nullable=True)
    last_activity_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        index=True,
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
