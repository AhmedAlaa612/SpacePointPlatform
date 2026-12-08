from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class NewsletterOut(BaseModel):
    id: UUID
    title: str
    issue_date: str
    cover_url: Optional[str] = None
    file_url: str
    display_order: int
    is_active: bool
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class NewsletterCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    issue_date: str = Field(min_length=1, max_length=64)
    cover_url: Optional[str] = Field(default=None, max_length=512)
    file_url: str = Field(min_length=1, max_length=512)
    display_order: int = 0
    is_active: bool = True


class NewsletterUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    issue_date: Optional[str] = Field(default=None, min_length=1, max_length=64)
    cover_url: Optional[str] = Field(default=None, max_length=512)
    file_url: Optional[str] = Field(default=None, min_length=1, max_length=512)
    display_order: Optional[int] = None
    is_active: Optional[bool] = None


class LeadOut(BaseModel):
    id: UUID
    contact_id: Optional[UUID] = None
    labels: list[str] = Field(default_factory=list)
    document_count: int = 0
    email: str
    lead_type: str
    status: str
    reference_code: Optional[str] = None
    request_mode: Optional[str] = None
    contact_name: Optional[str] = None
    organization_name: Optional[str] = None
    phone: Optional[str] = None
    audience_slug: Optional[str] = None
    audience_label: Optional[str] = None
    goal_text: Optional[str] = None
    program_slug: Optional[str] = None
    program_name: Optional[str] = None
    participants: Optional[int] = None
    age_group: Optional[str] = None
    language: Optional[str] = None
    location_pref: Optional[str] = None
    preferred_start: Optional[str] = None
    schedule_pref: Optional[str] = None
    cohorts: Optional[int] = None
    estimated_total_aed: Optional[int] = None
    per_participant_aed: Optional[int] = None
    estimated_list_total_aed: Optional[int] = None
    kits_needed: Optional[int] = None
    instructors_label: Optional[str] = None
    session_id: Optional[str] = None
    admin_notes: Optional[str] = None
    snapshot: Optional[dict] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class NewsletterSubscribeIn(BaseModel):
    email: EmailStr


class LeadCreateIn(BaseModel):
    lead_type: str = Field(default="inquiry", max_length=32)
    contact_name: Optional[str] = Field(default=None, max_length=255)
    email: EmailStr
    phone: Optional[str] = Field(default=None, max_length=64)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    program_interest: Optional[str] = Field(default=None, max_length=255)
    details: Optional[dict] = None
    # Structured Program Estimator fields (optional for backward compatibility)
    request_mode: Optional[str] = Field(default=None, max_length=32)
    audience_slug: Optional[str] = Field(default=None, max_length=64)
    audience_label: Optional[str] = Field(default=None, max_length=255)
    goal_text: Optional[str] = Field(default=None, max_length=512)
    program_slug: Optional[str] = Field(default=None, max_length=64)
    program_name: Optional[str] = Field(default=None, max_length=255)
    participants: Optional[int] = None
    age_group: Optional[str] = Field(default=None, max_length=255)
    language: Optional[str] = Field(default=None, max_length=64)
    location_pref: Optional[str] = Field(default=None, max_length=128)
    preferred_start: Optional[str] = Field(default=None, max_length=64)
    schedule_pref: Optional[str] = Field(default=None, max_length=128)
    cohorts: Optional[int] = None
    estimated_total_aed: Optional[int] = None
    per_participant_aed: Optional[int] = None
    estimated_list_total_aed: Optional[int] = None
    kits_needed: Optional[int] = None
    instructors_label: Optional[str] = Field(default=None, max_length=128)
    session_id: Optional[str] = Field(default=None, max_length=64)
