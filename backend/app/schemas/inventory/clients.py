"""Pydantic schemas for Inventory Clients Hub (Individuals & Organizations)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ClientIndividualCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    primary_phone_e164: str | None = Field(default=None, max_length=32)
    whatsapp_e164: str | None = Field(default=None, max_length=32)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    trn: str | None = Field(default=None, max_length=32)
    billing_address: str | None = None
    organization_id: uuid.UUID | None = None
    organization_name: str | None = Field(default=None, max_length=255)
    notes: str | None = None
    client_stage: Literal["lead", "client"] | None = None


class ClientIndividualUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=255)
    email: str | None = Field(default=None, max_length=255)
    primary_phone_e164: str | None = Field(default=None, max_length=32)
    whatsapp_e164: str | None = Field(default=None, max_length=32)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    trn: str | None = Field(default=None, max_length=32)
    billing_address: str | None = None
    organization_id: uuid.UUID | None = None
    organization_name: str | None = Field(default=None, max_length=255)
    notes: str | None = None
    lifecycle_stage: str | None = Field(default=None, max_length=24)
    client_stage: Literal["lead", "client"] | None = None


class ClientIndividualOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    full_name: str
    email: str | None = None
    primary_phone_e164: str | None = None
    whatsapp_e164: str | None = None
    country: str | None = None
    city: str | None = None
    trn: str | None = None
    billing_address: str | None = None
    organization_id: uuid.UUID | None = None
    organization_name: str | None = None
    contact_roles: list[str] = []
    lifecycle_stage: str
    is_lead: bool = False
    notes: str | None = None
    order_count: int = 0
    document_count: int = 0
    program_request_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ClientOrderBrief(BaseModel):
    id: uuid.UUID
    order_number: str
    customer_name: str
    customer_email: str
    status: str
    order_type: str
    labels: list[str] = []
    total_amount_aed: float
    currency: str
    created_at: datetime | None = None


class ClientCoverageBrief(BaseModel):
    id: uuid.UUID
    coverage_number: str
    product_name: str
    serial_number: str
    plan_tier: str
    status: str
    warranty_expires_at: date
    care_plus_expires_at: date | None = None
    incidents_used: int = 0
    max_incidents: int = 0


class ClientTicketBrief(BaseModel):
    id: uuid.UUID
    ticket_number: str
    subject: str
    category: str
    status: str
    priority: str
    created_at: datetime | None = None


class ClientDocumentBrief(BaseModel):
    id: uuid.UUID
    doc_type: Literal["quotation", "invoice", "receipt"]
    doc_number: str
    status: str
    title: str | None = None
    issue_date: date
    due_or_valid_date: date | None = None
    total_aed: float
    created_at: datetime | None = None


class ClientProgramRequestBrief(BaseModel):
    id: uuid.UUID
    reference_code: str | None = None
    request_mode: str | None = None
    program_name: str | None = None
    audience_label: str | None = None
    participants: int | None = None
    cohorts: int | None = None
    estimated_total_aed: int | None = None
    status: str
    labels: list[str] = []
    created_at: datetime | None = None


class ClientIndividualDetailOut(ClientIndividualOut):
    orders: list[ClientOrderBrief] = []
    documents: list[ClientDocumentBrief] = []
    coverages: list[ClientCoverageBrief] = []
    tickets: list[ClientTicketBrief] = []
    program_requests: list[ClientProgramRequestBrief] = []
    has_other_portal_roles: bool = False
    other_portal_roles: list[str] = []
    total_orders: int = 0
    total_invoiced_aed: float = 0.0
    total_paid_aed: float = 0.0


class ClientOrganizationCreate(BaseModel):
    name_latin: str = Field(min_length=2, max_length=255)
    name_arabic: str | None = Field(default=None, max_length=255)
    org_type: str = Field(default="company", max_length=24)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    trn: str | None = Field(default=None, max_length=32)
    billing_address: str | None = None
    billing_email: str | None = Field(default=None, max_length=255)
    billing_phone: str | None = Field(default=None, max_length=64)
    commercial_notes: str | None = None
    primary_contact_id: uuid.UUID | None = None


class ClientOrganizationUpdate(BaseModel):
    name_latin: str | None = Field(default=None, min_length=2, max_length=255)
    name_arabic: str | None = Field(default=None, max_length=255)
    org_type: str | None = Field(default=None, max_length=24)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    trn: str | None = Field(default=None, max_length=32)
    billing_address: str | None = None
    billing_email: str | None = Field(default=None, max_length=255)
    billing_phone: str | None = Field(default=None, max_length=64)
    commercial_notes: str | None = None
    primary_contact_id: uuid.UUID | None = None


class ClientOrganizationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name_latin: str
    name_arabic: str | None = None
    org_type: str
    country: str | None = None
    city: str | None = None
    trn: str | None = None
    billing_address: str | None = None
    billing_email: str | None = None
    billing_phone: str | None = None
    commercial_notes: str | None = None
    primary_contact_id: uuid.UUID | None = None
    primary_contact_name: str | None = None
    contact_count: int = 0
    order_count: int = 0
    document_count: int = 0
    created_at: datetime | None = None


class ClientOrganizationContactBrief(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str | None = None
    primary_phone_e164: str | None = None
    trn: str | None = None


class ClientOrganizationDetailOut(ClientOrganizationOut):
    contacts: list[ClientOrganizationContactBrief] = []
    orders: list[ClientOrderBrief] = []
    documents: list[ClientDocumentBrief] = []
    total_orders: int = 0
    total_invoiced_aed: float = 0.0
    total_paid_aed: float = 0.0
