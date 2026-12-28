# Inventory, Procurement, Vendors, Clients & Shop Logistics — Domain Handoff

> **Status:** Milestones 1, 2, 3, 4 (Backend + Portal), and 5 (Backend + Portal) complete & migrated on schema head `5d4c3b2a1908`. Public Astro storefront (`spacepoint.ae/shop` & `spacepoint.ae/support`) lives in the separate `spacepoint-website` repo and consumes the `/public/shop/*` and `/public/support/*` APIs documented below.  
> **Router mount:** `/inventory/*`, `/inventory/clients/*`, `/inventory/commercial-docs/*`, `/inventory/logistics/*`, `/inventory/procurement/*`, `/inventory/coverages*`, `/inventory/tickets*`, `/admin/shop/*`, `/public/kit/*`, `/public/shop/*`, `/public/support/*` (no `/api` prefix).

---

## 1. Schema & Migration Chain (M1–M5)

| Revision | Down Revision | Summary |
|---|---|---|
| `e9f0a1b2c3d4` | `d8e9f0a1b2c3` | **M1:** Adds `stock_levels.expected_amount` (nullable par threshold), `stock_levels.damaged_qty` (quarantined units, default `0`), and creates `vendors`, `vendor_items`, `vendor_item_price_logs`. |
| `9c8d7e6f5a4b` | `e9f0a1b2c3d4` | **M2:** Creates `procurement_requests`, `procurement_request_items`, `procurement_request_notes`, and adds `vendor_item_price_logs.procurement_request_id` (`ON DELETE SET NULL`). |
| `8d7e6f5a4b3c` | `9c8d7e6f5a4b` | Adds `vendor_categories` entity table and seeds default categories (`Electronics`, `Mechanical`, `Packaging`, `Tools`, `Merch`, `Logistics`, `Other` + any existing `vendors.category` values). |
| `7f6e5d4c3b2a` | `8d7e6f5a4b3c` | **M3:** Extends Spine `contacts` (`trn`, `billing_address`) and `organizations` (`trn`, `billing_address`, `billing_email`, `billing_phone`, `commercial_notes`); adds warehouse pickup fields (`warehouses.pickup_enabled`, `pickup_hours`, `pickup_address`); adds `website_settings.store_visible` (default `true`); adds `shop_orders.contact_id` & `shop_orders.organization_id`; creates `commercial_documents` & `commercial_document_lines`. |
| `6e5d4c3b2a19` | `7f6e5d4c3b2a` | **M4 (Backend + Portal):** Upgrades `shop_items` (`product_type`, `category`, `kit_template_id`, `checkout_mode`, `weight_kg`, `specs`, `customization_options`, Care+ add-on pricing); creates `shop_item_warehouses`; upgrades `shop_orders` & `shop_order_items` (`checkout_channel`, `routing_reason`, `delivery_method`, `shipping_fee_aed`, `carrier_cost_aed`, Care+ & assigned kit serials); adds `kits.sold_to_contact_id`, `kits.sold_order_id`, `kits.sold_at`. |
| `5d4c3b2a1908` | `6e5d4c3b2a19` | **M5 (Backend + Portal):** Creates `hardware_coverages` (`SP-COV-*`), `coverage_incidents`, `support_tickets` (`SP-TKT-*`), `support_ticket_messages` (incl. `is_internal_note`), and `support_ticket_attachments` (with both `hardware_coverages.contact_id` and `support_tickets.contact_id` registered in `MERGE_FK_REGISTRY`). |
| `d0a1b2c3d4e5` | `c9f0a1b2c3d4` | **Kit Handover:** Creates `kit_template_photos` (expected-look reference photos per template), `cohort_kit_allocations` (non-unique `kit_id` per cohort so duplicate claims warn and flag conflicts for ops), `kit_handover_logs` (advisory check-ins, mid-program issue updates, ops confirmations), and adds `kit_template_id` + `kit_allow_datasheets` on `lms_program_items`. |

> **Spine invariant:** `contacts` foreign keys added in M3–M5 (`("shop_orders", "contact_id")`, `("commercial_documents", "contact_id")`, `("kits", "sold_to_contact_id")`, `("hardware_coverages", "contact_id")`, and `("support_tickets", "contact_id")`) are registered in `MERGE_FK_REGISTRY` inside [`backend/app/services/spine/identity.py`](../backend/app/services/spine/identity.py), and `"trn"` + `"billing_address"` are in `_MERGEABLE_SCALAR_FIELDS`.

---

## 2. RBAC Matrix & Navigation Parity

Role dependencies live in [`backend/app/core/dependencies.py`](../backend/app/core/dependencies.py). `admin` passes every `RequireRole` check automatically.

| Dependency | Roles Allowed (+ `admin`) | Coverage Across Inventory Sub-Routers |
|---|---|---|
| `require_storekeeper` | `storekeeper`, `operations`, `coo` | All inventory read endpoints (dashboard, locations, cities, warehouses/cabins/boxes, categories, items, templates, kits, checks, cohort kit defaults, stock, movements, overdue, vendors list/detail, vendor categories list, `GET /inventory/logistics/settings`); physical operations (`stock/move`, `stock/adjust`, `stock/adjust-bulk`, `stock/damage`, `movements/{id}/confirm`, `kits/{id}/count`, `fulfilment/*`); vendor create & vendor-item create/update + Excel import; procurement list/detail/create/edit/resubmit/processing/receipt/confirm-receipt-form/receive/cancel/notes & Excel import. |
| `require_inventory_manage` | `operations`, `coo` | Catalogue & structural mutations (cities, warehouses/cabins/boxes/images, categories/subcategories, items, templates, kits create/patch/move, cohort kit defaults); expected par level updates & Excel import (`/inventory/stock/expected*`); vendor delete, vendor-item delete, vendor category update/delete; **all Clients Hub routes (`/inventory/clients/*`)**; **all Commercial Documents routes (`/inventory/commercial-docs/*`)**; **Shop Logistics settings save & rate simulator (`PUT /inventory/logistics/settings`, `POST /inventory/logistics/simulate`)**; Shop CMS & orders (`shop_admin.py`); confirming kit returns. |
| `require_inventory_approval` | `coo` | Procurement executive decisions: `POST /inventory/procurement/{id}/approve`, `/reject`, `/request-clarification`, and `PUT /inventory/procurement/settings`. |
| `require_session_delivery` | `instructor`, `facilitator`, `operations`, `organization` | Session kit check-in/receive/mark-returned (`checks.py`), session equipment search/issue/return (`equipment.py`), personal kit/item holdings (`kits.py::/my-kits`, `holdings.py`). |
| `require_admin` | `admin` | Hard-deleting a catalogue item (`DELETE /inventory/items/{item_id}`). |

### Frontend Navigation Separation (`Sidebar.tsx` & `router.tsx`)

- [`frontend/src/components/layout/Sidebar.tsx`](../frontend/src/components/layout/Sidebar.tsx) defines `INVENTORY_GROUP_STOREKEEPER` (for the `storekeeper` active role) separately from `INVENTORY_GROUP` (`operations`, `coo`, `admin`).
- **Storekeeper sidebar omits** `Clients` (`/operations/inventory/clients`) and `Invoices & Quotes` (`/operations/inventory/commercial-docs`) because those routes require `require_inventory_manage`.
- [`frontend/src/router.tsx`](../frontend/src/router.tsx) mirrors that guard via `beforeLoad` on `/operations/inventory/clients` and `/operations/inventory/commercial-docs`, redirecting `active_role === "storekeeper"` to `/operations/inventory/dashboard`.

---

## 3. Core Inventory & Warehouse Storage Model

- **Locations & Cities** ([`catalog.py`](../backend/app/routers/inventory/catalog.py)): Locations are physical sites/venues anchored to UAE cities (`City`).
- **Warehouses, Cabins & Boxes** ([`Warehouses.tsx`](../frontend/src/pages/operations/inventory/Warehouses.tsx), [`WarehouseCabinsModal.tsx`](../frontend/src/pages/operations/inventory/WarehouseCabinsModal.tsx), [`BoxItemsModal.tsx`](../frontend/src/pages/operations/inventory/BoxItemsModal.tsx)): Stock and kits belong to a `warehouse_id` (`Warehouse`), organized inside into shelf units (`WarehouseCabin`), storage bins/boxes (`WarehouseBox`), and per-warehouse `ItemCabinAssignment` rows. Warehouses also carry M3 public pickup fields (`pickup_enabled`, `pickup_hours`, `pickup_address`).
- **Catalogue** ([`Catalog.tsx`](../frontend/src/pages/operations/inventory/Catalog.tsx)): `Item` belongs to `ItemCategory` + `ItemSubcategory`, supports T-shirt-style size grouping (`variant_group`, `variant_label`), cover images (`put/delete /items/{id}/image`), and technical datasheets (`put/post/delete /items/{id}/datasheet`).
- **Stock Levels & Single Movement Ledger** ([`stock.py`](../backend/app/routers/inventory/stock.py), [`Stock.tsx`](../frontend/src/pages/operations/inventory/Stock.tsx)): Every physical state transition writes to `movements`. `StockLevel` tracks `(warehouse_id, item_id)` usable `qty`, par threshold `expected_amount`, and quarantined `damaged_qty`.
- **Kits, Fulfilment & Public QR** ([`kits.py`](../backend/app/routers/inventory/kits.py), [`fulfilment.py`](../backend/app/routers/inventory/fulfilment.py), [`public.py`](../backend/app/routers/inventory/public.py)): `KitTemplate` defines required components; `Kit` instances track readiness against template requirements (`shortages_for_kits`), session assignment (`SessionKit` + `KitCheck`), storekeeper packing queue (`/inventory/fulfilment`), and public read-only kit status + QR PNG (`/public/kit/{token}`, `/public/kit/{token}/qr.png`).

---

## 4. Milestone 1 — 8-Question Analytics Dashboard, Par Levels, Damage Quarantine & Vendors

### 4.1 8-Question Inventory Analytics Dashboard
- **Backend:** `GET /inventory/dashboard?location_id=&warehouse_id=` -> [`services/inventory/dashboard.py::build_inventory_dashboard`](../backend/app/services/inventory/dashboard.py) (uses bulk queries with zero N+1 loops).
- **Frontend:** [`frontend/src/pages/operations/inventory/Dashboard.tsx`](../frontend/src/pages/operations/inventory/Dashboard.tsx).
- **Response Sections Returned:**
  1. `summary` & `warehouses`: total catalogue items, usable/damaged units, kits ready/incomplete/out/damaged, estimated inventory value & shortfall cost (AED) using preferred or latest `VendorItem` pricing.
  2. `missing`: items below warehouse `expected_amount` (`below_expected`) and unreturned staff loans (`overdue_loans`).
  3. `damaged`: damaged kits (`damaged_kits`), quarantined loose stock (`damaged_stock`), and `recent_writeoffs`.
  4. `kits_missing_items`: incomplete kits actionable now (`fixable_now`) vs `awaiting_parts_since`.
  5. `item_locations`: flat warehouse/cabin/box placement index.
  6. `kit_locations`: kits grouped `by_warehouse` vs `held_by_people`.
  7. `kits_availability`: readiness counts grouped by `KitTemplate`.
  8. `spend_analytics`: valued vs unpriced items count, `top_valued_items`, `recent_price_changes` (`VendorItemPriceLog`), `procurement_total_spend_aed`, pending/in-progress counts, `procurement_spend_monthly`, and `procurement_spend_by_vendor`.

### 4.2 Warehouse Par Levels & Damaged Quarantine
- **Expected Par Levels:** `PUT /inventory/stock/expected`, `PUT /inventory/stock/expected/bulk`, plus Excel template & dry-run/commit import (`GET /inventory/stock/expected/template`, `POST /inventory/stock/expected/import` -> [`ExpectedLevelsImportModal.tsx`](../frontend/src/pages/operations/inventory/ExpectedLevelsImportModal.tsx)).
- **Damaged Stock Quarantine:** `POST /inventory/stock/damage` (`StockDamageModal.tsx`) moves usable units into `stock_levels.damaged_qty`, repairs quarantined units back into usable `qty`, or writes off damaged stock cleanly with ledger audit rows.

### 4.3 Vendors, Categories, Price Logs & Excel Import
- **Models** ([`vendor.py`](../backend/app/models/inventory/vendor.py)): `VendorCategory`, `Vendor`, `VendorItem` (`unique(vendor_id, item_id)`), and `VendorItemPriceLog` (tracks `old_price_aed`, `new_price_aed`, `source` manual vs procurement, `procurement_request_id`).
- **Routes** ([`vendors.py`](../backend/app/routers/inventory/vendors.py)): Full vendor CRUD (`/inventory/vendors*`), vendor-item price linking (`/inventory/vendor-items*`, `/inventory/items/{id}/vendors`), vendor categories CRUD (`/inventory/vendor-categories*`), and dry-run/commit vendor Excel import (`GET /inventory/vendors/import/template`, `POST /inventory/vendors/import`).
- **UI:** [`frontend/src/pages/operations/inventory/Vendors.tsx`](../frontend/src/pages/operations/inventory/Vendors.tsx).

---

## 5. Milestone 2 — Procurement, Auto-Approval, Clarification Loop & Warehouse Receiving

- **Models** ([`procurement.py`](../backend/app/models/inventory/procurement.py)): `ProcurementRequest`, `ProcurementRequestItem`, `ProcurementRequestNote`.
- **Sequential IDs:** `PR-0001`, `PR-0002`, … generated in `_next_request_number` ([`services/inventory/procurement.py`](../backend/app/services/inventory/procurement.py)).
- **Status Flow:** `pending_approval` -> (`needs_clarification` <-> `resubmit`) -> `under_processing` -> `partially_received` -> `received` (or terminal `rejected` / `cancelled`).
- **Auto-Approval Eligibility Engine (`POST /inventory/procurement/check-eligibility`):**
  - Only `request_type == "inventory"` requests with a valid `target_warehouse_id` qualify.
  - Every line must reference an existing catalogue item (no `is_new_item`) whose warehouse `expected_amount` is configured, and `current_qty + in_flight_qty + requested_qty <= expected_amount` (where in-flight counts `under_processing` and `partially_received` orders at that warehouse).
  - If `procurement_auto_approve_cap_aed` is set in `portal_settings` (configurable by COO/Admin via `PUT /inventory/procurement/settings`), `estimated_total_aed` must also not exceed that cap.
  - Eligible requests skip approval and enter `status = "under_processing"` immediately (`auto_approved = True`); otherwise `status = "pending_approval"` and active COO/Admin accounts receive notifications linking to `/operations/inventory/procurement?id={req_id}`.
- **Executive Review & New-Item Materialization (`require_inventory_approval`):**
  - `POST /inventory/procurement/{id}/approve`: moves request to `under_processing` and automatically creates catalogue `Item` records for any `is_new_item` lines (`proposed_category`, `proposed_subcategory`).
  - `POST /inventory/procurement/{id}/reject`: sets `rejected` with reviewer note.
  - `POST /inventory/procurement/{id}/request-clarification`: sets `needs_clarification`; requester can `PATCH /{id}` + `POST /{id}/resubmit` (re-evaluates par eligibility cleanly).
- **Fulfillment Modes, Receipt Form & File Upload:**
  - Supports `fulfillment_mode` `"team"` (company purchasing team) or `"self"` (requester purchases directly).
  - Configurable external receipt Google Form URL (`procurement_receipt_form_url` in `portal_settings`), opened safely via [`ensureAbsoluteUrl`](../frontend/src/lib/utils.ts) so bare domains like `forms.gle/...` never resolve relative to `/operations/inventory/...`. Staff confirm form completion (`POST /{id}/confirm-receipt-form`) or upload a receipt PDF/image directly to the `procurement-receipts` storage bucket (`POST /{id}/receipt`, max 15 MB).
- **Partial & Full Warehouse Receiving (`POST /inventory/procurement/{id}/receive`):**
  - Increments `received_qty` per line, records confirmed `receive` `Movement` rows into the target warehouse `StockLevel`, updates `VendorItem` prices + appends `VendorItemPriceLog` rows (`source="procurement"`, linked via `procurement_request_id`), and transitions request to `partially_received` or `received`.
- **Excel Shopping-List Import:** `GET /inventory/procurement/import/template`, `POST /inventory/procurement/parse-xlsx`, `POST /inventory/procurement/import` (dry-run preview & commit).
- **UI:** [`Procurement.tsx`](../frontend/src/pages/operations/inventory/Procurement.tsx), [`ProcurementCreateModal.tsx`](../frontend/src/pages/operations/inventory/ProcurementCreateModal.tsx), [`ProcurementImportModal.tsx`](../frontend/src/pages/operations/inventory/ProcurementImportModal.tsx), [`ProcurementReceiveModal.tsx`](../frontend/src/pages/operations/inventory/ProcurementReceiveModal.tsx).

---

## 6. Milestone 3 — Clients Hub, Branded Commercial PDFs & Shop Logistics

### 6.1 Clients Hub (Built on Spine Identities)
- **Architecture:** No separate client identity tables exist. Individual buyers extend Spine `contacts` (added `trn`, `billing_address`) and institutional buyers extend Spine `organizations` (added `trn`, `billing_address`, `billing_email`, `billing_phone`, `commercial_notes`). See [`HANDOFF_SPINE.md`](./HANDOFF_SPINE.md).
- **Identity & Dedup:** Creating an individual client calls `resolve_or_create_contact(..., contact_roles=["client"], role_event_source="client_hub")`, preserving Spine's exact-email deduplication, alias hashing, role-history event logging, and safe `replace_user_email` when updating a linked user's email.
- **Financial & Order Rollups:** `GET /inventory/clients/individuals/{id}` and `/organizations/{id}` aggregate `ShopOrder` rows (`shop_orders.contact_id`, `shop_orders.organization_id`) and `CommercialDocument` rows into `orders`, `documents`, `total_orders`, `total_invoiced_aed`, and `total_paid_aed`.
- **Backend:** [`schemas/inventory/clients.py`](../backend/app/schemas/inventory/clients.py), [`services/inventory/clients.py`](../backend/app/services/inventory/clients.py), [`routers/inventory/clients.py`](../backend/app/routers/inventory/clients.py).
- **UI:** [`frontend/src/pages/operations/inventory/Clients.tsx`](../frontend/src/pages/operations/inventory/Clients.tsx) (`/operations/inventory/clients`, `require_inventory_manage`).

### 6.2 Branded Commercial Documents (Quotations, Tax Invoices & Payment Receipts)
- **Models** ([`commercial_document.py`](../backend/app/models/inventory/commercial_document.py)): `CommercialDocument` and `CommercialDocumentLine`.
- **Numbering:** Auto-assigned sequential IDs unless overridden cleanly (`SP-QTN-0001`, `SP-INV-0001`, `SP-RCP-0001`).
- **Calculations & UAE VAT:** Per-line `line_subtotal_aed = max(0, qty * unit_price_aed - discount_aed)`, `line_vat_aed = line_subtotal_aed * vat_rate_pct / 100` (default 5%), plus UAE Dirhams/Fils English words helper `aed_to_words()` in [`services/documents/commercial_pdf.py`](../backend/app/services/documents/commercial_pdf.py).
- **Branded PDF Renderer:** Uses ReportLab `LetterheadCanvas` (`#231134` top banner + SPACE. logo + `https://www.spacepoint.ae` page footer). Pulls issuer settings from `portal_settings` (defaults: **SpacePoint FZC**, TRN `105112662900003`, Block B - B45-111 SRTIP Sharjah, **WIO Bank** IBAN `AE080860000009500271494`, SWIFT `WIOBAEADXXX`, Signatory `Abdullah Alsalmani`). Stamp & commercial signature PNG/JPG/WebP assets live in bucket `instructor-documents` (`settings/company_stamp.png`, `settings/commercial_signature.png`, with fallback to `settings/admin_signature.png`).
- **1-Click Document Conversion (`POST /inventory/commercial-docs/{doc_id}/convert`):**
  - `quotation` -> `invoice` (marks source quotation `accepted`, creates `issued` tax invoice linked via `parent_document_id`).
  - `invoice` or `quotation` -> `receipt` (marks source invoice `paid`, creates `paid` payment receipt with bank details hidden automatically).
- **UI:** [`CommercialDocs.tsx`](../frontend/src/pages/operations/inventory/CommercialDocs.tsx) & [`CommercialDocModal.tsx`](../frontend/src/pages/operations/inventory/CommercialDocModal.tsx) (`/operations/inventory/commercial-docs`). PDF download uses authenticated Blob fetch (`openCommercialDocPdfApi`).

### 6.3 Shop Logistics, Jeebly Rate Card, Warehouse Pickup & Store Visibility
- **Customer Rules & Jeebly Carrier Matrix:** Stored in `portal_settings` under key `shop_logistics_config` ([`schemas/inventory/logistics.py`](../backend/app/schemas/inventory/logistics.py), [`services/inventory/logistics.py`](../backend/app/services/inventory/logistics.py)).
  - **Customer Checkout Defaults:** Pickup free (if enabled globally + warehouse has `pickup_enabled=True`); UAE Standard `20.00 AED` (free at `>= 500.00 AED` subtotal); UAE Same-Day `35.00 AED` (`11:00 GST` cutoff); UAE Remote Area surcharge `+40.00 AED`; International `team_quote` (or `disabled`).
  - **Jeebly Rate Card Tiers:** Monthly shipment brackets `1_250` (NDD `15 AED` / SDD `25 AED`), `251_500` (`13` / `23`), `501_750` (`12` / `22`), `above_750` (`11` / `21`), plus `2%` fuel surcharge, `0.25 AED` packaging, Empost levy `max(2.00, 10%)`, `5%` VAT, `+2.00 AED/kg` above `5.0 kg`, and `20.0 kg` max carrier weight (items `> 20 kg` flag `oversize=True` and `routes_to_team=True`). Default Tier `1_250` totals incl. VAT (<= 5 kg): **NDD `18.43 AED`**, **SDD `29.74 AED`**, **Remote NDD `59.19 AED`**, **Remote SDD `70.97 AED`**, **RTO `14.14 AED`**.
  - **Admin Rate Simulator:** `POST /inventory/logistics/simulate` returns `{ customer_fee_aed, carrier_cost_aed, margin_aed, routes_to_team, oversize, breakdown }` for instant margin checks in [`ShopLogisticsPanel.tsx`](../frontend/src/pages/operations/inventory/ShopLogisticsPanel.tsx).
- **Warehouse Pickup Config:** Editable per warehouse inside [`Catalog.tsx`](../frontend/src/pages/operations/inventory/Catalog.tsx) (`WarehouseEditModal`) via `PATCH /inventory/warehouses/{id}` and summarized in `GET /inventory/logistics/settings`.
- **Store Visibility (`website_settings.store_visible`):** Global emergency freeze toggle accessible from both [`Shop.tsx`](../frontend/src/pages/operations/inventory/Shop.tsx) (`Store Live` / `Store Frozen` button calling `PUT /inventory/logistics/settings`) and Website CMS General Settings ([`WebsiteManagement.tsx`](../frontend/src/pages/operations/website/WebsiteManagement.tsx)). In [`backend/app/routers/public_shop.py`](../backend/app/routers/public_shop.py), `_is_store_frozen(db)` causes `/public/shop/products` to return `[]` and `/public/shop/products/{slug}` + `/public/shop/checkout` to return `403` (`"Store is currently offline"`).

---

## 6B. Milestone 4 — Shop 2.0 (Backend + Portal)

- **Models** ([`shop_item.py`](../backend/app/models/inventory/shop_item.py), [`shop_order.py`](../backend/app/models/inventory/shop_order.py), [`kit.py`](../backend/app/models/inventory/kit.py)):
  - `ShopItem` supports `product_type` (`item | kit | training`), `category`, `kit_template_id`, `checkout_mode` (`stripe_eligible | team_only`), `weight_kg`, `specs`, `customization_options`, and Care+ pricing (`care_plus_price_aed`, `care_plus_institutional_price_aed`).
  - `ShopItemWarehouse` stores soft per-warehouse allocations (`all_available | capped | disabled` + `sellable_cap`).
  - `ShopOrder` & `ShopOrderItem` track `checkout_channel` (`stripe | team_request | manual`), `routing_reason`, `delivery_method` (`pickup | ndd | sdd | international`), `is_remote_area`, `pickup_warehouse_id`, `subtotal_aed`, `shipping_fee_aed`, `carrier_cost_aed`, `total_weight_kg`, `organization_name`, `client_trn`, Care+ selections, and `assigned_kit_ids`.
  - `Kit` supports `status = "sold"` alongside `sold_to_contact_id`, `sold_order_id`, and `sold_at` (excluded from `/inventory/fulfilment`).
- **Complete Unbooked Kit Counting** ([`services/shop_service.py`](../backend/app/services/shop_service.py)): Kit products count only active-warehouse kits that are `status == "working"`, `current_holder_user_id IS NULL`, zero BOM shortages (`shortages_for_kits`), and not earmarked to any active or upcoming `SessionKit` (`ops_confirmed_at IS NULL` with `received_at IS NOT NULL` or `Session.meeting_date >= today`).
- **Smart Cart Routing (`POST /public/shop/quote-cart` & `/public/shop/checkout`):** Routes automatically to `checkout_channel = "team_request"` (`status = "submitted"`, notifying `operations` & `coo`) whenever any line is `team_only`, `care_plus_tier == "institutional"`, `delivery_method == "international"`, parcel weight exceeds `20 kg`, or no single warehouse holds sufficient effective sellable stock for all physical linked items; otherwise creates a Stripe AED checkout session (`checkout_channel = "stripe"`). All checkouts link onto Spine `contacts` (`role_event_source = "shop_checkout"`).
- **Portal Orders Board & Movement Logs:** [`shop_admin.py`](../backend/app/routers/shop_admin.py) adds `PUT /admin/shop/items/{id}/allocations`, `POST /admin/shop/orders/manual`, `PATCH /admin/shop/orders/{id}/status` (managers approve/process/cancel; storekeepers can mark fulfilled orders `delivered`), `POST /admin/shop/orders/{id}/commercial-doc` (1-click Quotation/Invoice/Receipt PDF), and `GET /admin/shop/movements` (`reason="sold"`). Fulfilling kit orders stamps `Kit.status = "sold"`, sets `sold_to_contact_id`/`sold_order_id`, writes `Movement(kit_id=..., reason="sold")`, and calls `ensure_coverage_for_sold_kit`.
- **UI** ([`Shop.tsx`](../frontend/src/pages/operations/inventory/Shop.tsx), [`ShopProductModal.tsx`](../frontend/src/pages/operations/inventory/ShopProductModal.tsx), [`ShopOrderModals.tsx`](../frontend/src/pages/operations/inventory/ShopOrderModals.tsx), [`ShopMovementsPanel.tsx`](../frontend/src/pages/operations/inventory/ShopMovementsPanel.tsx), [`Kits.tsx`](../frontend/src/pages/operations/inventory/Kits.tsx), [`KitDetail.tsx`](../frontend/src/pages/operations/inventory/KitDetail.tsx)): 4 tabs (`Catalog`, `Orders`, `Movement Logs`, `Shipping & Pickup`), item/kit-template pickers, soft allocation matrix, manual order logging, kit-serial fulfillment picker, and 1-click commercial PDF actions.

---

## 6C. Milestone 5 — Hardware Coverage (Warranty & Care+), Public Lookup & Support RMA

- **Models & Spine** ([`coverage.py`](../backend/app/models/inventory/coverage.py), [`support_ticket.py`](../backend/app/models/inventory/support_ticket.py)):
  - `HardwareCoverage` (`SP-COV-0001+`): tracks `plan_tier` (`warranty_only | care_plus | institutional_care_plus`), `status` (`active | expired | void`), `purchase_date`, `warranty_expires_at` (`+365d`), `verification_deadline` (`+30d`), `care_plus_expires_at`, accidental damage allowance (`max_incidents = 2` for Care+ tiers, `service_fee_aed` `149.00 AED` standard / `99.00 AED` institutional, `annual_inspection_included`), `renewed_count`, and linked `kit_id`, `shop_order_id`, `contact_id`, `organization_id`.
  - `CoverageIncident`: logs `warranty_defect | accidental_damage | verification_30d | annual_inspection`. `warranty_defect` never consumes Care+ allowance; `accidental_damage` checks `incidents_used < max_incidents` (409 when exhausted).
  - `SupportTicket` (`SP-TKT-0001+`), `SupportTicketMessage` (supports internal staff notes via `is_internal_note=True` stripped from public responses), and `SupportTicketAttachment` (stored in signed `documents` bucket).
- **Automatic Coverage, Renewals & ARQ Reminders** ([`services/inventory/coverage.py`](../backend/app/services/inventory/coverage.py), [`workers/tasks/inventory.py`](../backend/app/workers/tasks/inventory.py)):
  - `fulfill_order` calls `ensure_coverage_for_sold_kit` automatically for every serialized kit sold through Shop 2.0 or manual off-platform orders.
  - `POST /inventory/coverages/{id}/renewal-quote` generates a branded Commercial Quotation (`SP-QTN-*`) via `create_commercial_document`; `POST /inventory/coverages/{id}/renew` extends `care_plus_expires_at`, resets `incidents_used = 0`, and increments `renewed_count`.
  - Daily ARQ cron `send_inventory_reminders` executes `_remind_expiring_coverages`, deduplicating `Notification(type="inventory_coverage_expiring")` alerts to active operations & COO accounts within 30 days of expiry.
- **Public No-Login Lookup & Support (`/public/support/*`)** ([`routers/public_support.py`](../backend/app/routers/public_support.py)):
  - `POST /public/support/lookup` requires `{ email, reference }` and isolates coverages, order summaries (`orders`), and tickets strictly to records owned by that normalized email (`404` otherwise).
  - `POST /public/support/tickets`, `GET /public/support/tickets/{ticket_number}?email=...`, `POST .../messages` (reopens `waiting_on_client -> triaged`), and `POST .../attachments` auto-link matching `ShopOrder`, `Kit`, `HardwareCoverage`, and Spine `Contact` by reference.
- **RMA Warehouse Returns & Kit Swaps** ([`services/inventory/support_tickets.py`](../backend/app/services/inventory/support_tickets.py)):
  - `POST /inventory/tickets/{id}/rma` supports `return_to_stock`, `return_damaged` (increments `StockLevel.damaged_qty`), `part_replacement`, and `kit_swap` (marks defective kit `status="damaged"` with `Movement(reason="return")`, marks replacement kit `status="sold"` with `Movement(reason="sold")`, transfers the active `HardwareCoverage` serial to the replacement kit, optionally consumes 1 Care+ incident, and resolves the ticket).
- **UI** ([`Coverage.tsx`](../frontend/src/pages/operations/inventory/Coverage.tsx), [`SupportTickets.tsx`](../frontend/src/pages/operations/inventory/SupportTickets.tsx)): accessible under `/operations/inventory/coverage` and `/operations/inventory/tickets` (visible to `storekeeper`+ in `Sidebar.tsx`).

---

## 7. Route Map Summary

### Backend Routes (`backend/app/routers/inventory/` + `shop_admin.py` + `public_shop.py` + `public_support.py`)

| Prefix / File | Endpoints | Auth |
|---|---|---|
| `dashboard.py` (`/inventory`) | `GET /dashboard` | `require_storekeeper` |
| `catalog.py` (`/inventory`) | `/locations*`, `/cities*`, `/warehouses*`, `/warehouses/{id}/cabins*`, `/warehouses/{id}/boxes*`, `/warehouses/{id}/items/{id}/cabins`, `/categories*`, `/subcategories*`, `/items*`, `/templates*`, `/templates/{id}/photos*` | Reads: `require_storekeeper`; Writes: `require_inventory_manage`; Item delete: `require_admin` |
| `stock.py` (`/inventory`) | `GET /stock`, `POST /stock/move`, `POST /stock/adjust`, `POST /stock/adjust-bulk`, `PUT /stock/expected`, `PUT /stock/expected/bulk`, `GET /stock/expected/template`, `POST /stock/expected/import`, `POST /stock/damage`, `GET /movements`, `POST /movements/{id}/confirm`, `GET /overdue` | Par writes/import: `require_inventory_manage`; Stock & damage ops/reads: `require_storekeeper` |
| `kits.py` (`/inventory`) | `/kits*`, `/kits/{id}/move`, `/kits/{id}/count`, `/kits/{id}/movements`, `/kits/{id}/sessions`, `/holders`, `/my-kits` | Reads & `count`: `require_storekeeper`; Writes: `require_inventory_manage`; `my-kits`: `require_session_delivery` |
| `checks.py`, `equipment.py`, `holdings.py`, `custody.py` | Session kit check loop (`/sessions/{id}/kits*`, `/cohorts/{id}/kits-defaults*`), equipment pickup, personal holdings, merch issue/return | `require_session_delivery`, `require_inventory_manage`, `require_storekeeper` per action |
| `fulfilment.py` (`/inventory`) | `GET /fulfilment`, `POST /fulfilment/{id}/pack`, `PUT /fulfilment/{id}/awaiting` | `require_storekeeper` |
| `vendors.py` (`/inventory`) | `/vendors*`, `/vendors/import*`, `/vendor-items*`, `/items/{id}/vendors`, `/vendor-categories*` | Browse/create/link: `require_storekeeper`; Delete vendor/item & edit/delete categories: `require_inventory_manage` |
| `procurement.py` (`/inventory/procurement`) | `GET/PUT /settings`, `GET /summary`, `POST /check-eligibility`, `GET /import/template`, `POST /parse-xlsx`, `POST /import`, `GET/POST ""`, `GET/PATCH /{id}`, `POST /{id}/approve|reject|request-clarification|resubmit|receipt|confirm-receipt-form|receive|cancel|notes`, `PATCH /{id}/processing` | Create/receive/receipts/reads: `require_storekeeper`; `PUT /settings`, `approve`, `reject`, `request-clarification`: `require_inventory_approval` |
| `clients.py` (`/inventory/clients`) | `GET/POST /individuals`, `GET/PATCH /individuals/{contact_id}`, `GET/POST /organizations`, `GET/PATCH /organizations/{org_id}` | `require_inventory_manage` |
| `commercial_docs.py` (`/inventory/commercial-docs`) | `GET/PUT /settings`, `PUT/DELETE /settings/stamp`, `PUT/DELETE /settings/signature`, `GET/POST ""`, `GET/PATCH/DELETE /{doc_id}`, `POST /{doc_id}/convert`, `GET /{doc_id}/pdf` | `require_inventory_manage` |
| `logistics.py` (`/inventory/logistics`) | `GET /settings`, `PUT /settings`, `POST /simulate` | `GET`: `require_storekeeper`; `PUT` & `simulate`: `require_inventory_manage` |
| `coverage.py` (`/inventory/coverages`) | `GET ""`, `POST ""`, `GET /{id}`, `PATCH /{id}`, `POST /{id}/incidents`, `POST /{id}/renewal-quote`, `POST /{id}/renew` | Reads: `require_storekeeper`; Mutations/Incidents/Quotes/Renewals: `require_inventory_manage` |
| `support_tickets.py` (`/inventory/tickets`) | `GET ""`, `POST ""`, `GET /{id}`, `PATCH /{id}`, `POST /{id}/messages`, `POST /{id}/attachments`, `POST /{id}/rma` | Reads/Status/Replies/Attachments/RMA: `require_storekeeper`; Staff manual create: `require_inventory_manage` |
| `shop_admin.py` (`/admin/shop`) | `GET /items`, `POST /items`, `PUT /items/{id}`, `PUT /items/{id}/allocations`, `DELETE /items/{id}`, `GET /orders`, `POST /orders/manual`, `GET /orders/{id}`, `PATCH /orders/{id}/status`, `POST /orders/{id}/fulfill`, `POST /orders/{id}/commercial-doc`, `GET /movements` | Reads, `fulfill`, `delivered`, `movements`: `require_storekeeper`; Other writes/commercial docs: `require_inventory_manage` |
| `public.py` (`/public`), `public_shop.py` (`/public/shop`), `public_support.py` (`/public/support`) | `GET /public/kit/{token}`, `GET /public/kit/{token}/qr.png`, `GET/POST /public/shop/*`, `POST /public/support/lookup`, `POST /public/support/tickets`, `GET /public/support/tickets/{ticket_number}`, `POST .../messages`, `POST .../attachments` | Public (Stripe webhook signature verified; support lookup & ticket endpoints email-isolated) |

### Frontend Pages (`frontend/src/pages/operations/inventory/`)

| Portal Route | Component | Access Note |
|---|---|---|
| `/operations/inventory/dashboard` | `Dashboard.tsx` | Storekeeper+ (8-question inventory & spend view) |
| `/operations/inventory` | `Kits.tsx` -> `KitDetail.tsx` (`/kits/$kitId`) | Storekeeper+ (writes hidden for storekeeper where backend requires manage) |
| `/operations/inventory/stock` | `Stock.tsx` (+ `StockCountModal`, `StockDamageModal`, `MoveStockModal`, `ExpectedLevelsImportModal`) | Storekeeper+ |
| `/operations/inventory/warehouses` | `Warehouses.tsx` (+ `WarehouseCabinsModal`, `BoxItemsModal`, `ItemCabinsModal`, `WarehouseStockTakeModal`) | Storekeeper+ |
| `/operations/inventory/locations/$locationId` | `LocationDetail.tsx` | Storekeeper+ |
| `/operations/inventory/fulfilment` | `Fulfilment.tsx` | Storekeeper+ |
| `/operations/inventory/procurement` | `Procurement.tsx` (+ `ProcurementCreateModal`, `ProcurementImportModal`, `ProcurementReceiveModal`) | Storekeeper+ (Approve/Reject/Clarify controls shown only for COO/Admin) |
| `/operations/inventory/vendors` | `Vendors.tsx` | Storekeeper+ |
| `/operations/inventory/catalog` | `Catalog.tsx` (+ `VariantsModal`) | Storekeeper+ (includes warehouse pickup editor) |
| `/operations/inventory/clients` | `Clients.tsx` | `operations` / `coo` / `admin` (`storekeeper` redirected) |
| `/operations/inventory/commercial-docs` | `CommercialDocs.tsx` (+ `CommercialDocModal`) | `operations` / `coo` / `admin` (`storekeeper` redirected) |
| `/operations/inventory/shop` | `Shop.tsx` (+ `ShopProductModal`, `ShopOrderModals`, `ShopMovementsPanel`, `ShopLogisticsPanel`) | 4 tabs: Catalogue (item/kit/training + warehouse allocations), Orders (Stripe/Team/Manual + 1-click PDFs), Movement Logs (`reason='sold'`), Shipping & Pickup + `Store Live/Frozen` toggle |
| `/operations/inventory/coverage` | `Coverage.tsx` | Storekeeper+ (reads) / Ops+ (register coverage, log warranty/Care+ incidents, renewal quote PDF, +12m renewal) |
| `/operations/inventory/tickets` | `SupportTickets.tsx` | Storekeeper+ (public/staff threads, internal notes, attachments, RMA warehouse returns & kit swaps) |

---

## 8. Critical Conventions & Invariants

1. **Follow [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) on every Inventory screen:** Never use gradients (`bg-gradient-*`), `Sparkles`, UI emojis, `truncate` / `line-clamp-*` / `text-ellipsis`, `(optional)` hints (use `*` on required fields only), `·` dot-separated metadata, or off-palette colors (`amber`, `emerald`, `sky`, `blue`, `indigo`, `orange`, `yellow`, `cyan`). All secondary chips/buttons use transparent fill + crisp border (`border-[3px]` where active/status outlined), corner radius `rounded-[10px]`, and forms sit directly on page background without nested boxes.
2. **External URLs always go through [`ensureAbsoluteUrl`](../frontend/src/lib/utils.ts):** Vendor product/website links and the self-purchase Google Receipt Form URL (`receipt_form_url`) are stored free-text and can omit `https://`; rendering raw `href={url}` turns them into `/operations/inventory/...` broken internal paths.
3. **Every new FK to `contacts.id` must be added to `MERGE_FK_REGISTRY`** in `backend/app/services/spine/identity.py` in the same migration (`7f6e5d4c3b2a` did this for `shop_orders.contact_id` and `commercial_documents.contact_id`).
4. **Never mutate `website_settings.store_visible = False` in shared DB tests without restoring it:** Isolate store-freeze tests inside `try/finally` (or rolled-back test transactions) so `/public/shop/*` stays online for parallel store tests.
