"""SQLAlchemy ORM models for the standalone Forms & Survey module.

All tables use the ``forms_`` prefix and store generic UUIDs for
``tenant_id`` and ``created_by_id`` with zero foreign keys to host tables.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Form(Base):
    __tablename__ = "forms_forms"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    created_by_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    slug = Column(String(128), unique=True, nullable=False, index=True)

    # Bilingual LocalizedText JSONB: string | { "en": "...", "ar": "..." }
    title = Column(JSONB, nullable=False, default=dict)
    description = Column(JSONB, nullable=False, default=dict)

    # Lifecycle: draft | published | closed | archived
    status = Column(String(24), nullable=False, default="draft", index=True)
    # Presentation: classic | focused
    presentation_style = Column(String(24), nullable=False, default="classic")
    # Languages: en | ar | both
    language_mode = Column(String(16), nullable=False, default="both")
    # Default display language: en | ar
    default_language = Column(String(8), nullable=False, default="en")

    # Working draft schema, visual tokens, and behavior settings
    draft_schema = Column(JSONB, nullable=False, default=lambda: {"schema_version": 1, "blocks": []})
    theme = Column(JSONB, nullable=False, default=dict)
    settings = Column(JSONB, nullable=False, default=dict)

    # Immutable snapshot pointer (deferred FK avoids circular table creation order)
    published_version_id = Column(
        UUID(as_uuid=True),
        ForeignKey(
            "forms_versions.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_forms_published_version",
        ),
        nullable=True,
    )
    published_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)
    deleted_at = Column(DateTime(timezone=True), nullable=True, index=True)


class FormVersion(Base):
    __tablename__ = "forms_versions"
    __table_args__ = (
        UniqueConstraint("form_id", "version_number", name="uq_forms_versions_form_num"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    form_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_forms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    version_number = Column(Integer, nullable=False)
    schema_snapshot = Column(JSONB, nullable=False, default=dict)
    theme_snapshot = Column(JSONB, nullable=False, default=dict)
    settings_snapshot = Column(JSONB, nullable=False, default=dict)
    published_by_id = Column(UUID(as_uuid=True), nullable=False)
    published_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class FormSubmission(Base):
    __tablename__ = "forms_submissions"
    __table_args__ = (
        Index("ix_forms_submissions_form_submitted", "form_id", "submitted_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    form_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_forms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    form_version_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_versions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    tenant_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    respondent_user_id = Column(UUID(as_uuid=True), nullable=True)

    # completed | partial (partial reserved for Phase 3 save & resume)
    status = Column(String(24), nullable=False, default="completed", index=True)
    resume_token = Column(String(128), unique=True, nullable=True)
    submitted_language = Column(String(8), nullable=False, default="en")

    # Keyed by stable block UUID
    answers = Column(JSONB, nullable=False, default=dict)
    # Computed outputs (reserved for quiz scores / formulas)
    computed = Column(JSONB, nullable=False, default=dict)
    # Attribution & request metadata (mapped away from reserved attribute `metadata`)
    metadata_json = Column("metadata", JSONB, nullable=False, default=dict)

    started_at = Column(DateTime(timezone=True), nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, index=True)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)


class FormTemplate(Base):
    __tablename__ = "forms_templates"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    created_by_id = Column(UUID(as_uuid=True), nullable=False)
    name = Column(JSONB, nullable=False, default=dict)
    description = Column(JSONB, nullable=False, default=dict)
    category = Column(String(64), nullable=False, default="general", index=True)
    presentation_style = Column(String(24), nullable=False, default="classic")
    language_mode = Column(String(16), nullable=False, default="both")
    default_language = Column(String(8), nullable=False, default="en")
    schema_snapshot = Column(JSONB, nullable=False, default=dict)
    theme = Column(JSONB, nullable=False, default=dict)
    settings = Column(JSONB, nullable=False, default=dict)
    is_featured = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class FormView(Base):
    __tablename__ = "forms_views"
    __table_args__ = (
        Index("ix_forms_views_form_event_created", "form_id", "event_type", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    form_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_forms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    session_key = Column(String(64), nullable=False, index=True)
    # view | start | step_view | submit
    event_type = Column(String(24), nullable=False, index=True)
    block_id = Column(String(64), nullable=True)
    language = Column(String(8), nullable=True)
    utm_source = Column(String(128), nullable=True)
    utm_medium = Column(String(128), nullable=True)
    utm_campaign = Column(String(128), nullable=True)
    referrer = Column(String(512), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, index=True)


class FormDeliveryJob(Base):
    __tablename__ = "forms_delivery_jobs"
    __table_args__ = (
        Index("ix_forms_delivery_jobs_status_next", "status", "next_run_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    form_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_forms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    submission_id = Column(
        UUID(as_uuid=True),
        ForeignKey("forms_submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    job_type = Column(String(48), nullable=False)
    status = Column(String(24), nullable=False, default="pending")
    payload = Column(JSONB, nullable=False, default=dict)
    attempts = Column(Integer, nullable=False, default=0)
    last_error = Column(Text, nullable=True)
    next_run_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)
    completed_at = Column(DateTime(timezone=True), nullable=True)
