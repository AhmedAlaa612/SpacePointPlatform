from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AudienceGoalSchema(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=255)
    description: str = Field(default="", max_length=512)
    default_program_slug: str = Field(..., min_length=1, max_length=64)
    default_participants: int = Field(default=30, ge=1, le=5000)


class AudienceGroupBase(BaseModel):
    slug: str = Field(..., min_length=1, max_length=64)
    title: str = Field(..., min_length=1, max_length=255)
    subtitle: str = Field(default="", max_length=512)
    default_participants: int = Field(default=30, ge=1, le=5000)
    default_age_group: str = Field(default="12–14", max_length=64)
    allowed_age_groups: list[str] = Field(default_factory=list)
    goals: list[AudienceGoalSchema] = Field(default_factory=list)
    display_order: int = 0
    is_active: bool = True


class AudienceGroupCreate(AudienceGroupBase):
    pass


class AudienceGroupUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    subtitle: Optional[str] = Field(default=None, max_length=512)
    default_participants: Optional[int] = Field(default=None, ge=1, le=5000)
    default_age_group: Optional[str] = Field(default=None, max_length=64)
    allowed_age_groups: Optional[list[str]] = None
    goals: Optional[list[AudienceGoalSchema]] = None
    display_order: Optional[int] = None
    is_active: Optional[bool] = None


class AudienceGroupOut(AudienceGroupBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: datetime
    updated_at: datetime


class EstimatorProgramBase(BaseModel):
    slug: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=255)
    tagline: str = Field(default="", max_length=512)
    duration: str = Field(default="", max_length=128)
    basis: str = Field(default="Per cohort", max_length=128)
    pricing_mode: str = Field(default="fixed_cohort", max_length=32)
    ladder_key: Optional[str] = Field(default=None, max_length=64)
    cohort_prices: list[int] = Field(default_factory=list)
    base_price: int = Field(default=0, ge=0)
    min_participants: int = Field(default=20, ge=0)
    max_participants: int = Field(default=500, ge=1)
    min_charge: Optional[int] = Field(default=None, ge=0)
    min_cohorts_for_ladder: Optional[int] = Field(default=None, ge=1)
    kit_ratio: int = Field(default=5, ge=0)
    kit_rule: str = Field(default="standard", max_length=32)
    instructor_ratio: int = Field(default=10, ge=0)
    min_instructors: int = Field(default=2, ge=0)
    instructor_rule: str = Field(default="standard", max_length=32)
    audience_slugs: list[str] = Field(default_factory=list)
    default_location: str = Field(default="On-site at venue", max_length=128)
    display_order: int = 0
    is_active: bool = True


class EstimatorProgramCreate(EstimatorProgramBase):
    pass


class EstimatorProgramUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    tagline: Optional[str] = Field(default=None, max_length=512)
    duration: Optional[str] = Field(default=None, max_length=128)
    basis: Optional[str] = Field(default=None, max_length=128)
    pricing_mode: Optional[str] = Field(default=None, max_length=32)
    ladder_key: Optional[str] = Field(default=None, max_length=64)
    cohort_prices: Optional[list[int]] = None
    base_price: Optional[int] = Field(default=None, ge=0)
    min_participants: Optional[int] = Field(default=None, ge=0)
    max_participants: Optional[int] = Field(default=None, ge=1)
    min_charge: Optional[int] = Field(default=None, ge=0)
    min_cohorts_for_ladder: Optional[int] = Field(default=None, ge=1)
    kit_ratio: Optional[int] = Field(default=None, ge=0)
    kit_rule: Optional[str] = Field(default=None, max_length=32)
    instructor_ratio: Optional[int] = Field(default=None, ge=0)
    min_instructors: Optional[int] = Field(default=None, ge=0)
    instructor_rule: Optional[str] = Field(default=None, max_length=32)
    audience_slugs: Optional[list[str]] = None
    default_location: Optional[str] = Field(default=None, max_length=128)
    display_order: Optional[int] = None
    is_active: Optional[bool] = None


class EstimatorProgramOut(EstimatorProgramBase):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: datetime
    updated_at: datetime


class PublicCaseStudyMiniOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    slug: str
    title: str
    category: str
    card_summary: str
    cover_image_url: str
    partner_name: Optional[str] = None
    audience_groups: list[str] = Field(default_factory=list)
    age_groups: list[str] = Field(default_factory=list)
    mapped_program_slug: Optional[str] = None
    default_participants: Optional[int] = None
    hero_metric_value: Optional[str] = None
    hero_metric_label: Optional[str] = None


class PublicEstimatorConfigOut(BaseModel):
    audiences: list[AudienceGroupOut]
    programs: list[EstimatorProgramOut]
    case_studies: list[PublicCaseStudyMiniOut]
    age_groups: list[str]
    languages: list[str]
    locations: list[str]
    schedules: list[str]


class EstimatorEventIn(BaseModel):
    session_id: str = Field(..., min_length=4, max_length=64)
    event_type: str = Field(..., min_length=2, max_length=64)
    audience_slug: Optional[str] = Field(default=None, max_length=64)
    goal_id: Optional[str] = Field(default=None, max_length=64)
    program_slug: Optional[str] = Field(default=None, max_length=64)
    participants: Optional[int] = Field(default=None, ge=0, le=10000)
    age_group: Optional[str] = Field(default=None, max_length=255)
    cohorts: Optional[int] = Field(default=None, ge=1, le=100)
    request_mode: Optional[str] = Field(default=None, max_length=32)
    metadata: dict = Field(default_factory=dict)


class EstimatorFunnelStageOut(BaseModel):
    stage: str
    label: str
    sessions: int
    conversion_pct: float


class EstimatorAudienceBreakdownOut(BaseModel):
    audience_slug: str
    title: str
    started_sessions: int
    onboarding_completed_sessions: int
    estimate_viewed_sessions: int
    form_opened_sessions: int
    submitted_count: int
    drop_off_pct: float


class EstimatorProgramBreakdownOut(BaseModel):
    program_slug: str
    program_name: str
    sessions: int
    submitted_count: int
    avg_participants: int
    avg_cohorts: float
    conversion_pct: float


class EstimatorSimpleCountOut(BaseModel):
    label: str
    sessions: int
    submitted_count: int


class EstimatorSummaryMetricsOut(BaseModel):
    total_sessions: int
    total_submitted: int
    proposal_count: int
    call_count: int
    pipeline_value_aed: int
    avg_participants: int


class EstimatorSelectionLogOut(BaseModel):
    session_id: str
    audience_slug: Optional[str] = None
    audience_title: Optional[str] = None
    goal_label: Optional[str] = None
    program_slug: Optional[str] = None
    program_name: Optional[str] = None
    case_study_slug: Optional[str] = None
    case_study_title: Optional[str] = None
    participants: Optional[int] = None
    cohorts: Optional[int] = None
    age_group: Optional[str] = None
    request_mode: Optional[str] = None
    submitted: bool = False
    reference_code: Optional[str] = None
    last_seen: str


class EstimatorAnalyticsOut(BaseModel):
    days: int
    stages: list[EstimatorFunnelStageOut]
    audience_breakdown: list[EstimatorAudienceBreakdownOut]
    program_breakdown: list[EstimatorProgramBreakdownOut] = Field(default_factory=list)
    age_group_breakdown: list[EstimatorSimpleCountOut] = Field(default_factory=list)
    size_buckets: list[EstimatorSimpleCountOut] = Field(default_factory=list)
    outcome_breakdown: list[EstimatorSimpleCountOut] = Field(default_factory=list)
    selection_log: list[EstimatorSelectionLogOut] = Field(default_factory=list)
    summary: Optional[EstimatorSummaryMetricsOut] = None
    recent_unconverted: list[dict]


class EstimatorRequestCreateIn(BaseModel):
    contact_id: Optional[UUID] = None
    contact_name: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=64)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    request_mode: str = Field(default="proposal", max_length=32)
    status: str = Field(default="new", max_length=32)
    audience_slug: Optional[str] = Field(default=None, max_length=64)
    audience_label: Optional[str] = Field(default=None, max_length=255)
    goal_text: Optional[str] = Field(default=None, max_length=512)
    program_slug: Optional[str] = Field(default=None, max_length=64)
    program_name: Optional[str] = Field(default=None, max_length=255)
    participants: Optional[int] = Field(default=None, ge=1, le=10000)
    cohorts: Optional[int] = Field(default=1, ge=1, le=100)
    age_group: Optional[str] = Field(default=None, max_length=255)
    language: Optional[str] = Field(default=None, max_length=64)
    location_pref: Optional[str] = Field(default=None, max_length=128)
    preferred_start: Optional[str] = Field(default=None, max_length=64)
    schedule_pref: Optional[str] = Field(default=None, max_length=128)
    estimated_total_aed: Optional[int] = Field(default=None, ge=0)
    kits_needed: Optional[int] = Field(default=None, ge=0)
    instructors_label: Optional[str] = Field(default=None, max_length=128)
    labels: list[str] = Field(default_factory=list)
    admin_notes: Optional[str] = None


class EstimatorRequestUpdateIn(BaseModel):
    status: Optional[str] = Field(default=None, max_length=32)
    admin_notes: Optional[str] = None
    labels: Optional[list[str]] = None
    contact_id: Optional[UUID] = None
    contact_name: Optional[str] = Field(default=None, max_length=255)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=64)
    program_name: Optional[str] = Field(default=None, max_length=255)
    participants: Optional[int] = Field(default=None, ge=1, le=10000)
    cohorts: Optional[int] = Field(default=None, ge=1, le=100)
    age_group: Optional[str] = Field(default=None, max_length=255)
    language: Optional[str] = Field(default=None, max_length=64)
    location_pref: Optional[str] = Field(default=None, max_length=128)
    preferred_start: Optional[str] = Field(default=None, max_length=64)
    schedule_pref: Optional[str] = Field(default=None, max_length=128)
    estimated_total_aed: Optional[int] = Field(default=None, ge=0)


class CaseStudyMappingUpdateIn(BaseModel):
    audience_groups: list[str] = Field(default_factory=list)
    age_groups: Optional[list[str]] = None
    mapped_program_slug: Optional[str] = Field(default=None, max_length=64)
    default_participants: Optional[int] = Field(default=None, ge=1, le=5000)


class EstimatePdfRequestIn(BaseModel):
    reference_code: Optional[str] = None
    request_mode: Optional[str] = "proposal"
    organization_name: Optional[str] = None
    contact_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    audience_label: Optional[str] = None
    goal_text: Optional[str] = None
    program_name: str
    participants: int = 30
    age_group: Optional[str] = None
    language: Optional[str] = None
    location_pref: Optional[str] = None
    preferred_start: Optional[str] = None
    schedule_pref: Optional[str] = None
    cohorts: int = 1
    estimated_total_aed: Optional[int] = None
    per_participant_aed: Optional[int] = None
    estimated_list_total_aed: Optional[int] = None
    basis: Optional[str] = None
    duration: Optional[str] = None
    kits_needed: Optional[int] = None
    instructors_label: Optional[str] = None
    created_at: Optional[str] = None
