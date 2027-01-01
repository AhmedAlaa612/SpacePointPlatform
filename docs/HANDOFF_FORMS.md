# Forms & Survey Module — Architecture & Swarm Handoff

> **Status:** Phase 1 — Golden Spine Complete (Standalone Backend + Frontend Foundation).
> **Design System:** All studio/admin surfaces strictly follow [docs/DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md). The public form renderer scopes custom branding strictly inside `--sp-form-*` CSS custom properties via `FormThemeProvider`.

---

## 1. Architecture (Standalone in Code, Mounted at Runtime)

### Backend Core (`backend/app/modules/forms/`)
Zero imports from host domain models (`spine`, `sessions`, etc.) and zero foreign keys to host tables. Generic `tenant_id` (`NULL` = SpacePoint internal, `UUID` = Partner org) and `created_by_id` UUID fields.

| File | Responsibility |
| :--- | :--- |
| `models.py` | 6 SQLAlchemy ORM tables (`forms_forms`, `forms_versions`, `forms_submissions`, `forms_templates`, `forms_views`, `forms_delivery_jobs`). `published_version_id` uses `use_alter=True` deferred FK. |
| `adapter_protocol.py` | `FormsActor` dataclass and `FormsHostAdapter` Protocol (`get_actor_dependency`, `get_optional_user_id_dependency`, `upload_file`, `sign_url`, `delete_file`, `list_dynamic_options`, `on_submission_committed`). |
| `registry.py` | Authoritative 23-block catalog with `category`, `available_in` (`classic` / `focused`), `is_input`, `has_options`, `default_config`. |
| `schemas.py` | Pydantic v2 DTOs for `LocalizedText`, `FormBlock`, `ConditionGroup`, `BlockMedia`, `FormTheme`, `FormSettings`, CRUD, Submissions, Analytics, and Public APIs. |
| `engine.py` | Deterministic bilingual resolver, condition evaluator (`all`/`any` + 11 operators), schema sanitizer, and server-side submission validator. |
| `export.py` | Full-dataset CSV (`utf-8-sig` BOM for Arabic in Excel) and `openpyxl` `.xlsx` exporter (RTL sheet support, localized headers & choice labels). |
| `service.py` | Tenant-scoped CRUD, immutable version publishing, template instantiation, JSON import, submission caps/closing dates, and PostgreSQL-aggregated analytics (`COUNT(DISTINCT)`, `GROUP BY`, `jsonb_each`). |
| `router_factory.py` | `create_forms_router(adapter)` mounting `/forms/*` (static paths registered BEFORE `/{form_id}`) and `/public/forms/*`. |

### Thin SpacePoint Adapter
- **`backend/app/adapters/forms_spacepoint.py`**: Maps SpacePoint `admin` (`is_super_admin=True`, `tenant_id=None`), `operations` (`tenant_id=None`), and Partner `ORG_MANAGER_ROLES` (`owner`/`coordinator`, strictly fenced to `user.organization_id`) to `FormsActor`; delegates storage to `app.services.storage`.
- Mounted in `backend/app/main.py` via `create_forms_router(spacepoint_forms_adapter)`.
- Migration: `backend/alembic/versions/m1a2b3c4d5e6_forms_module_foundation.py` (revises `k7b8c9d0e1f2`).

### Frontend Core (`frontend/src/features/forms/`)
| Folder / File | Responsibility |
| :--- | :--- |
| `schema/types.ts` | Exact TypeScript mirror of backend DTOs. |
| `schema/registry.ts` | 23-block metadata registry, `createDefaultBlock()`, `getIncompatibleBlocksForStyle()`, `buildAiFormPrompt()`. |
| `engine/` | `bilingual.ts`, `conditions.ts` (1:1 with backend `engine.py`), `validation.ts`, `prefill.ts` (URL prefill + UTM + session key). |
| `api/formsApi.ts` | Authenticated `api` hooks for studio + isolated `publicFormsApi` axios client (never triggers `/login` redirects on public `/f/$slug` pages). |
| `renderer/FormThemeProvider.tsx` | Scoped `--sp-form-*` CSS custom property container defaulting to SpacePoint tokens. |
| `renderer/blocks/` | `BlockRenderer.tsx` dispatcher + 4 gold-standard reference blocks (`ShortTextBlock.tsx`, `SingleChoiceBlock.tsx`, `DropdownBlock.tsx`, `HeadingTextBlock.tsx`) + `FallbackBlocks.tsx` (19 baseline renderers). |
| `renderer/ClassicFormRenderer.tsx` | Multi-page classic form renderer with progress bar, EN/AR toggle, validation, and Thank-You screen. |
| `renderer/FocusedFormRenderer.tsx` | One-question-at-a-time renderer with Enter advance, progress bar, and media layout slots (`between`, `left-split`, `right-split`, `background`). |
| `pages/PublicFormPage.tsx` | Public routes `/f/$slug`, `/f/$slug/ar`, `/f/$slug/en`, plus `?lang=` and `?embed=1`. |
| `pages/FormsHubPage.tsx` | Paginated hub (`/forms` and `/organization/forms`) with Create Form modal and JSON/AI prompt importer. |
| `pages/FormStudioPage.tsx` | Full-viewport split studio (`/forms/$formId/edit`) with `Build`, `Responses`, `Analytics`, `Share` tabs. |
| `responses/ResponsesTab.tsx` | Paginated response table (`20/50/100`), search, language filter, slide-over detail drawer, `.xlsx`/CSV export. |
| `analytics/AnalyticsTab.tsx` | KPI strip (`tabular-nums`), conversion funnel, language/UTM split, choice breakdowns. |
| `share/ShareTab.tsx` | `/ar`, `/en`, and default share links, QR code PNG download, inline `<iframe>` and popup snippets. |

---

## 2. API Endpoints

### Authenticated Studio (`/forms/*`)
- `GET /forms/block-registry`
- `GET /forms/paged` (`page`, `page_size`, `search`, `status`, `presentation_style`, `tenant_id`)
- `POST /forms`, `GET /forms/{form_id}`, `PATCH /forms/{form_id}`, `DELETE /forms/{form_id}`
- `POST /forms/{form_id}/publish`, `POST /forms/{form_id}/duplicate`
- `POST /forms/import-json`, `GET /forms/{form_id}/export-json`
- `GET /forms/templates`, `POST /forms/templates`, `POST /forms/from-template/{template_id}`
- `POST /forms/{form_id}/assets`
- `GET /forms/{form_id}/submissions/paged`, `GET /forms/{form_id}/submissions/{sub_id}`, `DELETE /forms/{form_id}/submissions/{sub_id}`
- `GET /forms/{form_id}/submissions/export?format=xlsx|csv&lang=en|ar`
- `GET /forms/{form_id}/analytics`

### Public Respondent (`/public/forms/*`)
- `GET /public/forms/{slug}?lang=en|ar`
- `POST /public/forms/{slug}/events` (`view` | `start` | `step_view`)
- `POST /public/forms/{slug}/upload`
- `POST /public/forms/{slug}/submit`

---

## 3. Bilingual URL Convention
- `/f/{slug}` — Form's `default_language` (or `?lang=en|ar` override)
- `/f/{slug}/ar` — Forces Arabic + `dir="rtl"` immediately
- `/f/{slug}/en` — Forces English + `dir="ltr"` immediately
- Choice options use stable option IDs (`opt_*`) so EN and AR submissions aggregate into unified analytics and exports.

---

## 4. Stage 2 Specialist Swarm Boundaries

Each worker owns an isolated folder with zero overlap:
1. **Worker 1 (Blocks & Media):** Upgrade the 19 blocks in `frontend/src/features/forms/renderer/blocks/` into dedicated artisan components matching the 4 gold-standard reference blocks (`ShortTextBlock`, `SingleChoiceBlock`, `DropdownBlock`, `HeadingTextBlock`).
2. **Worker 2 (Studio Editor & Translator):** `@dnd-kit` drag-drop outline, visual `ConditionBuilder` (`show_if` / `require_if`), validation rules editor, full Theme/Branding controls, and side-by-side EN/AR translation matrix inside `frontend/src/features/forms/builder/`.
3. **Worker 3 (Focused UX, Share & Embeds):** Enhanced transitions, keyboard shortcuts, focal-point media editor in `FocusedFormRenderer.tsx` + enhanced popup embed widget & modal controls in `share/`.
4. **Worker 4 (Responses & Analytics Studio):** Sticky-column sheet view, inline cell formatting, Recharts daily submission timeline, per-question drop-off chart, and enhanced attribution views in `responses/` and `analytics/`.
5. **Worker 5 (Templates, AI Studio & Phase 2 Portal Bindings):** Curated templates gallery, rich AI JSON previewer, plus SpacePoint `forms_spacepoint.py` Phase 2 hooks (`list_dynamic_options` for Cohorts/Programs, `on_submission_committed` mapping to `Contact`/`CohortRegistration`/`Lead`, and Program Landing Page / Cohort embed panels).

---

## 5. Stage 2 Progress (2 Features Per Batch)

### Batch 1 — Complete (Images & Media Studio + Branding & Thmanyah Typography)
- **Arabic Font Support:** Added `ThmanyahSerifText` `@font-face` declarations alongside `ThmanyahSans` in `frontend/src/index.css`; `FormThemeProvider` automatically uses `theme.arabic_font_family ?? "thmanyah"` when `lang === "ar"` and `theme.font_family ?? "inter"` when `lang === "en"`.
- **Shared Uploader:** `frontend/src/features/forms/builder/shared/AssetUploadDropzone.tsx` wired to `POST /forms/{id}/assets` with drag-and-drop, URL fallback, and interactive click-to-set focal point.
- **Images & Media:** `builder/media/{BlockMediaEditor,MediaBlockInspector,PictureChoiceOptionsEditor}.tsx` and `renderer/blocks/MediaBlocks.tsx` (`ImageBlock` with lightbox, `VideoBlock`, `PdfBlock` with inline preview, `PictureChoiceBlock` with A/B/C keycaps and single/multi-select).
- **Branding Studio:** `builder/branding/{themePresets,BrandingThemePanel}.tsx` with `Presets | Custom` (+ `Save preset for later` via `forms_templates` `category="theme_preset"`), Nebula-style SpacePoint logos (`No logo`, `Original`, `Light`, `Dark`, saved custom logos, `Custom` upload + `Save logo for later` via `category="logo_preset"`), 3-dot logo size + alignment switcher, full-width square-edged covers in both Classic & Focused, EN/AR typography selector (default `Thmanyah Sans` + `Thmanyah Serif`), and localized Submit/Thank-You/Closed copy with live Thank-You preview toggle.

### Batch 2 — Complete (Validation & Conditional Logic Studio + All 23 Bespoke Blocks)
- **Conditional Logic:** `builder/logic/ConditionGroupEditor.tsx` — visual `show_if` & `require_if` rule builder (`Match ALL` / `Match ANY`, type-aware operators & value controls, live `GitBranch` badge in the block outline).
- **Validation & Rules:** `builder/logic/ValidationRulesEditor.tsx` — type-specific inspector for length/regex presets (`UAE Phone`, `Alphanumeric ID`, `Letters only`, `Custom`), numeric min/max/step, rating stars, scale endpoints, `include_time`, multi-select limits, file upload categories + downloadable template file (`config.template_url`), heading level, and page-break next label.
- **All 23 Bespoke Blocks:** `renderer/blocks/{TextAndNumericBlocks,RatingScaleToggleBlocks,CaptureAndLayoutBlocks}.tsx` upgraded alongside `MediaBlocks` and the 4 gold-standard reference blocks; `FallbackBlocks.tsx` removed.

## 6. Verification
- Backend: `python -m pytest tests/test_forms_module.py -v` (from `backend/`) — 6/6 passing.
- Frontend: `npx tsc -p tsconfig.app.json --noEmit` & `npx vite build` (from `frontend/`).
