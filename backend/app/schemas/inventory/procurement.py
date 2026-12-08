"""Pydantic schemas for Inventory Procurement & COO Approvals (M2)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field

ProcurementStatus = Literal[
    "pending_approval",
    "clarification_needed",
    "under_processing",
    "partially_received",
    "resolved",
    "rejected",
    "cancelled",
]
ProcurementPriority = Literal["low", "medium", "high"]
ProcurementFulfillmentMode = Literal["team", "self"]
ProcurementRequestType = Literal["inventory", "general"]


class ProcurementSettingsOut(BaseModel):
    auto_approve_cap_aed: float | None = None
    receipt_form_url: str | None = None


class ProcurementSettingsUpdate(BaseModel):
    auto_approve_cap_aed: Decimal | None = Field(default=None, ge=0)
    receipt_form_url: str | None = Field(default=None, max_length=512)


class ProcurementLineIn(BaseModel):
    item_id: uuid.UUID | None = None
    is_new_item: bool = False
    item_name: str = Field(min_length=1, max_length=160)
    proposed_category: str | None = Field(default=None, max_length=32)
    proposed_subcategory: str | None = Field(default=None, max_length=64)
    specification: str | None = Field(default=None, max_length=255)
    quantity: int = Field(ge=1)
    estimated_unit_price_aed: Decimal | None = Field(default=None, ge=0)
    vendor_id: uuid.UUID | None = None
    product_url: str | None = Field(default=None, max_length=512)
    notes: str | None = None


class ProcurementLineOut(BaseModel):
    id: uuid.UUID
    sort_order: int
    item_id: uuid.UUID | None = None
    catalog_item_name: str | None = None
    is_new_item: bool
    item_name: str
    proposed_category: str | None = None
    proposed_subcategory: str | None = None
    specification: str | None = None
    quantity: int
    received_qty: int
    remaining_qty: int
    estimated_unit_price_aed: float | None = None
    actual_unit_price_aed: float | None = None
    vendor_id: uuid.UUID | None = None
    vendor_name: str | None = None
    vendor_item_id: uuid.UUID | None = None
    product_url: str | None = None
    shortfall_snapshot: int | None = None
    par_eligible: bool
    line_estimated_total_aed: float | None = None
    line_actual_total_aed: float | None = None
    notes: str | None = None


class ProcurementNoteOut(BaseModel):
    id: uuid.UUID
    author_id: uuid.UUID | None = None
    author_name: str | None = None
    note_type: str
    body: str
    created_at: datetime


class ProcurementCreateIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    request_type: ProcurementRequestType = "inventory"
    category: str | None = Field(default=None, max_length=64)
    department: str | None = Field(default=None, max_length=64)
    priority: ProcurementPriority = "medium"
    target_warehouse_id: uuid.UUID | None = None
    delivery_location: str | None = Field(default=None, max_length=255)
    needed_by: date | None = None
    justification: str | None = None
    options_considered: str | None = None
    fulfillment_mode: ProcurementFulfillmentMode = "team"
    payment_proof_url: str | None = Field(default=None, max_length=512)
    lines: list[ProcurementLineIn] = Field(min_length=1)


class ProcurementUpdateIn(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    request_type: ProcurementRequestType | None = None
    category: str | None = Field(default=None, max_length=64)
    department: str | None = Field(default=None, max_length=64)
    priority: ProcurementPriority | None = None
    target_warehouse_id: uuid.UUID | None = None
    delivery_location: str | None = Field(default=None, max_length=255)
    needed_by: date | None = None
    justification: str | None = None
    options_considered: str | None = None
    fulfillment_mode: ProcurementFulfillmentMode | None = None
    payment_proof_url: str | None = Field(default=None, max_length=512)
    lines: list[ProcurementLineIn] | None = None


class ProcurementEligibilityIn(BaseModel):
    request_type: ProcurementRequestType = "inventory"
    target_warehouse_id: uuid.UUID | None = None
    lines: list[ProcurementLineIn] = []
    exclude_request_id: uuid.UUID | None = None


class ProcurementEligibilityLineCheck(BaseModel):
    item_id: uuid.UUID | None = None
    item_name: str
    quantity: int
    shortfall_snapshot: int | None = None
    in_flight_qty: int = 0
    remaining_shortfall: int | None = None
    par_eligible: bool
    resolved_unit_price_aed: float | None = None
    reason: str | None = None


class ProcurementEligibilityOut(BaseModel):
    eligible: bool
    reason: str
    estimated_total_aed: float
    auto_approve_cap_aed: float | None = None
    line_checks: list[ProcurementEligibilityLineCheck] = []


class ProcurementDecisionIn(BaseModel):
    note: str | None = None


class ProcurementResubmitIn(ProcurementUpdateIn):
    note: str | None = None


class ProcurementLineProcessingIn(BaseModel):
    line_id: uuid.UUID
    vendor_id: uuid.UUID | None = None
    actual_unit_price_aed: Decimal | None = Field(default=None, ge=0)
    product_url: str | None = Field(default=None, max_length=512)
    notes: str | None = None
    sync_vendor_price: bool = True


class ProcurementProcessingUpdateIn(BaseModel):
    fulfillment_mode: ProcurementFulfillmentMode | None = None
    assigned_buyer_id: uuid.UUID | None = None
    payment_proof_url: str | None = Field(default=None, max_length=512)
    mark_purchased: bool | None = None
    note: str | None = None
    lines: list[ProcurementLineProcessingIn] | None = None


class ProcurementConfirmReceiptFormIn(BaseModel):
    note: str | None = None


class ProcurementReceiveLineIn(BaseModel):
    line_id: uuid.UUID
    receive_qty: int = Field(ge=1)
    actual_unit_price_aed: Decimal | None = Field(default=None, ge=0)
    vendor_id: uuid.UUID | None = None
    product_url: str | None = Field(default=None, max_length=512)


class ProcurementReceiveIn(BaseModel):
    lines: list[ProcurementReceiveLineIn] = []
    target_warehouse_id: uuid.UUID | None = None
    note: str | None = None
    mark_closed_short: bool = False


class ProcurementNoteCreateIn(BaseModel):
    body: str = Field(min_length=1)


class ProcurementLabelsUpdateIn(BaseModel):
    labels: list[str] = Field(default_factory=list)


class ProcurementRequestListOut(BaseModel):
    id: uuid.UUID
    request_number: str
    title: str
    request_type: str
    category: str | None = None
    department: str | None = None
    priority: str
    target_warehouse_id: uuid.UUID | None = None
    target_warehouse_name: str | None = None
    target_location_name: str | None = None
    delivery_location: str | None = None
    needed_by: date | None = None
    justification: str | None = None
    options_considered: str | None = None
    fulfillment_mode: str
    payment_proof_url: str | None = None
    receipt_filename: str | None = None
    receipt_url: str | None = None
    has_receipt: bool = False
    receipt_form_confirmed_at: datetime | None = None
    status: str
    labels: list[str] = Field(default_factory=list)
    requires_approval: bool
    auto_approved: bool
    auto_approval_reason: str | None = None
    estimated_total_aed: float
    actual_total_aed: float | None = None
    requested_by: uuid.UUID
    requested_by_name: str | None = None
    reviewed_by: uuid.UUID | None = None
    reviewed_by_name: str | None = None
    reviewed_at: datetime | None = None
    assigned_buyer_id: uuid.UUID | None = None
    assigned_buyer_name: str | None = None
    purchased_at: datetime | None = None
    resolved_by: uuid.UUID | None = None
    resolved_by_name: str | None = None
    resolved_at: datetime | None = None
    item_count: int = 0
    total_qty: int = 0
    total_received_qty: int = 0
    created_at: datetime
    updated_at: datetime


class ProcurementRequestDetailOut(ProcurementRequestListOut):
    items: list[ProcurementLineOut] = []
    notes: list[ProcurementNoteOut] = []
    receipt_form_url: str | None = None


class ProcurementSummaryOut(BaseModel):
    total: int
    pending_approval: int
    clarification_needed: int
    under_processing: int
    partially_received: int
    resolved: int
    rejected: int
    cancelled: int
    actionable_receive_count: int
    my_open_count: int


class ProcurementParsedRowOut(BaseModel):
    row_number: int
    item_id: uuid.UUID | None = None
    is_new_item: bool = False
    item_name: str
    proposed_category: str | None = None
    specification: str | None = None
    quantity: int | None = None
    estimated_unit_price_aed: float | None = None
    vendor_id: uuid.UUID | None = None
    vendor_name: str | None = None
    product_url: str | None = None
    notes: str | None = None
    status: Literal["matched_item", "new_item", "error"]
    reason: str | None = None


class ProcurementParseXlsxOut(BaseModel):
    total_rows: int
    valid_rows: int
    matched_count: int
    new_item_count: int
    errors: int
    rows: list[ProcurementParsedRowOut]


class ProcurementImportResultOut(BaseModel):
    dry_run: bool
    total_rows: int
    valid_rows: int
    matched_count: int
    new_item_count: int
    errors: int
    rows: list[ProcurementParsedRowOut]
    created_request: ProcurementRequestDetailOut | None = None
