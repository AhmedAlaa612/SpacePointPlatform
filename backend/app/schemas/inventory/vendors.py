"""Pydantic schemas for Inventory Vendors, Vendor Items, Price Logs & Excel Import."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class VendorCategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class VendorCategoryUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=64)


class VendorCategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    sort_order: int


class VendorCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=64)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    address: str | None = None
    website_url: str | None = Field(default=None, max_length=512)
    logo_url: str | None = Field(default=None, max_length=512)
    contact_name: str | None = Field(default=None, max_length=128)
    contact_email: str | None = Field(default=None, max_length=255)
    contact_phone: str | None = Field(default=None, max_length=64)
    contact_whatsapp: str | None = Field(default=None, max_length=64)
    notes: str | None = None
    is_active: bool = True


class VendorUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=64)
    country: str | None = Field(default=None, max_length=64)
    city: str | None = Field(default=None, max_length=64)
    address: str | None = None
    website_url: str | None = Field(default=None, max_length=512)
    logo_url: str | None = Field(default=None, max_length=512)
    contact_name: str | None = Field(default=None, max_length=128)
    contact_email: str | None = Field(default=None, max_length=255)
    contact_phone: str | None = Field(default=None, max_length=64)
    contact_whatsapp: str | None = Field(default=None, max_length=64)
    notes: str | None = None
    is_active: bool | None = None


class VendorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    category: str | None = None
    country: str | None = None
    city: str | None = None
    address: str | None = None
    website_url: str | None = None
    logo_url: str | None = None
    contact_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    contact_whatsapp: str | None = None
    notes: str | None = None
    is_active: bool
    item_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class VendorItemCreate(BaseModel):
    item_id: uuid.UUID
    vendor_sku: str | None = Field(default=None, max_length=64)
    product_url: str | None = Field(default=None, max_length=512)
    unit_price_aed: Decimal = Field(ge=0)
    currency: str = Field(default="AED", max_length=8)
    lead_time_days: int | None = Field(default=None, ge=0)
    is_preferred: bool = False
    notes: str | None = None
    price_change_note: str | None = None


class VendorItemUpdate(BaseModel):
    vendor_sku: str | None = Field(default=None, max_length=64)
    product_url: str | None = Field(default=None, max_length=512)
    unit_price_aed: Decimal | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, max_length=8)
    lead_time_days: int | None = Field(default=None, ge=0)
    is_preferred: bool | None = None
    notes: str | None = None
    price_change_note: str | None = None


class VendorItemOut(BaseModel):
    id: uuid.UUID
    vendor_id: uuid.UUID
    vendor_name: str
    vendor_logo_url: str | None = None
    item_id: uuid.UUID
    item_name: str
    item_category: str | None = None
    vendor_sku: str | None = None
    product_url: str | None = None
    unit_price_aed: float
    currency: str
    lead_time_days: int | None = None
    is_preferred: bool
    notes: str | None = None
    last_price_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    price_change_count: int = 0


class VendorDetailOut(VendorOut):
    items: list[VendorItemOut] = []


class VendorItemPriceLogOut(BaseModel):
    id: uuid.UUID
    vendor_item_id: uuid.UUID
    old_price_aed: float | None = None
    new_price_aed: float
    source: str
    note: str | None = None
    procurement_request_id: uuid.UUID | None = None
    changed_by: uuid.UUID | None = None
    changed_by_name: str | None = None
    changed_at: datetime


class VendorImportRowOut(BaseModel):
    row_number: int
    vendor_name: str
    item_name: str
    unit_price_aed: float | None = None
    status: Literal["create", "update", "skip", "error"]
    vendor_created: bool = False
    price_logged: bool = False
    reason: str | None = None


class VendorImportResultOut(BaseModel):
    dry_run: bool
    total_rows: int
    created: int
    updated: int
    skipped: int
    errors: int
    vendors_created: int
    price_logs_created: int
    rows: list[VendorImportRowOut]
