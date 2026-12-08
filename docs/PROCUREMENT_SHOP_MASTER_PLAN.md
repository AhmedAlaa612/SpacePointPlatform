# SpacePoint Procurement, Inventory, Shop 2.0 & Care+ — Master Architecture & Milestone Roadmap

> **Status:** M1–M5 Complete across Backend + Portal (`5d4c3b2a1908`) and `spacepoint-website` Astro Public Storefront (`/shop`) & Support Portal (`/support`).
> **Repos:** `AhmedAlaa612/spacepoint-stripe-test` (FastAPI Backend + Portal SPA) · `AhmedAlaa612/spacepoint-website` (Astro 5 public storefront & support portal `spacepoint.ae`)
> **Design System:** Strictly adheres to [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) (no gradients, no UI emojis, Purple/Black/White + Rose/Green only, `10px` radius, direct-on-background un-nested forms, no ellipsis truncation, no dot-separated metadata).
> **Live Reference:** Full implementation details for M1–M5 live in [`HANDOFF_INVENTORY.md`](./HANDOFF_INVENTORY.md) & [`HANDOFF_WEBSITE.md`](./HANDOFF_WEBSITE.md).

### Implementation Status

| Milestone | Scope | Status | Migration |
|---|---|---|---|
| **M1** | 8-Question Inventory Analytics Dashboard, Warehouse Par Levels + Excel Import, Damaged Quarantine, Vendors + Vendor Categories + Price Logs | **Completed** | `e9f0a1b2c3d4`, `8d7e6f5a4b3c` |
| **M2** | Procurement Requests (`PR-XXXX`), Par Auto-Approval + AED Cap, COO/Admin Clarification Loop, Receipt Form/File, Partial/Full Warehouse Receive, Excel Import | **Completed** | `9c8d7e6f5a4b` |
| **M3** | Spine-Backed Clients Hub, Branded Commercial PDFs (`SP-QTN-` / `SP-INV-` / `SP-RCP-`), Jeebly Rate Card + Simulator, Warehouse Pickup, `store_visible` Toggle | **Completed** | `7f6e5d4c3b2a` |
| **M4 (Backend + Portal)** | Shop 2.0 Schema (`shop_item_warehouses`, `kits.status='sold'`, Care+ pricing, specs), Smart Cart Routing (Stripe vs Team Request), Manual Orders, Orders Board, 1-Click PDF Docs & Movement Logs | **Completed** | `6e5d4c3b2a19` |
| **M4 (Astro Storefront)** | Public Storefront 2.0 UI (`spacepoint.ae/shop`, `ShopStorefront.tsx`, `ShopProductModal.tsx`, `ShopCartCheckoutDrawer.tsx`) consuming `/public/shop/*` | **Completed** (`spacepoint-website`) | `6e5d4c3b2a19` |
| **M5 (Backend + Portal)** | Hardware Coverage (`hardware_coverages`, `coverage_incidents`), Care+ 2-Incident Tracker & Renewals, ARQ Expiry Reminders, Support Tickets & RMA Ledger Swaps (`/operations/inventory/coverage`, `/operations/inventory/tickets`) | **Completed** | `5d4c3b2a1908` |
| **M5 (Astro Support Portal)** | Public No-Login Coverage Lookup, Support Ticket Creation & Reply/Attachment Thread (`spacepoint.ae/support`, `SupportPortal.tsx`) consuming `/public/support/*` | **Completed** (`spacepoint-website`) | `5d4c3b2a1908` |

---

## 1. Codebase Reality Check (Existing Anchors & Traps to Fix)

Before adding new tables or UI, we audited the existing codebase and confirmed the live anchors and traps:

| Area | What Already Exists | Key Gap / Gotcha to Address |
|---|---|---|
| **Inventory & Ledger** | [`items`](../backend/app/models/inventory/item.py), [`warehouses`](../backend/app/models/inventory/warehouse.py) (+ cabins/boxes), [`kits`](../backend/app/models/inventory/kit.py) (`awaiting_parts_since` reserved for procurement), [`stock_levels`](../backend/app/models/inventory/stock.py), [`movements`](../backend/app/models/inventory/movement.py) (already includes `reason="sold"`, `receive`, `writeoff`). | No `expected_amount` (par level), no loose-item `damaged_qty` quarantine, no UI trigger for `writeoff`, no `sold` status on `kits.status`, overdue banner in `Stock.tsx` has no drill-down list. |
| **RBAC & COO Approvals** | [`dependencies.py`](../backend/app/core/dependencies.py) defines `storekeeper`, `operations`, `coo`, `admin`, and reserves `require_inventory_approval = RequireRole(["coo"])` (0 routes yet). | 3 live RBAC bugs: `storekeeper` gets `403` on `/operations/inventory/shop` (`shop_admin.py`); `LocationDetail.tsx` omits `coo` from `canManage`; `KitDetail.tsx` doesn't hide write actions for `storekeeper`. |
| **Shop & Stripe** | [`shop_item.py`](../backend/app/models/inventory/shop_item.py), [`shop_order.py`](../backend/app/models/inventory/shop_order.py), [`shop_service.py`](../backend/app/services/shop_service.py), [`public_shop.py`](../backend/app/routers/public_shop.py), [`Shop.tsx`](../frontend/src/pages/operations/inventory/Shop.tsx). | Public `/shop` lives in the separate `spacepoint-website` Astro repo; `store_visible` freeze toggle is missing from code despite docs; `item_id` is a raw UUID text box; no per-warehouse sellable caps, no Kit/Training/Care+ linking, no delivery calculation, no Team-routing channel. |
| **Client Identity (Spine)** | [`HANDOFF_SPINE.md`](./HANDOFF_SPINE.md) — `contacts`, `organizations`, `identity_aliases`, `resolve_or_create_contact()`, `MERGE_FK_REGISTRY`. | Every new `contact_id` FK **must** be added to `MERGE_FK_REGISTRY` in the same migration that creates it. `organizations` & `contacts` need TRN + billing fields. |
| **Branded PDFs** | [`letterhead.py`](../backend/app/services/documents/letterhead.py) (`LetterheadCanvas` with `#231134` header, logo, footer) + stored `admin_signature.png`. | No Quotation / Tax Invoice / Payment Receipt generator yet; no circular blue SpacePoint FZC stamp asset in settings/storage yet. |
| **Shipping Policy** | Seeded in [`website_policies.py`](../backend/app/services/website_policies.py): UAE flat AED 20 (Free > AED 500), International quoted separately, carrier Jeebly. | None of these rules or Jeebly's rate card are modeled in the backend or configurable in Portal yet. |

---

## 2. End-to-End System Architecture

```mermaid
flowchart LR
    subgraph Supply["M1-M2: Inventory, Vendors and Procurement"]
        SK["Storekeeper / Ops"] --> PR["Procurement Request"]
        PR -- "Below expected_amount and within AED cap" --> PROC["Under Processing"]
        PR -- "New item / Excess / Non-inventory" --> COO["COO / Admin Review"]
        COO -- "Clarification loop" --> PR
        COO -- "Approved" --> PROC
        PROC -- "Team Purchase" --> RECV["Warehouse Receive (Partial or Full + Notes)"]
        PROC -- "Self-Purchase (Google Form + Receipt)" --> RECV
        VEND["Vendors DB + Price History Logs"] -. "Prices and Links" .-> PR
        PROC -. "Auto Price Log" .-> VEND
        RECV --> LEDGER["Stock Levels, Kits and Movement Ledger"]
        LEDGER --> DASH["Inventory and Spend Dashboard"]
    end

    subgraph Commerce["M3-M4: Clients, Docs and Shop 2.0"]
        LEDGER -- "Sellable Caps and Unbooked Complete Kits" --> SHOP["spacepoint.ae/shop (Apple-style PDP + Cart)"]
        SHOP -- "Single WH + Stripe-eligible + UAE Delivery or Pickup" --> STRIPE["Stripe Checkout (AED)"]
        SHOP -- "Kits / Training / Split WH / Institutional / Intl" --> TEAM["Team Request Order"]
        STRIPE --> ORD["Portal Orders Board (Submitted to Delivered)"]
        TEAM --> ORD
        MANUAL["Manual Off-Platform Order or Quote"] --> ORD
        ORD --> CLIENT["Client Profile (Spine Contacts and Orgs)"]
        ORD --> DOCS["PDF Engine (Letterhead + Stamp + Signature): Quote / Invoice / Receipt"]
        ORD -- "Fulfill: reason=sold" --> LEDGER
    end

    subgraph AfterSales["M5: Care+ Coverage and Support Tickets"]
        ORD -- "Sold Kit Serials (SP-SATKIT-XXXX)" --> COV["Hardware Coverage (12m Warranty + Care+ 2 Incidents + Renewals)"]
        PUB["spacepoint.ae/support (Email + Order or Serial)"] --> TIX["Support Tickets Board (Submitted to Resolved)"]
        CLIENT -. "Auto-Detect" .-> TIX
        COV -. "Claim and Incident Check" .-> TIX
        TIX -- "RMA Return or Swap reason=return" --> LEDGER
    end
```

---

## 3. Locked Alignment Decisions

1. **Public UI Boundary**: Build APIs + Portal dashboards in `spacepoint-stripe-test` first, then implement the Apple-style Shop & Support Ticket UI in the `spacepoint-website` Astro repo.
2. **Client Model**: Built on top of Spine `contacts` (B2C individuals) + `organizations` (B2B schools/companies with TRN & billing fields) so orders, workshops, coverage, and tickets share one identity.
3. **Milestone Order**: M1 (Dashboard + Vendors + Par/Damaged + Pre-flight fixes) → M2 (Procurement + COO Approvals) → M3 (Clients + Branded PDFs + Delivery/Pickup Settings) → M4 (Shop 2.0 Portal + Astro Storefront) → M5 (Care+ Coverage + Support Tickets).
4. **Par-Level Auto-Approval**: `expected_amount` lives per item per warehouse on `stock_levels`. Existing catalogue items ordered up to shortfall (`expected_amount - usable_qty`) within an optional configurable AED cap auto-approve; new items, excess quantities, or non-inventory requests require COO/Admin review.
5. **Delivery & Jeebly Pricing**: Customer sees clean portal-configurable tiers matching SpacePoint's policy (Pickup Free, Standard UAE AED 20 / Free > AED 500, optional Same-Day & Remote surcharges, International → Team quote) while Portal internally tracks Jeebly's actual rate card (volume tiers, 2% fuel, AED 0.25 packaging, EMPOST levy, 5% VAT, Remote AED 59.19/70.97, +AED 2/kg above 5kg up to 20kg, RTO AED 14.14) for spend/margin analytics.
6. **Procurement Approval Pipeline**: Streamlined 1-step approval (`Submitted → COO/Admin Review [Approve / Reject / Request Clarification loop] → Under Processing [Team or Self-Purchase] → Delivered to Warehouse [Partial or Full Confirm + Notes] → Resolved`), supporting both inventory items and general non-inventory purchases.
7. **Self-Purchase Receipts**: Supports BOTH the configurable external Google Form link + *"I uploaded receipt"* confirmation checkbox AND optional direct receipt file upload (PDF/image) attached to the request.
8. **Storekeeper New-Item Shortcut**: Storekeeper proposes a new item inline on a procurement request (`is_new_item = true`); upon COO approval (or warehouse receive), it automatically creates the real Catalogue `Item` row.
9. **Excel Imports**: Bulk `.xlsx` imports for (1) Warehouse `expected_amount` par levels, (2) Vendor catalogues & prices, and (3) Procurement Request shopping lists/BOMs.
10. **Damaged Quarantine & Partial Deliveries**: Dedicated `damaged_qty` quarantine column per warehouse + explicit UI actions (`Mark damaged`, `Repair`, `Write off`), plus partial warehouse deliveries on procurement requests.
11. **Branded PDFs**: Quotation, Tax Invoice, and Payment Receipt rendered on ReportLab [`LetterheadCanvas`](../backend/app/services/documents/letterhead.py) with uploadable circular blue SpacePoint FZC stamp + CEO signature + SpacePoint TRN + WIO bank details, usable standalone and 1-click from Shop Orders.
12. **Stripe vs Team Routing**: Flexible per-product `checkout_mode` (`stripe_eligible` vs `team_only`, defaulting Kits/Training to `team_only`), plus automatic Team routing when no single warehouse can fulfill the whole cart, shipping is international, or institutional Care+ is selected.
13. **Warehouse Sellable Allocation**: Soft allocation (`shop_item_warehouses`) choosing `all_available` or a `sellable_cap` per `(product, warehouse)`; for Kits, only complete working unbooked kits count.
14. **Sold Kits & Hardware Coverage**: Add `sold` to `kits.status`; link sold kit serials (`SP-SATKIT-XXXX`) to Client, Order, and `HardwareCoverage` (tracking 12-mo Standard Warranty, 30-day verification, Care+ / Institutional Care+ 2-incident balance, fixed service fee, annual inspections, and renewals).
15. **Tickets, Training, Storekeeper & Store Toggle**: Public self-service Ticket & Coverage Lookup on `spacepoint.ae` (Email + Order # or Kit Serial, no login required), Training/Workshops as Shop items (`team_only`), storekeeper read + dispatch/RMA access on Shop Orders, per-warehouse `pickup_enabled` toggle + pickup hours/address, and global `WebsiteConfig.store_visible` freeze switch.

---

## 4. Five-Milestone Delivery Roadmap

| Milestone | Scope | Primary Users |
|---|---|---|
| **M1** | **Pre-Flight Fixes, 8-Question Inventory Analytics Dashboard, Par Levels (`expected_amount`), Damaged Quarantine & Vendors DB (+ Price History Logs & Excel Imports)** | Storekeeper, COO, Ops, Admin |
| **M2** | **Procurement & COO Approval System** (Requisitions, Par-Level Auto-Approval, COO Clarification Loop, Proposed New Items, Google Form + Receipt Upload, Partial Warehouse Receive, Spend Analytics, Shopping-List Excel Import) | Storekeeper, COO, Ops, Admin |
| **M3** | **Clients Hub (Spine Contacts + Orgs w/ TRN), Branded PDF Documents Engine (Quotations / Tax Invoices / Payment Receipts), Delivery/Jeebly Settings, Pickup Warehouses & `store_visible` Freeze** | Admin, Ops, COO |
| **M4** | **Shop 2.0** (Soft Warehouse Allocations, Kits + Items + Training + Care+ Add-Ons, Smart Cart Routing API, Portal Orders Board + Manual Orders + Logs, `kits.status='sold'`, Apple-Style Storefront on `spacepoint.ae`) | Clients, Ops, Storekeeper, COO, Admin |
| **M5** | **Hardware Coverage (Warranty & Care+ 2-Incident Tracker + Renewals) & Support Ticketing System** (Public Lookup + Portal Board + RMA Returns back to Ledger) | Clients, Ops, Storekeeper, COO, Admin |

---

## 5. Milestone Contracts

### Milestone 1 — Pre-Flight Fixes, Inventory Dashboard, Par Levels, Damaged Quarantine & Vendors DB
- **Pre-flight RBAC/UX fixes**: Split `shop_admin.py` reads + `/fulfill` to `require_storekeeper`; allow `coo` in `LocationDetail.tsx`; gate `KitDetail.tsx` ops-only mutations from `storekeeper`; add overdue-loans drill-down in `Stock.tsx`.
- **Schema (`e9f0a1b2c3d4`)**:
  - `stock_levels.expected_amount` (nullable `Integer`), `stock_levels.damaged_qty` (`Integer`, default `0`).
  - `vendors`, `vendor_items` (`UNIQUE(vendor_id, item_id)`), `vendor_item_price_logs` (immutable audit trail).
- **API & Services**:
  - `PUT /inventory/stock/expected`, `PUT /inventory/stock/expected/bulk`, `GET /inventory/stock/expected/template`, `POST /inventory/stock/expected/import` (`.xlsx` dry-run + commit), `POST /inventory/stock/damage` (`mark_damaged | repair | writeoff_usable | writeoff_damaged`).
  - Full `/inventory/vendors*` & `/inventory/vendor-items*` CRUD, price logs, and `.xlsx` bulk vendor/price import.
  - `GET /inventory/dashboard` answering all 8 whiteboard questions (`summary`, `missing`, `damaged`, `kits_missing_items`, `item_locations`, `kit_locations`, `kits_availability`, `spend_analytics`).
- **Frontend UI**:
  - New `/operations/inventory/dashboard` (role home for `coo` & `storekeeper`) + `/operations/inventory/vendors`.
  - Updated `Stock.tsx` & `StockCountModal.tsx` with par levels, damaged quarantine badges/actions, overdue drill-down, and par-level Excel import.

### Milestone 2 — Procurement & COO Approval System
- **Schema**: `procurement_requests`, `procurement_request_items`, `procurement_request_notes`, `vendor_item_price_logs.procurement_request_id`, plus `portal_settings` keys (`procurement_auto_approve_cap_aed`, `procurement_receipt_form_url`).
- **Workflow**: Request creation (with inline proposed new item & Excel BOM import & 1-click shortcut from Fulfilment shortages) → automatic par-level eligibility check vs COO/Admin approval queue (`clarification_needed` loop) → Team vs Self-Purchase (Google Form link + confirmation + optional receipt upload) → vendor price auto-sync to `vendor_items` + `vendor_item_price_logs` → partial/full warehouse receiving (`Movement(reason="receive")`) → monthly/vendor/warehouse Spend Analytics.

### Milestone 3 — Clients Hub, Branded PDF Engine & Delivery/Pickup Settings
- **Spine Extensions**: Add `trn`, `billing_address`, `billing_email`, `billing_phone`, `commercial_notes` to `organizations`, and `trn`, `billing_address` to `contacts`. Enforce `MERGE_FK_REGISTRY` on every new `contact_id` FK.
- **Commercial PDFs**: `commercial_documents` + `commercial_document_lines` generating Quotations (`SP-QTN-*`), Tax Invoices (`SP-INV-*`), and Payment Receipts (`SP-RCP-*`) on `LetterheadCanvas` with uploadable circular blue SpacePoint FZC stamp, CEO signature, 5% UAE VAT, and WIO bank block.
- **Logistics & Visibility**: Customer shipping tiers + internal Jeebly carrier cost matrix in `portal_settings`, `warehouses.pickup_enabled` + pickup hours/address, and `WebsiteConfig.store_visible`.

### Milestone 4 — Shop 2.0 (Portal + `spacepoint.ae`)
- **Schema**: `shop_items` upgrades (`product_type`, `kit_template_id`, `checkout_mode`, specs, customization options, `weight_kg`, Care+ pricing), `shop_item_warehouses` (soft sellable caps), `shop_orders` upgrades (`contact_id`, `organization_id`, `checkout_channel`, `submitted → under_review → processed → delivered`, delivery & carrier cost fields), `kits.status = 'sold'` + buyer linkage.
- **Routing & Flows**: `POST /public/shop/quote-cart` & `POST /public/shop/checkout` (Stripe AED vs Team Request), Portal Orders Board + manual off-platform order logging + Shop Movement Logs, and Apple-style PDP/Cart/Checkout in `spacepoint-website`.

### Milestone 5 — Hardware Coverage (Warranty & Care+) & Support Ticketing ✅ *(Backend + Portal Complete on `5d4c3b2a1908`)*
- **Schema**: `hardware_coverages`, `coverage_incidents`, `support_tickets`, `support_ticket_messages`, `support_ticket_attachments`.
- **Flows**: Auto-registration per sold kit serial on delivery, 12-mo Standard Warranty + 30-day verification + Care+ / Institutional Care+ 2-incident tracking & service fees, ARQ renewal reminders & 1-click renewal quotes, public no-login Ticket & Coverage lookup API (`/public/support/*` for `spacepoint.ae/support`), and Portal RMA return/swap (`/operations/inventory/coverage`, `/operations/inventory/tickets`) posting `Movement(reason="return")` back to the warehouse ledger.

---

## 6. Cross-Cutting Engineering & Verification Rules

- **Migrations**: Hand-written Alembic migrations verified with `alembic heads` (single head) and a throwaway autogenerate diff check; never run `alembic downgrade`.
- **RBAC Walkthroughs**: Test every milestone across `storekeeper`, `coo`, `operations`, and `admin` individually.
- **Frontend CI Build**: Verify with `npm run build` (`tsc -b && vite build`).
- **Backend Tests**: Redis-free `pytest` coverage in `backend/tests/` for every new endpoint, RBAC rule, Excel import dry-run/commit parity, and state machine transition.
