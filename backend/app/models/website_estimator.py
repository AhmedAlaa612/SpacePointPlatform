import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class WebsiteAudienceGroup(Base):
    """Admin-configurable audience group shown in the website Program Estimator
    (e.g. Schools & Teachers, Universities & Academies, Corporates & Partners,
    Families & Private Groups) along with its Step-2 onboarding goals."""

    __tablename__ = "website_audience_groups"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(64), nullable=False, unique=True, index=True)
    title = Column(String(255), nullable=False)
    subtitle = Column(String(512), nullable=False, default="")
    default_participants = Column(Integer, nullable=False, default=30)
    default_age_group = Column(String(64), nullable=False, default="12–14")
    allowed_age_groups = Column(JSONB, nullable=False, default=list, server_default="[]")
    # List of {id, title, description, default_program_slug, default_participants}
    goals = Column(JSONB, nullable=False, default=list, server_default="[]")
    display_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    show_in_sales = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class WebsiteEstimatorProgram(Base):
    """Admin-configurable program pricing & sizing rule exposed on the public
    website estimator. Stores only public list prices and cohort discount ladders."""

    __tablename__ = "website_estimator_programs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    slug = Column(String(64), nullable=False, unique=True, index=True)
    name = Column(String(255), nullable=False)
    tagline = Column(String(512), nullable=False, default="")
    duration = Column(String(128), nullable=False, default="")
    basis = Column(String(128), nullable=False, default="Per cohort")
    # ladder | ladder_min_charge | per_head | fixed_cohort | custom_quote
    pricing_mode = Column(String(32), nullable=False, default="fixed_cohort")
    ladder_key = Column(String(64), nullable=True)
    # 8-entry ladder for cohorts 1..8+
    cohort_prices = Column(JSONB, nullable=False, default=list, server_default="[]")
    base_price = Column(Integer, nullable=False, default=0)
    min_participants = Column(Integer, nullable=False, default=15)
    max_participants = Column(Integer, nullable=False, default=300)
    min_charge = Column(Integer, nullable=True)
    min_cohorts_for_ladder = Column(Integer, nullable=True)
    kit_ratio = Column(Integer, nullable=False, default=5)
    # standard | journey_10_per_300 | none
    kit_rule = Column(String(32), nullable=False, default="standard")
    instructor_ratio = Column(Integer, nullable=False, default=10)
    min_instructors = Column(Integer, nullable=False, default=2)
    # standard | tot | none
    instructor_rule = Column(String(32), nullable=False, default="standard")
    audience_slugs = Column(JSONB, nullable=False, default=list, server_default="[]")
    default_location = Column(String(128), nullable=False, default="On-site at venue")
    display_order = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    show_in_sales = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class WebsiteEstimatorEvent(Base):
    """Anonymous funnel telemetry recorded while visitors use the Program Estimator
    so admins can monitor stage-by-stage drop-off before a visitor submits or books a call."""

    __tablename__ = "website_estimator_events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(String(64), nullable=False, index=True)
    # flow_started | onboarding_completed | estimate_viewed | form_opened | submitted
    event_type = Column(String(64), nullable=False, index=True)
    audience_slug = Column(String(64), nullable=True, index=True)
    goal_id = Column(String(64), nullable=True)
    program_slug = Column(String(64), nullable=True)
    participants = Column(Integer, nullable=True)
    age_group = Column(String(255), nullable=True)
    cohorts = Column(Integer, nullable=True)
    request_mode = Column(String(32), nullable=True)
    metadata_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
