import { api } from "./client"
import type { PaginatedResponse } from "@/types/pagination"
import type { InternProfile } from "@/types/internship"
import type { InternshipApproveBody } from "./internship"

export type ApplyQuestionType =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "url"
  | "radio"
  | "multiple_choice"
  | "file_upload"

export type SourceRuleState = "hidden" | "optional" | "required"

export interface FileUploadQuestionConfig {
  /** Empty list = any format. */
  accepted_extensions: string[]
  max_size_mb: number
  template_path?: string | null
  template_filename?: string | null
  template_content_type?: string | null
  template_url?: string | null
  template_button_label: string
  upload_button_label: string
}

export interface ConditionRule {
  source: "question" | "applicant_age" | "field"
  question_id?: string
  field_key?: string
  op: string
  value?: string | number | null
}

export interface QuestionCondition {
  match: "all" | "any"
  rules: ConditionRule[]
}

export interface ApplySourceMeta {
  key: string
  label: string
}

export interface ApplyQuestionTypeMeta {
  value: ApplyQuestionType
  label: string
  supports_options: boolean
  supports_file: boolean
  signup_allowed: boolean
}

export interface ConditionBuiltInSourceMeta {
  key: string
  label: string
  value_type: string
  operators: Array<{ value: string; label: string }>
}

export interface ApplyQuestion {
  id: string
  question_text: string
  question_type: ApplyQuestionType
  required: boolean
  enabled?: boolean
  order: number
  options: string[]
  source_rules?: Record<string, SourceRuleState>
  config?: FileUploadQuestionConfig
  condition?: QuestionCondition | null
}

export interface FormFieldConfig {
  key: string
  label: string
  enabled: boolean
  required: boolean
  locked: boolean
  section?: string
  source_rules?: Record<string, SourceRuleState>
  condition?: QuestionCondition | null
}

export interface RoleFormConfig {
  role: string
  source?: string | null
  has_custom_override: boolean
  fields: FormFieldConfig[]
  questions: ApplyQuestion[]
  available_sources?: ApplySourceMeta[]
  available_question_types?: ApplyQuestionTypeMeta[]
  condition_built_in_sources?: ConditionBuiltInSourceMeta[]
  condition_field_sources?: Array<{ key: string; label: string }>
  field_operators?: Array<{ value: string; label: string }>
  question_operators_by_type?: Record<string, Array<{ value: string; label: string }>>
  default_file_config?: FileUploadQuestionConfig
}

export interface ResolvedAnswer {
  key: string
  label: string
  question_type: string
  value: unknown
  file_url?: string
  is_deleted?: boolean
  is_legacy?: boolean
}

export interface PlatformFootprint {
  existing_user?: {
    id: string
    full_name: string
    email: string
    roles: string[]
    status: string
    phone: string | null
    country: string | null
    city: string | null
    birthdate: string | null
    card_id: string | null
    student_id: string | null
    created_at: string | null
    last_login_at: string | null
  } | null
  spine_contact?: {
    id: string
    full_name: string
    contact_roles: string[]
    lifecycle_stage: string
    primary_phone: string | null
    whatsapp: string | null
    country: string | null
    city: string | null
    nationality: string | null
    student_id: string | null
    organization_name: string | null
    notes: string | null
    created_at: string | null
  } | null
  other_applications: Array<{
    id: string
    role: string
    status: string
    full_name: string
    country: string | null
    created_at: string | null
    reviewed_at: string | null
    admin_notes: string | null
  }>
  role_requests: Array<{
    id: string
    target_role: string
    status: string
    created_at: string | null
    reviewed_at: string | null
    admin_notes: string | null
  }>
  instructor_onboarding?: {
    user_id: string
    status: string | null
    feedback: string | null
    submitted_at: string | null
    reviewed_at: string | null
    also_grant_role: string | null
    nationality: string | null
    work_status: string | null
  } | null
  intern_profile?: (InternProfile & {
    work_city?: string | null
    letter_date?: string | null
    has_letter?: boolean
    has_signed_letter?: boolean
  }) | null
}

export interface ApplicationOut {
  id: string
  role: string
  status: "pending" | "approved" | "rejected" | "onboarding"
  full_name: string
  email: string
  phone: string | null
  country: string | null
  city: string | null
  city_id?: string | null
  city_other?: string | null
  birthdate?: string | null
  invite_code: string | null
  invited_by?: { id: string; full_name: string; email: string } | null
  has_cv: boolean
  answers: Record<string, unknown>
  resolved_answers?: ResolvedAnswer[]
  intern_details?: {
    university: string | null
    major: string | null
    university_id_number: string | null
    preferred_city_id: string | null
    preferred_city_name: string | null
    requested_start_date: string | null
    requested_duration_weeks: number | null
  } | null
  organization_details?: {
    organization_id: string | null
    organization_name: string | null
    organization_name_arabic: string | null
    organization_type: string | null
    city: string | null
    website: string | null
    is_approved: boolean | null
  } | null
  admin_notes: string | null
  reviewed_by_name?: string | null
  created_at: string | null
  reviewed_at: string | null
  cv_signed_url?: string
  platform_footprint?: PlatformFootprint | null
}

export const getApplyQuestionsApi = (role: string, source?: string) =>
  api.get<ApplyQuestion[]>(`/apply/${role}/questions`, { params: source ? { source } : undefined }).then((r) => r.data)

export const getPublicFormConfigApi = (role: string, source?: string) =>
  api.get<RoleFormConfig>(`/apply/${role}/form-config`, { params: source ? { source } : undefined }).then((r) => r.data)

export const submitApplicationApi = (role: string, form: FormData) =>
  api.post<{ id: string; status: string }>(`/apply/${role}`, form).then((r) => r.data)

// Admin
export const listApplicationsApi = (params?: { role?: string; status?: string }) =>
  api.get<ApplicationOut[]>("/admin/applications", { params }).then((r) => r.data)

export const listApplicationsPagedApi = (params?: {
  role?: string
  status?: string
  q?: string
  page?: number
  page_size?: number
}) => api.get<PaginatedResponse<ApplicationOut>>("/admin/applications/paged", { params }).then((r) => r.data)

export const getApplicationApi = (id: string) =>
  api.get<ApplicationOut>(`/admin/applications/${id}`).then((r) => r.data)

// `internship` is required by the backend when the application's role is
// "intern" — see AdminApplications.tsx's InternshipLetterFields and
// HANDOFF_INTERNSHIP.md.
export const approveApplicationApi = (id: string, admin_notes?: string, internship?: InternshipApproveBody) =>
  api.post(`/admin/applications/${id}/approve`, { admin_notes, internship }).then((r) => r.data)

export const rejectApplicationApi = (id: string, admin_notes?: string) =>
  api.post(`/admin/applications/${id}/reject`, { admin_notes }).then((r) => r.data)

export const sendToOnboardingApi = (id: string, admin_notes?: string, internship?: InternshipApproveBody) =>
  api.post(`/admin/applications/${id}/onboard`, { admin_notes, internship }).then((r) => r.data)

export const getApplicationCountsApi = () =>
  api.get<Record<string, Record<string, number>>>("/admin/applications/counts").then((r) => r.data)

// Form Config & Questions
export const getAdminFormConfigApi = (audience: string) =>
  api.get<RoleFormConfig>(`/admin/applications/form-config/${audience}`).then((r) => r.data)

export const updateAdminFormConfigApi = (
  audience: string,
  fields: Array<{
    key: string
    enabled: boolean
    required: boolean
    source_rules?: Record<string, SourceRuleState>
    condition?: QuestionCondition | null
  }>,
) => api.put<RoleFormConfig>(`/admin/applications/form-config/${audience}`, { fields }).then((r) => r.data)

export const listQuestionsAdminApi = (audience: string) =>
  api.get<ApplyQuestion[]>("/admin/applications/questions/list", { params: { audience } }).then((r) => r.data)

export const createQuestionApi = (data: {
  audience: string
  question_text: string
  question_type: string
  required?: boolean
  options: string[]
  source_rules?: Record<string, SourceRuleState>
  config?: Partial<FileUploadQuestionConfig>
  condition?: QuestionCondition | null
}) => api.post<ApplyQuestion>("/admin/applications/questions", data).then((r) => r.data)

export const updateQuestionApi = (
  id: string,
  data: Partial<ApplyQuestion>,
  force = false,
) => api.patch<ApplyQuestion>(`/admin/applications/questions/${id}`, data, { params: force ? { force: true } : undefined }).then((r) => r.data)

export const uploadQuestionTemplateApi = (qid: string, file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api.post<ApplyQuestion>(`/admin/applications/questions/${qid}/template`, form).then((r) => r.data)
}

export const deleteQuestionTemplateApi = (qid: string) =>
  api.delete<ApplyQuestion>(`/admin/applications/questions/${qid}/template`).then((r) => r.data)

export const reorderQuestionsApi = (audience: string, ordered_ids: string[]) =>
  api.post<ApplyQuestion[]>("/admin/applications/questions/reorder", { audience, ordered_ids }).then((r) => r.data)

export const deleteQuestionApi = (id: string, force = false) =>
  api.delete(`/admin/applications/questions/${id}`, { params: force ? { force: true } : undefined }).then((r) => r.data)
