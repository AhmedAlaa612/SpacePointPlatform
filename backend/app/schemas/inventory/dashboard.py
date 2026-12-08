"""Schemas for the 8-question Inventory Analytics Dashboard."""

import uuid
from datetime import date, datetime

from pydantic import BaseModel

from app.schemas.inventory.kits import ItemCabinBriefOut


class DashboardSummary(BaseModel):
    total_catalog_items: int
    total_usable_units: int
    total_damaged_units: int
    below_expected_count: int
    overdue_loans_count: int
    total_kits: int
    ready_kits: int
    incomplete_kits: int
    kits_out_count: int
    damaged_kits_count: int
    kits_missing_items_count: int
    estimated_inventory_value_aed: float
    estimated_shortfall_cost_aed: float


class WarehouseSummaryRow(BaseModel):
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_id: uuid.UUID
    location_name: str
    distinct_items: int
    usable_units: int
    damaged_units: int
    kits_total: int
    kits_ready: int
    kits_out: int
    estimated_value_aed: float


class BelowExpectedRow(BaseModel):
    item_id: uuid.UUID
    item_name: str
    category: str | None = None
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    qty: int
    expected_amount: int
    shortfall: int
    preferred_vendor_id: uuid.UUID | None = None
    preferred_vendor_name: str | None = None
    unit_price_aed: float | None = None
    estimated_restock_cost_aed: float | None = None


class OverdueLoanRow(BaseModel):
    movement_id: uuid.UUID
    subject_type: str
    kit_id: uuid.UUID | None = None
    kit_label: str | None = None
    item_id: uuid.UUID | None = None
    item_name: str | None = None
    qty: int | None = None
    holder_user_id: uuid.UUID | None = None
    holder_name: str | None = None
    from_warehouse_id: uuid.UUID | None = None
    from_warehouse_name: str | None = None
    due_back_on: date
    days_overdue: int


class DashboardMissing(BaseModel):
    below_expected: list[BelowExpectedRow]
    overdue_loans: list[OverdueLoanRow]


class DamagedKitRow(BaseModel):
    kit_id: uuid.UUID
    label: str
    template_name: str
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    holder_name: str | None = None
    notes: str | None = None


class DamagedStockRow(BaseModel):
    item_id: uuid.UUID
    item_name: str
    category: str | None = None
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    qty: int
    damaged_qty: int


class RecentWriteoffRow(BaseModel):
    movement_id: uuid.UUID
    subject_type: str
    kit_id: uuid.UUID | None = None
    kit_label: str | None = None
    item_id: uuid.UUID | None = None
    item_name: str | None = None
    qty: int | None = None
    warehouse_name: str | None = None
    note: str | None = None
    created_at: datetime | None = None
    created_by_name: str | None = None


class DashboardDamaged(BaseModel):
    damaged_kits: list[DamagedKitRow]
    damaged_stock: list[DamagedStockRow]
    recent_writeoffs: list[RecentWriteoffRow]


class KitShortageDetailRow(BaseModel):
    item_id: uuid.UUID
    item_name: str
    required: int
    actual: int
    short_by: int
    available: int


class KitMissingItemsRow(BaseModel):
    kit_id: uuid.UUID
    label: str
    template_name: str
    status: str
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    out_with_someone: bool
    awaiting_parts_since: datetime | None = None
    awaiting_parts_note: str | None = None
    fixable_now: int
    shortages: list[KitShortageDetailRow]


class DashboardKitsMissing(BaseModel):
    total_kits_missing: int
    awaiting_parts_count: int
    kits: list[KitMissingItemsRow]


class ItemLocationRow(BaseModel):
    item_id: uuid.UUID
    item_name: str
    category: str | None = None
    subcategory: str | None = None
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    qty: int
    expected_amount: int | None = None
    damaged_qty: int
    shortfall: int
    cabins: list[ItemCabinBriefOut] = []


class DashboardItemLocations(BaseModel):
    rows: list[ItemLocationRow]


class WarehouseKitBreakdown(BaseModel):
    warehouse_id: uuid.UUID
    warehouse_name: str
    location_name: str
    total: int
    on_shelf_working: int
    out_with_person: int
    damaged: int
    retired_or_lost: int
    sold: int


class HeldKitBrief(BaseModel):
    kit_id: uuid.UUID
    label: str
    template_name: str
    status: str
    warehouse_name: str


class PersonHeldKitsRow(BaseModel):
    holder_user_id: uuid.UUID
    holder_name: str
    kits_count: int
    kits: list[HeldKitBrief]


class DashboardKitLocations(BaseModel):
    by_warehouse: list[WarehouseKitBreakdown]
    held_by_people: list[PersonHeldKitsRow]


class TemplateAvailabilityRow(BaseModel):
    template_id: uuid.UUID
    template_name: str
    template_code: str
    total: int
    ready: int
    incomplete: int
    out_with_person: int
    damaged: int
    retired_or_lost: int
    sold: int


class DashboardKitsAvailability(BaseModel):
    templates: list[TemplateAvailabilityRow]


class TopValuedItemRow(BaseModel):
    item_id: uuid.UUID
    item_name: str
    category: str | None = None
    total_qty: int
    unit_price_aed: float
    total_value_aed: float
    vendor_name: str | None = None


class RecentPriceChangeRow(BaseModel):
    id: uuid.UUID
    vendor_item_id: uuid.UUID
    vendor_id: uuid.UUID
    vendor_name: str
    item_id: uuid.UUID
    item_name: str
    old_price_aed: float | None = None
    new_price_aed: float
    delta_pct: float | None = None
    source: str
    note: str | None = None
    changed_by_name: str | None = None
    changed_at: datetime


class ProcurementMonthlySpendRow(BaseModel):
    month: str
    spend_aed: float
    request_count: int


class ProcurementVendorSpendRow(BaseModel):
    vendor_id: uuid.UUID | None = None
    vendor_name: str
    spend_aed: float
    line_count: int


class DashboardSpendAnalytics(BaseModel):
    estimated_inventory_value_aed: float
    estimated_shortfall_cost_aed: float
    valued_items_count: int
    unpriced_items_count: int
    top_valued_items: list[TopValuedItemRow]
    recent_price_changes: list[RecentPriceChangeRow]
    procurement_total_spend_aed: float = 0.0
    procurement_pending_approval_count: int = 0
    procurement_in_progress_count: int = 0
    procurement_spend_monthly: list[ProcurementMonthlySpendRow] = []
    procurement_spend_by_vendor: list[ProcurementVendorSpendRow] = []


class InventoryDashboardOut(BaseModel):
    summary: DashboardSummary
    warehouses: list[WarehouseSummaryRow]
    missing: DashboardMissing
    damaged: DashboardDamaged
    kits_missing_items: DashboardKitsMissing
    item_locations: DashboardItemLocations
    kit_locations: DashboardKitLocations
    kits_availability: DashboardKitsAvailability
    spend_analytics: DashboardSpendAnalytics
