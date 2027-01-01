"""Pydantic v2 DTOs for the standalone Forms & Survey module."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

LocalizedText = str | dict[str, str]
LanguageMode = Literal["en", "ar", "both"]
FormLang = Literal["en", "ar"]
PresentationStyle = Literal["classic", "focused"]
FormStatus = Literal["draft", "published", "closed", "archived"]
ConditionOperator = Literal[
    "eq",
    "neq",
    "contains",
    "not_contains",
    "gt",
    "gte",
    "lt",
    "lte",
    "is_empty",
    "is_not_empty",
    "in",
]
MediaLayout = Literal[
    "between",
    "left-small",
    "right-small",
    "left-split",
    "right-split",
    "background",
]


class ConditionRule(BaseModel):
    field_id: str
    operator: ConditionOperator
    value: Any = None


class ConditionGroup(BaseModel):
    match: Literal["all", "any"] = "all"
    rules: list[ConditionRule] = Field(default_factory=list)


class BlockOption(BaseModel):
    id: str
    label: LocalizedText = ""
    image_url: str | None = None
    max_capacity: int | None = Field(default=None, ge=1)
    points: float | None = None
    is_correct: bool = False
    price: float | None = Field(default=None, ge=0)


class BlockMedia(BaseModel):
    url: str
    layout: MediaLayout = "between"
    fit: Literal["cover", "contain"] = "cover"
    focal_x: int = Field(default=50, ge=0, le=100)
    focal_y: int = Field(default=50, ge=0, le=100)
    brightness: int = Field(default=100, ge=10, le=150)
    alt: LocalizedText | None = None


class FormBlock(BaseModel):
    id: str
    type: str
    key: str | None = None
    label: LocalizedText = ""
    description: LocalizedText | None = None
    placeholder: LocalizedText | None = None
    required: bool = False
    options: list[BlockOption] = Field(default_factory=list)
    validation: dict[str, Any] = Field(default_factory=dict)
    config: dict[str, Any] = Field(default_factory=dict)
    media: BlockMedia | None = None
    show_if: ConditionGroup | None = None
    require_if: ConditionGroup | None = None
    prefill_param: str | None = None


class FormSchemaDoc(BaseModel):
    schema_version: int = 1
    blocks: list[FormBlock] = Field(default_factory=list)


class FormTheme(BaseModel):
    accent_color: str | None = None
    bg_color: str | None = None
    surface_color: str | None = None
    text_color: str | None = None
    border_radius: int = Field(default=10, ge=0, le=24)
    font_family: Literal["inter", "outfit", "thmanyah", "thmanyah_serif", "cairo", "system"] = "inter"
    arabic_font_family: Literal["thmanyah", "thmanyah_serif", "cairo", "inter", "system"] = "thmanyah"
    width: Literal["narrow", "standard", "wide"] = "standard"
    logo_url: str | None = None
    logo_position: Literal["start", "center"] = "start"
    logo_size: Literal["sm", "md", "lg"] = "md"
    cover_url: str | None = None
    cover_height: Literal["sm", "md", "lg"] = "md"
    cover_focal_x: int = Field(default=50, ge=0, le=100)
    cover_focal_y: int = Field(default=50, ge=0, le=100)
    button_style: Literal["solid", "outline"] = "solid"
    dark_mode: Literal["auto", "light", "dark"] = "auto"


class FormSettings(BaseModel):
    open_at: datetime | None = None
    close_at: datetime | None = None
    max_submissions: int | None = Field(default=None, ge=1)
    show_progress_bar: bool = True
    submit_label: LocalizedText = Field(default_factory=lambda: {"en": "Submit", "ar": "إرسال"})
    thank_you_title: LocalizedText = Field(
        default_factory=lambda: {"en": "Thank you", "ar": "شكرًا لك"}
    )
    thank_you_message: LocalizedText = Field(
        default_factory=lambda: {
            "en": "Your response has been recorded.",
            "ar": "تم تسجيل إجابتك بنجاح.",
        }
    )
    redirect_url: str | None = None
    allow_prefill: bool = True
    allow_save_resume: bool = False
    allow_edit_after_submit: bool = False
    quiz_enabled: bool = False
    pass_score: float | None = None
    show_score_on_thank_you: bool = True
    pass_message: LocalizedText | None = None
    fail_message: LocalizedText | None = None
    enable_pdf_receipt: bool = False
    notify_emails: list[str] = Field(default_factory=list)
    send_respondent_confirmation: bool = False
    respondent_email_block_id: str | None = None
    confirmation_subject: LocalizedText | None = None
    confirmation_body: LocalizedText | None = None
    webhook_url: str | None = None
    webhook_secret: str | None = None
    payment_enabled: bool = False
    payment_currency: Literal["AED", "SAR", "EGP", "KWD", "BHD", "OMR", "USD", "EUR", "NGN"] = "AED"
    payment_amount: float | None = Field(default=None, ge=0)
    payment_label: LocalizedText | None = None
    payment_allow_promo_codes: bool = False
    payment_tax_mode: Literal["none", "exclusive", "inclusive", "stripe_automatic"] = "none"
    payment_tax_rate: float | None = Field(default=None, ge=0, le=100)
    payment_tax_label: LocalizedText | None = None
    seo_title: LocalizedText | None = None
    seo_description: LocalizedText | None = None
    closed_message: LocalizedText = Field(
        default_factory=lambda: {
            "en": "This form is no longer accepting responses.",
            "ar": "هذا النموذج لم يعد يستقبل إجابات جديدة.",
        }
    )


# --- Studio Form DTOs ---


class FormCreateRequest(BaseModel):
    title: LocalizedText
    description: LocalizedText = ""
    slug: str | None = None
    presentation_style: PresentationStyle = "classic"
    language_mode: LanguageMode = "both"
    default_language: FormLang = "en"
    draft_schema: dict[str, Any] | None = None
    theme: dict[str, Any] | None = None
    settings: dict[str, Any] | None = None
    tenant_id: UUID | None = None


class FormUpdateRequest(BaseModel):
    title: LocalizedText | None = None
    description: LocalizedText | None = None
    slug: str | None = None
    status: FormStatus | None = None
    presentation_style: PresentationStyle | None = None
    language_mode: LanguageMode | None = None
    default_language: FormLang | None = None
    draft_schema: dict[str, Any] | None = None
    theme: dict[str, Any] | None = None
    settings: dict[str, Any] | None = None


class FormImportJsonRequest(BaseModel):
    payload: dict[str, Any]
    tenant_id: UUID | None = None


class FormVersionOut(BaseModel):
    id: UUID
    form_id: UUID
    version_number: int
    published_by_id: UUID
    published_at: datetime

    model_config = {"from_attributes": True}


class FormListItemOut(BaseModel):
    id: UUID
    tenant_id: UUID | None
    created_by_id: UUID
    slug: str
    title: LocalizedText
    description: LocalizedText
    status: str
    presentation_style: str
    language_mode: str
    default_language: str
    published_version_id: UUID | None
    published_version_number: int | None = None
    published_at: datetime | None
    submission_count: int = 0
    view_count: int = 0
    block_count: int = 0
    created_at: datetime
    updated_at: datetime


class FormDetailOut(BaseModel):
    id: UUID
    tenant_id: UUID | None
    created_by_id: UUID
    slug: str
    title: LocalizedText
    description: LocalizedText
    status: str
    presentation_style: str
    language_mode: str
    default_language: str
    draft_schema: dict[str, Any]
    theme: dict[str, Any]
    settings: dict[str, Any]
    published_version_id: UUID | None
    published_version_number: int | None = None
    published_at: datetime | None
    submission_count: int = 0
    created_at: datetime
    updated_at: datetime


# --- Templates ---


class FormTemplateCreateRequest(BaseModel):
    name: LocalizedText
    description: LocalizedText = ""
    category: str = "general"
    presentation_style: PresentationStyle = "classic"
    language_mode: LanguageMode = "both"
    default_language: FormLang = "en"
    schema_snapshot: dict[str, Any] = Field(default_factory=lambda: {"schema_version": 1, "blocks": []})
    theme: dict[str, Any] = Field(default_factory=dict)
    settings: dict[str, Any] = Field(default_factory=dict)
    is_featured: bool = False
    source_form_id: UUID | None = None


class FormTemplateUpdateRequest(BaseModel):
    name: LocalizedText | None = None
    description: LocalizedText | None = None
    category: str | None = None
    presentation_style: PresentationStyle | None = None
    language_mode: LanguageMode | None = None
    default_language: FormLang | None = None
    schema_snapshot: dict[str, Any] | None = None
    theme: dict[str, Any] | None = None
    settings: dict[str, Any] | None = None
    is_featured: bool | None = None
    source_form_id: UUID | None = None


class FormTemplateOut(BaseModel):
    id: UUID
    tenant_id: UUID | None
    created_by_id: UUID
    name: LocalizedText
    description: LocalizedText
    category: str
    presentation_style: str
    language_mode: str
    default_language: str
    schema_snapshot: dict[str, Any]
    theme: dict[str, Any]
    settings: dict[str, Any]
    is_featured: bool
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Submissions ---


class FormSubmissionOut(BaseModel):
    id: UUID
    form_id: UUID
    form_version_id: UUID
    tenant_id: UUID | None
    respondent_user_id: UUID | None
    status: str
    submitted_language: str
    answers: dict[str, Any]
    computed: dict[str, Any]
    metadata: dict[str, Any]
    started_at: datetime | None
    submitted_at: datetime
    updated_at: datetime


# --- Analytics ---


class LabelCountItem(BaseModel):
    key: str
    count: int


class DailyCountItem(BaseModel):
    date: str
    count: int


class BlockDropoffItem(BaseModel):
    block_id: str
    label: LocalizedText
    views: int
    answered: int
    drop_off_rate: float


class ChoiceBreakdownOption(BaseModel):
    option_id: str
    label: LocalizedText
    count: int
    percentage: float


class ChoiceBreakdownItem(BaseModel):
    block_id: str
    block_type: str
    label: LocalizedText
    total_answers: int
    options: list[ChoiceBreakdownOption]


class FormAnalyticsOut(BaseModel):
    total_views: int
    total_starts: int
    total_submissions: int
    completion_rate: float
    avg_duration_ms: float | None
    by_language: list[LabelCountItem]
    by_utm_source: list[LabelCountItem]
    daily_submissions: list[DailyCountItem]
    block_dropoffs: list[BlockDropoffItem]
    choice_breakdowns: list[ChoiceBreakdownItem]


# --- Public Respondent DTOs ---


class PublicFormOut(BaseModel):
    id: UUID
    slug: str
    title: LocalizedText
    description: LocalizedText
    presentation_style: str
    language_mode: str
    default_language: str
    effective_language: str
    availability: Literal["open", "closed", "not_open_yet", "limit_reached"]
    version_number: int
    schema_snapshot: dict[str, Any]
    theme: dict[str, Any]
    settings: dict[str, Any]
    submission_count: int = 0
    option_usage: dict[str, dict[str, int]] = Field(default_factory=dict)


class PublicEventRequest(BaseModel):
    session_key: str = Field(..., min_length=4, max_length=64)
    event_type: Literal["view", "start", "step_view"]
    block_id: str | None = Field(default=None, max_length=64)
    language: FormLang | None = None
    utm_source: str | None = Field(default=None, max_length=128)
    utm_medium: str | None = Field(default=None, max_length=128)
    utm_campaign: str | None = Field(default=None, max_length=128)
    referrer: str | None = Field(default=None, max_length=512)


class PublicSubmitRequest(BaseModel):
    answers: dict[str, Any] = Field(default_factory=dict)
    language: FormLang | None = None
    session_key: str | None = Field(default=None, max_length=64)
    duration_ms: int | None = Field(default=None, ge=0)
    utm_source: str | None = Field(default=None, max_length=128)
    utm_medium: str | None = Field(default=None, max_length=128)
    utm_campaign: str | None = Field(default=None, max_length=128)
    referrer: str | None = Field(default=None, max_length=512)
    prefill: dict[str, Any] = Field(default_factory=dict)
    resume_token: str | None = Field(default=None, max_length=128)


class PublicSubmitResponse(BaseModel):
    submission_id: UUID
    submitted_at: datetime
    submitted_language: str
    thank_you_title: LocalizedText
    thank_you_message: LocalizedText
    redirect_url: str | None = None
    edit_token: str | None = None
    resume_token: str | None = None
    computed: dict[str, Any] = Field(default_factory=dict)
    receipt_token: str | None = None
    checkout_url: str | None = None
    payment_status: str | None = None


class FormDeliveryJobOut(BaseModel):
    id: UUID
    form_id: UUID
    submission_id: UUID
    job_type: str
    status: str
    payload: dict[str, Any]
    attempts: int
    last_error: str | None = None
    created_at: datetime
    completed_at: datetime | None = None

    model_config = {"from_attributes": True}


class PublicDraftSaveRequest(BaseModel):
    answers: dict[str, Any] = Field(default_factory=dict)
    language: FormLang | None = None
    session_key: str | None = Field(default=None, max_length=64)
    resume_token: str | None = Field(default=None, max_length=128)
    utm_source: str | None = Field(default=None, max_length=128)
    utm_medium: str | None = Field(default=None, max_length=128)
    utm_campaign: str | None = Field(default=None, max_length=128)
    referrer: str | None = Field(default=None, max_length=512)
    prefill: dict[str, Any] = Field(default_factory=dict)


class PublicDraftResponse(BaseModel):
    submission_id: UUID
    resume_token: str
    status: str
    answers: dict[str, Any]
    submitted_language: str
    updated_at: datetime
