# Internship Request/Letter Domain

Back to [`HANDOFF.md`](./HANDOFF.md).

> Status: verified 2026-09-17 against `routers/internship.py`, `models/internship.py`,
> `services/internship/{approval,allowed_role_requests,ref_number}.py`, the intern-application hooks
> in `routers/admin/applications.py` and `routers/instructors/admin.py::review_applicant`, and the
> frontend (`PersonalDocuments.tsx`, `RoleRequests.tsx`, `Applications.tsx`,
> `components/InternshipLetterFields.tsx`). This doc was already accurate in detail; this pass found
> no incorrect claims — only additions (a gotchas section) and softened one unverifiable specific
> number. Cross-link to `HANDOFF_INSTRUCTORS.md` §"In-app contract signing" still resolves — that
> section still exists there.

Not the interns kanban domain ([`HANDOFF_INTERNS.md`](./HANDOFF_INTERNS.md) — projects, epics,
tasks, teams — a completely different bounded context that just happens to share the word
"intern"). This is the HR-side pipeline: a person requests the `intern` role, an admin reviews
and approves, an internship letter is generated and signed in-app — mirrors the instructor
contract-signing flow closely (`HANDOFF_INSTRUCTORS.md` §"In-app contract signing").

Added 2026-08-20 alongside `scripts/bulk_import_interns.py` (bulk-onboarded 76 historical interns
from a sheet — data only, no letter, since they'd already started; see that script's own
docstring).

## Roles and permissions

- **Any authenticated user** whose current role is allowed to request `intern` (today: just
  `instructor`, via `services/internship/allowed_role_requests.py`'s `ALLOWED_ROLE_REQUESTS` dict
  — deliberately a plain allowlist, not a schema constraint, so a future direction like
  `intern -> instructor` is one dict entry + an approval side-effect handler, no migration) can
  `POST /me/role-requests`. Frontend: the "Apply for Internship" card on
  `pages/shared/PersonalDocuments.tsx`, shown only when the allowlist covers the active role.
- **`admin`** — reviews the queue (`GET /admin/role-requests`), approves (sets the internship
  letter's salutation, supervisor name/email/phone, and can override the requester's
  city/duration/hours/ref-number/start-date) or rejects. `activity_description` is **not** an admin
  field at all — every internship letter to date reads "research and development", so it's a fixed
  constant (`components/InternshipLetterFields.tsx::emptyInternshipApprove`), never shown or
  editable in the UI (still a real field on `InternshipApprove`, just always sent as that value).
  Salutation aside, the remaining approve-form defaults are pre-filled from the reference letter
  (Amna Khairi's) — supervisor Mr. Abdullah AlSalmani, 40 hours/week — since that's who signs off
  on essentially every internship letter today; still fully editable per request. Can also render a
  read-only PDF preview of the letter before committing (`POST
  /admin/internship-letter/preview` — see "Letter preview" below). Frontend:
  `pages/admin/RoleRequests.tsx`, linked from the admin dashboard with a pending-count badge.
- **`intern`** (role granted on approval, added to whatever roles the user already held — never
  replaces them) — views and signs their own internship letter. `GET /intern/internship-letter`,
  `POST /intern/internship-letter/sign`. Frontend: the "Internship Letter" section on the same
  shared `PersonalDocuments.tsx` page everyone else uses — not a separate page.

## Key flows

### Request -> approve -> letter -> sign

`RoleRequest` (`target_role`, `details` JSONB — university ID, preferred city, requested start
date/duration) starts `pending`. Admin approval (`routers/internship.py::approve_role_request`)
dispatches on `target_role` — today only `"intern"` has a handler
(`services/internship/approval.py::approve_internship`), which:

1. Grants the `intern` role if not already held (reassigns the array, doesn't append in place —
   same SQLAlchemy gotcha as `onboard_application` in the instructors domain).
2. Creates/updates `InternProfile` from the admin's approval-time input — city/duration/hours/
   supervisor/ref-number/start-date all admin-overridable (fully editable per request, not just
   applicant-supplied), falling back to the requester's own `details` for city/duration when the
   admin doesn't override, and to the auto-resolve rule below for start date (see "Start date
   resolution").
3. Allocates a reference number (`services/internship/ref_number.py`) — format `N/YYYY`,
   auto-incrementing per calendar year, row-locked, admin-overridable (override to `Y` and the
   next auto-number in that year becomes `Y + 1`; rolls over to `1` on the first approval of a new
   year). Lazily seeded per year from the highest `ref_number` already on `intern_profiles`, which
   is what lets the bulk-imported historical rows (whatever the highest imported ref number for that
   year happens to be) and this counter coexist without a separate seeding step.
4. Generates the unsigned letter (`services/documents/internship_letter.py` — docxtpl fills
   `app/static/templates/docx/internship_letter.docx` -> LibreOffice -> PDF, same technique as
   `services/documents/contract.py`, including the anchored-signature-image trick), uploads to the
   `internship-letters` bucket, emails the intern.
5. Freezes `letter_date` (the printed `Date:` field) at first-generation time — same
   `instructor_since` convention as the instructor contract; it must never drift to `today()` on a
   later re-render (e.g. at signing).

The intern signs in-app (`SignaturePad`, same component instructors use for their contract) —
backend re-renders the full letter from the frozen `InternProfile` fields (including `salutation`/
`supervisor_title`, persisted specifically so the re-render reproduces identical text rather than
going blank — nothing in the schema captures gender/title anywhere, so these are admin-typed at
approval and stored, not inferred), adds the intern's signature the same anchor-clone way
`contract.py` adds the facilitator's, stores the signed PDF, emails it back with a welcome-aboard
message.

### Public application path

`POST /apply/intern` (`routers/apply.py`) collects the same internship fields (university ID,
preferred city, requested start date/duration) alongside the rest of the application, under fixed
keys in `Application.answers` — same key names `RoleRequest.details` uses, so
`services/internship/approval.py::resolve_internship_request_fields` (the "admin's override wins,
otherwise fall back to what was requested" logic) is shared verbatim across all three entry
points, not reimplemented per path.

Two paths from there, both admin-driven, both converging on the same `approve_internship()` call
— just triggered at different moments:

**Path 1 — direct approve** (`POST /admin/applications/{id}/approve`,
`routers/admin/applications.py::approve_application`). When `app.role == "intern"`, the request
body must also carry the internship-letter fields (400 if missing) — admin fills them in the same
click that approves the account, and the letter generates immediately, in that same request.

**Path 2 — send to instructor onboarding** (`POST /admin/applications/{id}/onboard`
-> `PUT /instructors/admin/applicants/{id}/review`, status `approved`). An intern application can
be routed into the instructor pipeline instead (pre-existing mechanism, `also_grant_role` on
`ApplicantProfile`). Since 2026-08-20, `onboard_application` also requires the internship-letter
fields at that point (admin fills them in when sending to onboarding, not later) and stashes them
— merged with the applicant's own submitted university ID/city/start-date/duration — on
`ApplicantProfile.pending_intern_details`. **Deliberately not resolved yet**: `ref_number` and
`letter_date`. When the instructor pipeline later finishes
(`routers/instructors/admin.py::review_applicant`, the `also_grant_role == "intern"` branch),
those pending details are replayed straight into `approve_internship()` automatically, in the same
request that grants the role — no second admin click, and the ref number/date resolve fresh at
that actual approval moment, not whatever they would have been at send-to-onboarding time. If
`also_grant_role == "intern"` but `pending_intern_details` is empty (an `ApplicantProfile` built
some other way, e.g. seeded directly), the role is still granted exactly as it always was — no
letter, no crash; this only activates the flow it was built for.

Frontend: `pages/admin/Applications.tsx`'s `ApplicationDetailDialog` shows the same
`InternshipLetterFields` component (shared with `RoleRequests.tsx` — `components/
InternshipLetterFields.tsx`) whenever `app.role === "intern"`, required before either the Approve
or Send-to-Onboarding button enables, with a note explaining the ref-number/date timing
difference between the two paths.

### Start date resolution

Boss spec (2026-08-20): admin can always override the start date (`InternshipApprove.
start_date_override`, all three entry points) — when left unset it auto-resolves
(`services/internship/approval.py::resolve_start_date`, a pure function, unit tested in
`tests/services/test_internship_start_date.py`) against what was actually requested and the real
approval moment:

- Approval happens **on or before** the requested date -> the requested date, exactly as asked.
- Approval happens **after** the requested date -> the day *after* approval (not the approval date
  itself, and not the stale requested date — the person can't start retroactively).
- Nothing was ever requested and no override -> whatever the profile already had (unaffected by a
  re-approval), or the approval date itself for a genuinely first-time resolution.

This is what makes Path 2's deferred-until-instructor-onboarding-completes design (above) actually
correct: the requested date travels through `pending_intern_details` untouched, and gets compared
against **whenever `review_applicant` actually runs** — which could be weeks after send-to-
onboarding — not against the date the request was originally made. Covered end-to-end (both
branches) in `tests/routers/admin/test_intern_application_letter.py`.

The "Start date override" input on all three review forms shows the requester's own date by
default (rather than a blank picker) so the admin can see at a glance what will be used — but this
is display-only: the underlying `start_date_override` field stays unset until the admin actually
edits it, so the auto-resolve rule above still runs normally (including the day-after-approval
case) unless they deliberately change the value.

### Letter preview

`POST /admin/internship-letter/preview` (`routers/internship.py`, admin-only) renders the letter
PDF from whatever's currently in the approve form — same `generate_internship_letter_pdf()` call
the real approve/onboard/self-apply paths use, same `resolve_start_date()` logic (using today as
the approval date) — but writes nothing: no `InternProfile`, no role grant, no email, and critically
no ref number consumed (`services/internship/ref_number.py::peek_next_ref_number` reads the
counter without locking or incrementing it, so clicking Preview repeatedly never skips numbers in
the real sequence). The "Preview Letter" button lives inside the shared `InternshipLetterFields`
component itself, shown whenever the caller passes an `internName` prop (all three review
surfaces do). Opens the rendered PDF in a new tab.

`duration_weeks` gets the same "admin override wins, else fall back to what was requested"
treatment `resolve_internship_request_fields` applies for the real approve flow — the preview
request also carries `requested_duration_weeks` (same fallback pattern the "Start date override"
field's UI already used) since an admin who hasn't typed a duration yet should still see the
applicant's real number in the preview, not 0.

## Gotchas

- **The role grant reassigns the array rather than appending in place**
  (`services/internship/approval.py:92-93`, `approve_internship`: `user.roles = list(user.roles or
  []) + [UserRole.intern]`) — same SQLAlchemy change-tracking gotcha called out for
  `onboard_application` in the instructors domain: mutating `user.roles` with `.append()` wouldn't be
  seen as a change by SQLAlchemy's ORM, so it must be reassigned.
- **`activity_description` has no admin-facing form field at all** (`components/
  InternshipLetterFields.tsx:10-16`) — it's hardcoded to `"research and development"` in
  `emptyInternshipApprove()` and never rendered, even though `InternshipApprove.activity_description`
  is a real, independently-settable field on the schema. A future direction change (real activities per
  intern) needs a form field added here, not just a schema/backend change.
- **`resolve_internship_request_fields` never overrides `start_date`**, even when
  `approve.start_date_override` is set (`services/internship/approval.py:41-44`, explicit in the
  docstring) — it always returns the raw *requested* date, because `resolve_start_date()` downstream
  needs both the requested date and the override to apply the day-after-approval rule. Reading just
  this function in isolation can look like a bug (override being ignored); it isn't — check
  `approve_internship()`'s call to `resolve_start_date()` too.
- **The "Start date override" field defaults to showing the requester's date but is NOT actually
  set** (`routers/internship.py` docstring @ "Start date resolution" section above) — the underlying
  `start_date_override` stays `None` until the admin edits the field, so the auto-resolve rule still
  runs. Don't assume a populated-looking date input means an override is active.
- **`peek_next_ref_number` can drift under concurrent approvals** (`services/internship/ref_number.py:46-48`,
  explicit in the docstring) — it reads the counter without locking, purely for the preview PDF. This
  is fine (cosmetic only) but don't repurpose it for anything that needs a guaranteed-correct number.
- **Path 2's `pending_intern_details` silently no-ops if empty** (`routers/instructors/admin.py`,
  the `also_grant_role == "intern"` branch) — an `ApplicantProfile` built some other way (e.g. seeded
  directly, not through `onboard_application`) still gets the `intern` role granted with no letter and
  no crash. Don't assume every `also_grant_role == "intern"` approval produces an internship letter.
- **`GET /intern/internship-letter` and `POST /intern/internship-letter/sign` both use `require_intern`**,
  the same dependency the *interns kanban* domain's `/interns/intern/*` routes use
  (`app/core/dependencies.py`: `require_intern = RequireRole(["intern", "leader"])`) — it also passes
  a `leader` from the *other* domain. That's almost certainly harmless here (a kanban team leader who
  also happens to hold the HR `intern` role would just see their own letter), but it's a shared
  dependency object, not something this domain defines itself.

## Main DB tables

| Table | What it holds |
|---|---|
| `role_requests` | Generic "existing user requests an additional role" — `target_role`, `details`/`resolution` JSONB, status, admin review fields |
| `intern_profiles` | 1:1 intern record: ref number, university ID, department (doubles as the letter's activity description), start date, duration/hours, work city, supervisor, letter paths + signature + frozen `letter_date` |
| `internship_ref_counters` | One row per year, backs the auto-incrementing ref number |
| `applicant_profiles.pending_intern_details` | Path 2 only — the internship-letter fields admin filled in at send-to-onboarding time, replayed automatically once instructor onboarding is approved |
| `apply_questions` | Custom form questions with per-source `source_rules` (`hidden \| optional \| required`), `config` (including `file_upload` template metadata), and `condition` (`question` + `applicant_age`) |
| `user_prompt_state` | One-time prompt tracking (`prompt_key`, `first_shown_at`, `answer`, `completed_at`) for the Learn student internship interest popup & Joyride guide |

## Key files

| Area | Backend | Frontend |
|---|---|---|
| Request/review/sign | `routers/internship.py`, `services/internship/{approval,ref_number,allowed_role_requests}.py`, `schemas/internship.py`, model `models/internship.py`, `models/user_prompt_state.py` | `pages/shared/PersonalDocuments.tsx` (apply + sign), `pages/learn/components/{ApplyAsInternModal,InternshipInterestPrompt}.tsx`, `pages/admin/RoleRequests.tsx` (review), `api/internship.ts` |
| Public application & form builder | `routers/apply.py`, `core/apply_config.py`, `services/apply_form_config.py`, `routers/admin/applications.py`, `routers/instructors/admin.py::review_applicant` | `pages/admin/Applications.tsx`, `components/apply/{CustomQuestionsFields,ApplicationLivePreview,ApplicationFootprintPanel}.tsx`, `lib/applyConditionEvaluator.ts`, `components/InternshipLetterFields.tsx` |
| Letter generation | `services/documents/internship_letter.py`, template `static/templates/docx/internship_letter.docx` | — |
| Bulk import (historical) | `scripts/bulk_import_interns.py` | — |
