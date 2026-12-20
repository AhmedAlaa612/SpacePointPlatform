# Developer Ticketing — Conversation Handoff

This document records the workflow decisions and implementation changes made during the developer-ticketing conversation. For the current technical inventory and API reference, see [HANDOFF_DEV_TICKETING.md](./HANDOFF_DEV_TICKETING.md).

## Product decisions

- Developers can submit feature tickets directly from the developer backlog's **New Ticket** flow. The shared launcher does not need to expose feature requests to developers.
- Submitted tickets stay separate from the developer's Work board. Tickets are not in the working queue until a developer moves them there.
- Queue and In Progress remain distinct. Developers and admins can manually reorder the queue.
- Clarification is a message/flag, not a workflow gate.
- Developers can move tickets to any lifecycle stage and choose the next stage after a review decision.
- A review decision updates the review result and feedback, but leaves the ticket in **Under Review**. The developer moves it afterward.
- Review-state border colors apply only while the ticket remains Under Review; moving the ticket clears the review border treatment.
- Comments appear in one chronological thread. Each comment has a Public/Internal audience label.
- Visibility is an access-control decision. Only admins can change it after submission.
- Expected-by dates should be visible in ticket lists and cards as plain text, not a chip.
- Resolution messages and resolution files are distinct from request/development content. Developers/admins can edit the resolution after the ticket is resolved and manage its resolution files.
- The admin tracker belongs as a sub-tab in `/dev/backlog`, not as a separate sidebar entry or route.
- Do not add a ticket launcher to the Judge header.
- Defer the Portal Docs Wiki and other unrelated Phase 2 surfaces until requested.

## Work completed

### Ticket workflow and detail views

- Added the separate Submitted and Work board/list views while keeping the `/dev/backlog` route.
- Added developer/admin stage movement to any lifecycle stage, including stage-specific priority, reviewer/note, and resolution-message requirements.
- Changed review decisions to retain the Under Review stage. The developer chooses the next stage manually.
- Scoped review colors to Under Review and made the drawer choose the Review tab only while in that stage.
- Unified comments into one thread with Public/Internal labels.
- Added Expected by as plain emphasized text on cards and as a list column.
- Fixed a conditional-hook ordering issue in the developer ticket drawer.
- Kept post-submission visibility changes admin-only.
- Kept resolution messages separate from activity comments and made the resolution editable by developers/admins after resolving.

### Attachments

- Supported selecting and uploading multiple attachments.
- Kept request/development attachments separate from resolution attachments with a dedicated `is_resolution` field.
- Added resolution-file upload in the resolve workflow and allowed developers/admins to add or remove resolution files after resolving.
- Resolution files are displayed with the resolution in both developer and requester views. Original request/development attachments remain in the request-file view.
- The total attachment cap remains 100 MB per ticket.

### Admin tracker

- Reused the existing admin-only `GET /dev-tickets/admin-tracker` API.
- Added an **Admin Tracker** sub-tab to `/dev/backlog`, visible to admins only. It displays Clarification Needed, Pending Review, and Resolved columns, with refresh/load-more controls and the existing ticket detail drawer.
- Removed the separate `/admin/dev-tracker` route and sidebar item.

## Relevant files

- [Backlog.tsx](../frontend/src/pages/dev/Backlog.tsx) — Submitted/Work/Admin Tracker tabs and developer backlog.
- [AdminTrackerTab.tsx](../frontend/src/components/dev/AdminTrackerTab.tsx) — admin-only tracker columns.
- [TicketDetailDrawer.tsx](../frontend/src/pages/dev/TicketDetailDrawer.tsx) — developer actions, review, resolution editing, and attachments.
- [ReporterTicketDetailDrawer.tsx](../frontend/src/pages/shared/ReporterTicketDetailDrawer.tsx) — requester resolution view and resolution files.
- [TicketCard.tsx](../frontend/src/components/dev/TicketCard.tsx) — backlog card and review-border behavior.
- [tickets.py](../backend/app/services/dev_tickets/tickets.py) — ticket workflow, review decisions, and serialization.
- [engagement.py](../backend/app/services/dev_tickets/engagement.py) — comment and attachment services, including resolution permissions.
- [tickets.py](../backend/app/routers/dev_tickets/tickets.py) — ticket and attachment routes.
- [dev_tickets.py](../backend/app/schemas/dev_tickets.py) — ticket and attachment API schemas.
- [engagement.py](../backend/app/models/dev_tickets/engagement.py) — ticket attachment model.
- [devTickets.ts](../frontend/src/types/devTickets.ts) — frontend ticket/attachment types.
- [devTickets.ts](../frontend/src/api/devTickets.ts) — frontend ticket API wrappers.
- [test_dev_tickets.py](../backend/tests/test_dev_tickets.py) — focused ticketing behavior tests updated/added during implementation.

## Migrations and validation

- The dedicated resolution-message migration `s9b0c1d2e3f4` was applied earlier in the work.
- The resolution-attachment migration `t0c1d2e3f4a5` adds `dev_ticket_attachments.is_resolution`. `alembic upgrade head` completed successfully during the conversation.
- The user requested quick iteration and explicitly asked not to run tests, type checks, or builds. Those checks were not run for the subsequent changes.

## Deferred / not in scope yet

- Portal Docs Wiki reader/editor, media API/UI, and Markdown sanitization.
- AdminHub pulse card.
- Dedicated `/operations/requests` tracker.
- Wiki references linked to resolved tickets.
- Multiple reviewers; the current implementation intentionally keeps the existing single-reviewer behavior.
- Judge-header ticket launcher.

## Suggested continuation

Continue from the current working tree. Preserve the decisions above, especially the user’s clarified flow and the separation between request/development attachments and resolution files. Before running any verification, ask because the user previously requested no tests, type checks, or builds while making rapid edits.
