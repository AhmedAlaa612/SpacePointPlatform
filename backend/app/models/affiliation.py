import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class Affiliation(Base):
    """Self-reported school, university, company, or institution affiliation.

    Deliberately separate from `organizations` — `organizations` represents
    B2B/partner tenant accounts (with logins, sandboxes, grants, quotas, and
    cohorts), whereas `affiliations` stores where a person studies or works
    without ever colliding with partner organization membership.
    """

    __tablename__ = "affiliations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False)
    normalized_name = Column(String(255), nullable=False, unique=True, index=True)
    kind = Column(String(32), nullable=False, default="university", server_default="university")  # university|school|company|other
    aliases = Column(JSONB, nullable=False, default=list, server_default="[]")
    is_verified = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
