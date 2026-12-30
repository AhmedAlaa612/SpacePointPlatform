import { api } from "@/api/client";
import type { PaginatedResponse } from "@/types/pagination";

export interface SalesTimeLimitsConfig {
  review_sla_business_days: number;
  first_outreach_days: number;
  update_interval_days: number;
  initial_protection_days: number;
  default_extension_days: number;
  max_extensions: number;
  expiry_warning_days: number;
  onboarding_deadline_days: number;
  onboarding_extension_days: number;
  auto_reclaim_expired?: boolean;
}

export interface TrackConfig {
  key: string;
  label: string;
}

export interface CommissionMatrixRow {
  label: string;
  referral: number;
  active_bd: number;
}

export interface SalesRulesConfig {
  default_active_cap: number;
  default_commission_rate_pct: number;
  tracks: TrackConfig[];
  lead_sources: string[];
  lead_segments?: string[];
  lead_label_presets?: string[];
}

export interface PipelineStage {
  id: string;
  key: string;
  label: string;
  sort_order: number;
  partner_can_set: boolean;
  is_terminal: boolean;
  is_active: boolean;
  exit_criteria?: string | null;
  playbook_hint?: string | null;
}

export interface SalesOffering {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  duration: string;
  basis: string;
  pricing_mode: string;
  price_aed: number;
  show_on_website: boolean;
  show_in_sales: boolean;
}

export interface OnboardingQuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correct?: number;
  explanation?: string;
}

export type OnboardingItemType = "video" | "text" | "pdf" | "document" | "quiz" | "upload";

export interface OnboardingItem {
  id: string;
  stage_id?: string | null;
  sort_order: number;
  item_type: OnboardingItemType;
  title: string;
  description?: string | null;
  duration_label?: string | null;
  asset_url?: string | null;
  config: {
    video_url?: string;
    body_markdown?: string;
    document_url?: string;
    external_url?: string;
    summary?: string;
    asset_filename?: string;
    asset_content_type?: string;
    pass_score?: number;
    questions?: OnboardingQuizQuestion[];
    accept_url?: boolean;
    accept_file?: boolean;
    [key: string]: unknown;
  };
  is_required: boolean;
  is_active: boolean;
}

export interface OnboardingStage {
  id: string;
  sort_order: number;
  title: string;
  description?: string | null;
  requires_approval: boolean;
  deadline_days?: number | null;
  is_active: boolean;
  items: OnboardingItem[];
}

export interface OnboardingStageProgress {
  stage_id: string;
  sort_order: number;
  title: string;
  description?: string | null;
  requires_approval: boolean;
  deadline_days?: number | null;
  status: "locked" | "in_progress" | "completed" | "pending_approval" | "approved" | "revision_requested";
  completed_required: number;
  total_required: number;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewer_notes?: string | null;
  items: OnboardingItem[];
}

export interface SalesResource {
  id: string;
  kind: "guideline" | "material";
  title: string;
  category?: string | null;
  format_label?: string | null;
  body_items: string[];
  download_url?: string | null;
  external_url?: string | null;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
}

export interface BdDocumentRequirementConfig {
  key: string;
  doc_type: string;
  label: string;
  requirement: "required" | "optional" | "hidden";
  schedule: "all" | "A" | "B";
  audience: "all" | "uae" | "international";
}

export interface ShopProductOffering {
  id: string;
  slug: string;
  title: string;
  category?: string | null;
  product_type: string;
  price_aed: number;
  is_published: boolean;
  show_in_sales: boolean;
}

export interface SalesFullConfig {
  time_limits: SalesTimeLimitsConfig;
  rules: SalesRulesConfig;
  document_requirements: BdDocumentRequirementConfig[];
  stages: PipelineStage[];
  offerings: SalesOffering[];
  shop_products?: ShopProductOffering[];
  onboarding_stages: OnboardingStage[];
  onboarding_items: OnboardingItem[];
  materials: SalesResource[];
}

export interface OnboardingQuizQuestionResult {
  id: string;
  selected?: number | null;
  correct_index?: number | null;
  is_correct: boolean;
  explanation?: string | null;
}

export interface OnboardingSubmission {
  item_id: string;
  status: string;
  score_pct: number | null;
  response: {
    url?: string | null;
    notes?: string | null;
    filename?: string | null;
    answers?: Record<string, number>;
    question_results?: OnboardingQuizQuestionResult[];
    [key: string]: unknown;
  };
  signed_upload_url?: string | null;
  updated_at?: string | null;
}

export interface OnboardingState {
  user_id: string;
  full_name: string;
  email: string;
  onboarding_status: "in_progress" | "under_review" | "approved" | "rejected";
  partner_status: string;
  country?: string | null;
  bio_notes?: string | null;
  admin_notes?: string | null;
  onboarding_started_at?: string | null;
  onboarding_deadline?: string | null;
  onboarding_extension_used?: boolean;
  onboarding_submitted_at?: string | null;
  onboarding_extension_days?: number;
  stages: OnboardingStageProgress[];
  items: OnboardingItem[];
  submissions: Record<string, OnboardingSubmission>;
  completed_required: number;
  total_required: number;
}

export interface ApplicantStepSummary {
  item_id: string;
  stage_id?: string | null;
  sort_order: number;
  item_type: OnboardingItemType;
  title: string;
  is_required: boolean;
  status: string;
  score_pct?: number | null;
  response: Record<string, unknown>;
  signed_upload_url?: string | null;
  updated_at?: string | null;
}

export interface ApplicantStageSummary {
  stage_id: string;
  sort_order: number;
  title: string;
  requires_approval: boolean;
  deadline_days?: number | null;
  status: string;
  completed_count: number;
  total_required: number;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewer_notes?: string | null;
  steps: ApplicantStepSummary[];
}

export interface PartnerApplicant {
  user_id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  country?: string | null;
  onboarding_status: string;
  bio_notes?: string | null;
  admin_notes?: string | null;
  onboarding_started_at?: string | null;
  onboarding_deadline?: string | null;
  onboarding_extension_used?: boolean;
  onboarding_submitted_at?: string | null;
  submitted_at: string;
  completed_count: number;
  total_required: number;
  current_step_title?: string | null;
  quiz_score_pct?: number | null;
  upload_summary?: string | null;
  upload_signed_url?: string | null;
  stage_statuses: ApplicantStageSummary[];
  step_statuses: ApplicantStepSummary[];
}

export interface PartnerProfileRow {
  user_id: string;
  full_name: string;
  email: string;
  country?: string | null;
  partner_status: "active" | "paused" | "suspended";
  onboarding_status: string;
  active_assignments: number;
  effective_cap: number;
  active_cap_override?: number | null;
  agreement_signed: boolean;
  agreement_signed_at?: string | null;
  won_count: number;
  collected_commissions_aed: number;
}

export interface DuplicateMatch {
  kind: "organization" | "sales_lead";
  id: string;
  name: string;
  detail: string;
  reason: string;
}

export interface SalesActivity {
  id: string;
  lead_id: string;
  assignment_id?: string | null;
  actor_name: string;
  event_type: string;
  body: string;
  is_internal: boolean;
  created_at: string;
}

export interface PoolQuestion {
  id: string;
  partner_name: string;
  question: string;
  status: "open" | "answered";
  answer?: string | null;
  answered_by?: string | null;
  answered_at?: string | null;
  created_at: string;
}

export type LeadTypeKey = "programs" | "products" | "partnerships";

export interface LeadContactItem {
  name?: string | null;
  role?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface LeadLinkItem {
  label?: string | null;
  url: string;
}

export interface LeadReadItem {
  user_id: string;
  full_name: string;
  first_read_at: string;
  last_read_at: string;
}

export interface LeadAttachment {
  id: string;
  filename: string;
  label?: string | null;
  url?: string | null;
  content_type?: string | null;
  uploaded_by?: string | null;
  uploaded_at?: string | null;
}

export interface AdminLead {
  id: string;
  title: string;
  source: string;
  website_lead_id?: string | null;
  organization_id?: string | null;
  primary_contact_id?: string | null;
  submitted_by_user_id?: string | null;
  submitted_by_name?: string | null;
  internal_owner_user_id?: string | null;
  internal_owner_name?: string | null;
  org_name: string;
  org_type: string;
  country: string;
  website_url?: string | null;
  links?: LeadLinkItem[];
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  contacts?: LeadContactItem[];
  visibility?: "internal" | "pool" | string;
  pool_status: string;
  stage_key: string;
  stage_label: string;
  priority: "A" | "B" | "C";
  estimated_value_aed: number;
  business_case?: string | null;
  existing_connection?: string | null;
  labels?: string[];
  next_action_at?: string | null;
  next_action_note?: string | null;
  parked_until?: string | null;
  park_reason?: string | null;
  is_anonymized_in_pool: boolean;
  hide_contact_details?: boolean;
  pool_label?: string | null;
  pool_fit_summary?: string | null;
  loss_reason?: string | null;
  lead_types?: LeadTypeKey[];
  offering_ids: string[];
  product_ids?: string[];
  attachments?: LeadAttachment[];
  questions?: PoolQuestion[];
  activities: SalesActivity[];
  reads?: LeadReadItem[];
  pending_request_count?: number;
  assigned_partner_user_id?: string | null;
  assigned_partner_name?: string | null;
  active_assignment_id?: string | null;
  latest_assignment_id?: string | null;
  created_at: string;
}

export interface PoolLead {
  id: string;
  display_label: string;
  org_type: string;
  country: string;
  source: string;
  stage_key: string;
  stage_label: string;
  lead_types?: LeadTypeKey[];
  offering_ids: string[];
  product_ids?: string[];
  is_anonymized: boolean;
  pool_fit_summary?: string | null;
  already_requested: boolean;
  questions?: PoolQuestion[];
  created_at: string;
}

export interface SlaBadge {
  label: string;
  tone: "green" | "rose" | "purple" | "neutral";
}

export interface AssignmentRequestItem {
  id: string;
  assignment_id: string;
  lead_id: string;
  request_type: "extension" | "information";
  category?: string | null;
  status: "open" | "approved" | "rejected" | "answered";
  requested_days?: number | null;
  message: string;
  response_text?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

export interface AssignmentRow {
  id: string;
  lead_id: string;
  partner_user_id: string;
  partner_name: string;
  intake_source: string;
  track_key: string;
  track_label: string;
  commission_rate_pct: number;
  status: "requested" | "ongoing" | "closed";
  close_outcome?: string | null;
  display_org_name: string;
  country: string;
  stage_key: string;
  stage_label: string;
  offering_ids: string[];
  estimated_value_aed: number;
  days_remaining?: number | null;
  extension_count: number;
  sla_badges: SlaBadge[];
  approved_at?: string | null;
  first_outreach_at?: string | null;
  last_update_at?: string | null;
  expires_at?: string | null;
  created_at: string;
}

export interface AssignmentDetail extends AssignmentRow {
  org_type: string;
  website_url?: string | null;
  links?: LeadLinkItem[];
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  contacts?: LeadContactItem[];
  business_case?: string | null;
  request_note?: string | null;
  loss_reason?: string | null;
  source?: string;
  visibility?: "internal" | "pool" | string;
  pool_status?: string;
  priority?: "A" | "B" | "C";
  internal_owner_user_id?: string | null;
  internal_owner_name?: string | null;
  labels?: string[];
  next_action_at?: string | null;
  next_action_note?: string | null;
  parked_until?: string | null;
  park_reason?: string | null;
  is_anonymized_in_pool?: boolean;
  hide_contact_details?: boolean;
  pool_label?: string | null;
  pool_fit_summary?: string | null;
  lead_types?: LeadTypeKey[];
  product_ids?: string[];
  attachments?: LeadAttachment[];
  questions?: PoolQuestion[];
  activities: SalesActivity[];
  reads?: LeadReadItem[];
  requests: AssignmentRequestItem[];
}

export interface PartnerOverview {
  active_assignments: number;
  effective_cap: number;
  pending_requests: number;
  deals_won: number;
  collected_commissions_aed: number;
  agreement_signed?: boolean;
  agreement_ref?: string | null;
  agreement_status?: string | null;
  can_claim_or_submit?: boolean;
  gate_reason?: string | null;
  ongoing: AssignmentRow[];
  action_needed: AssignmentRow[];
}

export interface PartnerMeta {
  stages: PipelineStage[];
  offerings: SalesOffering[];
  shop_products?: ShopProductOffering[];
  rules: SalesRulesConfig;
  time_limits: SalesTimeLimitsConfig;
}

export interface CommissionItem {
  id: string;
  assignment_id?: string | null;
  lead_id: string;
  lead_title: string;
  org_name: string;
  partner_user_id: string;
  partner_name: string;
  commercial_document_id?: string | null;
  receipt_number: string;
  eligible_collected_aed: number;
  rate_pct: number;
  commission_aed: number;
  status: "pending_approval" | "approved" | "paid" | "voided";
  collected_at?: string | null;
  paid_at?: string | null;
  payout_reference?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface WebsiteLeadForSales {
  id: string;
  reference_code?: string | null;
  organization_name?: string | null;
  contact_name?: string | null;
  email: string;
  location_pref?: string | null;
  program_slug?: string | null;
  program_name?: string | null;
  participants?: number | null;
  estimated_total_aed?: number | null;
  status: string;
  sent_to_pool: boolean;
  sales_lead_id?: string | null;
  created_at: string;
}

// ── Onboarding API ───────────────────────────────────────────────────────────
export async function applyBdPartnerApi(body: {
  full_name?: string;
  email?: string;
  password?: string;
  phone?: string;
  country?: string;
  bio_notes?: string;
}) {
  const { data } = await api.post<{
    onboarding: OnboardingState;
    tokens?: { access_token: string; refresh_token: string; token_type: string } | null;
  }>("/sales/onboarding/apply", body);
  return data;
}

export async function getMyOnboardingApi() {
  const { data } = await api.get<OnboardingState>("/sales/onboarding/me");
  return data;
}

export async function completeOnboardingItemApi(
  itemId: string,
  body: { answers?: Record<string, number>; url?: string; notes?: string },
) {
  const { data } = await api.post<OnboardingSubmission>(
    `/sales/onboarding/items/${itemId}/complete`,
    body,
  );
  return data;
}

export async function uploadOnboardingItemApi(itemId: string, formData: FormData) {
  const { data } = await api.post<OnboardingSubmission>(
    `/sales/onboarding/items/${itemId}/upload`,
    formData,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function submitOnboardingStageApi(stageId: string) {
  const { data } = await api.post<OnboardingState>(
    `/sales/onboarding/stages/${stageId}/submit`,
  );
  return data;
}

export async function submitOnboardingApi() {
  const { data } = await api.post<OnboardingState>("/sales/onboarding/submit");
  return data;
}

export async function requestOnboardingExtensionApi() {
  const { data } = await api.post<OnboardingState>("/sales/onboarding/request-extension");
  return data;
}

// ── Partner API ──────────────────────────────────────────────────────────────
export async function getPartnerOverviewApi() {
  const { data } = await api.get<PartnerOverview>("/sales/overview");
  return data;
}

export async function getPartnerMetaApi() {
  const { data } = await api.get<PartnerMeta>("/sales/meta");
  return data;
}

export async function listPoolPagedApi(params: {
  q?: string;
  segment?: string;
  country?: string;
  offering_id?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<PoolLead>>("/sales/pool/paged", { params });
  return data;
}

export async function requestPoolAssignmentApi(
  leadId: string,
  body: { track_key: string; request_note?: string },
) {
  const { data } = await api.post<AssignmentRow>(`/sales/pool/${leadId}/request`, body);
  return data;
}

export async function submitPartnerLeadApi(body: {
  org_name: string;
  org_type: string;
  country: string;
  website_url?: string;
  lead_types?: LeadTypeKey[];
  offering_ids: string[];
  product_ids?: string[];
  track_key: string;
  existing_connection: string;
  business_case: string;
  estimated_value_aed: number;
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
}) {
  const { data } = await api.post<{ id: string; message: string }>("/sales/leads/submit", body);
  return data;
}

export async function listPartnerAssignmentsPagedApi(params: {
  status?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<AssignmentRow>>(
    "/sales/assignments/paged",
    { params },
  );
  return data;
}

export async function getPartnerAssignmentDetailApi(assignmentId: string) {
  const { data } = await api.get<AssignmentDetail>(`/sales/assignments/${assignmentId}`);
  return data;
}

export async function postPartnerUpdateApi(
  assignmentId: string,
  body: { body: string; stage_key?: string },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/assignments/${assignmentId}/updates`,
    body,
  );
  return data;
}

export async function handoffReferralApi(assignmentId: string, note?: string) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/assignments/${assignmentId}/handoff`,
    { note },
  );
  return data;
}

export async function createAssignmentRequestApi(
  assignmentId: string,
  body: {
    request_type: "extension" | "information";
    category?: string;
    requested_days?: number;
    message: string;
  },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/assignments/${assignmentId}/requests`,
    body,
  );
  return data;
}

export async function listPartnerCommissionsPagedApi(params: {
  status?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<CommissionItem>>(
    "/sales/commissions/paged",
    { params },
  );
  return data;
}

export async function listPartnerResourcesApi(kind?: "guideline" | "material") {
  const { data } = await api.get<SalesResource[]>("/sales/resources", {
    params: kind ? { kind } : undefined,
  });
  return data;
}

// ── Admin / Operations BD API ────────────────────────────────────────────────
export async function listAdminAssignmentsPagedApi(params: {
  status?: string;
  partner_user_id?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<AssignmentRow>>(
    "/sales/admin/assignments/paged",
    { params },
  );
  return data;
}

export async function getAdminAssignmentDetailApi(assignmentId: string) {
  const { data } = await api.get<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}`,
  );
  return data;
}

export async function decideAssignmentRequestApi(
  assignmentId: string,
  body: { approve: boolean; reason?: string },
) {
  const { data } = await api.post<AssignmentRow>(
    `/sales/admin/assignments/${assignmentId}/decision`,
    body,
  );
  return data;
}

export async function postAdminAssignmentUpdateApi(
  assignmentId: string,
  body: { body: string; stage_key?: string; is_internal?: boolean },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}/updates`,
    body,
  );
  return data;
}

export async function returnAssignmentToPoolApi(assignmentId: string, reason?: string) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}/return-to-pool`,
    { reason },
  );
  return data;
}

export async function closeAssignmentLostApi(
  assignmentId: string,
  body: { loss_reason: string; notes?: string },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}/close-lost`,
    body,
  );
  return data;
}

export async function closeAssignmentWonApi(
  assignmentId: string,
  body: {
    commercial_document_id?: string;
    eligible_collected_aed?: number;
    receipt_number?: string;
    notes?: string;
  },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}/close-won`,
    body,
  );
  return data;
}

export async function resolveAssignmentRequestApi(
  requestId: string,
  body: { approve: boolean; response_text?: string },
) {
  const { data } = await api.post<AssignmentDetail>(
    `/sales/admin/requests/${requestId}/resolve`,
    body,
  );
  return data;
}

export interface LeadCounts {
  all: number;
  internal: number;
  pool: number;
  assigned: number;
  overdue: number;
  parked: number;
  pending: number;
}

export interface SalesAdminOwner {
  id: string;
  full_name: string;
  email: string;
}

export interface CompetingRequest {
  assignment_id: string;
  lead_id: string;
  partner_user_id: string;
  partner_name: string;
  partner_email: string;
  partner_country?: string | null;
  track_key: string;
  track_label: string;
  commission_rate_pct: number;
  request_note?: string | null;
  created_at: string;
  active_assignments: number;
  effective_cap: number;
  won_count: number;
  collected_commissions_aed: number;
}

export interface AccountHistory {
  organization?: {
    id: string;
    name: string;
    org_type: string;
    country?: string | null;
    city?: string | null;
    website_url?: string | null;
    website_domain?: string | null;
    trn?: string | null;
    source?: string | null;
  } | null;
  contacts: Array<{
    id: string;
    full_name: string;
    email?: string | null;
    phone?: string | null;
    lifecycle_stage?: string | null;
    contact_roles: string[];
  }>;
  related_leads: Array<{
    id: string;
    org_name: string;
    pool_status: string;
    visibility: string;
    stage_key: string;
    stage_label: string;
    estimated_value_aed: number;
    created_at: string;
  }>;
  commercial_documents: Array<{
    id: string;
    doc_type: string;
    doc_number: string;
    status: string;
    title?: string | null;
    subtotal_aed: number;
    total_aed: number;
    issue_date?: string | null;
  }>;
}

export interface ExcelImportRowPreview {
  row_index: number;
  org_name: string;
  org_type: string;
  country: string;
  website_url?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  estimated_value_aed: number;
  labels: string[];
  business_case?: string | null;
  next_action_at?: string | null;
  duplicate_warning?: string | null;
  valid: boolean;
}

export interface ExcelImportPreview {
  sheet_names: string[];
  selected_sheet: string;
  column_mapping: Record<string, string>;
  total_rows: number;
  duplicate_count: number;
  rows: ExcelImportRowPreview[];
}

export async function listSalesAdminOwnersApi() {
  const { data } = await api.get<SalesAdminOwner[]>("/sales/admin/owners");
  return data;
}

export async function getAdminLeadCountsApi() {
  const { data } = await api.get<LeadCounts>("/sales/admin/leads/counts");
  return data;
}

export async function listPendingLeadsAdminApi() {
  const { data } = await api.get<AdminLead[]>("/sales/admin/leads/pending");
  return data;
}

export interface AdminLeadsQueryParams {
  view?: string;
  pool_status?: string;
  q?: string;
  owner_user_id?: string;
  owner_user_ids?: string;
  label?: string;
  labels?: string;
  segment?: string;
  segments?: string;
  country?: string;
  stage_key?: string;
  stage_keys?: string;
  lead_types?: string;
  category?: string;
  sort?: string;
  page?: number;
  page_size?: number;
}

export async function listAdminLeadsPagedApi(params: AdminLeadsQueryParams) {
  const { data } = await api.get<PaginatedResponse<AdminLead>>("/sales/admin/leads/paged", {
    params,
  });
  return data;
}

export async function bulkUpdateLeadsApi(body: {
  lead_ids: string[];
  action:
    | "set_owner"
    | "set_stage"
    | "add_label"
    | "remove_label"
    | "push_to_pool"
    | "pull_from_pool"
    | "park"
    | "unpark";
  internal_owner_user_id?: string | null;
  stage_key?: string;
  label?: string;
  parked_until?: string;
  park_reason?: string;
}) {
  const { data } = await api.post<{ updated_count: number }>("/sales/admin/leads/bulk", body);
  return data;
}

export async function downloadExcelImportTemplateApi() {
  const res = await api.get("/sales/admin/leads/import-excel/template", {
    responseType: "blob",
  });
  const blob = new Blob([res.data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "spacepoint-leads-template.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function previewExcelImportApi(file: File, sheetName?: string) {
  const fd = new FormData();
  fd.append("file", file);
  if (sheetName) fd.append("sheet_name", sheetName);
  const { data } = await api.post<ExcelImportPreview>(
    "/sales/admin/leads/import-excel/preview",
    fd,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function commitExcelImportApi(body: {
  rows: Array<{
    org_name: string;
    org_type: string;
    country: string;
    website_url?: string | null;
    contact_name?: string | null;
    contact_email?: string | null;
    contact_phone?: string | null;
    estimated_value_aed: number;
    labels: string[];
    business_case?: string | null;
    next_action_at?: string | null;
  }>;
  default_owner_user_id?: string | null;
  default_labels: string[];
}) {
  const { data } = await api.post<{
    created_count: number;
    skipped_count: number;
    lead_ids: string[];
  }>("/sales/admin/leads/import-excel/commit", body);
  return data;
}

export async function exportLeadsExcelApi(params: AdminLeadsQueryParams) {
  const res = await api.get("/sales/admin/leads/export-excel", {
    params,
    responseType: "blob",
  });
  const blob = new Blob([res.data], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "spacepoint-leads.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function createTeamLeadApi(body: {
  org_name: string;
  org_type: string;
  country: string;
  website_url?: string;
  links?: LeadLinkItem[];
  lead_types?: LeadTypeKey[];
  offering_ids: string[];
  product_ids?: string[];
  estimated_value_aed: number;
  priority: "A" | "B" | "C";
  visibility?: "internal" | "pool";
  internal_owner_user_id?: string | null;
  labels?: string[];
  next_action_at?: string | null;
  next_action_note?: string | null;
  is_anonymized_in_pool: boolean;
  hide_contact_details?: boolean;
  pool_label?: string;
  pool_fit_summary?: string;
  business_case?: string;
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
  contacts?: LeadContactItem[];
}) {
  const { data } = await api.post<AdminLead>("/sales/admin/leads", body);
  return data;
}

export async function updateAdminLeadApi(
  leadId: string,
  body: {
    org_name?: string;
    org_type?: string;
    country?: string;
    website_url?: string;
    links?: LeadLinkItem[];
    contact_name?: string;
    contact_email?: string;
    contact_phone?: string;
    contacts?: LeadContactItem[];
    business_case?: string;
    stage_key?: string;
    priority?: "A" | "B" | "C";
    internal_owner_user_id?: string | null;
    clear_internal_owner?: boolean;
    labels?: string[];
    next_action_at?: string | null;
    clear_next_action?: boolean;
    next_action_note?: string | null;
    is_anonymized_in_pool?: boolean;
    hide_contact_details?: boolean;
    pool_label?: string;
    pool_fit_summary?: string;
    estimated_value_aed?: number;
    lead_types?: LeadTypeKey[];
    offering_ids?: string[];
    product_ids?: string[];
  },
) {
  const { data } = await api.patch<AdminLead>(`/sales/admin/leads/${leadId}`, body);
  return data;
}

export async function logLeadActivityApi(
  leadId: string,
  body: {
    event_type: "call" | "email" | "meeting" | "note";
    body: string;
    is_internal: boolean;
    next_action_at?: string | null;
    next_action_note?: string | null;
  },
) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/activities`, body);
  return data;
}

export async function setLeadPoolVisibilityApi(
  leadId: string,
  body: {
    visibility: "internal" | "pool";
    is_anonymized_in_pool?: boolean;
    hide_contact_details?: boolean;
    pool_label?: string;
    pool_fit_summary?: string;
  },
) {
  const { data } = await api.post<AdminLead>(
    `/sales/admin/leads/${leadId}/pool-visibility`,
    body,
  );
  return data;
}

export async function parkLeadApi(
  leadId: string,
  body: { parked_until: string; park_reason?: string },
) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/park`, body);
  return data;
}

export async function unparkLeadApi(leadId: string) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/unpark`);
  return data;
}

export async function closeLeadWonApi(
  leadId: string,
  body: {
    commercial_document_id?: string;
    eligible_collected_aed?: number;
    receipt_number?: string;
    notes?: string;
  },
) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/close-won`, body);
  return data;
}

export async function closeLeadLostApi(
  leadId: string,
  body: { loss_reason: string; notes?: string },
) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/close-lost`, body);
  return data;
}

export async function listCompetingRequestsApi(leadId: string) {
  const { data } = await api.get<CompetingRequest[]>(`/sales/admin/leads/${leadId}/requests`);
  return data;
}

export async function getLeadAccountHistoryApi(leadId: string) {
  const { data } = await api.get<AccountHistory>(`/sales/admin/leads/${leadId}/account-history`);
  return data;
}

export async function markAdminLeadReadApi(leadId: string) {
  const { data } = await api.post<LeadReadItem[]>(`/sales/admin/leads/${leadId}/read`);
  return data;
}

export async function uploadLeadAttachmentApi(leadId: string, file: File, label?: string) {
  const fd = new FormData();
  fd.append("file", file);
  if (label && label.trim()) {
    fd.append("label", label.trim());
  }
  const { data } = await api.post<AdminLead>(
    `/sales/admin/leads/${leadId}/attachments`,
    fd,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function deleteLeadAttachmentApi(leadId: string, attachmentId: string) {
  const { data } = await api.delete<AdminLead>(
    `/sales/admin/leads/${leadId}/attachments/${attachmentId}`,
  );
  return data;
}

export async function askPoolLeadQuestionApi(leadId: string, question: string) {
  const { data } = await api.post<PoolQuestion>(`/sales/pool/${leadId}/questions`, {
    question,
  });
  return data;
}

export async function answerPoolLeadQuestionApi(
  leadId: string,
  questionId: string,
  answer: string,
) {
  const { data } = await api.post<AdminLead>(
    `/sales/admin/leads/${leadId}/questions/${questionId}/answer`,
    { answer },
  );
  return data;
}

export async function decidePendingLeadApi(
  leadId: string,
  body: {
    action: "approve_and_assign_submitter" | "approve_to_pool" | "reject";
    link_organization_id?: string;
    is_anonymized_in_pool?: boolean;
    hide_contact_details?: boolean;
    pool_label?: string;
    reason?: string;
  },
) {
  const { data } = await api.post<AdminLead>(`/sales/admin/leads/${leadId}/decide`, body);
  return data;
}

export async function listWebsiteLeadsForSalesPagedApi(params: {
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<WebsiteLeadForSales>>(
    "/sales/admin/website-leads/paged",
    { params },
  );
  return data;
}

export async function sendWebsiteLeadToPoolApi(websiteLeadId: string) {
  const { data } = await api.post<AdminLead>(
    `/sales/admin/website-leads/${websiteLeadId}/send-to-pool`,
  );
  return data;
}

export async function listSalesApplicantsApi(status?: string) {
  const { data } = await api.get<PartnerApplicant[]>("/sales/admin/applicants", {
    params: status ? { status } : undefined,
  });
  return data;
}

export async function getSalesApplicantDetailApi(userId: string) {
  const { data } = await api.get<PartnerApplicant>(`/sales/admin/applicants/${userId}`);
  return data;
}

export async function updateSalesApplicantDeadlineApi(
  userId: string,
  body: { onboarding_deadline?: string | null; extend_days?: number; clear_deadline?: boolean },
) {
  const { data } = await api.patch<PartnerApplicant>(
    `/sales/admin/applicants/${userId}/deadline`,
    body,
  );
  return data;
}

export async function reviewApplicantStageApi(
  userId: string,
  stageId: string,
  body: {
    decision: "approved" | "revision_requested";
    reviewer_notes?: string;
    reset_deadline_days?: number;
  },
) {
  const { data } = await api.post<PartnerApplicant>(
    `/sales/admin/applicants/${userId}/stages/${stageId}/review`,
    body,
  );
  return data;
}

export async function reviewSalesApplicantApi(
  userId: string,
  body: {
    decision: "approved" | "rejected" | "in_progress";
    admin_notes?: string;
    reset_deadline_days?: number;
  },
) {
  const { data } = await api.post<PartnerApplicant>(
    `/sales/admin/applicants/${userId}/review`,
    body,
  );
  return data;
}

export async function listAdminPartnersPagedApi(params: {
  q?: string;
  status?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<PartnerProfileRow>>(
    "/sales/admin/partners/paged",
    { params },
  );
  return data;
}

export async function updatePartnerProfileApi(
  userId: string,
  body: {
    partner_status?: "active" | "paused" | "suspended";
    active_cap_override?: number | null;
    clear_cap_override?: boolean;
    agreement_signed?: boolean;
    admin_notes?: string;
  },
) {
  const { data } = await api.patch<PartnerProfileRow>(`/sales/admin/partners/${userId}`, body);
  return data;
}

export async function listAdminCommissionsPagedApi(params: {
  partner_user_id?: string;
  status?: string;
  page?: number;
  page_size?: number;
}) {
  const { data } = await api.get<PaginatedResponse<CommissionItem>>(
    "/sales/admin/commissions/paged",
    { params },
  );
  return data;
}

export async function updateAdminCommissionApi(
  commissionId: string,
  body: { status: "pending_approval" | "approved" | "paid" | "voided"; payout_reference?: string; notes?: string },
) {
  const { data } = await api.patch<CommissionItem>(
    `/sales/admin/commissions/${commissionId}`,
    body,
  );
  return data;
}

export async function listSalesReceiptsApi() {
  const { data } = await api.get<
    {
      id: string;
      doc_number: string;
      client_name: string;
      client_organization_name?: string | null;
      subtotal_aed: number;
      total_aed: number;
      issue_date?: string | null;
    }[]
  >("/sales/admin/receipts");
  return data;
}

export async function createCommissionFromReceiptApi(body: {
  assignment_id: string;
  commercial_document_id: string;
  notes?: string;
}) {
  const { data } = await api.post<CommissionItem>(
    "/sales/admin/commissions/from-receipt",
    body,
  );
  return data;
}

export async function getSalesConfigApi() {
  const { data } = await api.get<SalesFullConfig>("/sales/admin/config");
  return data;
}

export async function updateSalesTimeLimitsApi(body: SalesTimeLimitsConfig) {
  const { data } = await api.put<SalesTimeLimitsConfig>(
    "/sales/admin/config/time-limits",
    body,
  );
  return data;
}

export async function updateSalesRulesApi(body: SalesRulesConfig) {
  const { data } = await api.put<SalesRulesConfig>("/sales/admin/config/rules", body);
  return data;
}

export async function updateSalesDocumentRequirementsApi(body: BdDocumentRequirementConfig[]) {
  const { data } = await api.patch<BdDocumentRequirementConfig[]>(
    "/sales/admin/config/documents",
    body,
  );
  return data;
}

export async function createSalesStageApi(body: {
  key: string;
  label: string;
  sort_order: number;
  partner_can_set: boolean;
  is_terminal: boolean;
  is_active: boolean;
  exit_criteria?: string;
  playbook_hint?: string;
}) {
  const { data } = await api.post<PipelineStage>("/sales/admin/config/stages", body);
  return data;
}

export async function updateSalesStageApi(
  stageId: string,
  body: {
    label?: string;
    sort_order?: number;
    partner_can_set?: boolean;
    is_terminal?: boolean;
    is_active?: boolean;
    exit_criteria?: string;
    playbook_hint?: string;
  },
) {
  const { data } = await api.patch<PipelineStage>(`/sales/admin/config/stages/${stageId}`, body);
  return data;
}

export async function deleteSalesStageApi(stageId: string) {
  await api.delete(`/sales/admin/config/stages/${stageId}`);
}

export async function updateOfferingSalesConfigApi(
  programId: string,
  body: {
    show_on_website?: boolean;
    show_in_sales?: boolean;
  },
) {
  const { data } = await api.patch<SalesOffering>(
    `/sales/admin/config/offerings/${programId}`,
    body,
  );
  return data;
}

export async function updateShopProductSalesConfigApi(
  shopItemId: string,
  body: { show_in_sales: boolean },
) {
  const { data } = await api.patch<ShopProductOffering>(
    `/sales/admin/config/shop-products/${shopItemId}`,
    body,
  );
  return data;
}

export async function createOnboardingStageApi(body: {
  sort_order: number;
  title: string;
  description?: string;
  requires_approval?: boolean;
  deadline_days?: number;
  is_active?: boolean;
}) {
  const { data } = await api.post<OnboardingStage>(
    "/sales/admin/config/onboarding-stages",
    body,
  );
  return data;
}

export async function updateOnboardingStageApi(
  stageId: string,
  body: {
    sort_order?: number;
    title?: string;
    description?: string;
    requires_approval?: boolean;
    deadline_days?: number;
    clear_deadline_days?: boolean;
    is_active?: boolean;
  },
) {
  const { data } = await api.patch<OnboardingStage>(
    `/sales/admin/config/onboarding-stages/${stageId}`,
    body,
  );
  return data;
}

export async function deleteOnboardingStageApi(stageId: string) {
  await api.delete(`/sales/admin/config/onboarding-stages/${stageId}`);
}

export async function createOnboardingItemApi(body: {
  stage_id?: string;
  sort_order: number;
  item_type: OnboardingItemType;
  title: string;
  duration_label?: string;
  description?: string;
  config?: Record<string, unknown>;
  is_required?: boolean;
}) {
  const { data } = await api.post<OnboardingItem>(
    "/sales/admin/config/onboarding-items",
    body,
  );
  return data;
}

export async function updateOnboardingItemApi(
  itemId: string,
  body: {
    stage_id?: string;
    sort_order?: number;
    item_type?: OnboardingItemType;
    title?: string;
    duration_label?: string;
    description?: string;
    config?: Record<string, unknown>;
    is_required?: boolean;
    is_active?: boolean;
  },
) {
  const { data } = await api.patch<OnboardingItem>(
    `/sales/admin/config/onboarding-items/${itemId}`,
    body,
  );
  return data;
}

export async function uploadOnboardingItemAssetApi(itemId: string, file: File) {
  const fd = new FormData();
  fd.append("file", file);
  const { data } = await api.post<OnboardingItem>(
    `/sales/admin/config/onboarding-items/${itemId}/asset`,
    fd,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function deleteOnboardingItemApi(itemId: string) {
  await api.delete(`/sales/admin/config/onboarding-items/${itemId}`);
}

export async function updateAssignmentRateApi(assignmentId: string, commission_rate_pct: number) {
  const { data } = await api.patch<AssignmentDetail>(
    `/sales/admin/assignments/${assignmentId}/rate`,
    { commission_rate_pct },
  );
  return data;
}

export async function createSalesResourceApi(body: {
  kind: "guideline" | "material";
  title: string;
  category?: string;
  format_label?: string;
  body_items?: string[];
  external_url?: string;
}) {
  const { data } = await api.post<SalesResource>("/sales/admin/config/resources", body);
  return data;
}

export async function uploadSalesMaterialApi(formData: FormData) {
  const { data } = await api.post<SalesResource>(
    "/sales/admin/config/resources/upload",
    formData,
    { headers: { "Content-Type": "multipart/form-data" } },
  );
  return data;
}

export async function updateSalesResourceApi(
  resourceId: string,
  body: { title?: string; body_items?: string[]; is_active?: boolean },
) {
  const { data } = await api.patch<SalesResource>(
    `/sales/admin/config/resources/${resourceId}`,
    body,
  );
  return data;
}

export async function deleteSalesResourceApi(resourceId: string) {
  await api.delete(`/sales/admin/config/resources/${resourceId}`);
}


export interface BdInvitationCode {
  id: string;
  code: string;
  kind: string;
  label?: string | null;
  is_active: boolean;
  expires_at?: string | null;
  max_uses: number;
  used_count: number;
  created_at?: string | null;
}

export async function listBdInvitationsApi() {
  const { data } = await api.get<BdInvitationCode[]>("/sales/admin/invitations");
  return data;
}

export async function createBdInvitationApi(body: {
  code: string;
  max_uses?: number;
  is_active?: boolean;
}) {
  const { data } = await api.post<BdInvitationCode>("/sales/admin/invitations", body);
  return data;
}

export async function updateBdInvitationApi(
  invitationId: string,
  body: { is_active?: boolean; max_uses?: number; code?: string },
) {
  const { data } = await api.put<BdInvitationCode>(
    `/sales/admin/invitations/${invitationId}`,
    body,
  );
  return data;
}

export async function deleteBdInvitationApi(invitationId: string) {
  await api.delete(`/sales/admin/invitations/${invitationId}`);
}
