import { api, apiBaseUrl } from "./client"
import type { PaginatedResponse } from "@/types/pagination"

export interface AudienceGoal {
  id: string
  title: string
  description: string
  default_program_slug: string
  default_participants: number
}

export interface WebsiteAudienceGroup {
  id: string
  slug: string
  title: string
  subtitle: string
  default_participants: number
  default_age_group: string
  allowed_age_groups: string[]
  goals: AudienceGoal[]
  display_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export type AudienceGroupCreate = Omit<
  WebsiteAudienceGroup,
  "id" | "created_at" | "updated_at"
>
export type AudienceGroupUpdate = Partial<Omit<AudienceGroupCreate, "slug">>

export interface WebsiteEstimatorProgram {
  id: string
  slug: string
  name: string
  tagline: string
  duration: string
  basis: string
  pricing_mode: string
  ladder_key?: string | null
  cohort_prices: number[]
  base_price: number
  min_participants: number
  max_participants: number
  min_charge?: number | null
  min_cohorts_for_ladder?: number | null
  kit_ratio: number
  kit_rule: string
  instructor_ratio: number
  min_instructors: number
  instructor_rule: string
  audience_slugs: string[]
  default_location: string
  display_order: number
  is_active: boolean
  created_at: string
  updated_at: string
}

export type EstimatorProgramCreate = Omit<
  WebsiteEstimatorProgram,
  "id" | "created_at" | "updated_at"
>
export type EstimatorProgramUpdate = Partial<Omit<EstimatorProgramCreate, "slug">>

export interface EstimatorRequestItem {
  id: string
  contact_id?: string | null
  labels?: string[]
  document_count?: number
  email: string
  lead_type: string
  status: string
  reference_code?: string | null
  request_mode?: string | null
  contact_name?: string | null
  organization_name?: string | null
  phone?: string | null
  audience_slug?: string | null
  audience_label?: string | null
  goal_text?: string | null
  program_slug?: string | null
  program_name?: string | null
  case_study_slug?: string | null
  case_study_title?: string | null
  participants?: number | null
  age_group?: string | null
  language?: string | null
  location_pref?: string | null
  preferred_start?: string | null
  schedule_pref?: string | null
  cohorts?: number | null
  estimated_total_aed?: number | null
  per_participant_aed?: number | null
  estimated_list_total_aed?: number | null
  kits_needed?: number | null
  instructors_label?: string | null
  admin_notes?: string | null
  created_at: string
  updated_at?: string | null
}

export interface EstimatorFunnelStage {
  stage: string
  label: string
  sessions: number
  conversion_pct: number
}

export interface EstimatorAudienceBreakdown {
  audience_slug: string
  title: string
  started_sessions: number
  onboarding_completed_sessions: number
  estimate_viewed_sessions: number
  form_opened_sessions: number
  submitted_count: number
  drop_off_pct: number
}

export interface EstimatorUnconvertedSession {
  session_id: string
  audience_slug?: string | null
  program_slug?: string | null
  participants?: number | null
  last_stage: string
  last_seen: string
}

export interface EstimatorProgramBreakdown {
  program_slug: string
  program_name: string
  sessions: number
  submitted_count: number
  avg_participants: number
  avg_cohorts: number
  conversion_pct: number
}

export interface EstimatorSimpleCount {
  label: string
  sessions: number
  submitted_count: number
}

export interface EstimatorSummaryMetrics {
  total_sessions: number
  total_submitted: number
  proposal_count: number
  call_count: number
  pipeline_value_aed: number
  avg_participants: number
}

export interface EstimatorSelectionLogItem {
  session_id: string
  audience_slug?: string | null
  audience_title?: string | null
  goal_label?: string | null
  program_slug?: string | null
  program_name?: string | null
  case_study_slug?: string | null
  case_study_title?: string | null
  participants?: number | null
  cohorts?: number | null
  age_group?: string | null
  request_mode?: string | null
  submitted: boolean
  reference_code?: string | null
  last_seen: string
}

export interface EstimatorAnalytics {
  days: number
  stages: EstimatorFunnelStage[]
  audience_breakdown: EstimatorAudienceBreakdown[]
  program_breakdown: EstimatorProgramBreakdown[]
  age_group_breakdown: EstimatorSimpleCount[]
  size_buckets: EstimatorSimpleCount[]
  outcome_breakdown: EstimatorSimpleCount[]
  selection_log: EstimatorSelectionLogItem[]
  summary?: EstimatorSummaryMetrics | null
  recent_unconverted: EstimatorUnconvertedSession[]
}

export async function getEstimatorAnalytics(
  days = 30,
  audienceSlugs: string[] = []
): Promise<EstimatorAnalytics> {
  const params = new URLSearchParams()
  params.set("days", String(days))
  for (const slug of audienceSlugs) {
    if (slug) params.append("audience_slugs", slug)
  }
  const { data } = await api.get<EstimatorAnalytics>("/admin/website/estimator/analytics", {
    params,
  })
  return data
}

export interface EstimatorRequestCreatePayload {
  contact_id?: string | null
  contact_name?: string | null
  email?: string | null
  phone?: string | null
  organization_name?: string | null
  request_mode?: string
  status?: string
  audience_slug?: string | null
  audience_label?: string | null
  goal_text?: string | null
  program_slug?: string | null
  program_name?: string | null
  participants?: number | null
  cohorts?: number | null
  age_group?: string | null
  language?: string | null
  location_pref?: string | null
  preferred_start?: string | null
  schedule_pref?: string | null
  estimated_total_aed?: number | null
  kits_needed?: number | null
  instructors_label?: string | null
  labels?: string[]
  admin_notes?: string | null
}

export interface EstimatorRequestUpdatePayload {
  status?: string
  admin_notes?: string
  labels?: string[]
  contact_id?: string | null
  contact_name?: string | null
  organization_name?: string | null
  phone?: string | null
  program_name?: string | null
  participants?: number | null
  cohorts?: number | null
  age_group?: string | null
  language?: string | null
  location_pref?: string | null
  preferred_start?: string | null
  schedule_pref?: string | null
  estimated_total_aed?: number | null
}

export async function listEstimatorRequests(params?: {
  status?: string
  request_mode?: string
  audience_slug?: string
  contact_id?: string
  search?: string
}): Promise<EstimatorRequestItem[]> {
  const { data } = await api.get<EstimatorRequestItem[]>("/admin/website/estimator/requests", {
    params,
  })
  return data
}

export async function listEstimatorRequestsPaged(params?: {
  status?: string
  request_mode?: string
  audience_slug?: string
  contact_id?: string
  search?: string
  label?: string
  page?: number
  page_size?: number
}): Promise<PaginatedResponse<EstimatorRequestItem>> {
  const { data } = await api.get<PaginatedResponse<EstimatorRequestItem>>(
    "/admin/website/estimator/requests/paged",
    { params },
  )
  return data
}

export async function getEstimatorRequest(id: string): Promise<EstimatorRequestItem> {
  const { data } = await api.get<EstimatorRequestItem>(`/admin/website/estimator/requests/${id}`)
  return data
}

export async function createEstimatorRequest(
  payload: EstimatorRequestCreatePayload
): Promise<EstimatorRequestItem> {
  const { data } = await api.post<EstimatorRequestItem>(
    "/admin/website/estimator/requests",
    payload
  )
  return data
}

export async function updateEstimatorRequest(
  id: string,
  payload: EstimatorRequestUpdatePayload
): Promise<EstimatorRequestItem> {
  const { data } = await api.patch<EstimatorRequestItem>(
    `/admin/website/estimator/requests/${id}`,
    payload
  )
  return data
}

export async function deleteEstimatorRequest(id: string): Promise<void> {
  await api.delete(`/admin/website/estimator/requests/${id}`)
}

export async function downloadEstimatorRequestPdf(id: string, filename?: string): Promise<void> {
  const res = await api.get(`/admin/website/estimator/requests/${id}/pdf`, {
    responseType: "blob",
  })
  const blobUrl = URL.createObjectURL(res.data)
  const link = document.createElement("a")
  link.href = blobUrl
  link.download = filename || `spacepoint-estimate-${id.slice(0, 8)}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(blobUrl)
}

export function getPublicEstimatePdfUrl(referenceCode: string): string {
  return `${apiBaseUrl.replace(/\/$/, "")}/public/website/leads/${encodeURIComponent(referenceCode)}/pdf`
}

export async function listAudienceGroups(): Promise<WebsiteAudienceGroup[]> {
  const { data } = await api.get<WebsiteAudienceGroup[]>("/admin/website/estimator/audiences")
  return data
}

export async function createAudienceGroup(
  payload: AudienceGroupCreate
): Promise<WebsiteAudienceGroup> {
  const { data } = await api.post<WebsiteAudienceGroup>(
    "/admin/website/estimator/audiences",
    payload
  )
  return data
}

export async function updateAudienceGroup(
  id: string,
  payload: AudienceGroupUpdate
): Promise<WebsiteAudienceGroup> {
  const { data } = await api.put<WebsiteAudienceGroup>(
    `/admin/website/estimator/audiences/${id}`,
    payload
  )
  return data
}

export async function deleteAudienceGroup(id: string): Promise<void> {
  await api.delete(`/admin/website/estimator/audiences/${id}`)
}

export async function listEstimatorPrograms(): Promise<WebsiteEstimatorProgram[]> {
  const { data } = await api.get<WebsiteEstimatorProgram[]>("/admin/website/estimator/programs")
  return data
}

export async function createEstimatorProgram(
  payload: EstimatorProgramCreate
): Promise<WebsiteEstimatorProgram> {
  const { data } = await api.post<WebsiteEstimatorProgram>(
    "/admin/website/estimator/programs",
    payload
  )
  return data
}

export async function updateEstimatorProgram(
  id: string,
  payload: EstimatorProgramUpdate
): Promise<WebsiteEstimatorProgram> {
  const { data } = await api.put<WebsiteEstimatorProgram>(
    `/admin/website/estimator/programs/${id}`,
    payload
  )
  return data
}

export async function deleteEstimatorProgram(id: string): Promise<void> {
  await api.delete(`/admin/website/estimator/programs/${id}`)
}

export async function updateCaseStudyMapping(
  caseStudyId: string,
  payload: {
    audience_groups: string[]
    mapped_program_slug: string | null
    default_participants?: number | null
  }
): Promise<void> {
  await api.put(`/admin/website/estimator/case-studies/${caseStudyId}/mapping`, payload)
}
