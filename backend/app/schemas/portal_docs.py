"""Pydantic schemas for the internal Portal Docs Wiki (/portal-docs)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

ArticleStatus = Literal["draft", "published"]


class PortalDocsCategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=500)
    sort_order: int = 0


class PortalDocsCategoryUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    description: Optional[str] = Field(default=None, max_length=500)
    sort_order: Optional[int] = None


class PortalDocsCategoryOut(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    description: Optional[str] = None
    sort_order: int = 0
    article_count: int = 0
    created_at: datetime


class PortalDocsMediaOut(BaseModel):
    id: uuid.UUID
    article_id: uuid.UUID
    file_name: str
    content_type: str
    size_bytes: int
    uploaded_by_user_id: Optional[uuid.UUID] = None
    created_at: datetime
    file_url: str


class LinkedTicketBrief(BaseModel):
    id: uuid.UUID
    ticket_number: str
    title: str
    status: str


class PortalDocsArticleCreate(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    slug: Optional[str] = Field(default=None, max_length=220)
    summary: Optional[str] = Field(default=None, max_length=500)
    content_md: str = ""
    category_id: Optional[uuid.UUID] = None
    status: ArticleStatus = "draft"
    visible_roles: list[str] = Field(default_factory=list)
    is_all_roles: bool = False
    ticket_ids: Optional[list[uuid.UUID]] = None


class PortalDocsArticleUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    slug: Optional[str] = Field(default=None, max_length=220)
    summary: Optional[str] = Field(default=None, max_length=500)
    content_md: Optional[str] = None
    category_id: Optional[uuid.UUID] = None
    status: Optional[ArticleStatus] = None
    visible_roles: Optional[list[str]] = None
    is_all_roles: Optional[bool] = None
    ticket_ids: Optional[list[uuid.UUID]] = None


class PortalDocsArticleCardOut(BaseModel):
    id: uuid.UUID
    category_id: Optional[uuid.UUID] = None
    category_name: Optional[str] = None
    title: str
    slug: str
    summary: Optional[str] = None
    status: ArticleStatus
    visible_roles: list[str] = Field(default_factory=list)
    is_all_roles: bool = False
    media_count: int = 0
    has_video: bool = False
    linked_tickets: list[LinkedTicketBrief] = Field(default_factory=list)
    published_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class PortalDocsArticleDetailOut(PortalDocsArticleCardOut):
    content_md: str = ""
    media: list[PortalDocsMediaOut] = Field(default_factory=list)
    can_edit: bool = False
