import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class Cohort(Base):
    """One actual run of a program — real dates, a location, a capacity, and
    the registrations that go with it. status tracks the registration
    lifecycle. Staffing (unstaffed|open_call|staffed) lives on Session, not
    here (moved 2026-07-24, W4) — assignment is per-session, so a cohort
    with several sessions can be partly staffed; there's no single cohort-
    level staffing state to store."""

    __tablename__ = "cohorts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    program_id = Column(UUID(as_uuid=True), ForeignKey("programs.id", ondelete="CASCADE"), nullable=False)
    variation_id = Column(
        UUID(as_uuid=True), ForeignKey("program_variations.id", ondelete="SET NULL"), nullable=True, index=True,
    )
    is_template_legacy = Column(Boolean, nullable=False, default=False, server_default="false")
    name = Column(String(255), nullable=False)
    starts_on = Column(Date, nullable=True)
    ends_on = Column(Date, nullable=True)
    # Legacy free text — superseded by location_id (2026-08-01), kept
    # unused rather than dropped so nothing already typed here is lost.
    location = Column(String(128), nullable=True)
    location_map_url = Column(Text, nullable=True)
    # The cohort's venue — the same `locations` table kits and stock already
    # use. A session can override this for the rare one-off that meets
    # somewhere else (see Session.location_id).
    location_id = Column(UUID(as_uuid=True), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True)
    # Which warehouse at that location equipment is picked from (2026-08-01).
    # NULL = resolve it: the location's only warehouse if it has exactly one,
    # otherwise ops has to say which shelf. Location and warehouse are kept
    # separate on purpose — a location can hold several warehouses, so
    # "Dubai" alone was never precise enough to pull stock from. A session
    # can override this the same way it overrides location_id.
    warehouse_id = Column(UUID(as_uuid=True), ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True)
    capacity = Column(Integer, nullable=True)
    # I5-2. NULL = inherit from the program. See Program.duration_hours.
    duration_hours = Column(Numeric(5, 2), nullable=True)
    lead_instructor_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    # planned|registration_open|running|completed|cancelled
    # NOTE: VARCHAR(24), not (16) — 'registration_open' itself is 17 chars.
    status = Column(String(24), nullable=False, default="planned")

    madar_invitation_batch = Column(String(64), nullable=True)
    notes = Column(Text, nullable=True)
    # Ops-set once per cohort — the master poster template link a team's
    # working copy is duplicated from (August Build Brief, Branch 3).
    poster_template_url = Column(String(512), nullable=True)

    # B2B private cohort (V2 R1-2 delta)
    organization_id = Column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True)
    visibility = Column(String(12), nullable=False, default="public")  # public|private
    management_mode = Column(String(20), nullable=False, default="spacepoint", server_default="spacepoint", index=True)

    def __init__(self, **kwargs):
        if kwargs.get("management_mode") is None:
            kwargs["management_mode"] = (
                "partner" if kwargs.get("organization_id") is not None else "spacepoint"
            )
        super().__init__(**kwargs)

    # Student-facing title override for LMS checklist. When set, replaces the
    # default "Program Name — Cohort Name" label shown to students. Ops can
    # freely set, edit, or clear this from the LMS program authoring screen.
    checklist_title_override = Column(String(255), nullable=True)

    # Submission time windows & brackets (2026-09) — e.g. Early Bird bonus,
    # On-Time, Late penalties. Array of dicts: [{id, name, cutoff_at, points, badge, ...}].
    submission_windows = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Excuse / invitation letter configuration for qualified finalists
    excuse_letter_config = Column(JSONB, nullable=False, default=dict, server_default="{}")

    keep_course_access_after_completion = Column(
        Boolean, nullable=False, default=True, server_default="true",
    )
    inherit_default_checklists = Column(
        Boolean, nullable=False, default=True, server_default="true",
    )

    # Nullable cohort-level overrides (seeded from variation on create; NULL = inherit from Program)
    pricing_model = Column(String(24), nullable=True)
    price = Column(Numeric(10, 2), nullable=True)
    completion_rule_type = Column(String(16), nullable=True)
    completion_rule_value = Column(Numeric(6, 2), nullable=True)
    default_certificate_template_id = Column(
        UUID(as_uuid=True), ForeignKey("program_certificate_templates.id", ondelete="SET NULL"), nullable=True,
    )
    default_team_certificate_template_id = Column(
        UUID(as_uuid=True), ForeignKey("program_certificate_templates.id", ondelete="SET NULL"), nullable=True,
    )

    # Cohort coordinator visibility mode:
    # 'general' = all coordinators in the org can access/manage;
    # 'assigned' = only org owner + coordinators explicitly listed in cohort_coordinators
    coordinator_access_mode = Column(String(16), nullable=False, default="general", server_default="general")

    # Per-cohort partner access mode:
    # 'manage' = partner organization owner/coordinators/instructors keep their
    #            normal editing privileges on this cohort;
    # 'read_only' = partner organization members are view-only for this cohort.
    # SpacePoint Ops/Admin and scoped operations/LMS grants remain exempt.
    organization_access_mode = Column(String(16), nullable=False, default="manage", server_default="manage")

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class CohortCoordinator(Base):
    """Explicit coordinator assignment linking an org coordinator User to a Cohort."""

    __tablename__ = "cohort_coordinators"
    __table_args__ = (
        UniqueConstraint("cohort_id", "user_id", name="uq_cohort_coordinators_cohort_user"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    cohort_id = Column(UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    added_by_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
