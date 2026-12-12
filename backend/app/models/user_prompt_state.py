import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base


class UserPromptState(Base):
    """Tracks one-time interactive prompts shown to users (e.g. internship interest)."""

    __tablename__ = "user_prompt_state"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    prompt_key = Column(String(100), nullable=False)
    first_shown_at = Column(DateTime(timezone=True), nullable=True)
    answer = Column(String(50), nullable=True)  # yes | no | dismissed
    answered_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "prompt_key", name="uq_user_prompt_state_user_key"),
    )
