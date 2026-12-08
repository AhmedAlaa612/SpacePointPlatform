"""Pydantic schemas for Branded Commercial Documents (Quotations, Tax Invoices, Receipts)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CommercialDocType = Literal["quotation", "invoice", "receipt"]
CommercialDocStatus = Literal["draft", "issued", "accepted", "paid", "void"]


class CommercialSettingsOut(BaseModel):
    company_name: str
    trn: str
    address: str
    email: str
    signatory_name: str
    signatory_title: str
    bank_name: str
    bank_account_holder: str
    bank_iban: str
    bank_account_number: str
    bank_swift: str
    default_quotation_intro: str
    default_quotation_payment_terms: str
    default_quotation_terms: str
    default_invoice_intro: str
    default_invoice_payment_terms: str
    default_invoice_terms: str
    default_receipt_intro: str
    stamp_url: str | None = None
    signature_url: str | None = None


class CommercialSettingsUpdate(BaseModel):
    company_name: str | None = None
    trn: str | None = None
    address: str | None = None
    email: str | None = None
    signatory_name: str | None = None
    signatory_title: str | None = None
    bank_name: str | None = None
    bank_account_holder: str | None = None
    bank_iban: str | None = None
    bank_account_number: str | None = None
    bank_swift: str | None = None
    default_quotation_intro: str | None = None
    default_quotation_payment_terms: str | None = None
    default_quotation_terms: str | None = None
    default_invoice_intro: str | None = None
    default_invoice_payment_terms: str | None = None
    default_invoice_terms: str | None = None
    default_receipt_intro: str | None = None


class CommercialDocLineIn(BaseModel):
    item_id: uuid.UUID | None = None
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    quantity: Decimal = Field(gt=0)
    unit_price_aed: Decimal = Field(ge=0)
    discount_aed: Decimal = Field(default=Decimal("0"), ge=0)
    vat_rate_pct: Decimal = Field(default=Decimal("5"), ge=0, le=100)


class CommercialDocLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sort_order: int
    item_id: uuid.UUID | None = None
    title: str
    description: str | None = None
    quantity: float
    unit_price_aed: float
    discount_aed: float
    vat_rate_pct: float
    line_subtotal_aed: float
    line_vat_aed: float
    line_total_aed: float


class CommercialDocCreate(BaseModel):
    doc_type: CommercialDocType
    doc_number: str | None = Field(default=None, max_length=64)
    status: CommercialDocStatus = "draft"
    title: str | None = Field(default=None, max_length=200)
    contact_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None
    shop_order_id: uuid.UUID | None = None
    website_lead_id: uuid.UUID | None = None
    parent_document_id: uuid.UUID | None = None
    client_name: str | None = Field(default=None, max_length=255)
    client_organization_name: str | None = Field(default=None, max_length=255)
    client_trn: str | None = Field(default=None, max_length=32)
    client_email: str | None = Field(default=None, max_length=255)
    client_phone: str | None = Field(default=None, max_length=64)
    client_address: str | None = None
    issue_date: date | None = None
    due_or_valid_date: date | None = None
    currency: str = Field(default="AED", max_length=8)
    vat_rate_pct: Decimal = Field(default=Decimal("5"), ge=0, le=100)
    payment_method: str | None = Field(default=None, max_length=64)
    payment_reference: str | None = Field(default=None, max_length=128)
    intro_text: str | None = None
    payment_terms: str | None = None
    terms_conditions: str | None = None
    notes: str | None = None
    include_stamp: bool = True
    include_signature: bool = True
    include_bank_details: bool = True
    lines: list[CommercialDocLineIn] = Field(min_length=1)


class CommercialDocUpdate(BaseModel):
    doc_number: str | None = Field(default=None, max_length=64)
    status: CommercialDocStatus | None = None
    title: str | None = Field(default=None, max_length=200)
    contact_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None
    shop_order_id: uuid.UUID | None = None
    website_lead_id: uuid.UUID | None = None
    client_name: str | None = Field(default=None, max_length=255)
    client_organization_name: str | None = Field(default=None, max_length=255)
    client_trn: str | None = Field(default=None, max_length=32)
    client_email: str | None = Field(default=None, max_length=255)
    client_phone: str | None = Field(default=None, max_length=64)
    client_address: str | None = None
    issue_date: date | None = None
    due_or_valid_date: date | None = None
    vat_rate_pct: Decimal | None = Field(default=None, ge=0, le=100)
    payment_method: str | None = Field(default=None, max_length=64)
    payment_reference: str | None = Field(default=None, max_length=128)
    intro_text: str | None = None
    payment_terms: str | None = None
    terms_conditions: str | None = None
    notes: str | None = None
    include_stamp: bool | None = None
    include_signature: bool | None = None
    include_bank_details: bool | None = None
    lines: list[CommercialDocLineIn] | None = Field(default=None, min_length=1)


class CommercialDocConvertIn(BaseModel):
    target_type: Literal["invoice", "receipt"]
    payment_method: str | None = Field(default=None, max_length=64)
    payment_reference: str | None = Field(default=None, max_length=128)
    due_or_valid_date: date | None = None
    notes: str | None = None


class CommercialDocOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    doc_type: CommercialDocType
    doc_number: str
    status: str
    title: str | None = None
    contact_id: uuid.UUID | None = None
    organization_id: uuid.UUID | None = None
    shop_order_id: uuid.UUID | None = None
    website_lead_id: uuid.UUID | None = None
    parent_document_id: uuid.UUID | None = None
    client_name: str
    client_organization_name: str | None = None
    client_trn: str | None = None
    client_email: str | None = None
    client_phone: str | None = None
    client_address: str | None = None
    issue_date: date
    due_or_valid_date: date | None = None
    currency: str
    vat_rate_pct: float
    subtotal_aed: float
    vat_amount_aed: float
    total_aed: float
    payment_method: str | None = None
    payment_reference: str | None = None
    include_stamp: bool
    include_signature: bool
    include_bank_details: bool
    line_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class CommercialDocDetailOut(CommercialDocOut):
    intro_text: str | None = None
    payment_terms: str | None = None
    terms_conditions: str | None = None
    notes: str | None = None
    lines: list[CommercialDocLineOut] = []
