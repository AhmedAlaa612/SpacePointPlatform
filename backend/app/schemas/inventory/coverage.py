"""Pydantic schemas for Hardware Warranty & SpacePoint Care+ Coverage (M5)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

CoverageStatus = Literal["active", "expired", "void"]
IncidentType = Literal[
    "warranty_defect", "accidental_damage", "verification_30d", "annual_inspection"
]


class CoverageProductPrice(BaseModel):
    product_name: str = Field(min_length=1, max_length=120)
    hardware_price_aed: Optional[float] = Field(default=None, ge=0)
    annual_price_aed: Optional[float] = Field(default=None, ge=0)
    service_fee_aed: Optional[float] = Field(default=None, ge=0)
    notes: Optional[str] = None


class CoverageTierConfig(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    tagline: str = ""
    description: str = ""
    duration_months: int = Field(default=12, ge=1, le=60)
    verification_days: int = Field(default=30, ge=0, le=365)
    max_incidents: int = Field(default=0, ge=0, le=50)
    default_annual_price_aed: Optional[float] = Field(default=None, ge=0)
    default_service_fee_aed: float = Field(default=0.0, ge=0)
    annual_inspection_included: bool = False
    is_paid_addon: bool = False
    is_active: bool = True
    is_system: bool = False
    benefits: list[str] = Field(default_factory=list)
    product_prices: list[CoverageProductPrice] = Field(default_factory=list)


class CoverageTiersConfigOut(BaseModel):
    tiers: list[CoverageTierConfig] = Field(default_factory=list)


class CoverageTiersConfigUpdate(BaseModel):
    tiers: list[CoverageTierConfig]


class CoverageIncidentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    coverage_id: uuid.UUID
    ticket_id: Optional[uuid.UUID] = None
    incident_type: str
    counts_toward_allowance: bool
    service_fee_aed: float
    summary: str
    resolution_notes: Optional[str] = None
    replacement_kit_id: Optional[uuid.UUID] = None
    recorded_by: Optional[uuid.UUID] = None
    created_at: datetime


class CoverageIncidentCreate(BaseModel):
    ticket_id: Optional[uuid.UUID] = None
    incident_type: IncidentType
    counts_toward_allowance: bool = False
    service_fee_aed: Optional[Decimal] = Field(default=None, ge=0)
    summary: str = Field(min_length=2, max_length=255)
    resolution_notes: Optional[str] = None
    replacement_kit_id: Optional[uuid.UUID] = None


class HardwareCoverageCreate(BaseModel):
    kit_id: Optional[uuid.UUID] = None
    serial_number: str = Field(min_length=1, max_length=64)
    product_name: str = Field(min_length=1, max_length=255)
    shop_order_id: Optional[uuid.UUID] = None
    contact_id: Optional[uuid.UUID] = None
    organization_id: Optional[uuid.UUID] = None
    plan_tier: str = Field(default="warranty_only", min_length=1, max_length=64)
    purchase_date: Optional[date] = None
    warranty_expires_at: Optional[date] = None
    verification_deadline: Optional[date] = None
    care_plus_expires_at: Optional[date] = None
    max_incidents: Optional[int] = Field(default=None, ge=0)
    service_fee_aed: Optional[Decimal] = Field(default=None, ge=0)
    annual_inspection_included: Optional[bool] = None
    notes: Optional[str] = None


class HardwareCoverageUpdate(BaseModel):
    serial_number: Optional[str] = Field(default=None, min_length=1, max_length=64)
    product_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    contact_id: Optional[uuid.UUID] = None
    organization_id: Optional[uuid.UUID] = None
    plan_tier: Optional[str] = Field(default=None, min_length=1, max_length=64)
    status: Optional[CoverageStatus] = None
    purchase_date: Optional[date] = None
    warranty_expires_at: Optional[date] = None
    verification_deadline: Optional[date] = None
    care_plus_expires_at: Optional[date] = None
    max_incidents: Optional[int] = Field(default=None, ge=0)
    incidents_used: Optional[int] = Field(default=None, ge=0)
    service_fee_aed: Optional[Decimal] = Field(default=None, ge=0)
    annual_inspection_included: Optional[bool] = None
    last_inspection_at: Optional[date] = None
    notes: Optional[str] = None


class HardwareCoverageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    coverage_number: str
    kit_id: Optional[uuid.UUID] = None
    serial_number: str
    product_name: str
    shop_order_id: Optional[uuid.UUID] = None
    contact_id: Optional[uuid.UUID] = None
    organization_id: Optional[uuid.UUID] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    organization_name: Optional[str] = None
    order_number: Optional[str] = None
    plan_tier: str
    status: str
    purchase_date: date
    warranty_expires_at: date
    verification_deadline: date
    care_plus_expires_at: Optional[date] = None
    max_incidents: int
    incidents_used: int
    incidents_remaining: int = 0
    service_fee_aed: float
    annual_inspection_included: bool
    last_inspection_at: Optional[date] = None
    renewed_count: int
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class HardwareCoverageDetailOut(HardwareCoverageOut):
    incidents: list[CoverageIncidentOut] = []


class CoverageRenewQuoteIn(BaseModel):
    plan_tier: str = Field(default="care_plus", min_length=1, max_length=64)
    renewal_price_aed: Decimal = Field(default=Decimal("1500.00"), ge=0)
    notes: Optional[str] = None


class CoverageRenewIn(BaseModel):
    plan_tier: str = Field(default="care_plus", min_length=1, max_length=64)
    months: int = Field(default=12, ge=1, le=60)
    notes: Optional[str] = None
