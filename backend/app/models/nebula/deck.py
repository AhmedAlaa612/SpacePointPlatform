"""Nebula Studio domain models — presentations, multi-size designs, brand kits,
folders, cohort/session attachments, assets, and per-slide comments.

Multi-tenant isolation rule:
- `organization_id IS NULL` = SpacePoint global / internal workspace.
- `organization_id = <org_id>` = isolated Partner Organization sandbox.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class NebulaBrandKit(Base):
    """Reusable brand theme & logo kit owned by SpacePoint (org=NULL) or an Organization."""

    __tablename__ = "nebula_brand_kits"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    name = Column(String(120), nullable=False)
    logo_bucket = Column(String(64), nullable=True)
    logo_path = Column(String(512), nullable=True)
    logo_url = Column(Text, nullable=True)
    tokens_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    is_default = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaFolder(Base):
    """Folder organizing Nebula decks within SpacePoint or an Organization sandbox."""

    __tablename__ = "nebula_folders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    name = Column(String(120), nullable=False)
    default_brand_kit_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_brand_kits.id", ondelete="SET NULL"), nullable=True,
    )
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class NebulaDeck(Base):
    """A Nebula presentation or design (16:9 deck, 1:1/4:5/9:16 social, A4 flyer/poster, banner)."""

    __tablename__ = "nebula_decks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    source_deck_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_decks.id", ondelete="SET NULL"), nullable=True, index=True,
    )
    folder_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_folders.id", ondelete="SET NULL"), nullable=True, index=True,
    )
    brand_kit_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_brand_kits.id", ondelete="SET NULL"), nullable=True,
    )

    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    format = Column(String(16), nullable=False, default="16:9", server_default="16:9")
    theme_key = Column(String(48), nullable=False, default="workshop", server_default="workshop")
    show_logo = Column(Boolean, nullable=False, default=True, server_default="true")
    logo_pos = Column(String(8), nullable=False, default="bl", server_default="bl")

    # draft | in_review | approved
    status = Column(String(24), nullable=False, default="draft", server_default="draft", index=True)
    reviewer_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_locked = Column(Boolean, nullable=False, default=False, server_default="false")

    is_template = Column(Boolean, nullable=False, default=False, server_default="false", index=True)
    template_category = Column(String(48), nullable=True)

    slide_count = Column(Integer, nullable=False, default=0, server_default="0")
    version = Column(Integer, nullable=False, default=1, server_default="1")
    slides_json = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Sharing modes:
    # - team_access: org_members | managers_only | private
    # - public_share_enabled + public_share_token: unauthenticated read-only viewer
    # - student_access_enabled: /learn cohort-scoped read-only viewer
    team_access = Column(String(32), nullable=False, default="private", server_default="private")
    public_share_token = Column(String(64), unique=True, nullable=True, index=True)
    public_share_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    student_access_enabled = Column(Boolean, nullable=False, default=False, server_default="false")

    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    updated_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaDeckAttachment(Base):
    """Links a NebulaDeck to a Program, Cohort (all sessions), or specific Session.

    `instructor_access`:
    - `fixed` (default): assigned instructors can present/view and duplicate to customize,
      but cannot mutate the attached master deck.
    - `editable`: assigned instructors can edit the attached deck directly.
    """

    __tablename__ = "nebula_deck_attachments"
    __table_args__ = (
        CheckConstraint(
            "(CASE WHEN program_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN cohort_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN session_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="ck_nebula_attachment_exactly_one_owner",
        ),
        UniqueConstraint("deck_id", "program_id", name="uq_nebula_attach_deck_program"),
        UniqueConstraint("deck_id", "cohort_id", name="uq_nebula_attach_deck_cohort"),
        UniqueConstraint("deck_id", "session_id", name="uq_nebula_attach_deck_session"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    deck_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_decks.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    # program | cohort | session
    scope_type = Column(String(16), nullable=False)
    program_id = Column(
        UUID(as_uuid=True), ForeignKey("programs.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    cohort_id = Column(
        UUID(as_uuid=True), ForeignKey("cohorts.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    session_id = Column(
        UUID(as_uuid=True), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    # fixed | editable
    instructor_access = Column(String(16), nullable=False, default="fixed", server_default="fixed")
    sort_order = Column(Integer, nullable=False, default=1, server_default="1")
    attached_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    attached_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class NebulaAsset(Base):
    """Uploaded image/PDF/logo asset stored through `services/storage.py` (R2 or local disk)."""

    __tablename__ = "nebula_assets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    deck_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_decks.id", ondelete="SET NULL"), nullable=True, index=True,
    )
    filename = Column(String(255), nullable=False)
    bucket = Column(String(64), nullable=False)
    file_path = Column(String(512), nullable=False)
    mime_type = Column(String(120), nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    width = Column(Integer, nullable=True)
    height = Column(Integer, nullable=True)
    uploaded_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class NebulaComment(Base):
    """Per-slide review comment inside a NebulaDeck."""

    __tablename__ = "nebula_comments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    deck_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_decks.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    slide_id = Column(String(64), nullable=False, index=True)
    author_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    body = Column(Text, nullable=False)
    is_resolved = Column(Boolean, nullable=False, default=False, server_default="false")
    resolved_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)


class NebulaPollSession(Base):
    """Live audience voting session tied to one question slide in a NebulaDeck (M3)."""

    __tablename__ = "nebula_poll_sessions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    deck_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_decks.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    slide_id = Column(String(64), nullable=False, index=True)
    join_code = Column(String(12), unique=True, nullable=False, index=True)
    question_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    # open | closed | revealed
    status = Column(String(16), nullable=False, default="open", server_default="open")
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaPollVote(Base):
    """Single voter response (upsertable per voter_key) inside a NebulaPollSession."""

    __tablename__ = "nebula_poll_votes"
    __table_args__ = (
        UniqueConstraint("poll_session_id", "voter_key", name="uq_nebula_poll_vote_session_voter"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    poll_session_id = Column(
        UUID(as_uuid=True), ForeignKey("nebula_poll_sessions.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    voter_key = Column(String(64), nullable=False)
    voter_name = Column(String(80), nullable=True)
    answer_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaLayout(Base):
    """Reusable slide/flyer/poster layout owned by SpacePoint (org=NULL) or an Organization."""

    __tablename__ = "nebula_layouts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    name = Column(String(120), nullable=False)
    format = Column(String(16), nullable=False, default="16:9", server_default="16:9", index=True)
    category = Column(String(48), nullable=False, default="Custom", server_default="Custom")
    elements_json = Column(JSONB, nullable=False, default=list, server_default="[]")
    bg = Column(String(32), nullable=True)
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaTheme(Base):
    """Reusable slide theme (palette + optional background image) owned by SpacePoint (org=NULL) or an Organization."""

    __tablename__ = "nebula_themes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    name = Column(String(120), nullable=False)
    category = Column(String(48), nullable=False, default="Custom", server_default="Custom")
    tokens_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    bg_image_bucket = Column(String(64), nullable=True)
    bg_image_path = Column(String(512), nullable=True)
    bg_image_url = Column(Text, nullable=True)
    is_default = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class NebulaIcon(Base):
    """Custom SVG or PNG icon owned by SpacePoint (org=NULL, everyone) or an Organization (org-only)."""

    __tablename__ = "nebula_icons"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True,
    )
    name = Column(String(120), nullable=False)
    category = Column(String(48), nullable=False, default="SpacePoint", server_default="SpacePoint")
    tags = Column(JSONB, nullable=False, default=list, server_default="[]")
    mime_type = Column(String(64), nullable=False)
    svg_content = Column(Text, nullable=True)
    file_bucket = Column(String(64), nullable=True)
    file_path = Column(String(512), nullable=True)
    colorable = Column(Boolean, nullable=False, default=True, server_default="true")
    created_by = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
