"""Pydantic schemas for Support Tickets & RMA Ledger Workflows (M5)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.inventory.coverage import HardwareCoverageOut

TicketStatus = Literal[
    "submitted", "triaged", "waiting_on_client", "rma_in_progress", "resolved", "closed"
]
TicketPriority = Literal["low", "medium", "high", "urgent"]
TicketCategory = Literal[
    "hardware_defect",
    "accidental_damage",
    "missing_part",
    "setup_help",
    "warranty_claim",
    "care_plus_claim",
    "other",
]
RmaAction = Literal["return_to_stock", "return_damaged", "kit_swap", "part_replacement"]


class SupportTicketMessageCreate(BaseModel):
    body: str = Field(min_length=1)
    is_internal_note: bool = False


class SupportTicketMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    ticket_id: uuid.UUID
    author_type: str
    author_user_id: Optional[uuid.UUID] = None
    author_name: str
    is_internal_note: bool
    body: str
    created_at: datetime


class SupportTicketAttachmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    ticket_id: uuid.UUID
    filename: str
    content_type: str
    size_bytes: int
    uploaded_by_type: str
    url: Optional[str] = None
    created_at: datetime


class SupportTicketCreate(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    category: TicketCategory = "hardware_defect"
    priority: TicketPriority = "medium"
    customer_name: str = Field(min_length=1, max_length=255)
    customer_email: EmailStr
    customer_phone: Optional[str] = Field(default=None, max_length=64)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    contact_id: Optional[uuid.UUID] = None
    organization_id: Optional[uuid.UUID] = None
    shop_order_id: Optional[uuid.UUID] = None
    order_number_ref: Optional[str] = Field(default=None, max_length=64)
    serial_number_ref: Optional[str] = Field(default=None, max_length=64)
    labels: Optional[list[str]] = None
    initial_message: str = Field(min_length=1)


class SupportTicketUpdate(BaseModel):
    status: Optional[TicketStatus] = None
    priority: Optional[TicketPriority] = None
    category: Optional[TicketCategory] = None
    labels: Optional[list[str]] = None
    order_number_ref: Optional[str] = Field(default=None, max_length=64)
    serial_number_ref: Optional[str] = Field(default=None, max_length=64)
    assigned_to_user_id: Optional[uuid.UUID] = None


class SupportTicketRmaIn(BaseModel):
    rma_action: RmaAction
    warehouse_id: uuid.UUID
    kit_id: Optional[uuid.UUID] = None
    replacement_kit_id: Optional[uuid.UUID] = None
    item_id: Optional[uuid.UUID] = None
    qty: int = Field(default=1, ge=1)
    consume_care_plus_incident: bool = False
    notes: Optional[str] = None


class SupportTicketOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    ticket_number: str
    status: str
    priority: str
    category: str
    subject: str
    customer_name: str
    customer_email: str
    customer_phone: Optional[str] = None
    organization_name: Optional[str] = None
    contact_id: Optional[uuid.UUID] = None
    organization_id: Optional[uuid.UUID] = None
    shop_order_id: Optional[uuid.UUID] = None
    order_number_ref: Optional[str] = None
    coverage_id: Optional[uuid.UUID] = None
    coverage_number: Optional[str] = None
    kit_id: Optional[uuid.UUID] = None
    serial_number_ref: Optional[str] = None
    labels: list[str] = []
    assigned_to_user_id: Optional[uuid.UUID] = None
    assigned_to_name: Optional[str] = None
    rma_warehouse_id: Optional[uuid.UUID] = None
    rma_action: Optional[str] = None
    rma_processed_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    message_count: int = 0
    created_at: datetime
    updated_at: datetime


class TicketOrderItemBrief(BaseModel):
    id: uuid.UUID
    item_name: str
    quantity: int
    unit_price_aed: float
    care_plus_tier: Optional[str] = None
    care_plus_fee_aed: float = 0.0


class TicketOrderDetailOut(BaseModel):
    id: uuid.UUID
    order_number: str
    status: str
    total_amount_aed: float
    currency: str = "AED"
    delivery_method: Optional[str] = None
    shipping_address: Optional[dict] = None
    labels: list[str] = []
    created_at: datetime
    items: list[TicketOrderItemBrief] = []


class SupportTicketDetailOut(SupportTicketOut):
    coverage: Optional[HardwareCoverageOut] = None
    order: Optional[TicketOrderDetailOut] = None
    messages: list[SupportTicketMessageOut] = []
    attachments: list[SupportTicketAttachmentOut] = []


# ── Public (No-Login) Lookup & Support API Schemas ────────────────────────────


class PublicSupportLookupIn(BaseModel):
    email: EmailStr
    reference: str = Field(min_length=2, max_length=64)


class PublicOrderSummary(BaseModel):
    id: uuid.UUID
    order_number: str
    status: str
    total_amount_aed: float
    created_at: datetime


class PublicTicketCreateIn(BaseModel):
    subject: str = Field(min_length=2, max_length=200)
    category: TicketCategory = "hardware_defect"
    customer_name: str = Field(min_length=1, max_length=255)
    customer_email: EmailStr
    customer_phone: Optional[str] = Field(default=None, max_length=64)
    organization_name: Optional[str] = Field(default=None, max_length=255)
    order_number_ref: Optional[str] = Field(default=None, max_length=64)
    serial_number_ref: Optional[str] = Field(default=None, max_length=64)
    message: str = Field(min_length=1)


class PublicTicketReplyIn(BaseModel):
    email: EmailStr
    body: str = Field(min_length=1)


class PublicTicketDetailOut(BaseModel):
    id: uuid.UUID
    ticket_number: str
    status: str
    priority: str
    category: str
    subject: str
    customer_name: str
    customer_email: str
    order_number_ref: Optional[str] = None
    serial_number_ref: Optional[str] = None
    rma_action: Optional[str] = None
    rma_processed_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None
    coverage: Optional[HardwareCoverageOut] = None
    messages: list[SupportTicketMessageOut] = []
    attachments: list[SupportTicketAttachmentOut] = []
    created_at: datetime
    updated_at: datetime


class PublicSupportLookupOut(BaseModel):
    coverages: list[HardwareCoverageOut] = []
    orders: list[PublicOrderSummary] = []
    tickets: list[PublicTicketDetailOut] = []
