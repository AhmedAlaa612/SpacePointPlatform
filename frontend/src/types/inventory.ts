/** Inventory domain (I1-4). Mirrors backend/app/schemas/inventory/. */

// Ops-editable data (`item_categories`), not a fixed set — see ItemCategoryDef.
export type ItemCategory = string
export type KitStatus = "working" | "damaged" | "retired" | "lost" | "sold"
export type MovementReason =
  | "issue" | "return" | "transfer" | "refill" | "receive" | "writeoff" | "adjust" | "sold"

export interface City {
  id: string
  name: string
  country: string
  is_active: boolean
  created_at: string | null
}

export interface Location {
  id: string
  name: string
  /** Derived from the city server-side (a location is in a city, a city is
   *  in a country) — never entered in a form. Null for legacy rows with no
   *  city yet. */
  country: string | null
  is_active: boolean
  notes: string | null
  /** Where cohorts/sessions send instructors — the physical address and a
   *  map link, both optional. */
  address: string | null
  maps_url: string | null
  /** Structured (2026-08-08) — required when creating a location; what
   *  staffing matches against instructors' "cities open to work in".
   *  city_name is resolved by the backend. */
  city_id: string | null
  city_name: string | null
  organization_id?: string | null
  created_at: string | null
}

export interface WarehouseBox {
  id: string
  warehouse_id: string
  cabin_id: string
  cabin_name?: string | null
  name: string
  description?: string | null
  image_url?: string | null
  sort_order: number
  item_count?: number
  item_ids?: string[]
  created_at?: string | null
}

export interface WarehouseCabin {
  id: string
  warehouse_id: string
  name: string
  description?: string | null
  pin_x?: number | null
  pin_y?: number | null
  sort_order: number
  image_url?: string | null
  box_count?: number
  boxes?: WarehouseBox[]
  item_count?: number
  created_at?: string | null
}

export interface ItemCabinAssignment {
  id?: string
  cabin_id: string
  cabin_name: string
  box_id?: string | null
  box_name?: string | null
  notes?: string | null
}

export interface Warehouse {
  id: string
  location_id: string
  location_name?: string | null
  name: string
  code?: string | null
  is_active: boolean
  address?: string | null
  notes?: string | null
  pickup_enabled?: boolean
  pickup_allow_backorder?: boolean
  pickup_hours?: string | null
  pickup_address?: string | null
  image_url?: string | null
  cabins?: WarehouseCabin[]
  created_at?: string | null
}

export interface ItemSubcategoryDef {
  id: string
  category_id: string
  name: string
  sort_order: number
}

export interface ItemCategoryDef {
  id: string
  name: string
  sort_order: number
  subcategories?: ItemSubcategoryDef[]
}

export interface Item {
  id: string
  name: string
  category: ItemCategory
  subcategory?: string | null
  returnable_default: boolean
  notes: string | null
  /** Shown to an instructor picking from the equipment shelf (B3). */
  description: string | null
  image_url: string | null
  datasheet_url?: string | null
  /** Sized/variant merchandise only — e.g. "T-Shirt" + "L". Items sharing
   *  the same `variant_group` browse together in the catalogue/stock UI;
   *  stock, kit contents and custody still key on this item's own id,
   *  unchanged. Both null for anything that isn't a variant. */
  variant_group: string | null
  variant_label: string | null
}

export interface KitTemplate {
  id: string
  name: string
  /** Label prefix, e.g. SATKIT → SP-SATKIT-0001 */
  code: string
  is_active: boolean
}

export interface TemplateLine {
  item_id: string
  item_name: string
  required_qty: number
}

export interface KitTemplatePhoto {
  id: string
  caption: string | null
  position: number
  url: string | null
}

export interface KitTemplateDetail extends KitTemplate {
  items: TemplateLine[]
  reference_photos?: KitTemplatePhoto[]
}

export interface KitShortage {
  item_id: string
  item_name: string
  required: number
  actual: number
  short_by: number
}

export interface KitContent {
  item_id: string
  item_name: string
  qty: number
}

export interface KitListItem {
  id: string
  template_id: string
  label: string
  status: KitStatus
  current_location_id: string
  current_warehouse_id: string
  current_holder_user_id: string | null
  notes: string | null
  template_code: string
  location_name: string
  warehouse_name: string
  holder_name: string | null
  sold_to_contact_id?: string | null
  sold_to_contact_name?: string | null
  sold_at?: string | null
  coverage_id?: string | null
  coverage_number?: string | null
  coverage_plan_tier?: string | null
  coverage_status?: string | null
  shortage_count: number
}

export interface KitDetail extends Omit<KitListItem, "template_code" | "shortage_count"> {
  template_code: string
  template_name: string
  public_token: string
  contents: KitContent[]
  shortages: KitShortage[]
}

export interface Movement {
  id: string
  kit_id: string | null
  item_id: string | null
  qty: number | null
  from_location_id: string | null
  from_warehouse_id: string | null
  from_user_id: string | null
  from_kit_id: string | null
  to_location_id: string | null
  to_warehouse_id: string | null
  to_user_id: string | null
  to_kit_id: string | null
  session_id: string | null
  reason: MovementReason
  due_back_on: string | null
  note: string | null
  created_by: string
  created_at: string | null
  confirmed_by: string | null
  confirmed_at: string | null
  item_name?: string | null
  kit_label?: string | null
  from_location_name?: string | null
  from_warehouse_name?: string | null
  from_user_name?: string | null
  to_location_name?: string | null
  to_warehouse_name?: string | null
  to_user_name?: string | null
}

export interface StockLevel {
  item_id: string
  item_name: string
  category?: string
  subcategory?: string | null
  image_url?: string | null
  datasheet_url?: string | null
  location_id: string
  location_name: string
  warehouse_id: string
  warehouse_name: string
  qty: number
  expected_amount?: number | null
  damaged_qty?: number
  shortfall?: number
  cabins?: ItemCabinAssignment[]
}

export type StockDamageActionType =
  | "mark_damaged"
  | "repair"
  | "writeoff_usable"
  | "writeoff_damaged"

export interface StockDamageActionResult {
  stock_level: StockLevel
  movement: Movement
}

export interface ExpectedImportRow {
  row_number: number
  item_name: string
  warehouse_name: string
  expected_amount: number | null
  status: "create" | "update" | "skip" | "error"
  reason: string | null
}

export interface ExpectedImportResult {
  dry_run: boolean
  total_rows: number
  created: number
  updated: number
  skipped: number
  errors: number
  rows: ExpectedImportRow[]
}

export interface VendorCategoryDef {
  id: string
  name: string
  sort_order: number
}

export interface Vendor {
  id: string
  name: string
  category: string | null
  country: string | null
  city: string | null
  address: string | null
  website_url: string | null
  logo_url: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  contact_whatsapp: string | null
  notes: string | null
  is_active: boolean
  item_count: number
  created_at: string | null
  updated_at: string | null
}

export interface VendorItem {
  id: string
  vendor_id: string
  vendor_name: string
  vendor_logo_url?: string | null
  item_id: string
  item_name: string
  item_category: string | null
  vendor_sku: string | null
  product_url: string | null
  unit_price_aed: number
  currency: string
  lead_time_days: number | null
  is_preferred: boolean
  notes: string | null
  last_price_at: string | null
  created_at: string | null
  updated_at: string | null
  price_change_count: number
}

export interface VendorDetail extends Vendor {
  items: VendorItem[]
}

export interface VendorItemPriceLog {
  id: string
  vendor_item_id: string
  old_price_aed: number | null
  new_price_aed: number
  source: string
  note: string | null
  procurement_request_id: string | null
  changed_by: string | null
  changed_by_name: string | null
  changed_at: string
}

export interface VendorImportRow {
  row_number: number
  vendor_name: string
  item_name: string
  unit_price_aed: number | null
  status: "create" | "update" | "skip" | "error"
  vendor_created: boolean
  price_logged: boolean
  reason: string | null
}

export interface VendorImportResult {
  dry_run: boolean
  total_rows: number
  created: number
  updated: number
  skipped: number
  errors: number
  vendors_created: number
  price_logs_created: number
  rows: VendorImportRow[]
}

export interface InventoryDashboardData {
  summary: {
    total_catalog_items: number
    total_usable_units: number
    total_damaged_units: number
    below_expected_count: number
    overdue_loans_count: number
    total_kits: number
    ready_kits: number
    incomplete_kits: number
    kits_out_count: number
    damaged_kits_count: number
    kits_missing_items_count: number
    estimated_inventory_value_aed: number
    estimated_shortfall_cost_aed: number
  }
  warehouses: {
    warehouse_id: string
    warehouse_name: string
    location_id: string
    location_name: string
    distinct_items: number
    usable_units: number
    damaged_units: number
    kits_total: number
    kits_ready: number
    kits_out: number
    estimated_value_aed: number
  }[]
  missing: {
    below_expected: {
      item_id: string
      item_name: string
      category: string | null
      warehouse_id: string
      warehouse_name: string
      location_name: string
      qty: number
      expected_amount: number
      shortfall: number
      preferred_vendor_id: string | null
      preferred_vendor_name: string | null
      unit_price_aed: number | null
      estimated_restock_cost_aed: number | null
    }[]
    overdue_loans: {
      movement_id: string
      subject_type: "kit" | "item"
      kit_id: string | null
      kit_label: string | null
      item_id: string | null
      item_name: string | null
      qty: number | null
      holder_user_id: string | null
      holder_name: string | null
      from_warehouse_id: string | null
      from_warehouse_name: string | null
      due_back_on: string
      days_overdue: number
    }[]
  }
  damaged: {
    damaged_kits: {
      kit_id: string
      label: string
      template_name: string
      warehouse_id: string
      warehouse_name: string
      location_name: string
      holder_name: string | null
      notes: string | null
    }[]
    damaged_stock: {
      item_id: string
      item_name: string
      category: string | null
      warehouse_id: string
      warehouse_name: string
      location_name: string
      qty: number
      damaged_qty: number
    }[]
    recent_writeoffs: {
      movement_id: string
      subject_type: string
      kit_id: string | null
      kit_label: string | null
      item_id: string | null
      item_name: string | null
      qty: number | null
      warehouse_name: string | null
      note: string | null
      created_at: string | null
      created_by_name: string | null
    }[]
  }
  kits_missing_items: {
    total_kits_missing: number
    awaiting_parts_count: number
    kits: {
      kit_id: string
      label: string
      template_name: string
      status: string
      warehouse_id: string
      warehouse_name: string
      location_name: string
      out_with_someone: boolean
      awaiting_parts_since: string | null
      awaiting_parts_note: string | null
      fixable_now: number
      shortages: {
        item_id: string
        item_name: string
        required: number
        actual: number
        short_by: number
        available: number
      }[]
    }[]
  }
  item_locations: {
    rows: {
      item_id: string
      item_name: string
      category: string | null
      subcategory: string | null
      warehouse_id: string
      warehouse_name: string
      location_name: string
      qty: number
      expected_amount: number | null
      damaged_qty: number
      shortfall: number
      cabins: ItemCabinAssignment[]
    }[]
  }
  kit_locations: {
    by_warehouse: {
      warehouse_id: string
      warehouse_name: string
      location_name: string
      total: number
      on_shelf_working: number
      out_with_person: number
      damaged: number
      retired_or_lost: number
      sold: number
    }[]
    held_by_people: {
      holder_user_id: string
      holder_name: string
      kits_count: number
      kits: {
        kit_id: string
        label: string
        template_name: string
        status: string
        warehouse_name: string
      }[]
    }[]
  }
  kits_availability: {
    templates: {
      template_id: string
      template_name: string
      template_code: string
      total: number
      ready: number
      incomplete: number
      out_with_person: number
      damaged: number
      retired_or_lost: number
      sold: number
    }[]
  }
  spend_analytics: {
    estimated_inventory_value_aed: number
    estimated_shortfall_cost_aed: number
    valued_items_count: number
    unpriced_items_count: number
    top_valued_items: {
      item_id: string
      item_name: string
      category: string | null
      total_qty: number
      unit_price_aed: number
      total_value_aed: number
      vendor_name: string | null
    }[]
    recent_price_changes: {
      id: string
      vendor_item_id: string
      vendor_id: string
      vendor_name: string
      item_id: string
      item_name: string
      old_price_aed: number | null
      new_price_aed: number
      delta_pct: number | null
      source: string
      note: string | null
      changed_by_name: string | null
      changed_at: string
    }[]
    procurement_total_spend_aed: number
    procurement_pending_approval_count: number
    procurement_in_progress_count: number
    procurement_spend_monthly: {
      month: string
      spend_aed: number
      request_count: number
    }[]
    procurement_spend_by_vendor: {
      vendor_id: string | null
      vendor_name: string
      spend_aed: number
      line_count: number
    }[]
  }
}

export type ProcurementStatus =
  | "pending_approval"
  | "clarification_needed"
  | "under_processing"
  | "partially_received"
  | "resolved"
  | "rejected"
  | "cancelled"

export type ProcurementPriority = "low" | "medium" | "high"
export type ProcurementFulfillmentMode = "team" | "self"
export type ProcurementRequestType = "inventory" | "general"

export interface ProcurementSettings {
  auto_approve_cap_aed: number | null
  receipt_form_url: string | null
}

export interface ProcurementLineInput {
  item_id?: string | null
  is_new_item?: boolean
  item_name: string
  proposed_category?: string | null
  proposed_subcategory?: string | null
  specification?: string | null
  quantity: number
  estimated_unit_price_aed?: number | null
  vendor_id?: string | null
  product_url?: string | null
  notes?: string | null
}

export interface ProcurementLine {
  id: string
  sort_order: number
  item_id: string | null
  catalog_item_name: string | null
  is_new_item: boolean
  item_name: string
  proposed_category: string | null
  proposed_subcategory: string | null
  specification: string | null
  quantity: number
  received_qty: number
  remaining_qty: number
  estimated_unit_price_aed: number | null
  actual_unit_price_aed: number | null
  vendor_id: string | null
  vendor_name: string | null
  vendor_item_id: string | null
  product_url: string | null
  shortfall_snapshot: number | null
  par_eligible: boolean
  line_estimated_total_aed: number | null
  line_actual_total_aed: number | null
  notes: string | null
}

export interface ProcurementNote {
  id: string
  author_id: string | null
  author_name: string | null
  note_type: string
  body: string
  created_at: string
}

export interface ProcurementRequestListItem {
  id: string
  request_number: string
  title: string
  request_type: ProcurementRequestType
  category: string | null
  department: string | null
  priority: ProcurementPriority
  target_warehouse_id: string | null
  target_warehouse_name: string | null
  target_location_name: string | null
  delivery_location: string | null
  needed_by: string | null
  justification: string | null
  options_considered: string | null
  fulfillment_mode: ProcurementFulfillmentMode
  payment_proof_url: string | null
  receipt_filename: string | null
  receipt_url: string | null
  has_receipt: boolean
  receipt_form_confirmed_at: string | null
  status: ProcurementStatus
  labels: string[]
  requires_approval: boolean
  auto_approved: boolean
  auto_approval_reason: string | null
  estimated_total_aed: number
  actual_total_aed: number | null
  requested_by: string
  requested_by_name: string | null
  reviewed_by: string | null
  reviewed_by_name: string | null
  reviewed_at: string | null
  assigned_buyer_id: string | null
  assigned_buyer_name: string | null
  purchased_at: string | null
  resolved_by: string | null
  resolved_by_name: string | null
  resolved_at: string | null
  item_count: number
  total_qty: number
  total_received_qty: number
  created_at: string
  updated_at: string
}

export interface ProcurementRequestDetail extends ProcurementRequestListItem {
  items: ProcurementLine[]
  notes: ProcurementNote[]
  receipt_form_url: string | null
}

export interface ProcurementSummary {
  total: number
  pending_approval: number
  clarification_needed: number
  under_processing: number
  partially_received: number
  resolved: number
  rejected: number
  cancelled: number
  actionable_receive_count: number
  my_open_count: number
}

export interface ProcurementEligibilityResult {
  eligible: boolean
  reason: string
  estimated_total_aed: number
  auto_approve_cap_aed: number | null
  line_checks: {
    item_id: string | null
    item_name: string
    quantity: number
    shortfall_snapshot: number | null
    in_flight_qty: number
    remaining_shortfall: number | null
    par_eligible: boolean
    resolved_unit_price_aed: number | null
    reason: string | null
  }[]
}

export interface ProcurementParsedRow {
  row_number: number
  item_id: string | null
  is_new_item: boolean
  item_name: string
  proposed_category: string | null
  specification: string | null
  quantity: number | null
  estimated_unit_price_aed: number | null
  vendor_id: string | null
  vendor_name: string | null
  product_url: string | null
  notes: string | null
  status: "matched_item" | "new_item" | "error"
  reason: string | null
}

export interface ProcurementParseResult {
  total_rows: number
  valid_rows: number
  matched_count: number
  new_item_count: number
  errors: number
  rows: ProcurementParsedRow[]
}

export interface ProcurementImportResult extends ProcurementParseResult {
  dry_run: boolean
  created_request: ProcurementRequestDetail | null
}

export interface MyKit {
  id: string
  label: string
  template_name: string
  status: KitStatus
  location_name: string
  due_back_on: string | null
  shortage_count: number
  /** Where "mark returned" defaults to — the session it was last issued
   *  for, if there was one. Null only when that can't be resolved either. */
  default_return_warehouse_id: string | null
  default_return_warehouse_name: string | null
}

export interface MyHeldItem {
  item_id: string
  item_name: string
  variant_group: string | null
  variant_label: string | null
  qty: number
  due_back_on: string | null
  default_warehouse_id: string | null
  default_warehouse_name: string | null
}

export interface StockHeld {
  user_id: string
  user_name: string
  item_id: string
  item_name: string
  category: string | null
  variant_group: string | null
  variant_label: string | null
  qty: number
  due_back_on: string | null
  assigned_at: string | null
  last_from_warehouse_id: string | null
  last_from_warehouse_name: string | null
}

// ── M3: Clients Hub, Commercial PDFs & Logistics ──────────────────────────────

export interface ClientOrderBrief {
  id: string
  order_number: string
  customer_name: string
  customer_email: string
  status: string
  order_type: string
  labels?: string[]
  total_amount_aed: number
  currency: string
  created_at: string | null
}

export interface ClientCoverageBrief {
  id: string
  coverage_number: string
  product_name: string
  serial_number: string
  plan_tier: string
  status: string
  warranty_expires_at: string
  care_plus_expires_at: string | null
  incidents_used: number
  max_incidents: number
}

export interface ClientTicketBrief {
  id: string
  ticket_number: string
  subject: string
  category: string
  status: string
  priority: string
  created_at: string | null
}

export type CommercialDocType = "quotation" | "invoice" | "receipt"
export type CommercialDocStatus = "draft" | "issued" | "accepted" | "paid" | "void"

export interface ClientDocumentBrief {
  id: string
  doc_type: CommercialDocType
  doc_number: string
  status: string
  title: string | null
  issue_date: string
  due_or_valid_date: string | null
  total_aed: number
  created_at: string | null
}

export interface ClientIndividual {
  id: string
  full_name: string
  email: string | null
  primary_phone_e164: string | null
  whatsapp_e164: string | null
  country: string | null
  city: string | null
  trn: string | null
  billing_address: string | null
  organization_id: string | null
  organization_name: string | null
  contact_roles: string[]
  lifecycle_stage: string
  is_lead?: boolean
  notes: string | null
  order_count: number
  document_count: number
  program_request_count?: number
  created_at: string | null
  updated_at: string | null
}

export interface ClientProgramRequestBrief {
  id: string
  reference_code: string | null
  request_mode: string | null
  program_name: string | null
  audience_label: string | null
  participants: number | null
  cohorts: number | null
  estimated_total_aed: number | null
  status: string
  labels: string[]
  created_at: string | null
}

export interface ClientIndividualDetail extends ClientIndividual {
  orders: ClientOrderBrief[]
  documents: ClientDocumentBrief[]
  coverages?: ClientCoverageBrief[]
  tickets?: ClientTicketBrief[]
  program_requests?: ClientProgramRequestBrief[]
  has_other_portal_roles?: boolean
  other_portal_roles?: string[]
  total_orders: number
  total_invoiced_aed: number
  total_paid_aed: number
}

export interface ClientOrganization {
  id: string
  name_latin: string
  name_arabic: string | null
  org_type: string
  country: string | null
  city: string | null
  trn: string | null
  billing_address: string | null
  billing_email: string | null
  billing_phone: string | null
  commercial_notes: string | null
  primary_contact_id: string | null
  primary_contact_name: string | null
  contact_count: number
  order_count: number
  document_count: number
  created_at: string | null
}

export interface ClientOrganizationDetail extends ClientOrganization {
  contacts: {
    id: string
    full_name: string
    email: string | null
    primary_phone_e164: string | null
    trn: string | null
  }[]
  orders: ClientOrderBrief[]
  documents: ClientDocumentBrief[]
  total_orders: number
  total_invoiced_aed: number
  total_paid_aed: number
}

export interface CommercialSettings {
  company_name: string
  trn: string
  address: string
  email: string
  signatory_name: string
  signatory_title: string
  bank_name: string
  bank_account_holder: string
  bank_iban: string
  bank_account_number: string
  bank_swift: string
  default_quotation_intro: string
  default_quotation_payment_terms: string
  default_quotation_terms: string
  default_invoice_intro: string
  default_invoice_payment_terms: string
  default_invoice_terms: string
  default_receipt_intro: string
  stamp_url: string | null
  signature_url: string | null
}

export interface CommercialDocLineInput {
  item_id?: string | null
  title: string
  description?: string | null
  quantity: number
  unit_price_aed: number
  discount_aed?: number
  vat_rate_pct?: number
}

export interface CommercialDocLine {
  id: string
  sort_order: number
  item_id: string | null
  title: string
  description: string | null
  quantity: number
  unit_price_aed: number
  discount_aed: number
  vat_rate_pct: number
  line_subtotal_aed: number
  line_vat_aed: number
  line_total_aed: number
}

export interface CommercialDocument {
  id: string
  doc_type: CommercialDocType
  doc_number: string
  status: CommercialDocStatus
  title: string | null
  contact_id: string | null
  organization_id: string | null
  shop_order_id: string | null
  website_lead_id?: string | null
  parent_document_id: string | null
  client_name: string
  client_organization_name: string | null
  client_trn: string | null
  client_email: string | null
  client_phone: string | null
  client_address: string | null
  issue_date: string
  due_or_valid_date: string | null
  currency: string
  vat_rate_pct: number
  subtotal_aed: number
  vat_amount_aed: number
  total_aed: number
  payment_method: string | null
  payment_reference: string | null
  include_stamp: boolean
  include_signature: boolean
  include_bank_details: boolean
  line_count: number
  created_at: string | null
  updated_at: string | null
}

export interface CommercialDocumentDetail extends CommercialDocument {
  intro_text: string | null
  payment_terms: string | null
  terms_conditions: string | null
  notes: string | null
  lines: CommercialDocLine[]
}

export type DeliveryOptionKind = "delivery" | "pickup" | "international"
export type ProviderScope = "domestic" | "international" | "both"
export type StripeMode = "disabled" | "all" | "rules"
export type CheckoutProductType = "item" | "kit" | "training"

export interface DeliveryOptionConfig {
  id: string
  name: string
  description: string
  kind: DeliveryOptionKind
  is_active: boolean
  customer_fee_aed: number
  free_above_aed: number | null
  remote_surcharge_aed: number
  requires_team_quote: boolean
  require_in_stock_single_warehouse?: boolean
  sort_order: number
}

export interface DeliveryProviderConfig {
  id: string
  name: string
  logo_url?: string | null
  is_active: boolean
  scope: ProviderScope
  base_fee_aed: number
  base_weight_kg: number
  extra_kg_fee_aed: number
  max_weight_kg: number | null
  remote_extra_aed: number
  eta_note: string
}

export interface CheckoutPolicyConfig {
  stripe_mode: StripeMode
  allowed_product_types: CheckoutProductType[]
  max_stripe_total_aed: number | null
  require_team_for_international: boolean
  require_team_for_split_warehouse: boolean
  require_team_for_preorders: boolean
  require_team_for_institutional_care_plus: boolean
  allow_quote_request_button: boolean
}

export interface ShopLogisticsConfig {
  delivery_options: DeliveryOptionConfig[]
  delivery_providers: DeliveryProviderConfig[]
  checkout_policy: CheckoutPolicyConfig
}

export interface PickupWarehouseSummary {
  id: string
  name: string
  code: string | null
  location_name: string | null
  address: string | null
  pickup_enabled: boolean
  pickup_allow_backorder?: boolean
  pickup_hours: string | null
  pickup_address: string | null
}

export interface ShopLogisticsSettings {
  store_visible: boolean
  config: ShopLogisticsConfig
  pickup_warehouses: PickupWarehouseSummary[]
}

export interface ProviderRateQuote {
  provider_id: string
  provider_name: string
  logo_url?: string | null
  scope: ProviderScope
  estimated_cost_aed: number
  margin_aed: number
  eligible: boolean
  ineligible_reason: string | null
  eta_note: string
}

export interface LogisticsSimulationResult {
  delivery_option_id: string
  delivery_option_name: string
  customer_fee_aed: number
  lowest_provider_cost_aed: number | null
  best_margin_aed: number | null
  routes_to_team: boolean
  provider_quotes: ProviderRateQuote[]
}

/* ── M5: Hardware Coverage (Warranty & Care+) & Support Tickets ──────────── */

export type CoveragePlanTier = string
export type CoverageStatus = "active" | "expired" | "void"
export type CoverageIncidentType =
  | "warranty_defect"
  | "accidental_damage"
  | "verification_30d"
  | "annual_inspection"

export interface CoverageProductPrice {
  product_name: string
  hardware_price_aed: number | null
  annual_price_aed: number | null
  service_fee_aed: number | null
  notes?: string | null
}

export interface CoverageTierConfig {
  id: string
  name: string
  tagline: string
  description: string
  duration_months: number
  verification_days: number
  max_incidents: number
  default_annual_price_aed: number | null
  default_service_fee_aed: number
  annual_inspection_included: boolean
  is_paid_addon: boolean
  is_active: boolean
  is_system: boolean
  benefits: string[]
  product_prices: CoverageProductPrice[]
}

export interface CoverageTiersConfig {
  tiers: CoverageTierConfig[]
}

export interface CoverageIncident {
  id: string
  coverage_id: string
  ticket_id: string | null
  incident_type: CoverageIncidentType | string
  counts_toward_allowance: boolean
  service_fee_aed: number
  summary: string
  resolution_notes: string | null
  replacement_kit_id: string | null
  recorded_by: string | null
  created_at: string
}

export interface HardwareCoverage {
  id: string
  coverage_number: string
  kit_id: string | null
  serial_number: string
  product_name: string
  shop_order_id: string | null
  contact_id: string | null
  organization_id: string | null
  contact_name: string | null
  contact_email: string | null
  organization_name: string | null
  order_number: string | null
  plan_tier: CoveragePlanTier | string
  status: CoverageStatus | string
  purchase_date: string
  warranty_expires_at: string
  verification_deadline: string
  care_plus_expires_at: string | null
  max_incidents: number
  incidents_used: number
  incidents_remaining: number
  service_fee_aed: number
  annual_inspection_included: boolean
  last_inspection_at: string | null
  renewed_count: number
  notes: string | null
  created_at: string
  updated_at: string
}

export interface HardwareCoverageDetail extends HardwareCoverage {
  incidents: CoverageIncident[]
}

export type TicketStatus =
  | "submitted"
  | "triaged"
  | "waiting_on_client"
  | "rma_in_progress"
  | "resolved"
  | "closed"
export type TicketPriority = "low" | "medium" | "high" | "urgent"
export type TicketCategory =
  | "hardware_defect"
  | "accidental_damage"
  | "missing_part"
  | "setup_help"
  | "warranty_claim"
  | "care_plus_claim"
  | "other"
export type RmaAction = "return_to_stock" | "return_damaged" | "kit_swap" | "part_replacement"

export interface SupportTicketMessage {
  id: string
  ticket_id: string
  author_type: string
  author_user_id: string | null
  author_name: string
  is_internal_note: boolean
  body: string
  created_at: string
}

export interface SupportTicketAttachment {
  id: string
  ticket_id: string
  filename: string
  content_type: string
  size_bytes: number
  uploaded_by_type: string
  url: string | null
  created_at: string
}

export interface SupportTicket {
  id: string
  ticket_number: string
  status: TicketStatus | string
  priority: TicketPriority | string
  category: TicketCategory | string
  subject: string
  customer_name: string
  customer_email: string
  customer_phone: string | null
  organization_name: string | null
  contact_id: string | null
  organization_id: string | null
  shop_order_id: string | null
  order_number_ref: string | null
  coverage_id: string | null
  coverage_number: string | null
  kit_id: string | null
  serial_number_ref: string | null
  labels: string[]
  assigned_to_user_id: string | null
  assigned_to_name: string | null
  rma_warehouse_id: string | null
  rma_action: RmaAction | string | null
  rma_processed_at: string | null
  resolved_at: string | null
  message_count: number
  created_at: string
  updated_at: string
}

export interface TicketOrderItemBrief {
  id: string
  item_name: string
  quantity: number
  unit_price_aed: number
  care_plus_tier: string | null
  care_plus_fee_aed: number
}

export interface TicketOrderDetail {
  id: string
  order_number: string
  status: string
  total_amount_aed: number
  currency: string
  delivery_method: string | null
  shipping_address: Record<string, string | null | undefined> | null
  labels: string[]
  created_at: string
  items: TicketOrderItemBrief[]
}

export interface SupportTicketDetail extends SupportTicket {
  coverage: HardwareCoverage | null
  order: TicketOrderDetail | null
  messages: SupportTicketMessage[]
  attachments: SupportTicketAttachment[]
}
