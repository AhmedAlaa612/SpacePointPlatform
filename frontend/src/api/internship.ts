import { api } from "@/api/client"
import type { InternProfile, RoleRequest } from "@/types/internship"

// Generic self-apply-for-an-extra-role — gated server-side by an allowlist
// (instructor -> intern only, today). See backend/app/routers/internship.py.
export const createRoleRequestApi = (
  data: { target_role: string; details: Record<string, unknown> },
  questionFiles?: Record<string, File | null>,
) => {
  if (questionFiles && Object.values(questionFiles).some(Boolean)) {
    const form = new FormData()
    form.append("payload", JSON.stringify(data))
    for (const [qid, file] of Object.entries(questionFiles)) {
      if (file) form.append(`file_${qid}`, file)
    }
    return api.post<RoleRequest>("/me/role-requests", form).then((r) => r.data)
  }
  return api.post<RoleRequest>("/me/role-requests", data).then((r) => r.data)
}

export const getMyRoleRequestsApi = () =>
  api.get<RoleRequest[]>("/me/role-requests").then((r) => r.data)

export const getMyInternshipLetterApi = () =>
  api.get<InternProfile | null>("/intern/internship-letter").then((r) => r.data)

export const signInternshipLetterApi = (signature: string) =>
  api.post<InternProfile>("/intern/internship-letter/sign", { signature }).then((r) => r.data)

export interface InternDocumentsStatus {
  unsigned_letter: boolean
  missing_cv: boolean
  missing_vault_docs: string[]
  missing_items: string[]
  is_complete: boolean
}

export const getMyInternDocsStatusApi = () =>
  api.get<InternDocumentsStatus>("/intern/documents-status").then((r) => r.data)

// ── Admin review ──────────────────────────────────────────────────────────

export const listRoleRequestsAdminApi = (params?: { status?: string; target_role?: string }) => {
  const q = new URLSearchParams()
  if (params?.status) q.set("status", params.status)
  if (params?.target_role) q.set("target_role", params.target_role)
  const query = q.toString() ? `?${q.toString()}` : ""
  return api.get<RoleRequest[]>(`/admin/role-requests${query}`).then((r) => r.data)
}

export interface InternshipApproveBody {
  salutation: string
  activity_description: string
  supervisor_title: string
  supervisor_name: string
  supervisor_email: string
  supervisor_phone: string
  city_id?: string
  duration_weeks?: number
  hours_per_week?: number
  ref_number_override?: number
  start_date_override?: string  // YYYY-MM-DD
  admin_notes?: string
}

export const approveRoleRequestApi = (id: string, body: InternshipApproveBody) =>
  api.post<RoleRequest>(`/admin/role-requests/${id}/approve`, body).then((r) => r.data)

export const rejectRoleRequestApi = (id: string, admin_notes?: string) =>
  api.post<RoleRequest>(`/admin/role-requests/${id}/reject`, { admin_notes }).then((r) => r.data)

export interface InternshipPreviewBody extends InternshipApproveBody {
  intern_name: string
  university_id_number?: string
  requested_start_date?: string  // YYYY-MM-DD
  requested_duration_weeks?: number
}

export interface InternshipIntakeEligibilityOut {
  eligible: boolean
  reason: string | null
  has_birthdate: boolean
  has_pending_request: boolean
  min_age: number
  university?: string | null
  student_id?: string | null
  prompt_key?: string
}

export const getInternshipIntakeEligibilityApi = () =>
  api.get<InternshipIntakeEligibilityOut>("/internship/intake-eligibility").then((r) => r.data)

export interface StudentInternPayload {
  university?: string
  university_id_number?: string
  preferred_city_id?: string
  requested_start_date?: string
  requested_duration_weeks?: number
  major?: string
  answers?: Record<string, unknown>
}

export const applyAsStudentInternApi = (
  payload: StudentInternPayload,
  cv?: File | null,
  questionFiles?: Record<string, File | null>,
) => {
  const form = new FormData()
  form.append("payload", JSON.stringify(payload))
  if (cv) {
    form.append("cv", cv)
  }
  if (questionFiles) {
    for (const [qid, file] of Object.entries(questionFiles)) {
      if (file) form.append(`file_${qid}`, file)
    }
  }
  return api.post<RoleRequest>("/internship/apply-as-student", form).then((r) => r.data)
}

export interface UserPromptStateOut {
  prompt_key: string
  shown: boolean
  first_shown_at: string | null
  answer: "yes" | "no" | "dismissed" | null
  answered_at: string | null
  completed_at: string | null
}

export const getPromptStateApi = (promptKey: string) =>
  api.get<UserPromptStateOut>(`/me/prompt-state/${promptKey}`).then((r) => r.data)

export const markPromptShownApi = (promptKey: string) =>
  api.post(`/me/prompt-state/${promptKey}/shown`).then((r) => r.data)

export const respondPromptApi = (promptKey: string, answer: "yes" | "no" | "dismissed") =>
  api.post(`/me/prompt-state/${promptKey}/respond`, { answer }).then((r) => r.data)

export const completePromptApi = (promptKey: string) =>
  api.post(`/me/prompt-state/${promptKey}/complete`).then((r) => r.data)

export const onboardRoleRequestToInstructorApi = (id: string, body: InternshipApproveBody) =>
  api.post<RoleRequest>(`/admin/role-requests/${id}/onboard-to-instructor`, body).then((r) => r.data)

export const getRoleRequestCvUrlApi = (id: string) =>
  api.get<{ cv_url: string }>(`/admin/role-requests/${id}/cv-url`).then((r) => r.data)

// Renders the letter from whatever's currently in the form — no DB writes,
// no ref number consumed. Returns the raw PDF as a blob to open/preview.
export const previewInternshipLetterApi = (body: InternshipPreviewBody) =>
  api.post<Blob>("/admin/internship-letter/preview", body, { responseType: "blob" }).then((r) => r.data)
