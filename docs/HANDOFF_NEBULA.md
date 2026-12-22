# Nebula Studio — Handoff (`docs/HANDOFF_NEBULA.md`)

SpacePoint's native presentation, flyer, social-post, and classroom-delivery studio built directly on the Portal stack (React 19 + TypeScript + FastAPI + PostgreSQL + `services/storage.py`). Replaces the standalone single-file Claude Artifact prototype.

**Status: Milestones M1, M2 & M3 implemented (2026-12-21).**

---

## 1. Architecture & Multi-Tenant Sandbox

- `organization_id IS NULL` = **SpacePoint global / internal** workspace.
- `organization_id = <org_id>` = **isolated Partner Organization sandbox** (Org A never sees Org B's decks, folders, brand kits, assets, or comments).
- **Organization Grants (`organizations` table):**
  - `nebula_enabled` (bool, default `true`)
  - `deck_scope` (`"own"` | `"selected"` | `"all"`, default `"own"`)
  - `allowed_deck_ids` (JSONB array of SpacePoint global deck UUIDs)
- **Migration:** `v2e3f4a5b6c7` -> `z6c7d8e9f0a1_dev_ticket_comment_parent.py` -> `w3f4a5b6c7d8_nebula_studio_m1.py` -> `x4a5b6c7d8e9_nebula_layouts_m2.py` -> `y5b6c7d8e9f0_nebula_polls_m3.py` (single head `y5b6c7d8e9f0`).

---

## 2. Database Tables (`backend/app/models/nebula/deck.py`)

| Table | Purpose |
|---|---|
| `nebula_brand_kits` | Reusable color/font tokens & uploaded logo (`logo_bucket` / `logo_path`) per SpacePoint or Organization |
| `nebula_folders` | Folders inside SpacePoint or an Org sandbox |
| `nebula_decks` | Presentations & multi-size designs (`16:9`, `1:1`, `4:5`, `9:16`, `a4`, `wide`), `slides_json` (JSONB), `version` (optimistic concurrency), `is_locked`, `is_template`, sharing columns (`team_access`, `public_share_token`, `public_share_enabled`, `student_access_enabled`) |
| `nebula_deck_attachments` | Links a deck to exactly one of `program_id`, `cohort_id` (all sessions), or `session_id`, with `instructor_access` (`fixed` \| `editable`) |
| `nebula_assets` | Uploaded images/PDFs/logos stored via `app/services/storage.py` (bucket `nebula-assets`) |
| `nebula_comments` | Per-slide review comments with resolve/reopen state |
| `nebula_layouts` | Reusable slide/flyer/poster layouts owned by SpacePoint (`org=NULL`) or an Organization (M2) |
| `nebula_poll_sessions` | Live audience voting sessions tied to question slides with 6-char `join_code` and `open` / `closed` / `revealed` state (M3) |
| `nebula_poll_votes` | Upsertable per-`voter_key` audience responses for all 8 question kinds (M3) |

---

## 3. Backend API (`backend/app/routers/nebula.py`, prefix `/nebula`)

- **List/CRUD:** `GET /nebula/decks/paged` *(uses `defer(slides_json)` — never loads heavy JSONB in list responses)*, `POST /nebula/decks`, `POST /nebula/decks/import-json` *(normalizes Nebula v1 & v2 AI JSON)*, `GET/PATCH/DELETE /nebula/decks/{deck_id}` *(returns `409` on `expected_version` mismatch)*, `POST /nebula/decks/{deck_id}/duplicate` *(supports `apply_brand_kit_id` and `attach_session_id`)*, `POST /nebula/decks/{deck_id}/share`.
- **Folders / Brand Kits / Assets / Comments:** `/nebula/folders`, `/nebula/brand-kits` (+ `POST /nebula/brand-kits/{id}/logo`), `/nebula/assets`, `/nebula/decks/{id}/comments`, `PATCH /nebula/comments/{id}`.
- **Cohort & Session Attachments:**
  - `GET /nebula/cohorts/{cohort_id}/presentations` — cohort-wide + child session presentations.
  - `GET /nebula/sessions/{session_id}/presentations` — merged session + inherited cohort + program presentations with `scope_type`, `scope_label`, `instructor_access`, `can_edit_deck`.
  - `POST /nebula/attachments`, `PATCH /nebula/attachments/{id}`, `DELETE /nebula/attachments/{id}`.
- **Embeddables:** `GET /nebula/embeddables` — org-scoped `LmsBook` chapters/spreads (via `accessible_org_book_ids`), active `ArcadeGame` rows, native 3D sims (`satkit`, `rocketlab`, `drone`), and active/recent `GameRun` rows (`game_runs`) for Live Quiz QR targets.
- **Custom Layouts (M2):** `GET /nebula/layouts` (optional `format` filter), `POST /nebula/layouts`, `PATCH /nebula/layouts/{layout_id}`, `DELETE /nebula/layouts/{layout_id}` (tenant-scoped; Ops manages global layouts, Org Managers manage their org's layouts).
- **PPTX / PDF Importers (M3):** `POST /nebula/decks/import-pptx` (`mode=editable` via `python-pptx`, or `mode=visual` via LibreOffice if `soffice` is installed) and `POST /nebula/decks/import-pdf` (via PyMuPDF `fitz`, uploading rendered page PNGs to `nebula-assets`).
- **Live Audience Polls & WS (M3):** `POST /nebula/decks/{deck_id}/polls`, `PATCH /nebula/polls/{poll_id}`, `GET /nebula/polls/{poll_id}/results`, public `GET /nebula/polls/code/{join_code}` (redacts answers until `revealed`), public `POST /nebula/polls/code/{join_code}/vote` (409 when closed), and Redis pub/sub WebSocket `/ws/nebula/polls/{join_code}` (`routers/nebula_ws.py`).
  - `POST /nebula/assets` enforces MIME/extension allowlist (PNG, JPG, WebP, GIF, MP4, WebM, MOV, PDF — 20 MB cap for images/PDFs, 100 MB cap for videos) and rejects disallowed types with `415`.
  - `GET /nebula/public/{public_token}` and `GET /nebula/student/{deck_id}` strip hidden slides and presenter speaker notes (`notes`).
- **4 Sharing Modes** *(new decks default to `team_access = "private"` and can be opened to the workspace team or made public via `/nebula/decks/{id}/share`)*:
  - Team Collaborate: `/nebula/$deckId/edit` (Portal auth)
  - Presenter View: `/nebula/$deckId/present` (signed-in)
  - Public Read-Only: `GET /nebula/public/{public_token}` → `/nebula/view/$publicToken` (no auth)
  - Student Read-Only: `GET /nebula/student/{deck_id}` → `/learn/decks/$deckId` (checks `student_access_enabled` + cohort enrollment)

---

## 4. Frontend Surface

- **Pages:** `frontend/src/pages/nebula/NebulaHome.tsx`, `NebulaEditor.tsx`, `NebulaPresenter.tsx`, `NebulaSimEmbed.tsx` (`/nebula/sim/$provider/$simKey` standalone public simulator embed route), `NebulaVotePage.tsx`.
- **Shared Renderer & M2 Canvas Engine:**
  - `frontend/src/features/nebula/SlideRenderer.tsx` (`canvas` with rotation/opacity/shapes/tables/images/QR ECL, `book` chapter stepper + dynamic QR, `simulation`, `question` 8 kinds, `media`, `live_game`).
  - `frontend/src/features/nebula/FabricCanvasStage.tsx` — Fabric.js v6 freeform canvas editor (direct double-click inline text/badge editing, drag/resize/rotate/multi-select, center/edge/object snap guides, lock/unlock, arrow-key nudge, imperative PNG/JPG high-DPI export).
  - `frontend/src/features/nebula/QrBuilderModal.tsx` — Standalone + in-slide QR Builder (`URL`, `Text`, `Email`, `Phone`, `Wi-Fi` + Portal Books/Sims/Live Game Runs, color pickers, ECL `L`/`M`/`Q`/`H`, PNG/SVG download).
  - `frontend/src/features/nebula/exporters.ts` — PNG/JPG slide export, full-deck PDF export (`jspdf` + `html2canvas`), and editable `.pptx` export (`pptxgenjs` with RTL support).
  - `frontend/src/features/nebula/layouts.ts` — Built-in SpacePoint starter layouts across `16:9`, `a4` (Event Flyer + Mission Poster), `1:1`, `4:5`, `9:16`, and `wide`.
- **M3 Live & Import Surfaces:**
  - `frontend/src/hooks/useNebulaPollSocket.ts` — auto-reconnecting Redis WS client.
  - `frontend/src/pages/nebula/NebulaVotePage.tsx` — public mobile-first audience voting page at `/nebula/vote/$joinCode` supporting all 8 question kinds (`choice`, `thisorthat`, `number`, `match`, `order`, `words`, `rating`, `open`).
  - `frontend/src/features/nebula/LiveQuestionOverlay.tsx` — presenter live voting control bar, scannable join QR, and live bar chart / rating distribution / word cloud / open answer stream / number histogram / match & order accuracy bars.
  - `frontend/src/features/nebula/EmbeddedLiveGameSlide.tsx` — mid-deck Kahoot Live Game runner reusing `/games/live/*`, `useGameRunSocket`, `AvatarBadge` (floating half-body/full-body Emirati mascots with no circle border), `PodiumBoard` (animated Lottie trophy/silver/bronze awards + corrected heights), and host kick (`DELETE /games/live/runs/{run_id}/participants/{participant_id}`).
  - `frontend/src/features/nebula/ShareDeckModal.tsx` — shared 4-mode share modal with clipboard fallback for non-HTTPS origins.
  - `frontend/src/features/nebula/simUrls.ts`, `SimulatorPickerModal.tsx`, `DroneStandaloneSim.tsx`, `RoverMathSim.jsx` (+ `rover-math.css`), and `frontend/public/nebula-sims/` — standalone embeds for Arcade, RocketLab 3D, SatKit 3D, Water Rocket 3D, DroneBench phases, Hardware Protocol Labs, LMS Book Sandboxes (`standalone=1`), and all 13 Rover Math interactives.
- **Editor Shell (M2/M3):** 80-step Undo/Redo, auto-save with automatic single-retry version-conflict sync, clipboard image paste (`Ctrl+V` / `Cmd+V` with natural aspect-ratio sizing), File export menu + AI JSON & PPTX/PDF append, Share button in top bar, full 8-kind question inspector, floating contextual toolbar, Grid View light-table, Pick Slides multi-select (`Present picked` via `?slides=...` + `New deck from picked`), and `@dnd-kit` drag-to-reorder left rail.
- **Portal Panels:**
  - `frontend/src/components/nebula/CohortPresentationsPanel.tsx` (mounted in `pages/admin/CohortDetail.tsx`, portalized modal).
  - `frontend/src/components/nebula/SessionPresentationsPanel.tsx` (mounted in `pages/instructors/SessionDetail.tsx` and `pages/admin/SessionDetail.tsx`, portalized modal).
- **Sidebar Nav:** Added `Nebula` to Ops, Admin, Instructor, Org Admin/Coordinator (`/organization/nebula`), and Org Instructor (`/organization/nebula`).

---

## 5. Planned Next Milestones

- **M4:** Redis WS editor presence & slide soft-lock, version history restore, `/learn` student Mission Poster mode.
