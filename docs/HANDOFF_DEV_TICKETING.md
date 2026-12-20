# SpacePoint — Developer Role, Technical Ticketing & Portal Docs Wiki

**Status (2026-12):** Developer role, ticketing + time-tracking schema, Ops general visibility & Ops/Admin reviewers, Boss "Now & Next" Overview, wide 2-column Ticket Sheet, inline media previews, hardened Markdown (`DOMPurify`), and the full Portal Docs Wiki (`/portal-docs` + `/docs`) are shipped.

**Deferred:** `AdminHub` pulse card, standalone `/operations/requests` route (replaced by `/my-tickets` General tab for Ops), and judge-header ticket launcher.

---

## 1. Backend

### 1.1 Role & Auth
- `UserRole.developer` added in `backend/app/models/enums.py`; Alembic migration `o5d1e2f3a4b5_add_developer_role.py` (autocommit `ALTER TYPE user_role ADD VALUE 'developer'`).
- `require_developer = RequireRole(["developer"])` in `backend/app/core/dependencies.py` (admin passes via superuser bypass, matching the rest of the app).
- `frontend/src/lib/roleHome.ts`: `developer` home is `/dev/backlog`.

### 1.2 Tables (migration `p6e2f3a4b5c6_dev_tickets_and_portal_docs.py`)
Ticketing (`backend/app/models/dev_tickets/`):
- `dev_tickets` — `ticket_number` (`DEV-0001` from `MAX(ticket_number)+1` inside the insert), `type` (`problem` / `feature` / `task`), `status` (`submitted` / `queue` / `under_dev` / `under_review` / `resolved`), `priority` (`low` / `medium` / `high` / `urgent`), `visibility` (`general` / `private`), `department` (default `'tech'`), `delegated_from_ticket_id` (nullable future seam), reporter snapshot (`reporter_user_id`, `reporter_role`, `reporter_name`), `title`, `description`, `labels` (JSON), `queue_position`, dates (`needed_by_date`, `expected_date`), `needs_clarification`, review fields (`review_state`, `review_feedback`, `reviewer_user_id`, `review_request_note`, `reviewed_by_user_id`, `reviewed_at`), `resolved_by_user_id`, `resolved_at`, `resolution_message`, `context_meta` (JSON), `attachment_used_bytes`, timestamps.
- `dev_ticket_assignees` — multi-assignee join (`ticket_id`, `user_id`, `assigned_at`).
- `dev_ticket_comments` — `is_internal` flag; internal comments are only visible/created by developers and admins, and never notify the reporter.
- `dev_ticket_attachments` — storage `bucket` (`"documents"`) + `path` (`dev-tickets/{ticket_id}/{uuid}_{name}`), optional `comment_id`, `file_name`, `content_type`, `size_bytes`, `uploaded_by_user_id`, and `is_resolution` to keep resolution files separate from request/development files. Total cap **100 MB per ticket** enforced against `SUM(size_bytes)`.
- `dev_ticket_reads` — per-user `last_read_at` (unread + read receipts).
- `dev_ticket_time_entries` — manual editable time buckets per ticket (`category_label`, `minutes > 0`, `logged_by_user_id`), unique on `(ticket_id, category_label)`. Defaults seeded via API: `Planning`, `Design`, `Coding`, `Testing`, plus any custom categories logged.

Portal docs (`backend/app/models/portal_docs/`):
- `portal_docs_categories`, `portal_docs_articles`, `portal_docs_media`, `dev_ticket_doc_links`.

Follow-up migrations add optional attachment labels (`q7e8f9a0b1c2`), ticket priority/reviewer workflow fields (`r8a9b0c1d2e3`), the dedicated resolution message (`s9b0c1d2e3f4`), resolution attachment scoping (`t0c1d2e3f4a5`), and `dev_ticket_time_entries` (`u1d2e3f4a5b6`).

### 1.3 Router — `backend/app/routers/dev_tickets/tickets.py` (`/dev-tickets`)
Static routes are registered before `/{ticket_id}`:
- `POST /dev-tickets` — create. Roles: `problem` any role; `feature` operations / admin / developer; `task` developer / admin. Private visibility, labels, assignees: developer/admin only. Assignees are optional for general tickets; private tickets require at least one assignee (admin-created private tickets without one return 400; developer-created private tickets without one auto-assign the creator). General tickets are visible to all developers even when assigned; private tickets are visible only to assignees (plus admin). `reporter_role` is validated against the user's actual roles. Public reporter-visible create events notify developers/admins.
- `GET /dev-tickets/mine` — optional `scope=mine|general` (`general` lets `operations` / `developer` / `admin` browse all general portal requests & updates alongside their own).
- `GET /dev-tickets/unread-summary` — `{ my_tickets_unread, my_tickets_needs_clarification, board_unread }` (`board_unread` only computed for dev/admin).
- `GET /dev-tickets/board` — 5 status columns, `column_limit` default 20 (max 100), per-column `total` + `has_more`. Filters: `scope` (`all` / `general` / `mine` / `my_private` / `developer_id` + `developer_id`), `type`, `status`, `label`, `q`.
- `GET /dev-tickets/paged` — standard `PaginatedResponse` for the List view (20/50/100); `exclude_status=submitted` keeps Submitted separate from the Work list.
- `GET /dev-tickets/pulse` — resolved today / this week / this month split by type + under-dev items (with `priority` & `last_activity_at`) + SQL-aggregated `time_breakdown_this_month`, `time_logged_tickets_this_month`, `time_total_minutes_this_month` across resolved tickets in the current month, optional `developer_id`.
- `GET /dev-tickets/admin-tracker` — `require_admin`; returns `under_dev`, `queue`, `clarification_needed`, `pending_review`, and `resolved` columns (default 20 items per column, max 100).
- `GET /dev-tickets/developers` — active developers.
- `GET /dev-tickets/reviewers` — active `admin` and `operations` users.
- `GET /dev-tickets/time-categories` — default categories (`Planning`, `Design`, `Coding`, `Testing`) merged with distinct custom labels in `dev_ticket_time_entries`.
- `POST /dev-tickets/queue/reorder` — reorder `queue` tickets (`{ ticket_ids: [...] }`).
- `GET /dev-tickets/{id}` — ticket detail (visibility enforced; 404 when not visible; includes `time_entries` & `total_logged_minutes` for dev/admin; exposes `review_request_note` to assigned reviewers and `operations` on general tickets).
- `PATCH /dev-tickets/{id}` — dev/admin management: priority, title, description, labels, needed_by / expected dates, `needs_clarification`, assignees, linked article ids, and `resolution_message` edits for resolved tickets. Visibility changes are admin-only. Labels never auto-move status.
- `PUT /dev-tickets/{id}/time-entries` — `require_developer`; atomically replaces manual time entries for a ticket.
- `POST /dev-tickets/{id}/workflow` — dev/admin can move a ticket directly to any lifecycle stage. Moving to Queue requires a priority, Under Review requires an active `admin` or `operations` reviewer and note, and Resolved requires a resolution message.
- `POST /dev-tickets/{id}/request-review` — legacy dev/admin route; the detail UI uses the workflow action route so review requests include an assigned reviewer and note.
- `POST /dev-tickets/{id}/review` — assigned active `admin` or `operations` reviewer when one is set; legacy unassigned tickets retain the reporter/admin review rules. Body `{ decision: "approved" | "changes_required", feedback_note }`. Sets `review_state`, feedback, reviewer, and timestamp; appends `changes-required` label on request-changes; leaves the ticket in `under_review`.
- `GET /dev-tickets/{id}/reads` — read receipts.
- `POST /dev-tickets/{id}/read` — mark read (upsert).
- `POST /dev-tickets/{id}/comments` — public or internal (`is_internal` requires dev/admin). `operations` users can post public comments on visible `general` tickets. Reporter replies (and ops replies on ops-reported general tickets) clear `needs_clarification` and are allowed even on resolved tickets.
- `POST /dev-tickets/{id}/attachments` — multipart `file`, optional `comment_id`; `is_resolution=true` is developer/admin-only and allowed while the ticket is `under_dev`, `under_review`, or `resolved`. `operations` users can attach non-resolution files to visible `general` tickets. 100 MB total per-ticket cap.
- `GET /dev-tickets/{id}/attachments/{attachment_id}/download` — streamed download with safe headers (`X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`); optional `?inline=true` returns `Content-Disposition: inline` for `image/*`, `video/*`, and `application/pdf`.

### 1.3b Portal Docs Router — `backend/app/routers/portal_docs.py` (`/portal-docs`)
- `GET /portal-docs/categories` (with visible article counts aggregated in SQL), `POST / PATCH / DELETE /portal-docs/categories` (`require_developer`).
- `GET /portal-docs/articles` (`category_id`, `q`, `status`, `role`; visibility enforced: dev/admin see all incl. drafts; others see only `published` where `is_all_roles = true` OR role overlaps `visible_roles`).
- `POST /portal-docs/articles`, `GET /portal-docs/articles/{slug_or_id}`, `PATCH / DELETE /portal-docs/articles/{article_id}` (supports `ticket_ids` sync to `dev_ticket_doc_links`).
- `POST /portal-docs/articles/{article_id}/media`, `DELETE /portal-docs/articles/{article_id}/media/{media_id}` (`100 MB` per file, `250 MB` per article).
- `GET /portal-docs/articles/{article_id}/media/{media_id}/file` (inline for `image/*`, `video/*`, `application/pdf`; `?download=true` forces attachment; `X-Content-Type-Options: nosniff`).

Services live in `backend/app/services/dev_tickets/` (`common.py`, `tickets.py`, `queries.py`, `engagement.py`). Schemas in `backend/app/schemas/dev_tickets.py`.

### 1.4 Visibility, unread & review decisions
- Visibility: admin sees all; developer sees general + own reported + assigned private; operations sees all general + own reported; every other role only sees tickets they reported (404 otherwise).
- Unread: comments by others newer than the viewer's `DevTicketRead.last_read_at` (all unread when no read row); internal comments excluded for non-internal viewers.
- Visibility is an access-control decision, not a developer workflow action. Only admins can change visibility after submission.
- Clarification is a message/flag, not a gate. A missing reporter reply never blocks queueing, development, review, or resolution.
- Review decisions change only the review state and feedback, not the ticket stage. The developer sees the decision and chooses the next stage; review tint applies only while the ticket remains `under_review`, then returns to the normal border after the developer moves it.
- Resolution text is stored in `resolution_message`, separately from the activity conversation; developers/admins can edit it on resolved tickets. Files marked `is_resolution` appear only with that resolution, not in the request/development file list, and developers/admins can add or remove them.
- Reviewer assignment lives on `dev_tickets` (no separate reviewer table); the workflow picker selects an active admin, who is notified with the private review note.
- Notification deep links are resolved **per recipient** in the worker: developers/admins get `/dev/backlog?ticket={id}`, all other roles get `/my-tickets?ticket={id}`.

### 1.5 Worker & notifications
- `backend/app/workers/tasks/dev_tickets.py` — `notify_dev_ticket_job` (+ inline fallback in `backend/app/workers/settings.py::safe_enqueue` when Redis is unavailable); registered in `backend/app/workers/main.py`.
- Events: submitted, reporter reply, public dev/admin comment (emailed to reporter), internal comment (in-app only to other assignees), clarification requested (reporter email), review assigned (selected reviewer), review requested (reporter), review decision (developers/assignees), assigned, resolved.
- `dispatch_event` never raises; per-recipient commit/email isolation.

### 1.6 Tests
- `backend/tests/test_dev_tickets.py` — tests cover submission guards, numbering, private isolation, internal comment/attachment isolation, resolution attachment scoping, review authority + developer-controlled stage changes, admin-only visibility changes, dedicated resolution messages, reporter reply clearing clarification / replying on resolved, 100 MB cap, unread + read receipts, pulse, queue reorder, linked articles/labels/paged, and worker copy/deep links.
- `backend/tests/conftest.py` adds `ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'developer'` in the test engine fixture.
- `backend/app/main.py` lifespan imports the new model modules, adds the developer enum DDL, includes the new tables in the `create(checkfirst=True)` fallback loop, and mounts `dev_tickets_router`.

---

## 2. Frontend (Phase 1)

### 2.1 Role wiring
- `frontend/src/types/shared.ts` — `developer` in the `Role` union + `ROLE_LABEL` (`"Developer"`).
- `frontend/src/lib/roleHome.ts` — `developer → /dev/backlog`.
- `frontend/src/components/layout/Sidebar.tsx` — `Dev Backlog` in `ADMIN_NAV_ITEMS`, `DEV_NAV_ITEMS` for developer, `/dev` domain title `"Dev"`, `profileTo` for developer, launcher mounted in desktop header, mobile header, and `ApplicantShell` desktop + mobile drawer.
- `frontend/src/pages/admin/Users.tsx` — `developer` added to `ALL_ROLES` + role badge map.
- `frontend/src/router.tsx` — guarded `/dev` layout (allows `developer` or `admin`, mirrors `requireAdminRole`) with child `/dev/backlog` (`validateSearch: { ticket? }`), plus top-level authenticated `/my-tickets` (`validateSearch: { ticket? }`) for every shell.

### 2.2 Shared components (`frontend/src/components/dev/`)
- `TicketLauncherMenu.tsx` — single LifeBuoy icon button next to `TutorialLauncherMenu` in all shells (portal `AppShell`, `ApplicantShell`, `/learn` sidebar + mobile tab bar). Popover items: **Report a Problem** (all roles), **Request a Feature** (operations/admin only), **My Tickets** (all roles, unread badge). Unread badge on the launcher button itself (`my_tickets_unread + board_unread`). Polls `/dev-tickets/unread-summary` every 60s.
- `CreateTicketModal.tsx` — type preset, title, description, multi-select assignees (dev/admin) with Private checkbox (checked = only assignees can see it, requires at least one assignee; unchecked = all developers can see it while assignees own the work), needed-by date, up to 100 MB attachments (uploaded after create), auto-captures `context_meta` (`page_url`, `active_role`, `user_agent`, `viewport`, `platform`, `captured_at`), sends `reporter_role` = active role.
- `TicketCard.tsx` — board card with stroke precedence, unread left accent bar + primary comment count badge, `DEV-xxxx` monospace, type/priority pills, lock icon for private, dates, labels, assignees, comment/attachment/doc-link counts with `tabular-nums`, queue reorder controls (`ArrowUp` / `ArrowDown`). Reporter role remains stored as metadata, not primary card content.
- `PulseStrip.tsx` — Resolved Today / This Week / This Month (Problems / Features / Tasks split) + Under Dev count card (click switches List view to `status=under_dev`); driven by the toolbar's single admin developer filter.
- `ticketUtils.ts` — error extraction, date/byte formatting, `STATUS_PILL_CLASS`, `roleLabel`.

### 2.3 Pages
- `frontend/src/pages/dev/Backlog.tsx` (`/dev/backlog`) — Submitted is a separate triage view; Work board shows only Queue, Under Dev, Under Review, and Resolved. The route remains `/dev/backlog` (there is no `/intake` route). Queue reorder sends the loaded queue sequence to `POST /dev-tickets/queue/reorder`; list view respects the selected Submitted/Work view and includes an Expected by column.
- `frontend/src/components/dev/AdminTrackerTab.tsx` — admin-only **Overview** sub-tab on `/dev/backlog` showing `PulseStrip` (with resolved time breakdown bar), **Working On Right Now** (`under_dev`), reorderable **Up Next Queue** (with click-to-cycle priority), **Pending Review**, **Clarification Needed**, and **Recently Resolved**.
- `frontend/src/pages/dev/TicketDetailDrawer.tsx` — wide 2-column Ticket Sheet (`max-w-5xl`, no 5-tab maze): sticky header with contextual next-step CTA + `Create & Link Doc` + stage overflow menu; left column with spotlight banners (`Clarification Needed`, `Under Review`, `Resolved`), Request + 1-click upload + inline media preview, and unified Activity & Discussion composer (with inline `Needs clarification` checkbox); right properties rail with Status, Priority cycling, `Expected by`, Assignees, Reviewer, Visibility (admin-only), Labels, Linked Docs picker, manual **Time Logged** category editor, and collapsible Read Receipts.
- `frontend/src/pages/shared/MyTickets.tsx` (`/my-tickets`) — for `operations`/`developer`/`admin`, shows `All General`, `My Requests`, `Needs Action`, `Resolved` (`scope=general`) with prominent `Expected by` dates and linked doc names; for other roles, shows personal tickets.
- `frontend/src/pages/shared/ReporterTicketDetailDrawer.tsx` — matching 2-column stakeholder Ticket Sheet with read-only properties rail (`Expected by`, Reviewer, Linked Docs), inline media previews, review actions for assigned Ops/Admin reviewer, and public discussion.
- `frontend/src/pages/shared/PortalDocs.tsx` (`/docs`) — flat two-pane Documentation Wiki (category sidebar + sanitized Markdown reader with inline video/image/PDF player + direct-on-background creator/editor with role visibility, ticket linking, `Insert structure`, and `Import Markdown` modal). Accessed from `TicketLauncherMenu` (**Support** -> **Documentation**), not the sidebar. Hardened `MarkdownContent.tsx` with `DOMPurify`.
- `frontend/src/components/dev/InlineMediaPreview.tsx` & `TicketAttachmentItem.tsx` — authenticated blob-URL inline `<video>`, `<img>`, and PDF previews with automatic `URL.revokeObjectURL` cleanup.

### 2.4 API & types
- `frontend/src/types/devTickets.ts` — ticket/board/pulse/picker/unread/upload types + status/type labels/order.
- `frontend/src/api/devTickets.ts` — axios wrappers for every endpoint above, including authenticated blob download (`downloadDevAttachmentApi`).

---

## 3. UI Rules Specific to Dev Ticketing (`docs/DESIGN_SYSTEM.md`)
- No amber/yellow anywhere. Unread signal = primary left accent bar (`w-[3px] bg-primary`) + primary count badge on the comment icon; it never consumes the border.
- Stroke precedence on cards/rows while `status === "under_review"`:
  - `review_state === "changes_required"` → `border-rose-500 ring-1 ring-rose-500/30`
  - `review_state === "approved"` → `border-green-600 ring-1 ring-green-600/30`
  - Otherwise → `border-affair ring-1 ring-affair/30`
  - default → `border-border hover:border-primary`
- The wiki reader/editor UI remains deferred. The admin tracker is a sub-tab on `/dev/backlog`; the AdminHub pulse card, `/operations/requests`, and ticket-linked Wiki references remain deferred.

---

## 4. Verification
From `frontend/`:
- `npx tsc -p tsconfig.app.json --noEmit`
- `npx vite build`

From `backend/` (use the Python env that has project deps installed):
- `python -m pytest tests/test_dev_tickets.py -q -p no:warnings`

Note: a bare `pytest` collection currently trips on a pre-existing duplicate test module basename (`tests/routers/sessions/test_pre_session_quiz_importer.py` vs `tests/services/sessions/test_pre_session_quiz_importer.py`); pass `--import-mode=importlib` or target suites directly.

---

## 5. Deferred seams already in place
- Backend: `portal_docs_*` + `dev_ticket_doc_links` tables, `delegated_from_ticket_id`, `department` default `'tech'`, `GET /dev-tickets/reviewers`, and `linked_articles` / `linked_article_ids` on ticket payloads.
- Frontend: `doc_link_count` + `FileText` icon on cards; no `/docs` routes yet. `MarkdownContent.tsx` was left untouched (its colors are deferred with the wiki UI).
