# Business Development Partner & Sales CRM Domain

Back to [`HANDOFF.md`](./HANDOFF.md).

## 1. Architecture Overview

Permanent CRM master records live on SpacePoint's Spine (`organizations`, `contacts`) and `sales_leads`, while external Business Development Partners (`UserRole.bd_partner`) hold temporary, revocable, opportunity-specific locks via `sales_assignments`. Time limits, dynamic pipeline stages, flat default commission % (+ per-assignment rate overrides), Estimator program offerings (`website_estimator_programs`), onboarding curriculum steps, and partner materials are DB-managed. Duplicate checking is manual; handed-off referrals count toward the partner active cap; and a signed Independent Contractor Agreement (`SP-ICA-YYYY-NNN`) plus verified Page 7 compliance documents are mandatory before claiming or submitting leads.

## 2. Roles, Applications & Guards

- **`bd_partner`** (`require_bd_partner` in `backend/app/core/dependencies.py`) — External partner portal at `/partners/*`.
- **`admin` & `operations`** (`require_sales_admin` in `backend/app/core/dependencies.py`) — Business Development admin domain under **Admin sidebar → Business Development (`/bd/*`)**. (`storekeeper` and `coo` are explicitly excluded.)
- **Shared Applications Pipeline (`/apply/bd-partner` & `/admin/applications`):**
  - `bd_partner` uses the shared `ApplyFlow` configurable form and appears in `/admin/applications` alongside other roles (with form field & custom question builder + live preview).
  - Admin can approve directly or click **Send to BD Onboarding** (`POST /admin/applications/{id}/onboard`), which creates the applicant profile (`status="in_progress"`) without granting `bd_partner` yet and notifies them to complete onboarding at `/partners/onboarding`.

## 3. Database Tables & Migrations

- **Migrations:**
  - `e5f1a2b3c4d5_sales_bd_partner_domain.py`
  - `f6a2b3c4d5e6_contractor_agreements.py`
  - `g7b3c4d5e6f7_bd_review_refinements.py`
  - `h8c4d5e6f7a8_bd_onboarding_deadlines.py`
  - `i9d5e6f7a8b9_bd_onboarding_stages.py`
- **Extended existing tables:**
  - `website_estimator_programs`: `show_in_sales` (links Program Estimator catalog to BD Offerings).
  - `organizations`: `website_url`, `website_domain`, `aliases`, `parent_organization_id`, `source`.
  - `contacts`: `source` (`("sales_leads", "primary_contact_id")` registered in `MERGE_FK_REGISTRY`).
  - `commercial_documents`: `sales_lead_id`.
- **New tables:**
  - `sales_partner_profiles`, `sales_onboarding_stages`, `sales_onboarding_items`, `sales_onboarding_stage_states`, `sales_onboarding_submissions`
  - `sales_pipeline_stages`, `sales_resources`
  - `sales_leads`, `sales_lead_offerings` (`estimator_program_id` → `website_estimator_programs.id`), `sales_lead_activities`
  - `sales_assignments` (`uq_sales_assignments_one_ongoing_per_lead`), `sales_assignment_requests`
  - `sales_commissions` (`uq_sales_commissions_commercial_doc_id`)
  - `contractor_agreements`, `contractor_agreement_ref_counters`

## 4. Key Endpoints

- **`/sales/onboarding/*`** & **`/sales/partner` (`/sales/*`)** — Staged onboarding progression (`Stages → Items` with approval-gated stage submission `POST /sales/onboarding/stages/{stage_id}/submit`, `POST /sales/onboarding/items/{id}/complete`, `POST /sales/onboarding/request-extension`), partner overview (includes ICA gate state), anonymized pool, lead submission, assignment updates/handoff/requests, commissions, Estimator offerings, and Sales Materials.
- **`/sales/admin/*`** — Assignments, per-assignment rate override (`PATCH /sales/admin/assignments/{id}/rate`), manual lead review, website inquiry promotion (`POST /sales/admin/website-leads/{id}/send-to-pool`), applicant onboarding pipeline + per-stage approval (`POST /sales/admin/applicants/{user_id}/stages/{stage_id}/review`) + time-limit overrides (`GET /sales/admin/applicants/{user_id}`, `PATCH /sales/admin/applicants/{user_id}/deadline`), partner roster, commissions, time limits, simplified rules (`default_active_cap`, `default_commission_rate_pct`), dynamic stages (`POST/PATCH/DELETE /sales/admin/config/stages*`), staged onboarding CMS + PDF/video asset uploads (`POST/PATCH/DELETE /sales/admin/config/onboarding-stages*`, `POST/PATCH/DELETE /sales/admin/config/onboarding-items*`, `POST /sales/admin/config/onboarding-items/{id}/asset`), and materials.
- **`/contractor-agreements/*`** — `GET /me`, `PUT /me/details`, `POST /me/sign`, `GET /admin/user/{user_id}`, `POST /admin/user/{user_id}/issue`, `PATCH /admin/{agreement_id}/compliance`.

## 5. Background SLA Worker

- `backend/app/workers/tasks/sales_sla.py` (`check_sales_slas` daily cron at `07:00 UTC` in `workers/main.py`).

## 6. Frontend Surfaces

- **Apply / Onboarding:** `/apply/bd-partner` (`ApplyFlow`), `/partners/onboarding` (`PartnerOnboarding.tsx` + shared `OnboardingPlayer.tsx` reusing LMS `VideoPlayer`, `MarkdownContent`, and `PdfViewer`).
- **BD Partner Portal:** `/partners`, `/partners/pool`, `/partners/assignments`, `/partners/commissions`, `/partners/resources` (`Materials`), `/partners/documents` (`PersonalDocuments.tsx` + `ContractorAgreementCard.tsx`).
- **Admin → Business Development (`/bd/*`):** `/bd/assignments`, `/bd/leads`, `/bd/partners` (`TeamPartnersTab.tsx` with per-step tickers, deadline badges, and review drawer), `/bd/onboarding` (`TeamOnboardingCmsTab.tsx` with LMS `MarkdownToolbar`, file uploads, time limits, and interactive `OnboardingPlayer` preview), `/bd/commissions`, `/bd/config` (`BdOperations.tsx`).
- **Program Requests Bridge:** `Send to BD Pool` action in `pages/operations/inventory/ProgramRequests.tsx`.

## 7. Unified Independent Contractor Agreement (`SP-ICA-YYYY-NNN`)

- Template: `backend/app/static/templates/docx/independent_contractor_agreement.docx` rendered via `services/documents/contractor_agreement.py::generate_contractor_agreement_pdf` (slicing unused Schedule A/B sections dynamically).
- Signing an issued Schedule A agreement and having Page 7 compliance documents (`passport_eid`, `freelance_permit`, and `residence_proof` for UAE-based contractors) verified by Admin/Ops in `TeamPartnersTab.tsx` unlocks `POST /sales/leads/submit` and `POST /sales/pool/{id}/request`.
