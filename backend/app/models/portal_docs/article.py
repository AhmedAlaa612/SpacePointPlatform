"""Internal Portal Docs Wiki models (separate from public website CMS tables).

Tables land in phase 1 alongside the ticketing schema so the migration is one
shot; the `/portal-docs` router and `/docs` UI ship in phase 2.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, UUID

from app.db.base import Base


class PortalDocsCategory(Base):
    __tablename__ = "portal_docs_categories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    slug = Column(String(100), nullable=False, unique=True, index=True)
    description = Column(Text, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0, server_default="0")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class PortalDocsArticle(Base):
    __tablename__ = "portal_docs_articles"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'published')", name="ck_portal_docs_articles_status"
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category_id = Column(
        UUID(as_uuid=True),
        ForeignKey("portal_docs_categories.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title = Column(String(200), nullable=False)
    slug = Column(String(220), nullable=False, unique=True, index=True)
    summary = Column(Text, nullable=True)
    content_md = Column(Text, nullable=False, default="", server_default="")
    status = Column(
        String(16), nullable=False, default="draft", server_default="draft", index=True
    )
    visible_roles = Column(
        ARRAY(String(32)), nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    is_all_roles = Column(
        Boolean, nullable=False, default=False, server_default=text("false")
    )
    created_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    published_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class PortalDocsMedia(Base):
    __tablename__ = "portal_docs_media"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    article_id = Column(
        UUID(as_uuid=True),
        ForeignKey("portal_docs_articles.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    uploaded_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    file_name = Column(String(255), nullable=False)
    content_type = Column(String(128), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    bucket = Column(String(64), nullable=False)
    path = Column(String(512), nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class DevTicketDocLink(Base):
    """Links any ticket (especially features) to one or more Wiki articles."""

    __tablename__ = "dev_ticket_doc_links"

    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("dev_tickets.id", ondelete="CASCADE"),
        primary_key=True,
    )
    article_id = Column(
        UUID(as_uuid=True),
        ForeignKey("portal_docs_articles.id", ondelete="CASCADE"),
        primary_key=True,
    )
    linked_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    linked_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
