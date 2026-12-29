"""Configurable pipeline stages, sales guidelines, and partner materials."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class SalesPipelineStage(Base):
    """Admin-configurable sales pipeline stage (zero hardcoded stage enums)."""

    __tablename__ = "sales_pipeline_stages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    key = Column(String(64), nullable=False, unique=True, index=True)
    label = Column(String(128), nullable=False)
    sort_order = Column(Integer, nullable=False, default=1)
    partner_can_set = Column(Boolean, nullable=False, default=False, server_default="false")
    is_terminal = Column(Boolean, nullable=False, default=False, server_default="false")
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    exit_criteria = Column(Text, nullable=True)
    playbook_hint = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )


class SalesResource(Base):
    """Sales playbook guidelines and downloadable partner collateral."""

    __tablename__ = "sales_resources"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # guideline | material
    kind = Column(String(24), nullable=False, default="material", server_default="material", index=True)
    title = Column(String(255), nullable=False)
    category = Column(String(64), nullable=True)
    format_label = Column(String(32), nullable=True)
    body_items = Column(JSONB, nullable=False, default=list, server_default="[]")
    bucket = Column(String(64), nullable=True)
    file_path = Column(Text, nullable=True)
    external_url = Column(Text, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )
