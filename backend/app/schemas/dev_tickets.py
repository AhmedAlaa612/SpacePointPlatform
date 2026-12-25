"""Pydantic schemas for the developer technical ticketing backlog (/dev-tickets)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

TicketType = Literal["problem", "feature", "task"]
TicketStatus = Literal["submitted", "queue", "under_dev", "under_review", "resolved"]
TicketPriority = Literal["low", "medium", "high", "urgent"]
TicketVisibility = Literal["general", "private"]
ReviewState = Literal["pending", "changes_required", "approved"]
ReviewDecision = Literal["approved", "changes_required"]
WorkflowAction = Literal["queue", "start", "review", "resolve", "move"]
BoardScope = Literal["all", "general", "mine", "my_private", "developer_id"]


# ── Shared briefs ────────────────────────────────────────────────────────────


class UserBrief(BaseModel):
    id: uuid.UUID
    full_name: str


class ArticleBrief(BaseModel):
    id: uuid.UUID
    title: str
    slug: str
    status: str


class AssigneeOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    assigned_at: datetime


class AttachmentOut(BaseModel):
    id: uuid.UUID
    ticket_id: uuid.UUID
    comment_id: Optional[uuid.UUID] = None
    file_name: str
    content_type: str
    size_bytes: int
    uploaded_by_user_id: Optional[uuid.UUID] = None
    uploaded_by_name: Optional[str] = None
    label: Optional[str] = None
    is_resolution: bool
    created_at: datetime
    download_url: str


class CommentOut(BaseModel):
    id: uuid.UUID
    ticket_id: uuid.UUID
    author_user_id: Optional[uuid.UUID] = None
    author_name: str
    author_role: str
    is_internal: bool
    parent_comment_id: Optional[uuid.UUID] = None
    parent_author_name: Optional[str] = None
    parent_body_preview: Optional[str] = None
    body: str
    created_at: datetime
    attachments: list[AttachmentOut] = Field(default_factory=list)


class ReadReceiptOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    last_read_at: datetime


class TicketLinkIn(BaseModel):
    id: Optional[str] = Field(default=None, max_length=64)
    url: str = Field(min_length=3, max_length=2000)
    label: Optional[str] = Field(default=None, max_length=120)
    is_review: bool = False


class TicketLinkOut(BaseModel):
    id: str
    url: str
    label: Optional[str] = None
    is_review: bool = False
    added_by_user_id: Optional[uuid.UUID] = None
    added_by_name: Optional[str] = None
    created_at: Optional[datetime] = None


class TimeEntryIn(BaseModel):
    category_label: str = Field(min_length=1, max_length=40)
    minutes: int = Field(gt=0, le=100_000)


class TimeEntryReplaceIn(BaseModel):
    entries: list[TimeEntryIn] = Field(default_factory=list, max_length=30)


class TimeEntryOut(BaseModel):
    id: uuid.UUID
    category_label: str
    minutes: int
    logged_by_user_id: Optional[uuid.UUID] = None
    updated_at: datetime


class TimeCategoryTotalOut(BaseModel):
    category_label: str
    minutes: int
    ticket_count: int


# ── Create / update ──────────────────────────────────────────────────────────


class DevTicketCreate(BaseModel):
    type: TicketType
    priority: TicketPriority = "medium"
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=1)
    visibility: TicketVisibility = "general"
    # Snapshot of the caller's client-side active role. Validated against
    # user.role_values before it is stored.
    reporter_role: Optional[str] = Field(default=None, max_length=32)
    needed_by_date: Optional[date] = None
    context_meta: Optional[dict[str, Any]] = None
    labels: Optional[list[str]] = None
    links: Optional[list[TicketLinkIn]] = None
    assignee_ids: Optional[list[uuid.UUID]] = None


class DevTicketUpdate(BaseModel):
    status: Optional[TicketStatus] = None
    priority: Optional[TicketPriority] = None
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = None
    resolution_message: Optional[str] = Field(default=None, min_length=1, max_length=5000)
    labels: Optional[list[str]] = None
    links: Optional[list[TicketLinkIn]] = None
    visibility: Optional[TicketVisibility] = None
    needed_by_date: Optional[date] = None
    expected_date: Optional[date] = None
    needs_clarification: Optional[bool] = None
    assignee_ids: Optional[list[uuid.UUID]] = None
    linked_article_ids: Optional[list[uuid.UUID]] = None


class CommentCreate(BaseModel):
    body: str = Field(min_length=1)
    is_internal: bool = False
    parent_comment_id: Optional[uuid.UUID] = None


class ReviewDecisionIn(BaseModel):
    decision: ReviewDecision
    feedback_note: str = ""


class DevTicketWorkflowIn(BaseModel):
    action: WorkflowAction
    target_status: Optional[TicketStatus] = None
    priority: Optional[TicketPriority] = None
    reviewer_user_id: Optional[uuid.UUID] = None
    note: str = Field(default="", max_length=5000)
    linked_article_ids: Optional[list[uuid.UUID]] = None
    links: Optional[list[TicketLinkIn]] = None


class ClarificationRequestIn(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class AttachmentLabelUpdateIn(BaseModel):
    label: Optional[str] = Field(default=None, max_length=100)


class QueueReorderIn(BaseModel):
    ticket_ids: list[uuid.UUID]


# ── Cards / detail / board ───────────────────────────────────────────────────


class TicketCardOut(BaseModel):
    id: uuid.UUID
    ticket_number: str
    type: TicketType
    status: TicketStatus
    priority: TicketPriority
    visibility: TicketVisibility
    title: str
    labels: list[str] = Field(default_factory=list)
    queue_position: Optional[int] = None
    needed_by_date: Optional[date] = None
    expected_date: Optional[date] = None
    needs_clarification: bool
    review_state: Optional[ReviewState] = None
    reporter_user_id: uuid.UUID
    reporter_name: str
    reporter_role: str
    created_at: datetime
    last_activity_at: datetime
    resolved_at: Optional[datetime] = None
    assignees: list[AssigneeOut] = Field(default_factory=list)
    comment_count: int = 0
    attachment_count: int = 0
    link_count: int = 0
    doc_link_count: int = 0
    unread_comment_count: int = 0
    linked_articles: list[ArticleBrief] = Field(default_factory=list)
    attachment_used_bytes: int = 0


class TicketDetailOut(TicketCardOut):
    department: str
    description: str
    delegated_from_ticket_id: Optional[uuid.UUID] = None
    review_feedback: Optional[str] = None
    reviewer_user_id: Optional[uuid.UUID] = None
    reviewer_name: Optional[str] = None
    review_request_note: Optional[str] = None
    reviewed_by_user_id: Optional[uuid.UUID] = None
    reviewed_by_name: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    resolved_by_user_id: Optional[uuid.UUID] = None
    resolved_by_name: Optional[str] = None
    resolution_message: Optional[str] = None
    context_meta: Optional[dict[str, Any]] = None
    updated_at: datetime
    comments: list[CommentOut] = Field(default_factory=list)
    attachments: list[AttachmentOut] = Field(default_factory=list)
    links: list[TicketLinkOut] = Field(default_factory=list)
    reads: list[ReadReceiptOut] = Field(default_factory=list)
    time_entries: list[TimeEntryOut] = Field(default_factory=list)
    total_logged_minutes: int = 0
    attachment_limit_bytes: int = 0
    can_manage: bool = False
    can_comment_internal: bool = False
    can_review: bool = False
    can_edit: bool = False
    can_delete: bool = False


class BoardColumnOut(BaseModel):
    status: TicketStatus
    items: list[TicketCardOut] = Field(default_factory=list)
    total: int = 0
    has_more: bool = False


class BoardOut(BaseModel):
    columns: list[BoardColumnOut] = Field(default_factory=list)
    total: int = 0
    column_limit: int = 20


class PulseCounts(BaseModel):
    problem: int = 0
    feature: int = 0
    task: int = 0
    total: int = 0


class UnderDevItem(BaseModel):
    id: uuid.UUID
    ticket_number: str
    title: str
    type: TicketType
    priority: TicketPriority = "medium"
    expected_date: Optional[date] = None
    last_activity_at: Optional[datetime] = None
    assignees: list[AssigneeOut] = Field(default_factory=list)


class PulseOut(BaseModel):
    today: PulseCounts
    this_week: PulseCounts
    this_month: PulseCounts
    under_dev_count: int = 0
    under_dev: list[UnderDevItem] = Field(default_factory=list)
    time_breakdown_this_month: list[TimeCategoryTotalOut] = Field(default_factory=list)
    time_logged_tickets_this_month: int = 0
    time_total_minutes_this_month: int = 0
    generated_at: datetime


class TrackerColumnOut(BaseModel):
    key: str
    items: list[TicketCardOut] = Field(default_factory=list)
    total: int = 0
    has_more: bool = False


class AdminTrackerOut(BaseModel):
    under_dev: TrackerColumnOut
    queue: TrackerColumnOut
    clarification_needed: TrackerColumnOut
    pending_review: TrackerColumnOut
    resolved: TrackerColumnOut


class ReadReceiptsOut(BaseModel):
    ticket_id: uuid.UUID
    reads: list[ReadReceiptOut] = Field(default_factory=list)


class UnreadSummaryOut(BaseModel):
    my_tickets_unread: int = 0
    my_tickets_needs_clarification: int = 0
    board_unread: int = 0


class PickerUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str
    roles: list[str] = Field(default_factory=list)


class UploadResultOut(BaseModel):
    attachment: AttachmentOut
    attachment_used_bytes: int
    attachment_limit_bytes: int


StickyNoteColor = Literal["lime", "green", "red", "blue"]


class StickyNoteCreate(BaseModel):
    body: str = Field(default="", max_length=500)
    color: StickyNoteColor = "lime"


class StickyNoteUpdate(BaseModel):
    body: Optional[str] = Field(default=None, max_length=500)
    color: Optional[StickyNoteColor] = None


class StickyNoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    body: str
    color: StickyNoteColor
    sort_order: int = 0
    created_by_user_id: Optional[uuid.UUID] = None
    created_at: datetime
    updated_at: datetime
