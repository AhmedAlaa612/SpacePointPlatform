"""Pydantic schemas for Nebula Studio (M1)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

DeckFormat = Literal["16:9", "1:1", "4:5", "9:16", "a4", "wide"]
DeckStatus = Literal["draft", "in_review", "approved"]
TeamAccess = Literal["org_members", "managers_only", "private"]
LogoPos = Literal["bl", "bc", "tl", "br"]
ScopeType = Literal["program", "cohort", "session"]
InstructorAccess = Literal["fixed", "editable"]


class NebulaBrandKitIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    tokens_json: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = False
    logo_url: str | None = None
    organization_id: uuid.UUID | None = None


class NebulaBrandKitUpdateIn(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    tokens_json: dict[str, Any] | None = None
    is_default: bool | None = None
    logo_url: str | None = None


class NebulaBrandKitOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    scope: Literal["spacepoint", "organization"] = "spacepoint"
    name: str
    logo_url: str | None
    tokens_json: dict[str, Any]
    is_default: bool
    can_manage: bool = False
    created_at: datetime
    updated_at: datetime


class NebulaThemeIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field("Custom", min_length=1, max_length=48)
    tokens_json: dict[str, Any] = Field(default_factory=dict)
    bg_image_url: str | None = None
    is_default: bool = False
    organization_id: uuid.UUID | None = None


class NebulaThemeUpdateIn(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    category: str | None = Field(None, min_length=1, max_length=48)
    tokens_json: dict[str, Any] | None = None
    bg_image_url: str | None = None
    is_default: bool | None = None


class NebulaThemeOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    scope: Literal["spacepoint", "organization"] = "spacepoint"
    name: str
    category: str
    tokens_json: dict[str, Any] = Field(default_factory=dict)
    bg_image_url: str | None = None
    is_default: bool = False
    can_manage: bool = False
    created_at: datetime
    updated_at: datetime


class NebulaIconUpdateIn(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    category: str | None = Field(None, min_length=1, max_length=48)
    tags: list[str] | None = None
    colorable: bool | None = None


class NebulaIconOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    scope: Literal["spacepoint", "organization"] = "spacepoint"
    name: str
    category: str
    tags: list[str] = Field(default_factory=list)
    mime_type: str
    svg_content: str | None = None
    url: str | None = None
    colorable: bool = True
    can_manage: bool = False
    created_at: datetime
    updated_at: datetime


class NebulaFolderIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    default_brand_kit_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None


class NebulaFolderUpdateIn(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    default_brand_kit_id: uuid.UUID | None = None


class NebulaFolderOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    name: str
    default_brand_kit_id: uuid.UUID | None
    deck_count: int = 0
    created_at: datetime


class NebulaDeckCreateIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: str | None = None
    format: DeckFormat = "16:9"
    theme_key: str = "workshop"
    folder_id: uuid.UUID | None = None
    brand_kit_id: uuid.UUID | None = None
    show_logo: bool = True
    logo_pos: LogoPos = "bl"
    is_template: bool = False
    template_category: str | None = None
    slides_json: list[dict[str, Any]] = Field(default_factory=list)
    organization_id: uuid.UUID | None = None


class NebulaDeckUpdateIn(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=255)
    description: str | None = None
    format: DeckFormat | None = None
    theme_key: str | None = None
    folder_id: uuid.UUID | None = None
    brand_kit_id: uuid.UUID | None = None
    show_logo: bool | None = None
    logo_pos: LogoPos | None = None
    status: DeckStatus | None = None
    reviewer_id: uuid.UUID | None = None
    is_locked: bool | None = None
    is_template: bool | None = None
    template_category: str | None = None
    slides_json: list[dict[str, Any]] | None = None
    expected_version: int | None = None


class NebulaDeckDuplicateIn(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=255)
    folder_id: uuid.UUID | None = None
    apply_brand_kit_id: uuid.UUID | None = None
    attach_session_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None


class NebulaDeckShareIn(BaseModel):
    team_access: TeamAccess | None = None
    student_access_enabled: bool | None = None
    public_share_enabled: bool | None = None
    rotate_public_token: bool = False


class NebulaJsonImportIn(BaseModel):
    title: str | None = Field(None, max_length=255)
    payload: dict[str, Any] | str
    folder_id: uuid.UUID | None = None
    brand_kit_id: uuid.UUID | None = None
    deck_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None


class NebulaDeckAttachmentIn(BaseModel):
    deck_id: uuid.UUID
    scope_type: ScopeType
    program_id: uuid.UUID | None = None
    cohort_id: uuid.UUID | None = None
    session_id: uuid.UUID | None = None
    instructor_access: InstructorAccess = "fixed"
    sort_order: int = 1


class NebulaDeckAttachmentUpdateIn(BaseModel):
    instructor_access: InstructorAccess | None = None
    sort_order: int | None = None


class NebulaAttachmentSummaryOut(BaseModel):
    id: uuid.UUID
    deck_id: uuid.UUID
    scope_type: ScopeType
    scope_label: str
    program_id: uuid.UUID | None = None
    cohort_id: uuid.UUID | None = None
    session_id: uuid.UUID | None = None
    instructor_access: InstructorAccess
    sort_order: int
    attached_at: datetime


class NebulaDeckSummaryOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    organization_name: str | None = None
    source_deck_id: uuid.UUID | None = None
    folder_id: uuid.UUID | None = None
    folder_name: str | None = None
    brand_kit_id: uuid.UUID | None = None
    brand_kit_name: str | None = None
    title: str
    description: str | None = None
    format: str
    theme_key: str
    show_logo: bool
    logo_pos: str
    status: str
    is_locked: bool
    is_template: bool
    template_category: str | None = None
    slide_count: int
    version: int
    team_access: str
    public_share_enabled: bool
    public_share_token: str | None = None
    student_access_enabled: bool
    created_by: uuid.UUID | None = None
    created_by_name: str | None = None
    can_edit: bool = False
    can_delete: bool = False
    access_label: str = "Editable"
    attachments: list[NebulaAttachmentSummaryOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class NebulaDeckDetailOut(NebulaDeckSummaryOut):
    slides_json: list[dict[str, Any]] = Field(default_factory=list)
    brand_kit: NebulaBrandKitOut | None = None
    comments_count: int = 0


class NebulaAttachmentDetailOut(NebulaAttachmentSummaryOut):
    deck: NebulaDeckSummaryOut
    can_edit_deck: bool = False
    can_manage_attachment: bool = False


class NebulaAssetOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    deck_id: uuid.UUID | None
    filename: str
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None
    url: str | None = None
    created_at: datetime


class NebulaCommentIn(BaseModel):
    slide_id: str = Field(..., min_length=1, max_length=64)
    body: str = Field(..., min_length=1, max_length=4000)


class NebulaCommentUpdateIn(BaseModel):
    is_resolved: bool


class NebulaCommentOut(BaseModel):
    id: uuid.UUID
    deck_id: uuid.UUID
    slide_id: str
    author_id: uuid.UUID | None
    author_name: str | None = None
    body: str
    is_resolved: bool
    created_at: datetime


class NebulaEmbedBookChapterOut(BaseModel):
    key: str
    title_en: str
    title_ar: str | None = None
    spreads: list[dict[str, Any]] = Field(default_factory=list)


class NebulaEmbedBookOut(BaseModel):
    id: uuid.UUID
    slug: str
    title: str
    title_ar: str | None = None
    chapters: list[NebulaEmbedBookChapterOut] = Field(default_factory=list)


class NebulaEmbedSimOut(BaseModel):
    provider: str
    key: str
    title: str
    module_name: str | None = None
    blurb: str | None = None


class NebulaEmbedGameTemplateOut(BaseModel):
    id: uuid.UUID
    title: str
    description: str | None = None
    question_count: int = 0


class NebulaEmbedSessionOut(BaseModel):
    id: uuid.UUID
    title: str


class NebulaEmbedGameRunOut(BaseModel):
    run_id: uuid.UUID
    game_id: uuid.UUID
    game_title: str
    session_id: uuid.UUID
    session_title: str
    status: str
    run_no: int


class NebulaLiveGameRunCreateIn(BaseModel):
    game_id: uuid.UUID
    session_id: uuid.UUID | None = None
    deck_id: uuid.UUID | None = None


class NebulaEmbeddablesOut(BaseModel):
    books: list[NebulaEmbedBookOut] = Field(default_factory=list)
    simulations: list[NebulaEmbedSimOut] = Field(default_factory=list)
    game_runs: list[NebulaEmbedGameRunOut] = Field(default_factory=list)
    game_templates: list[NebulaEmbedGameTemplateOut] = Field(default_factory=list)
    sessions: list[NebulaEmbedSessionOut] = Field(default_factory=list)


class NebulaLayoutIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    format: DeckFormat = "16:9"
    category: str = Field("Custom", min_length=1, max_length=48)
    elements_json: list[dict[str, Any]] = Field(default_factory=list)
    bg: str | None = None
    organization_id: uuid.UUID | None = None


class NebulaLayoutUpdateIn(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    format: DeckFormat | None = None
    category: str | None = Field(None, min_length=1, max_length=48)
    elements_json: list[dict[str, Any]] | None = None
    bg: str | None = None


class NebulaLayoutOut(BaseModel):
    id: uuid.UUID
    organization_id: uuid.UUID | None
    name: str
    format: str
    category: str
    elements_json: list[dict[str, Any]] = Field(default_factory=list)
    bg: str | None = None
    can_manage: bool = False
    created_at: datetime
    updated_at: datetime


PollStatus = Literal["open", "closed", "revealed"]


class NebulaPollCreateIn(BaseModel):
    slide_id: str = Field(..., min_length=1, max_length=64)
    reset: bool = False


class NebulaPollUpdateIn(BaseModel):
    status: PollStatus | None = None
    clear_votes: bool = False


class NebulaPollVoteIn(BaseModel):
    voter_key: str = Field(..., min_length=4, max_length=64)
    voter_name: str | None = Field(None, max_length=80)
    answer: Any


class NebulaPollOut(BaseModel):
    id: uuid.UUID
    deck_id: uuid.UUID
    slide_id: str
    join_code: str
    status: str
    question: dict[str, Any] = Field(default_factory=dict)
    total_votes: int = 0
    results: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime


class NebulaPublicPollOut(BaseModel):
    join_code: str
    status: str
    question: dict[str, Any] = Field(default_factory=dict)
    total_votes: int = 0
    results: dict[str, Any] | None = None
