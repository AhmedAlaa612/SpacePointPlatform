# SpacePoint Design System & Engineering Standards

> **Authoritative Source of Truth** for UI/UX design tokens, shared components, pagination, backend performance, documentation hygiene, and verification standards across the SpacePoint Portal and LMS.
> Last Updated: December 2026.

---

## 1. Core Visual Principles

1. **No Gradients:** Solid, flat colors only. Strictly forbidden to use gradient fills, gradient text, or gradient borders.
2. **No Emojis or Sparkles Icons:** Never use emojis or the `Sparkles` icon in UI elements, status tags, buttons, or headers. Use clean SVG vector icons (Lucide-style) or clear typographic labels.
3. **No In-UI Explanatory Clutter:** Do not add page header subtitles, helper text, explanatory paragraphs, or microcopy next to headings, buttons, or inputs explaining how they work or their rules. The interface must be self-evident, spacious, and confident.
4. **Large, High-Legibility Typography:** Clean sans-serif font stack (`Inter`, `Outfit` display headers, or system sans) with clear hierarchy, generous breathing room, and strong optical contrast. Always apply `tabular-nums` on KPI counts, percentages, prices, table numbers, and pagination counters so digits align cleanly and never jitter.
5. **Direct-on-Background Forms:** When creating or editing an item, place form fields and text directly on the canvas background — avoid nesting cards inside cards.
6. **No Text Truncation (`...`):** Never use `truncate`, `text-ellipsis`, or `line-clamp` that cuts off labels, titles, headers, or metadata with `...` (`text-overflow: ellipsis`). Size grids cleanly or allow natural line wrapping so every label remains readable in full.
7. **No Icons Inside Boxes:** Wrapping icons inside decorative colored or bordered boxes, tiles, squircles, or circles (for example `w-8 h-8 rounded-[10px] bg-primary/15 flex items-center justify-center`) is forbidden. Render bare icons inline alongside text or omit decorative header icons.

---

## 2. Color System (Strict Tailwind Palette)

All portal UI colors **must** use the Tailwind tokens defined in `frontend/tailwind.config.js` and `frontend/src/index.css` — **never** invent raw hex codes like `#7C3AED` or `#6D28D9` (or Tailwind `violet-*` / `indigo-*` / `sky-*` / `blue-*` / `amber-*` / `orange-*` / `teal-*`).

The palette is strictly **Purple, Black, White, and Grayscale**, with **Rose** (destructive/critical alerts) and **Green** (active/success states) as the only permitted status exceptions. *(Game-domain exception: in the Drone Soccer arena, scoreboard, and match rosters, **Red Team** `#E11D48` vs **Blue Team** `#2563EB` are permitted solely as team identifiers while surrounding portal chrome remains SpacePoint purple/neutral.)*

### Brand Purple Levels & Tailwind Mappings

| Palette Name | Hex / HSL | Tailwind Token / Class | Usage |
|---|---|---|---|
| **Soft Periwinkle / Heliotrope** | `#A880FF` / `#A680FF` (`258 100% 75%`) | `bg-primary` / `text-primary` / `border-primary` / `heliotrope` / `space-accent` (`#A77DFF`) / `space-hover` (`#C0A0FF`) | Primary action buttons (paired with `text-primary-foreground` `#140D21`), active tabs, focus rings, accents |
| **Velvet Orchid / Affair** | `#653F84` / `#643F83` | `affair` (`bg-affair`, `text-affair`) / `--sp-cta-bg` | Deep purple CTAs (white text), wireframe/hero buttons, live-tile ink |
| **Midnight Violet** | `#2D203C` / `#231134` (`--sp-header-bg`) | Dark purple surface (`space-800` `#1A0F26`) | Dark surfaces, header/hero containers, dark cards |
| **Snuff (Soft Lilac)** | `#D6C7E1` | `snuff` (`text-snuff`, `border-snuff`) | Subtle lilac borders, muted accents on dark surfaces |

### Semantic Surfaces & Status Tokens (`frontend/src/index.css`)

| Role | Light (`:root`) | Dark (`.dark`) | Tailwind Class |
|---|---|---|---|
| **Canvas Background** | `#EDEAE6` (`34.3 16.3% 91.6%`) | `#05030A` (`space-900`) | `bg-background` / `bg-sp-canvas` / `text-foreground` |
| **Card / Surface** | `#F6F4F0` (`36 20% 95.3%`) | `#1A0F26` (`space-800`) | `bg-card` / `bg-sp-surface` / `text-card-foreground` |
| **Secondary / Surface High** | `#EAE6DF` | `#231134` (`sp-high`) | `bg-secondary` / `bg-sp-high` / `text-muted-foreground` |
| **Borders & Controls** | `#D7D2CB` (`2px` control border) | `#4A3A60` / `#2E203C` (`border-border`) | `border-border` / `border-sp-control` / `border-input` |
| **Alert — Rose** | `#E11D48` / `#BE123C` / `#FFE4E6` | `bg-destructive` / `text-rose-500` | Critical alerts, errors, destructive/cancel actions |
| **Alert — Green** | `#16A34A` / `#15803D` / `#DCFCE7` | `text-green-600` / `bg-green-500/15` | Success badges, active/live/completed indicators |

---

## 3. Geometry & Interactive Controls

- **Corner Radius: Strictly `10px` (`rounded-[10px]` in Tailwind)** across cards, buttons, inputs, textareas, selects, chips, badges, modals, drawers, and popovers.
- **Clean Whitespace:** Prefer generous padding (`p-4` / `p-5`, `gap-4` / `gap-5`) and crisp 1px subtle borders (`border-border`) over heavy shadows or cluttered boxes.
- **No Dot-Separated Metadata Strings:** Never concatenate multiple metadata values with middle dots (`·`). Render each field as a spaced icon-labelled inline item or a distinct chip.
- **No Unnecessary Loading Flicker:** Use React Query `placeholderData: keepPreviousData` on paginated and filtered views so changing pages or filters feels instant.

---

## 4. Shared Components, Data Integrity & Zero Hardcoding

1. **Reuse Canonical Shared Components & Modals:** Never duplicate simplified mini-forms or bespoke copies of core UI primitives. Always inspect and reuse existing shared components first:
   - **Pagination & Search:** `PaginationBar` (`frontend/src/components/ui/PaginationBar.tsx`), `useDebouncedValue` (`frontend/src/hooks/useDebouncedValue.ts`), `PaginatedResponse<T>` (`frontend/src/types/pagination.ts`).
   - **Core Entity Modals & Pickers:** `ClientFormModal`, `ClientPickerField`, `SearchableSelect` (`frontend/src/components/ui/SearchableSelect.tsx` — canonical Radix-portal searchable single-select dropdown with keyboard navigation, `rounded-[10px]`, and zero text truncation; use in place of native `<select>` across all portal forms/filters), `CcRecipientsPicker` (`frontend/src/components/ui/CcRecipientsPicker.tsx` — searchable multi-select team-member CC picker with `each` / `summary` delivery mode toggle for cohort & competition invitations), `ItemModal`, `ShopProductModal`, `BulkCreateKitsModal`, `ShopOrderDetailDrawer`, `CommercialDocModal`, `AnalysisFunnelWidget`, `EmptyState`, `PageHeader`, `Spinner`, `SubNavTabs` (canonical Preply-style underline sub-page navigation bar in `frontend/src/components/ui/SubNavTabs.tsx`), `SplitButton` / `SplitSelectButton` (shared split action and searchable select-with-inline-create controls in `frontend/src/components/ui/SplitButton.tsx`), `LottieAnimation` (shared `@lottiefiles/dotlottie-react` wrapper in `frontend/src/components/ui/LottieAnimation.tsx` for `.lottie` assets under `frontend/public/animations/`).
   - **LMS Surface Boundary:** Keep `/learn` (student app under `frontend/src/pages/learn/**`) strictly isolated from portal `Sidebar` and `pages/operations/**` per `docs/HANDOFF_LMS.md`.
2. **Zero Hardcoded Domain or Fake Data:** Never hardcode tiers, prices, categories, providers, demo rows, placeholder metrics, or fallback fake lists in frontend components or backend services. Everything must come from live database records or configurable settings.
3. **Relational Entity Integrity:** Link entities by real foreign keys (`user_id`, `contact_id`, `organization_id`, `cohort_id`, `course_id`, `mission_id`, `item_id`, `kit_id`, `shop_order_id`, `coverage_id`) via shared pickers — never ask staff to manually re-type identifiers.

---

## 4.5 Dev Ticketing Surface Rules (`/dev/backlog`, `/my-tickets`)

- **No amber/yellow anywhere.** Unread comments are signalled by a `w-[3px]` `bg-primary` left accent bar on the card/row plus a `bg-primary` count badge on the commentary icon; the accent never replaces the border.
- **Stroke precedence** on ticket cards and list rows (first match wins):
  1. `review_state === "changes_required"` → `border-rose-500 ring-1 ring-rose-500/30`
  2. `review_state === "approved"` → `border-green-600 ring-1 ring-green-600/30`
  3. `review_state === "pending"` or `status === "under_review"` → `border-affair ring-1 ring-affair/30`
  4. default → `border-border hover:border-primary`
- Rose/green are used **only** for status/review state (pills, strokes, approve/request-changes controls); all other surfaces stay on `primary`, `affair`, `space-900`, `space-800`, `card`, `border`, `muted-foreground`.
- Ticket numbers, dates, counts, byte quotas, and pulse numbers are `tabular-nums`; ticket numbers use `font-mono`.
- The support launcher is a single icon button (`TicketLauncherMenu`, LifeBuoy) mounted next to `TutorialLauncherMenu` in every shell (portal, applicant, Learn sidebar + mobile tab bar); it is the entry point for Report a Problem (all roles), Request a Feature (operations/admin only), and My Tickets (all roles, unread badge).
- No middle-dot metadata strings; render each field as a separate spaced item or chip.

---

## 5. Standard Pagination Contract (Default 20 / Page)

Every growing table, roster, progress grid, or feed must be paginated using the shared portal contract:

- **Default Page Size:** `20` per page, with optional page-size selector **`20 / 50 / 100`** (`MAX_PAGE_SIZE = 100`).
- **Backend Primitive:** `backend/app/schemas/pagination.py` — use `PaginatedResponse[T]`, `DEFAULT_PAGE_SIZE`, `MAX_PAGE_SIZE`, `clamp_pagination(page, page_size)`, `build_page(...)`, and `slice_page(...)`.
- **Non-Breaking Route Convention:** Add `/paged` endpoints alongside existing unpaginated routes (and register `/paged` **before** `/{id}` path routes in FastAPI so static paths never collide with UUID parameters).
- **Full-Dataset Preservation:** CSV/XLSX/PDF exports, dropdown pickers, and bulk actions (e.g., batch ZIP downloads, select-all cohort actions) must **always** operate on the full matching dataset, never silently truncated to the current page.
- **Frontend Wiring:** Debounce search inputs with `useDebouncedValue(..., 250)`, reset `page` to `1` whenever filters/search/pageSize change, keep `placeholderData: keepPreviousData`, and render `<PaginationBar />`.

---

## 6. Backend Performance & Query Engineering

1. **Zero N+1 Queries:** Never run `await db.execute(...)` or `await db.get(...)` inside a Python `for` loop over rows. Batch-fetch related records in one `.in_(ids)` query into a lookup dict, or join directly in SQL (e.g., `batch_course_completion`, batch team/user/contact hydrators).
2. **Slice Before Hydrating:** Apply SQL `WHERE`, `ORDER BY`, `OFFSET`, and `LIMIT` first, and only hydrate secondary joins, progress calculations, or signed storage URLs for the 20 items on the current page.
3. **Aggregate in SQL, Not Python:** Never stream entire tables or full ORM objects into Python just to count, sum, deduplicate, or compute percentages. Push `COUNT(DISTINCT ...)`, `FILTER (WHERE ...)`, `GROUP BY`, `CASE`, `UNION ALL`, and `LIMIT` directly into PostgreSQL.
4. **Decouple Heavy vs. Interactive Queries:** Do not bundle slow overview/KPI aggregations with interactive filterable/paginated widgets in one React Query key. Split them into independent endpoints/queries (like `/sessions/dashboard/overview` + `/sessions/dashboard/milestones`) and consider a short TTL cache (bypassed under `pytest`) for expensive read-only snapshots.
5. **Race-Safe Get-or-Create:** For uniquely constrained tables (e.g. `item_progress`, quiz attempts, certificates), wrap `INSERT` in `async with db.begin_nested():` (SAVEPOINT) and re-`SELECT` on `IntegrityError`.

---

## 7. Documentation & Handoff Hygiene

Whenever you add or significantly change a feature, route, model, workflow, or shared component:
- **Update the relevant domain handoff doc** under `docs/` (e.g. `docs/HANDOFF_LMS.md`, `docs/HANDOFF_SESSIONS.md`, `docs/HANDOFF_INVENTORY.md`, `docs/HANDOFF_COMPETITIONS.md`, `docs/HANDOFF_GROUND_STATION.md`, `docs/HANDOFF.md`).
- **Update `docs/DESIGN_SYSTEM.md`** if you introduce a new reusable UI primitive or architectural convention.
- Keep doc edits concise, factual, and grounded in exact file paths, routes, and table names — never leave stale route names or outdated comments behind.

---

## 8. Mandatory Pre-Completion Verification Gate

Before declaring any task complete, run and pass all applicable checks:

1. **Frontend Strict TypeScript Check (matches CI):**
   `npx tsc -p tsconfig.app.json --noEmit` (from `frontend/` — must exit `0` with 0 errors).
2. **Frontend Production Build:**
   `npx vite build` (from `frontend/` — must exit `0`).
3. **Backend Tests:**
   Run `python -m pytest` on all affected router/service test suites **and** add focused tests for any new endpoints, SQL queries, or edge cases.
4. **Diff & Cleanliness Check:**
   Review `git diff` to confirm zero hardcoded mock data, zero forbidden colors/gradients/emojis/`truncate`, zero N+1 loops, and no unintended edits outside task scope.
5. **Git Discipline:**
   Never commit or push unless explicitly requested by the user.
