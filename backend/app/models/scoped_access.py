"""Scoped management grants for Program and Cohort access (`lms` vs `operations`).

Replaces the legacy `cohort_lms_editors` cohort-only/LMS-only table with a unified
model supporting:
- Program-level or Cohort-level grants (exactly one FK populated via CHECK constraint)
- Access mode:
  - `lms`: full LMS content authoring within the assigned Program/Cohort (plus
    picking & importing from anywhere on the platform)
  - `operations`: full Operations parity within the assigned Program/Cohort
- Optional `can_author_courses`: lets a grantee also create/edit master LMS
  Courses, Books, Missions, Learning Paths, and Quiz Bank items.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import UUID

from app.db.base import Base


class ScopedAccessGrant(Base):
    __tablename__ = "scoped_access_grants"
    __table_args__ = (
        CheckConstraint(
            "(program_id IS NOT NULL AND cohort_id IS NULL) OR (program_id IS NULL AND cohort_id IS NOT NULL)",
            name="ck_scoped_access_grants_single_target",
        ),
        CheckConstraint(
            "mode IN ('lms', 'operations')",
            name="ck_scoped_access_grants_mode",
        ),
        Index(
            "uq_scoped_access_grants_program_user",
            "program_id",
            "user_id",
            unique=True,
            postgresql_where=text("program_id IS NOT NULL"),
        ),
        Index(
            "uq_scoped_access_grants_cohort_user",
            "cohort_id",
            "user_id",
            unique=True,
            postgresql_where=text("cohort_id IS NOT NULL"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    program_id = Column(UUID(as_uuid=True), ForeignKey("programs.id", ondelete="CASCADE"), nullable=True, index=True)
    cohort_id = Column(UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=True, index=True)
    mode = Column(String(24), nullable=False, default="lms", server_default="lms")
    can_author_courses = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
