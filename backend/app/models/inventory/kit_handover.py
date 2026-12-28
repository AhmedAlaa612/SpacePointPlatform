import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class CohortKitAllocation(Base):
    """Links a physical kit to a team or student within a cohort.

    `kit_id` is intentionally NOT unique per cohort so a student who scans or
    types a kit ID already claimed by someone else is warned (not blocked) and
    ops can compare photos and resolve the conflict from the Cohort Kits tab.
    """

    __tablename__ = "cohort_kit_allocations"
    __table_args__ = (
        Index(
            "uq_cohort_kit_alloc_team",
            "cohort_id",
            "team_id",
            unique=True,
            postgresql_where=text("team_id IS NOT NULL"),
        ),
        Index(
            "uq_cohort_kit_alloc_user",
            "cohort_id",
            "user_id",
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id = Column(
        UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kit_id = Column(
        UUID(as_uuid=True), ForeignKey("kits.id", ondelete="SET NULL"), nullable=True, index=True
    )
    team_id = Column(
        UUID(as_uuid=True), ForeignKey("learner_teams.id", ondelete="CASCADE"), nullable=True, index=True
    )
    user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    assigned_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # ok | issue
    current_state = Column(String(16), nullable=False, default="ok", server_default="ok")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class KitHandoverLog(Base):
    """Advisory handover check, mid-program issue report, or ops confirmation.

    Student reports never silently mutate warehouse stock; ops reviews them in
    the Cohort Kits console and uses explicit shortcuts to adjust kit counts or
    flag a kit as damaged.
    """

    __tablename__ = "kit_handover_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    allocation_id = Column(
        UUID(as_uuid=True),
        ForeignKey("cohort_kit_allocations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    cohort_id = Column(
        UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kit_id = Column(
        UUID(as_uuid=True), ForeignKey("kits.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # NULL when logged ad-hoc from the persistent top Kit button.
    program_item_id = Column(
        UUID(as_uuid=True), ForeignKey("lms_program_items.id", ondelete="SET NULL"), nullable=True, index=True
    )
    # handover | issue_update | ops_confirm
    event_type = Column(String(24), nullable=False)
    # ok | issue
    status = Column(String(16), nullable=False)
    comment = Column(Text, nullable=True)
    # [{"bucket": str, "path": str}, ...]
    photos = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    logged_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # resolved | inventory_updated | ignored
    ops_resolution = Column(String(24), nullable=True)
    ops_note = Column(Text, nullable=True)
    ops_resolved_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    ops_resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
