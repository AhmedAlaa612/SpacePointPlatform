"""Pydantic schemas for the Cohort and Session models (V2 R2-3 — registration
desk). Mirrors app/models/sessions/cohort.py and session.py field-for-field.
"""

from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

# planned|registration_open|running|completed|cancelled — see the Cohort
# model's own comment for the authoritative list.
CohortStatus = Literal["planned", "registration_open", "running", "completed", "cancelled"]
StaffingStatus = Literal["unstaffed", "open_call", "staffed"]
Visibility = Literal["public", "private"]
ManagementMode = Literal["spacepoint", "partner"]
OrganizationAccessMode = Literal["manage", "read_only"]


class CohortBase(BaseModel):
    name: str
    starts_on: date | None = None
    ends_on: date | None = None
    location: str | None = None
    location_id: UUID | None = None
    # Which warehouse equipment for this cohort's sessions comes from. NULL =
    # resolve it (the location's only warehouse if it has exactly one, else
    # ops has to say). Separate from location_id — a location can hold more
    # than one warehouse.
    warehouse_id: UUID | None = None
    capacity: int | None = None
    # How long each session runs. Session → cohort → program, first non-NULL
    # wins (see services/sessions/openings.py::resolve_duration) — set once
    # here and every session in the cohort inherits it unless a specific one
    # overrides it. Feeds the payment letter's hours column and what an
    # instructor sees before applying to work a session.
    duration_hours: Decimal | None = None
    lead_instructor_user_id: UUID | None = None
    madar_invitation_batch: str | None = None
    notes: str | None = None
    organization_id: UUID | None = None
    visibility: Visibility = "private"
    management_mode: ManagementMode = "spacepoint"
    organization_access_mode: OrganizationAccessMode = "manage"
    # Ops-set once per cohort — the master poster template link a team's
    # working copy is duplicated from.
    poster_template_url: str | None = None
    # Student-facing title override for LMS checklist. When set, replaces the
    # default "Program Name — Cohort Name" shown to students. Clear to revert
    # to the default fallback.
    checklist_title_override: str | None = None
    keep_course_access_after_completion: bool = True
    variation_id: UUID | None = None
    pricing_model: str | None = None
    price: Decimal | None = None
    completion_rule_type: str | None = None
    completion_rule_value: Decimal | None = None
    default_certificate_template_id: UUID | None = None
    default_team_certificate_template_id: UUID | None = None


class CohortCoordinatorOut(BaseModel):
    id: UUID
    full_name: str
    email: str


class CohortCreate(CohortBase):
    program_id: UUID
    status: CohortStatus = "planned"
    management_mode: ManagementMode | None = None
    keep_course_access_after_completion: bool | None = None
    import_default_checklists: bool = True
    checklist_source_program_id: UUID | None = None
    checklist_source_variation_id: UUID | None = None
    coordinator_access_mode: Literal["general", "assigned"] = "general"
    coordinator_user_ids: list[UUID] = []


class CohortUpdate(BaseModel):
    name: str | None = None
    starts_on: date | None = None
    ends_on: date | None = None
    location: str | None = None
    location_id: UUID | None = None
    warehouse_id: UUID | None = None
    capacity: int | None = None
    duration_hours: Decimal | None = None
    lead_instructor_user_id: UUID | None = None
    status: CohortStatus | None = None
    madar_invitation_batch: str | None = None
    notes: str | None = None
    organization_id: UUID | None = None
    visibility: Visibility | None = None
    management_mode: ManagementMode | None = None
    organization_access_mode: OrganizationAccessMode | None = None
    poster_template_url: str | None = None
    checklist_title_override: str | None = None
    keep_course_access_after_completion: bool | None = None
    variation_id: UUID | None = None
    pricing_model: str | None = None
    price: Decimal | None = None
    completion_rule_type: str | None = None
    completion_rule_value: Decimal | None = None
    default_certificate_template_id: UUID | None = None
    default_team_certificate_template_id: UUID | None = None
    coordinator_access_mode: Literal["general", "assigned"] | None = None
    coordinator_user_ids: list[UUID] | None = None


class CohortOut(CohortBase):
    id: UUID
    program_id: UUID
    status: CohortStatus
    created_at: datetime
    # Convenience join populated only by the list endpoint (not a stored
    # field) — None everywhere else. Keeps the registrations/detail views
    # from needing a second request just to show which program a cohort
    # belongs to.
    program_name: str | None = None
    program_code: str | None = None
    organization_name: str | None = None
    # Same convenience-join pattern — whether this cohort's own program has
    # the competition domain's judging tools available (2026-08-24).
    program_is_competition: bool = False
    # Resolved from location_id, same convenience-join pattern.
    location_name: str | None = None
    location_maps_url: str | None = None
    # Resolved from warehouse_id, or auto-picked when the location has
    # exactly one warehouse. None means ops has to choose explicitly.
    effective_warehouse_id: UUID | None = None
    effective_warehouse_name: str | None = None
    # Operational counters, same convenience-join pattern as program_name —
    # populated only by the list endpoint, which is the worklist ops opens
    # daily ("which cohorts still need staffing / are filling up"). None
    # everywhere else rather than 0, so a detail view can't mistake
    # "not computed here" for "genuinely zero".
    sessions_count: int | None = None
    registrations_count: int | None = None
    unstaffed_count: int | None = None
    next_session_date: date | None = None
    org_capacity_limit: int | None = None
    linked_event_slug: str | None = None
    inherit_default_checklists: bool = True
    variation_name: str | None = None
    is_template_legacy: bool = False
    coordinator_access_mode: str = "general"
    coordinators: list[CohortCoordinatorOut] = []

    class Config:
        from_attributes = True


class GenerateSessionsRequest(BaseModel):
    # One or more weekdays that repeat every week — e.g. [1, 3] for a
    # Tuesday+Thursday course. 0=Monday .. 6=Sunday, matching Python's
    # date.weekday(). `count` is the number of WEEKS to generate over, so
    # weekdays=[1, 3], count=6 produces 12 sessions (Tue+Thu x 6 weeks).
    weekdays: list[int]
    count: int
    starts_at: time | None = None


class SessionInstructorOut(BaseModel):
    user_id: UUID
    full_name: str
    role: str

    class Config:
        from_attributes = True


class SessionOut(BaseModel):
    id: UUID
    cohort_id: UUID
    meeting_date: date
    starts_at: time | None = None
    title: str | None = None
    material_url: str | None = None
    # NULL = inherits the cohort's (then the program's) duration — see
    # services/sessions/openings.py::resolve_duration. This is the session's
    # own override, if it has one; the resolved value an instructor sees
    # before applying is computed there, not read off this field directly.
    duration_hours: Decimal | None = None
    staffing_status: StaffingStatus
    created_at: datetime
    # Populated only by the list endpoint — the instructor(s) assigned to
    # this specific session (see SessionInstructor).
    instructors: list[SessionInstructorOut] = []
    interested_count: int = 0
    # Instructors this open call is restricted to. Empty means unrestricted —
    # visible to every instructor/facilitator (see SessionCallTarget).
    target_user_ids: list[UUID] = []
    # NULL = inherits the cohort's location. `effective_location_*` is what
    # actually applies (session override if set, else the cohort's) — the
    # UI reads that, not location_id, so it never has to re-derive it.
    location_id: UUID | None = None
    effective_location_id: UUID | None = None
    effective_location_name: str | None = None
    # Same override pattern, for which warehouse equipment comes from — see
    # Cohort.warehouse_id.
    warehouse_id: UUID | None = None
    effective_warehouse_id: UUID | None = None
    effective_warehouse_name: str | None = None
    # What actually applies right now — session's own if it has any,
    # otherwise whatever the cohort (and, for materials, the program) sets.
    # See services/sessions/materials.py::resolve_for_session and
    # services/inventory/cohort_kits.py::resolve_session_kits.
    materials_count: int = 0
    kits_count: int = 0
    started_at: datetime | None = None
    completed_at: datetime | None = None
    instructor_checklist_overridden: bool = False
    internal_checklist_overridden: bool = False

    class Config:
        from_attributes = True


class GenerateSessionsResponse(BaseModel):
    created: list[SessionOut]
    skipped: int


class AddSessionRequest(BaseModel):
    # A single one-off session date — for schedules that don't fit a clean
    # weekly pattern (an irregular extra session, a make-up date, etc.),
    # as a complement to the bulk weekly generator above.
    meeting_date: date
    starts_at: time | None = None
    title: str | None = None
    material_url: str | None = None
    duration_hours: Decimal | None = None


class UpdateSessionRequest(BaseModel):
    """PATCH — only the fields present are applied. Lets ops fill in a
    title/material link after a session was bulk-generated with just a bare
    date."""
    meeting_date: date | None = None
    starts_at: time | None = None
    title: str | None = None
    material_url: str | None = None
    duration_hours: Decimal | None = None
    # Explicit null clears the override back to "inherit the cohort's
    # location" — same convention as every other inherit-unless-set field
    # here, so PATCH needs a sentinel to distinguish "don't touch" from
    # "clear it." exclude_unset in the router handles the distinction.
    location_id: UUID | None = None
    # Same convention, for the warehouse override.
    warehouse_id: UUID | None = None


class AssignInstructorRequest(BaseModel):
    user_id: UUID
    role_id: UUID | None = None


class BulkAssignInstructorRequest(BaseModel):
    """A cohort with 100 sessions shouldn't mean 100 taps (2026-08-01) —
    same instructor/role onto every listed session in one call."""
    session_ids: list[UUID]
    user_id: UUID
    role_id: UUID | None = None


class BulkOpenCallRequest(BaseModel):
    session_ids: list[UUID]
    target_user_ids: list[UUID] | None = None
    role_ids: list[UUID] | None = None


class BulkActionError(BaseModel):
    session_id: UUID
    detail: str


class BulkActionResult(BaseModel):
    """Partial success is normal, not exceptional — one session in a batch
    of 100 being already staffed shouldn't roll back the other 99."""
    succeeded: list[UUID] = []
    failed: list[BulkActionError] = []


class CompleteCohortRequest(BaseModel):
    send_certificates: bool = False


class CompleteCohortResponse(BaseModel):
    """W5 S5-2 — "completing a cohort with zero reports -> warning (not a
    block)": still 200 OK, the warning just rides along in the response
    rather than blocking the status flip."""
    cohort: CohortOut
    warnings: list[str] = []


CohortCloneCarryBucket = Literal[
    "basics",  # location_id, warehouse_id, capacity, duration_hours, visibility, org_id, poster
    "windows",  # submission_windows (JSONB)
    "roles",  # CohortOpening rows (overrides program seed)
    "materials",  # session_materials (cohort_id)
    "assessment",  # AssessmentCohortAssignment
    "checklist",  # LmsProgramCohortOverride + items deep copy
    "rubric",  # CompetitionRubric + criteria (cohort-scoped)
    "judges",  # CompetitionJudge rows (silent copy)
]


class CohortCloneRequest(BaseModel):
    name: str
    program_id: UUID  # Target program (allows cross-program clone)
    starts_on: date | None = None
    ends_on: date | None = None
    carry: list[CohortCloneCarryBucket] = Field(
        default_factory=lambda: ["basics", "windows", "roles", "materials", "assessment", "checklist", "rubric", "judges"]
    )
