import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class Organization(Base):
    """A school, sponsor, B2B client, or government body — the entity behind a
    private cohort (see sessions.Cohort.organization_id) or a sponsor_rep/
    school_admin contact."""

    __tablename__ = "organizations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name_latin = Column(String(255), nullable=False)
    name_arabic = Column(String(255), nullable=True)
    org_type = Column(String(24), nullable=False)  # school|university|sponsor|government|ngo|company|other
    country = Column(String(64), nullable=True)
    city = Column(String(64), nullable=True)

    # contacts already exists by the time this table is created, but contacts
    # also FKs back to organizations — deferred via use_alter to break the cycle.
    primary_contact_id = Column(
        UUID(as_uuid=True),
        ForeignKey("contacts.id", ondelete="SET NULL", use_alter=True, name="fk_organizations_primary_contact_id"),
        nullable=True,
    )
    owner_user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    trn = Column(String(32), nullable=True)
    billing_address = Column(Text, nullable=True)
    billing_email = Column(String(255), nullable=True)
    billing_phone = Column(String(64), nullable=True)
    commercial_notes = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    website_url = Column(String(512), nullable=True)
    website_domain = Column(String(255), nullable=True, index=True)
    aliases = Column(JSONB, nullable=False, default=list, server_default="[]")
    parent_organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True
    )
    source = Column(String(64), nullable=True)

    # ── Hosting Grants & Quotas ──────────────────────────────────────────
    is_approved = Column(Boolean, nullable=False, default=False, server_default="false")
    can_publish_events = Column(Boolean, nullable=False, default=False, server_default="false")
    can_author_courses = Column(Boolean, nullable=False, default=True, server_default="true")
    can_publish_courses = Column(Boolean, nullable=False, default=False, server_default="false")
    course_scope_all = Column(Boolean, nullable=False, default=False, server_default="false")
    # Specific SpacePoint Course IDs this organization is allowed to attach to its cohorts
    allowed_course_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Quiz Bank & Question Access: 'all' | 'selected' | 'own'
    quiz_scope = Column(String(32), nullable=False, default="own", server_default="'own'")
    # Specific SpacePoint Quiz Template IDs this organization is allowed to access
    allowed_quiz_template_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Instructor Readiness Assessments Access: 'all' | 'selected' | 'own'
    readiness_scope = Column(String(32), nullable=False, default="own", server_default="'own'")
    # Specific SpacePoint PreSessionQuizPreset IDs this organization is allowed to access
    allowed_readiness_preset_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # SpacePoint program sharing scope ('own' | 'selected' | 'all')
    program_scope = Column(String(20), nullable=False, default="own", server_default="own")
    allowed_program_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # SpacePoint interactive book access scope ('none' | 'selected' | 'all')
    book_scope = Column(String(20), nullable=False, default="none", server_default="none")
    allowed_book_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Nebula Studio presentation & design sandbox grants ('own' | 'selected' | 'all')
    nebula_enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    deck_scope = Column(String(20), nullable=False, default="own", server_default="own")
    allowed_deck_ids = Column(JSONB, nullable=False, default=list, server_default="[]")

    # Partner program landing page publishing access ('disabled' | 'review' | 'direct')
    program_page_access = Column(String(20), nullable=False, default="disabled", server_default="disabled")

    # Constraints (NULL = unlimited)
    max_events = Column(Integer, nullable=True)
    max_programs = Column(Integer, nullable=True)
    max_cohorts = Column(Integer, nullable=True)
    max_students_per_cohort = Column(Integer, nullable=True)
    max_observers_per_cohort = Column(Integer, nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
