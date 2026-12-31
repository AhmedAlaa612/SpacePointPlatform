from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Union
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator


class ParagraphBlock(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    type: Literal["paragraph"]
    text: str = Field(default="", max_length=10000)


class CalloutBlock(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    type: Literal["callout"]
    title: str = Field(default="", max_length=255)
    body: str = Field(default="", max_length=5000)
    tone: Literal["purple", "green", "rose"] = "purple"


class BulletsBlock(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    type: Literal["bullets"]
    heading: str = Field(default="", max_length=255)
    items: list[str] = Field(default_factory=list, max_length=50)


AnnouncementBlock = Annotated[
    Union[ParagraphBlock, CalloutBlock, BulletsBlock],
    Field(discriminator="type"),
]


class AudienceFilterIn(BaseModel):
    mode: Literal["filtered", "all_active"] = "filtered"
    roles: list[str] = Field(default_factory=list)
    cohort_ids: list[str] = Field(default_factory=list)
    exclude_roles: list[str] = Field(default_factory=list)
    user_ids: list[str] = Field(default_factory=list)
    exclude_user_ids: list[str] = Field(default_factory=list)
    cc_user_ids: list[str] = Field(default_factory=list)
    cc_mode: Literal["each", "summary"] = "each"


class AnnouncementDesignBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    subject: str = Field(..., min_length=1, max_length=500)
    theme: Literal["dark", "light"] = "light"
    eyebrow: str = Field(default="", max_length=160)
    headline: str = Field(..., min_length=1, max_length=500)
    intro_text: str = Field(default="", max_length=5000)
    banner_url: str | None = Field(default=None, max_length=2048)
    banner_alt: str | None = Field(default=None, max_length=255)
    sections: list[AnnouncementBlock] = Field(default_factory=list, max_length=40)
    cta_label: str | None = Field(default=None, max_length=160)
    cta_url: str | None = Field(default=None, max_length=1024)
    footer_note: str = Field(default="", max_length=2000)
    audience_filter: AudienceFilterIn = Field(default_factory=AudienceFilterIn)

    @field_validator("banner_url", "cta_url")
    @classmethod
    def _validate_http_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not (cleaned.startswith("https://") or cleaned.startswith("http://") or cleaned.startswith("/files/")):
            raise ValueError("URL must start with https://, http://, or /files/")
        return cleaned


class AnnouncementCreate(AnnouncementDesignBase):
    pass


class AnnouncementUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    subject: str | None = Field(default=None, min_length=1, max_length=500)
    theme: Literal["dark", "light"] | None = None
    eyebrow: str | None = Field(default=None, max_length=160)
    headline: str | None = Field(default=None, min_length=1, max_length=500)
    intro_text: str | None = Field(default=None, max_length=5000)
    banner_url: str | None = Field(default=None, max_length=2048)
    banner_alt: str | None = Field(default=None, max_length=255)
    sections: list[AnnouncementBlock] | None = Field(default=None, max_length=40)
    cta_label: str | None = Field(default=None, max_length=160)
    cta_url: str | None = Field(default=None, max_length=1024)
    footer_note: str | None = Field(default=None, max_length=2000)
    audience_filter: AudienceFilterIn | None = None

    @field_validator("banner_url", "cta_url")
    @classmethod
    def _validate_http_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not (cleaned.startswith("https://") or cleaned.startswith("http://") or cleaned.startswith("/files/")):
            raise ValueError("URL must start with https://, http://, or /files/")
        return cleaned


class AnnouncementRecipientCounts(BaseModel):
    total: int = 0
    pending: int = 0
    sent: int = 0
    failed: int = 0


class AnnouncementOut(BaseModel):
    id: UUID
    title: str
    subject: str
    theme: Literal["dark", "light"]
    eyebrow: str
    headline: str
    intro_text: str
    banner_url: str | None = None
    banner_alt: str | None = None
    sections: list[dict]
    cta_label: str | None = None
    cta_url: str | None = None
    footer_note: str
    audience_filter: dict
    status: Literal["draft", "sending", "sent", "partial_failed"]
    rendered_html: str | None = None
    rendered_text: str | None = None
    created_by_user_id: UUID | None = None
    published_by_user_id: UUID | None = None
    published_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    counts: AnnouncementRecipientCounts = Field(default_factory=AnnouncementRecipientCounts)

    model_config = {"from_attributes": True}


class RenderPreviewIn(BaseModel):
    subject: str = Field(default="Announcement", max_length=500)
    theme: Literal["dark", "light"] = "light"
    eyebrow: str = Field(default="", max_length=160)
    headline: str = Field(default="", max_length=500)
    intro_text: str = Field(default="", max_length=5000)
    banner_url: str | None = Field(default=None, max_length=2048)
    banner_alt: str | None = Field(default=None, max_length=255)
    sections: list[AnnouncementBlock] = Field(default_factory=list, max_length=40)
    cta_label: str | None = Field(default=None, max_length=160)
    cta_url: str | None = Field(default=None, max_length=1024)
    footer_note: str = Field(default="", max_length=2000)
    preview_name: str = Field(default="SpacePoint Member", max_length=255)


class RenderPreviewOut(BaseModel):
    subject: str
    html: str
    text: str


class RecipientPreviewItem(BaseModel):
    id: UUID
    full_name: str
    email: str
    roles: list[str]
    matched_by: list[str] = Field(default_factory=list)


class RoleBreakdownItem(BaseModel):
    role: str
    count: int


class RecipientPreviewOut(BaseModel):
    total_count: int
    excluded_inactive_count: int = 0
    deduped_count: int = 0
    role_breakdown: list[RoleBreakdownItem] = Field(default_factory=list)
    recipients: list[RecipientPreviewItem] = Field(default_factory=list)


class TestSendIn(BaseModel):
    email: EmailStr | None = None
    preview_name: str | None = Field(default=None, max_length=255)
    draft_override: RenderPreviewIn | None = None


class TestSendOut(BaseModel):
    sent: bool
    email: str
    message: str


class PublishOut(BaseModel):
    announcement: AnnouncementOut
    total_queued: int
    dispatch_mode: Literal["queued", "inline", "dropped"]


class AnnouncementRecipientLogOut(BaseModel):
    id: UUID
    announcement_id: UUID
    user_id: UUID | None = None
    email: str
    full_name: str
    roles: list[str]
    status: Literal["pending", "sent", "failed"]
    error_message: str | None = None
    sent_at: datetime | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class AnnouncementRecipientsPageOut(BaseModel):
    items: list[AnnouncementRecipientLogOut]
    counts: AnnouncementRecipientCounts
    total_filtered: int
    page: int
    page_size: int
    total_pages: int


class TargetingCohortOption(BaseModel):
    id: UUID
    name: str
    program_name: str | None = None
    status: str
    enrolled_count: int = 0


class TargetingUserOption(BaseModel):
    id: UUID
    full_name: str
    email: str
    roles: list[str]
    cohort_ids: list[str] = Field(default_factory=list)


class TargetingOptionsOut(BaseModel):
    cohorts: list[TargetingCohortOption] = Field(default_factory=list)
    users: list[TargetingUserOption] = Field(default_factory=list)
    role_counts: dict[str, int] = Field(default_factory=dict)
    total_matching_users: int = 0
