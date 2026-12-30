"""Permanent CRM Sales Lead, offerings join, and activity timeline."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.db.base import Base


class SalesLead(Base):
    """Permanent CRM opportunity record shared by SpacePoint Team and BD Partners."""

    __tablename__ = "sales_leads"
    __table_args__ = (
        Index(
            "uq_sales_leads_website_lead_id",
            "website_lead_id",
            unique=True,
            postgresql_where=text("website_lead_id IS NOT NULL"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(255), nullable=False)
    source = Column(String(64), nullable=False, default="Team", server_default="Team", index=True)
    website_lead_id = Column(
        UUID(as_uuid=True), ForeignKey("website_leads.id", ondelete="SET NULL"), nullable=True
    )
    organization_id = Column(
        UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"), nullable=True, index=True
    )
    primary_contact_id = Column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    submitted_by_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    internal_owner_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    requested_track_key = Column(String(64), nullable=True)

    org_name = Column(String(255), nullable=False)
    org_type = Column(String(64), nullable=False, default="School / School Group")
    country = Column(String(100), nullable=False, default="UAE")
    website_url = Column(String(512), nullable=True)
    website_domain = Column(String(255), nullable=True, index=True)

    contact_name = Column(String(255), nullable=True)
    contact_email = Column(String(255), nullable=True)
    contact_phone = Column(String(64), nullable=True)
    contacts = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    links = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))

    # internal | pool
    visibility = Column(
        String(16),
        nullable=False,
        default="pool",
        server_default="pool",
        index=True,
    )
    # internal | pending_approval | pool | assigned | closed_won | closed_lost | rejected
    pool_status = Column(
        String(32),
        nullable=False,
        default="pending_approval",
        server_default="pending_approval",
        index=True,
    )
    stage_key = Column(String(64), nullable=False, default="target_id", server_default="target_id")
    priority = Column(String(8), nullable=False, default="B", server_default="B")
    estimated_value_aed = Column(Numeric(12, 2), nullable=False, default=0, server_default="0")
    business_case = Column(Text, nullable=True)
    existing_connection = Column(String(255), nullable=True)
    lead_types = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    labels = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    next_action_at = Column(DateTime(timezone=True), nullable=True, index=True)
    next_action_note = Column(String(255), nullable=True)
    parked_until = Column(DateTime(timezone=True), nullable=True, index=True)
    park_reason = Column(Text, nullable=True)

    is_anonymized_in_pool = Column(Boolean, nullable=False, default=True, server_default="true")
    hide_contact_details = Column(Boolean, nullable=False, default=False, server_default="false")
    pool_label = Column(String(255), nullable=True)
    pool_fit_summary = Column(Text, nullable=True)
    loss_reason = Column(String(128), nullable=True)
    decision_reason = Column(Text, nullable=True)
    attachments = Column(JSONB, nullable=False, default=list, server_default="[]")

    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class SalesLeadOffering(Base):
    """Many-to-many join linking a SalesLead to Estimator Program offerings."""

    __tablename__ = "sales_lead_offerings"

    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), primary_key=True
    )
    estimator_program_id = Column(
        UUID(as_uuid=True),
        ForeignKey("website_estimator_programs.id", ondelete="CASCADE"),
        primary_key=True,
    )


class SalesLeadProduct(Base):
    """Many-to-many join linking a SalesLead to Shop products / kits."""

    __tablename__ = "sales_lead_products"

    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), primary_key=True
    )
    shop_item_id = Column(
        UUID(as_uuid=True),
        ForeignKey("shop_items.id", ondelete="CASCADE"),
        primary_key=True,
    )


class SalesLeadActivity(Base):
    """Unified append-only timeline & audit stream for each SalesLead."""

    __tablename__ = "sales_lead_activities"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    lead_id = Column(
        UUID(as_uuid=True), ForeignKey("sales_leads.id", ondelete="CASCADE"), nullable=False, index=True
    )
    assignment_id = Column(
        UUID(as_uuid=True),
        ForeignKey(
            "sales_assignments.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_sales_lead_activities_assignment_id",
        ),
        nullable=True,
    )
    actor_user_id = Column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_name = Column(String(255), nullable=False)
    event_type = Column(String(48), nullable=False)
    body = Column(Text, nullable=False)
    metadata_json = Column(JSONB, nullable=False, default=dict, server_default="{}")
    is_internal = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        index=True,
    )


class SalesLeadRead(Base):
    """Per-user read/view receipt tracking for SalesLead."""

    __tablename__ = "sales_lead_reads"

    lead_id = Column(
        UUID(as_uuid=True),
        ForeignKey("sales_leads.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    first_read_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    last_read_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
