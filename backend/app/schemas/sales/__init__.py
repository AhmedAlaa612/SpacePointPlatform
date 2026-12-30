"""Pydantic schemas for Business Development Partner & Sales CRM domain."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field


# ── Config Schemas ───────────────────────────────────────────────────────────
class SalesTimeLimitsConfig(BaseModel):
    review_sla_business_days: int = Field(default=2, ge=1, le=30)
    first_outreach_days: int = Field(default=7, ge=1, le=60)
    update_interval_days: int = Field(default=14, ge=1, le=90)
    initial_protection_days: int = Field(default=60, ge=7, le=365)
    default_extension_days: int = Field(default=30, ge=7, le=180)
    max_extensions: int = Field(default=2, ge=0, le=10)
    expiry_warning_days: int = Field(default=7, ge=1, le=60)
    onboarding_deadline_days: int = Field(default=7, ge=1, le=90)
    onboarding_extension_days: int = Field(default=1, ge=1, le=30)
    auto_reclaim_expired: bool = False


class TrackConfig(BaseModel):
    key: str
    label: str


class CommissionMatrixRow(BaseModel):
    label: str
    referral: float = Field(ge=0, le=100)
    active_bd: float = Field(ge=0, le=100)


class SalesRulesConfig(BaseModel):
    default_active_cap: int = Field(default=5, ge=1, le=100)
    default_commission_rate_pct: float = Field(default=10.0, ge=0, le=100)
    tracks: list[TrackConfig] = Field(default_factory=list)
    lead_sources: list[str] = Field(default_factory=list)
    lead_segments: list[str] = Field(
        default_factory=lambda: [
            "School / School Group",
            "University",
            "Government",
            "Corporate",
            "Potential Franchise Partner",
        ]
    )
    lead_label_presets: list[str] = Field(
        default_factory=lambda: [
            "Priority",
            "Warm Intro",
            "Institutional",
            "Budget Approved",
            "Follow Up",
            "Event Lead",
        ]
    )


class PipelineStageOut(BaseModel):
    id: uuid.UUID
    key: str
    label: str
    sort_order: int
    partner_can_set: bool
    is_terminal: bool
    is_active: bool
    exit_criteria: str | None = None
    playbook_hint: str | None = None


class PipelineStageCreate(BaseModel):
    key: str = Field(min_length=2, max_length=64)
    label: str = Field(min_length=2, max_length=128)
    sort_order: int = 1
    partner_can_set: bool = False
    is_terminal: bool = False
    is_active: bool = True
    exit_criteria: str | None = None
    playbook_hint: str | None = None


class PipelineStageUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=2, max_length=128)
    sort_order: int | None = None
    partner_can_set: bool | None = None
    is_terminal: bool | None = None
    is_active: bool | None = None
    exit_criteria: str | None = None
    playbook_hint: str | None = None


class OfferingOut(BaseModel):
    id: uuid.UUID
    slug: str
    title: str
    tagline: str = ""
    duration: str
    basis: str = "Per cohort"
    pricing_mode: str = "fixed_cohort"
    price_aed: int
    show_on_website: bool
    show_in_sales: bool


class OfferingSalesUpdate(BaseModel):
    show_on_website: bool | None = None
    show_in_sales: bool | None = None


class OnboardingItemOut(BaseModel):
    id: uuid.UUID
    stage_id: uuid.UUID | None = None
    sort_order: int
    item_type: str
    title: str
    description: str | None = None
    duration_label: str | None = None
    config: dict[str, Any] = Field(default_factory=dict)
    asset_url: str | None = None
    is_required: bool
    is_active: bool


class OnboardingItemCreate(BaseModel):
    stage_id: uuid.UUID | None = None
    sort_order: int = 1
    item_type: Literal["video", "text", "pdf", "document", "quiz", "upload"]
    title: str = Field(min_length=2, max_length=255)
    description: str | None = None
    duration_label: str | None = None
    config: dict[str, Any] = Field(default_factory=dict)
    is_required: bool = True
    is_active: bool = True


class OnboardingItemUpdate(BaseModel):
    stage_id: uuid.UUID | None = None
    sort_order: int | None = None
    item_type: Literal["video", "text", "pdf", "document", "quiz", "upload"] | None = None
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = None
    duration_label: str | None = None
    config: dict[str, Any] | None = None
    is_required: bool | None = None
    is_active: bool | None = None


class OnboardingStageOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    title: str
    description: str | None = None
    requires_approval: bool
    deadline_days: int | None = None
    is_active: bool
    items: list[OnboardingItemOut] = Field(default_factory=list)


class OnboardingStageCreate(BaseModel):
    sort_order: int = 1
    title: str = Field(min_length=2, max_length=255)
    description: str | None = None
    requires_approval: bool = False
    deadline_days: int | None = Field(default=None, ge=1, le=90)
    is_active: bool = True


class OnboardingStageUpdate(BaseModel):
    sort_order: int | None = None
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = None
    requires_approval: bool | None = None
    deadline_days: int | None = Field(default=None, ge=1, le=90)
    clear_deadline_days: bool = False
    is_active: bool | None = None


class SalesResourceOut(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    category: str | None = None
    format_label: str | None = None
    body_items: list[str] = Field(default_factory=list)
    download_url: str | None = None
    external_url: str | None = None
    sort_order: int
    is_active: bool
    updated_at: datetime


class SalesResourceCreate(BaseModel):
    kind: Literal["guideline", "material"]
    title: str = Field(min_length=2, max_length=255)
    category: str | None = None
    format_label: str | None = None
    body_items: list[str] = Field(default_factory=list)
    external_url: str | None = None
    sort_order: int = 0
    is_active: bool = True


class SalesResourceUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=255)
    category: str | None = None
    format_label: str | None = None
    body_items: list[str] | None = None
    external_url: str | None = None
    sort_order: int | None = None
    is_active: bool | None = None


class BdDocumentRequirementConfig(BaseModel):
    key: str
    doc_type: str
    label: str
    requirement: Literal["required", "optional", "hidden"] = "required"
    schedule: Literal["all", "A", "B"] = "all"
    audience: Literal["all", "uae", "international"] = "all"


class ShopProductOfferingOut(BaseModel):
    id: uuid.UUID
    slug: str
    title: str
    category: str | None = None
    product_type: str = "item"
    price_aed: float = 0
    is_published: bool = True
    show_in_sales: bool = True


class ShopProductSalesUpdate(BaseModel):
    show_in_sales: bool


class SalesFullConfigOut(BaseModel):
    time_limits: SalesTimeLimitsConfig
    rules: SalesRulesConfig
    document_requirements: list[BdDocumentRequirementConfig] = Field(default_factory=list)
    stages: list[PipelineStageOut]
    offerings: list[OfferingOut]
    shop_products: list[ShopProductOfferingOut] = Field(default_factory=list)
    onboarding_stages: list[OnboardingStageOut] = Field(default_factory=list)
    onboarding_items: list[OnboardingItemOut]
    materials: list[SalesResourceOut]


# ── Onboarding & Partner Schemas ─────────────────────────────────────────────
class BdPartnerApplyIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=255)
    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)
    phone: str | None = None
    country: str | None = "UAE"
    bio_notes: str | None = None


class OnboardingSubmissionOut(BaseModel):
    item_id: uuid.UUID
    status: str
    score_pct: int | None = None
    response: dict[str, Any] = Field(default_factory=dict)
    signed_upload_url: str | None = None
    updated_at: datetime | None = None


class OnboardingStageProgressOut(BaseModel):
    stage_id: uuid.UUID
    sort_order: int
    title: str
    description: str | None = None
    requires_approval: bool
    deadline_days: int | None = None
    # locked | in_progress | completed | pending_approval | approved | revision_requested
    status: str
    completed_required: int
    total_required: int
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    reviewer_notes: str | None = None
    items: list[OnboardingItemOut] = Field(default_factory=list)


class OnboardingStateOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    onboarding_status: str
    partner_status: str
    country: str | None = None
    bio_notes: str | None = None
    admin_notes: str | None = None
    onboarding_started_at: datetime | None = None
    onboarding_deadline: datetime | None = None
    onboarding_extension_used: bool = False
    onboarding_submitted_at: datetime | None = None
    onboarding_extension_days: int = 1
    stages: list[OnboardingStageProgressOut] = Field(default_factory=list)
    items: list[OnboardingItemOut]
    submissions: dict[str, OnboardingSubmissionOut]
    completed_required: int
    total_required: int


class OnboardingItemCompleteIn(BaseModel):
    answers: dict[str, int] | None = None
    url: str | None = None
    notes: str | None = None


class ApplicantReviewIn(BaseModel):
    decision: Literal["approved", "rejected", "in_progress"]
    admin_notes: str | None = None
    reset_deadline_days: int | None = Field(default=None, ge=1, le=90)


class StageReviewIn(BaseModel):
    decision: Literal["approved", "revision_requested"]
    reviewer_notes: str | None = None
    reset_deadline_days: int | None = Field(default=None, ge=1, le=90)


class ApplicantDeadlineUpdateIn(BaseModel):
    onboarding_deadline: datetime | None = None
    extend_days: int | None = Field(default=None, ge=1, le=90)
    clear_deadline: bool = False


class ApplicantStepSummaryOut(BaseModel):
    item_id: uuid.UUID
    stage_id: uuid.UUID | None = None
    sort_order: int
    item_type: str
    title: str
    is_required: bool
    status: str
    score_pct: int | None = None
    response: dict[str, Any] = Field(default_factory=dict)
    signed_upload_url: str | None = None
    updated_at: datetime | None = None


class ApplicantStageSummaryOut(BaseModel):
    stage_id: uuid.UUID
    sort_order: int
    title: str
    requires_approval: bool
    deadline_days: int | None = None
    status: str
    completed_count: int
    total_required: int
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    reviewer_notes: str | None = None
    steps: list[ApplicantStepSummaryOut] = Field(default_factory=list)


class PartnerApplicantOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    phone: str | None = None
    country: str | None = None
    onboarding_status: str
    bio_notes: str | None = None
    admin_notes: str | None = None
    onboarding_started_at: datetime | None = None
    onboarding_deadline: datetime | None = None
    onboarding_extension_used: bool = False
    onboarding_submitted_at: datetime | None = None
    submitted_at: datetime
    completed_count: int
    total_required: int
    current_step_title: str | None = None
    quiz_score_pct: int | None = None
    upload_summary: str | None = None
    upload_signed_url: str | None = None
    stage_statuses: list[ApplicantStageSummaryOut] = Field(default_factory=list)
    step_statuses: list[ApplicantStepSummaryOut] = Field(default_factory=list)


class PartnerProfileRowOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    country: str | None = None
    partner_status: str
    onboarding_status: str
    active_assignments: int
    effective_cap: int
    active_cap_override: int | None = None
    agreement_signed: bool
    agreement_signed_at: datetime | None = None
    won_count: int
    collected_commissions_aed: float


class PartnerProfileUpdateIn(BaseModel):
    partner_status: Literal["active", "paused", "suspended"] | None = None
    active_cap_override: int | None = Field(default=None, ge=1, le=200)
    clear_cap_override: bool = False
    agreement_signed: bool | None = None
    admin_notes: str | None = None


# ── Leads, Duplicate Check & Pool Schemas ────────────────────────────────────
class DuplicateMatchOut(BaseModel):
    kind: Literal["organization", "sales_lead"]
    id: uuid.UUID
    name: str
    detail: str
    reason: str


LeadTypeKey = Literal["programs", "products", "partnerships"]


class PartnerLeadSubmitIn(BaseModel):
    org_name: str = Field(min_length=2, max_length=255)
    org_type: str = Field(min_length=2, max_length=64)
    country: str = Field(min_length=2, max_length=100)
    website_url: str | None = None
    lead_types: list[LeadTypeKey] = Field(default_factory=list)
    offering_ids: list[uuid.UUID] = Field(default_factory=list)
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    track_key: str = Field(min_length=2, max_length=64)
    existing_connection: str = Field(min_length=2, max_length=255)
    business_case: str = Field(min_length=5)
    estimated_value_aed: float = Field(default=0, ge=0)
    contact_name: str | None = None
    contact_email: EmailStr | None = None
    contact_phone: str | None = None


class PoolQuestionIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)


class PoolQuestionAnswerIn(BaseModel):
    answer: str = Field(min_length=1, max_length=4000)


class PoolQuestionOut(BaseModel):
    id: uuid.UUID
    partner_name: str
    question: str
    status: Literal["open", "answered"] = "open"
    answer: str | None = None
    answered_by: str | None = None
    answered_at: str | None = None
    created_at: datetime


class PoolLeadOut(BaseModel):
    id: uuid.UUID
    display_label: str
    org_type: str
    country: str
    source: str
    stage_key: str
    stage_label: str
    lead_types: list[LeadTypeKey] = Field(default_factory=list)
    offering_ids: list[uuid.UUID] = Field(default_factory=list)
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    is_anonymized: bool
    pool_fit_summary: str | None = None
    already_requested: bool = False
    questions: list[PoolQuestionOut] = Field(default_factory=list)
    created_at: datetime


class LeadContactItem(BaseModel):
    name: str | None = None
    role: str | None = None
    email: str | None = None
    phone: str | None = None


class LeadLinkItem(BaseModel):
    label: str | None = None
    url: str


class TeamLeadCreateIn(BaseModel):
    org_name: str = Field(min_length=2, max_length=255)
    org_type: str = Field(min_length=2, max_length=64)
    country: str = Field(min_length=2, max_length=100)
    website_url: str | None = None
    links: list[LeadLinkItem] = Field(default_factory=list)
    lead_types: list[LeadTypeKey] = Field(default_factory=list)
    offering_ids: list[uuid.UUID] = Field(default_factory=list)
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    estimated_value_aed: float = Field(default=0, ge=0)
    priority: Literal["A", "B", "C"] = "A"
    # Keep default "pool" for backward compatibility with existing API callers/tests;
    # frontend New Lead modal explicitly sends "internal" by default.
    visibility: Literal["internal", "pool"] = "pool"
    internal_owner_user_id: uuid.UUID | None = None
    labels: list[str] = Field(default_factory=list)
    next_action_at: datetime | None = None
    next_action_note: str | None = Field(default=None, max_length=255)
    is_anonymized_in_pool: bool = True
    hide_contact_details: bool = False
    pool_label: str | None = None
    pool_fit_summary: str | None = None
    business_case: str | None = None
    contact_name: str | None = None
    contact_email: EmailStr | None = None
    contact_phone: str | None = None
    contacts: list[LeadContactItem] = Field(default_factory=list)
    source: str = "Team"


class LeadReadOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    first_read_at: datetime
    last_read_at: datetime


class LeadAttachmentOut(BaseModel):
    id: str
    filename: str
    label: str | None = None
    url: str | None = None
    content_type: str | None = None
    uploaded_by: str | None = None
    uploaded_at: str | None = None


class TeamLeadUpdateIn(BaseModel):
    title: str | None = None
    org_name: str | None = None
    org_type: str | None = None
    country: str | None = None
    website_url: str | None = None
    links: list[LeadLinkItem] | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    contacts: list[LeadContactItem] | None = None
    business_case: str | None = None
    stage_key: str | None = None
    priority: Literal["A", "B", "C"] | None = None
    estimated_value_aed: float | None = Field(default=None, ge=0)
    internal_owner_user_id: uuid.UUID | None = None
    clear_internal_owner: bool = False
    labels: list[str] | None = None
    next_action_at: datetime | None = None
    clear_next_action: bool = False
    next_action_note: str | None = Field(default=None, max_length=255)
    is_anonymized_in_pool: bool | None = None
    hide_contact_details: bool | None = None
    pool_label: str | None = None
    pool_fit_summary: str | None = None
    lead_types: list[LeadTypeKey] | None = None
    offering_ids: list[uuid.UUID] | None = None
    product_ids: list[uuid.UUID] | None = None


class PendingLeadDecisionIn(BaseModel):
    action: Literal["approve_and_assign_submitter", "approve_to_pool", "reject"]
    link_organization_id: uuid.UUID | None = None
    is_anonymized_in_pool: bool = True
    pool_label: str | None = None
    reason: str | None = None


class ActivityOut(BaseModel):
    id: uuid.UUID
    lead_id: uuid.UUID
    assignment_id: uuid.UUID | None = None
    actor_name: str
    event_type: str
    body: str
    is_internal: bool
    created_at: datetime


class AdminLeadOut(BaseModel):
    id: uuid.UUID
    title: str
    source: str
    website_lead_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None
    primary_contact_id: uuid.UUID | None = None
    submitted_by_user_id: uuid.UUID | None = None
    submitted_by_name: str | None = None
    internal_owner_user_id: uuid.UUID | None = None
    internal_owner_name: str | None = None
    org_name: str
    org_type: str
    country: str
    website_url: str | None = None
    links: list[LeadLinkItem] = Field(default_factory=list)
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    contacts: list[LeadContactItem] = Field(default_factory=list)
    visibility: str = "pool"
    pool_status: str
    stage_key: str
    stage_label: str
    priority: str
    estimated_value_aed: float
    business_case: str | None = None
    existing_connection: str | None = None
    labels: list[str] = Field(default_factory=list)
    next_action_at: datetime | None = None
    next_action_note: str | None = None
    parked_until: datetime | None = None
    park_reason: str | None = None
    is_anonymized_in_pool: bool
    hide_contact_details: bool = False
    pool_label: str | None = None
    pool_fit_summary: str | None = None
    loss_reason: str | None = None
    lead_types: list[LeadTypeKey] = Field(default_factory=list)
    offering_ids: list[uuid.UUID] = Field(default_factory=list)
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    attachments: list[LeadAttachmentOut] = Field(default_factory=list)
    questions: list[PoolQuestionOut] = Field(default_factory=list)
    activities: list[ActivityOut] = Field(default_factory=list)
    reads: list[LeadReadOut] = Field(default_factory=list)
    pending_request_count: int = 0
    assigned_partner_user_id: uuid.UUID | None = None
    assigned_partner_name: str | None = None
    active_assignment_id: uuid.UUID | None = None
    latest_assignment_id: uuid.UUID | None = None
    created_at: datetime


class WebsiteLeadForSalesOut(BaseModel):
    id: uuid.UUID
    reference_code: str | None = None
    organization_name: str | None = None
    contact_name: str | None = None
    email: str
    location_pref: str | None = None
    program_slug: str | None = None
    program_name: str | None = None
    participants: int | None = None
    estimated_total_aed: int | None = None
    status: str
    sent_to_pool: bool
    sales_lead_id: uuid.UUID | None = None
    created_at: datetime


# ── Assignment, Request & Commission Schemas ─────────────────────────────────
class PoolAssignmentRequestIn(BaseModel):
    track_key: str = Field(min_length=2, max_length=64)
    request_note: str | None = None


class AssignmentDecisionIn(BaseModel):
    approve: bool
    reason: str | None = None


class AssignmentRateUpdateIn(BaseModel):
    commission_rate_pct: float = Field(ge=0, le=100)


class AssignmentUpdateIn(BaseModel):
    body: str = Field(min_length=2)
    stage_key: str | None = None
    is_internal: bool = False


class AssignmentHandoffIn(BaseModel):
    note: str | None = None


class AssignmentRequestCreateIn(BaseModel):
    request_type: Literal["extension", "information"]
    category: str | None = None
    requested_days: int | None = Field(default=None, ge=1, le=180)
    message: str = Field(min_length=2)


class AssignmentRequestResolveIn(BaseModel):
    approve: bool = True
    response_text: str | None = None


class ReturnToPoolIn(BaseModel):
    reason: str | None = None


class CloseLostIn(BaseModel):
    loss_reason: str = Field(min_length=2, max_length=128)
    notes: str | None = None


class CloseWonIn(BaseModel):
    commercial_document_id: uuid.UUID | None = None
    eligible_collected_aed: float | None = Field(default=None, ge=0)
    receipt_number: str | None = None
    notes: str | None = None


class AssignmentRequestOut(BaseModel):
    id: uuid.UUID
    assignment_id: uuid.UUID
    lead_id: uuid.UUID
    request_type: str
    category: str | None = None
    status: str
    requested_days: int | None = None
    message: str
    response_text: str | None = None
    created_at: datetime
    resolved_at: datetime | None = None


class SlaBadgeOut(BaseModel):
    label: str
    tone: Literal["green", "rose", "purple", "neutral"]


class AssignmentRowOut(BaseModel):
    id: uuid.UUID
    lead_id: uuid.UUID
    partner_user_id: uuid.UUID
    partner_name: str
    intake_source: str
    track_key: str
    track_label: str
    commission_rate_pct: float
    status: str
    close_outcome: str | None = None
    display_org_name: str
    country: str
    stage_key: str
    stage_label: str
    offering_ids: list[uuid.UUID]
    estimated_value_aed: float
    days_remaining: int | None = None
    extension_count: int
    sla_badges: list[SlaBadgeOut] = Field(default_factory=list)
    approved_at: datetime | None = None
    first_outreach_at: datetime | None = None
    last_update_at: datetime | None = None
    expires_at: datetime | None = None
    created_at: datetime


class AssignmentDetailOut(AssignmentRowOut):
    org_type: str
    website_url: str | None = None
    links: list[LeadLinkItem] = Field(default_factory=list)
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    contacts: list[LeadContactItem] = Field(default_factory=list)
    business_case: str | None = None
    request_note: str | None = None
    loss_reason: str | None = None
    source: str = "pool"
    visibility: str = "pool"
    pool_status: str = "pool"
    priority: str = "B"
    internal_owner_user_id: uuid.UUID | None = None
    internal_owner_name: str | None = None
    labels: list[str] = Field(default_factory=list)
    next_action_at: datetime | None = None
    next_action_note: str | None = None
    parked_until: datetime | None = None
    park_reason: str | None = None
    is_anonymized_in_pool: bool = True
    hide_contact_details: bool = False
    pool_label: str | None = None
    pool_fit_summary: str | None = None
    lead_types: list[LeadTypeKey] = Field(default_factory=list)
    product_ids: list[uuid.UUID] = Field(default_factory=list)
    attachments: list[LeadAttachmentOut] = Field(default_factory=list)
    questions: list[PoolQuestionOut] = Field(default_factory=list)
    activities: list[ActivityOut]
    reads: list[LeadReadOut] = Field(default_factory=list)
    requests: list[AssignmentRequestOut]


class PartnerOverviewOut(BaseModel):
    active_assignments: int
    effective_cap: int
    pending_requests: int
    deals_won: int
    collected_commissions_aed: float
    agreement_signed: bool = False
    agreement_ref: str | None = None
    agreement_status: str | None = None
    can_claim_or_submit: bool = True
    gate_reason: str | None = None
    ongoing: list[AssignmentRowOut]
    action_needed: list[AssignmentRowOut]


class CommissionOut(BaseModel):
    id: uuid.UUID
    assignment_id: uuid.UUID | None = None
    lead_id: uuid.UUID
    lead_title: str
    org_name: str
    partner_user_id: uuid.UUID
    partner_name: str
    commercial_document_id: uuid.UUID | None = None
    receipt_number: str
    eligible_collected_aed: float
    rate_pct: float
    commission_aed: float
    status: str
    collected_at: datetime | None = None
    paid_at: datetime | None = None
    payout_reference: str | None = None
    notes: str | None = None
    created_at: datetime


class CommissionFromReceiptIn(BaseModel):
    assignment_id: uuid.UUID
    commercial_document_id: uuid.UUID
    notes: str | None = None


class CommissionUpdateIn(BaseModel):
    status: Literal["pending_approval", "approved", "paid", "voided"]
    payout_reference: str | None = None
    notes: str | None = None


# ── CRM Library Upgrade Schemas ──────────────────────────────────────────────
class LeadActivityCreateIn(BaseModel):
    event_type: Literal["call", "email", "meeting", "note"] = "note"
    body: str = Field(min_length=1)
    is_internal: bool = True
    next_action_at: datetime | None = None
    next_action_note: str | None = Field(default=None, max_length=255)


class LeadPoolVisibilityIn(BaseModel):
    visibility: Literal["internal", "pool"]
    is_anonymized_in_pool: bool | None = None
    hide_contact_details: bool | None = None
    pool_label: str | None = None
    pool_fit_summary: str | None = None


class LeadParkIn(BaseModel):
    parked_until: datetime
    park_reason: str | None = None


class BulkLeadsActionIn(BaseModel):
    lead_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    action: Literal[
        "set_owner",
        "set_stage",
        "add_label",
        "remove_label",
        "push_to_pool",
        "pull_from_pool",
        "park",
        "unpark",
    ]
    internal_owner_user_id: uuid.UUID | None = None
    stage_key: str | None = None
    label: str | None = None
    parked_until: datetime | None = None
    park_reason: str | None = None


class LeadCountsOut(BaseModel):
    all: int = 0
    internal: int = 0
    pool: int = 0
    assigned: int = 0
    overdue: int = 0
    parked: int = 0
    pending: int = 0


class SalesAdminOwnerOut(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str


class CompetingRequestOut(BaseModel):
    assignment_id: uuid.UUID
    lead_id: uuid.UUID
    partner_user_id: uuid.UUID
    partner_name: str
    partner_email: str
    partner_country: str | None = None
    track_key: str
    track_label: str
    commission_rate_pct: float
    request_note: str | None = None
    created_at: datetime
    active_assignments: int = 0
    effective_cap: int = 5
    won_count: int = 0
    collected_commissions_aed: float = 0.0


class AccountOrgSummaryOut(BaseModel):
    id: uuid.UUID
    name: str
    org_type: str
    country: str | None = None
    city: str | None = None
    website_url: str | None = None
    website_domain: str | None = None
    trn: str | None = None
    source: str | None = None


class AccountContactOut(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str | None = None
    phone: str | None = None
    lifecycle_stage: str | None = None
    contact_roles: list[str] = Field(default_factory=list)


class AccountRelatedLeadOut(BaseModel):
    id: uuid.UUID
    org_name: str
    pool_status: str
    visibility: str
    stage_key: str
    stage_label: str
    estimated_value_aed: float
    created_at: datetime


class AccountDocumentOut(BaseModel):
    id: uuid.UUID
    doc_type: str
    doc_number: str
    status: str
    title: str | None = None
    subtotal_aed: float
    total_aed: float
    issue_date: str | None = None


class AccountHistoryOut(BaseModel):
    organization: AccountOrgSummaryOut | None = None
    contacts: list[AccountContactOut] = Field(default_factory=list)
    related_leads: list[AccountRelatedLeadOut] = Field(default_factory=list)
    commercial_documents: list[AccountDocumentOut] = Field(default_factory=list)


class ExcelImportRowPreview(BaseModel):
    row_index: int
    org_name: str
    org_type: str = "School / School Group"
    country: str = "UAE"
    website_url: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    estimated_value_aed: float = 0
    labels: list[str] = Field(default_factory=list)
    business_case: str | None = None
    next_action_at: str | None = None
    duplicate_warning: str | None = None
    valid: bool = True


class ExcelImportPreviewOut(BaseModel):
    sheet_names: list[str] = Field(default_factory=list)
    selected_sheet: str
    column_mapping: dict[str, str] = Field(default_factory=dict)
    total_rows: int = 0
    duplicate_count: int = 0
    rows: list[ExcelImportRowPreview] = Field(default_factory=list)


class ExcelImportRowCommit(BaseModel):
    org_name: str = Field(min_length=1, max_length=255)
    org_type: str = "School / School Group"
    country: str = "UAE"
    website_url: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    estimated_value_aed: float = 0
    labels: list[str] = Field(default_factory=list)
    business_case: str | None = None
    next_action_at: str | None = None


class ExcelImportCommitIn(BaseModel):
    rows: list[ExcelImportRowCommit] = Field(min_length=1, max_length=500)
    default_owner_user_id: uuid.UUID | None = None
    default_labels: list[str] = Field(default_factory=list)


class ExcelImportCommitOut(BaseModel):
    created_count: int
    skipped_count: int = 0
    lead_ids: list[uuid.UUID] = Field(default_factory=list)
