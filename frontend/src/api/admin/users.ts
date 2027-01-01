import { api } from "@/api/client"
import type { PaginatedResponse } from "@/types/pagination"
import type { User } from "@/types/shared"

export const getUsersApi = () =>
  api.get<User[]>("/admin/users").then((r) => r.data)

export interface UsersFilterParams {
  view?: "staff" | "students" | "organizations" | "all"
  role?: string
  q?: string
  affiliation_id?: string
  affiliation_ids?: string[]
  affiliation?: string
  statuses?: string[]
  countries?: string[]
  invite_codes?: string[]
  onboarded_from?: string
  onboarded_to?: string
  work_city_ids?: string[]
  start_from?: string
  start_to?: string
  letter_statuses?: string[]
  duration_weeks?: number[]
  include_docs?: string[]
}

export interface UsersFilterOptions {
  cities: Array<{ id: string; name: string; country: string; count: number }>
  durations: Array<{ weeks: number; count: number }>
  countries: Array<{ value: string; label: string; count: number }>
  invite_codes: Array<{ code: string; count: number }>
  no_invite_code_count: number
  statuses: Record<string, number>
  letter_statuses: { signed: number; unsigned: number; no_letter: number }
}

/** Serialize scalar & array query params in FastAPI repeated-key format (?k=a&k=b). */
function toSearchParams(params: Record<string, unknown>): URLSearchParams {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null && item !== "") {
          sp.append(key, String(item))
        }
      }
    } else {
      sp.append(key, String(value))
    }
  }
  return sp
}

export const getUsersFilterOptionsApi = (params: { view?: UsersFilterParams["view"]; role?: string }) =>
  api.get<UsersFilterOptions>("/admin/users/filter-options", { params }).then((r) => r.data)

export const getUsersPagedApi = (params: UsersFilterParams & {
  page?: number
  page_size?: number
}) =>
  api
    .get<PaginatedResponse<User>>("/admin/users/paged", {
      params: toSearchParams(params as Record<string, unknown>),
    })
    .then((r) => r.data)

export const exportUsersExcelApi = async (params: UsersFilterParams) => {
  const res = await api.get("/admin/users/export.xlsx", {
    params: toSearchParams(params as Record<string, unknown>),
    responseType: "blob",
  })
  const blob = res.data as Blob
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = params.role === "intern" ? "interns_export.xlsx" : "users_export.xlsx"
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const exportUsersDocsZipApi = async (params: UsersFilterParams) => {
  try {
    const res = await api.get("/admin/users/documents/export.zip", {
      params: toSearchParams(params as Record<string, unknown>),
      responseType: "blob",
    })
    const blob = res.data as Blob
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = params.role === "intern" ? "interns_documents.zip" : "users_documents.zip"
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  } catch (err: any) {
    let msg = "Failed to download documents ZIP"
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text()
        const json = JSON.parse(text)
        if (json.detail) msg = json.detail
      } catch {
        // fallback
      }
    } else if (err?.response?.data?.detail) {
      msg = err.response.data.detail
    }
    throw new Error(msg)
  }
}

export interface InternDocRemindersResult {
  sent_count: number
  skipped_count: number
  failed_count: number
  total_checked: number
}

export const sendInternDocRemindersApi = (params: UsersFilterParams) =>
  api
    .post<InternDocRemindersResult>("/admin/users/interns/send-doc-reminders", null, {
      params: toSearchParams(params as Record<string, unknown>),
    })
    .then((r) => r.data)

export const exportUsersCsvApi = async (params: UsersFilterParams) => {
  const res = await api.get("/admin/users/export.csv", {
    params: toSearchParams(params as Record<string, unknown>),
    responseType: "blob",
  })
  const blob = res.data as Blob
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = params.role === "intern" ? "interns_export.csv" : "users_export.csv"
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export const createUserApi = (data: {
  full_name: string
  email: string
  password: string
  roles: string[]
  phone?: string
  author_can_publish?: boolean
  author_scope_all?: boolean
  org_name_latin?: string
  org_name_arabic?: string
  org_type?: string
  org_country?: string
  org_city?: string
  org_is_approved?: boolean
  org_can_publish_events?: boolean
  org_can_author_courses?: boolean
  org_can_publish_courses?: boolean
  org_course_scope_all?: boolean
  org_allowed_course_ids?: string[]
  org_quiz_scope?: string
  org_allowed_quiz_template_ids?: string[]
  org_max_events?: number | null
  org_max_programs?: number | null
  org_max_cohorts?: number | null
  org_max_students_per_cohort?: number | null
  org_max_observers_per_cohort?: number | null
}) => api.post<User>("/admin/users", data).then((r) => r.data)

export const updateUserApi = (
  id: string,
  data: Partial<{
    full_name: string; email: string; password: string; phone: string; roles: string[];
    avatar: string; status: string;
    author_can_publish: boolean; author_scope_all: boolean;
    org_name_latin: string; org_name_arabic: string; org_type: string; org_country: string; org_city: string;
    org_is_approved: boolean; org_can_publish_events: boolean; org_can_author_courses: boolean;
    org_can_publish_courses: boolean; org_course_scope_all: boolean; org_allowed_course_ids: string[];
    org_quiz_scope: string; org_allowed_quiz_template_ids: string[];
    org_max_events: number | null; org_max_programs: number | null; org_max_cohorts: number | null;
    org_max_students_per_cohort: number | null; org_max_observers_per_cohort: number | null;
  }>
) => api.patch<User>(`/admin/users/${id}`, data).then((r) => r.data)

export const deleteUserApi = (id: string) =>
  api.delete(`/admin/users/${id}`).then((r) => r.data)

export const getUserPasswordResetLinkApi = (id: string) =>
  api.post<{ user_id: string; email: string; reset_url: string }>(`/admin/users/${id}/reset-link`).then((r) => r.data)

export interface DossierItem {
  category: string
  label: string
  date: string | null
  url: string | null
  meta: string | null
  id: string | null
}

export const getUserDossierApi = (id: string) =>
  api.get<{ items: DossierItem[] }>(`/admin/users/${id}/documents`).then((r) => r.data)

export interface IdCardView {
  card_id: string | null
  front_b64: string | null
  back_b64: string | null
}

export const getUserIdCardApi = (id: string, role: string) =>
  api.get<IdCardView>(`/admin/users/${id}/id-card`, { params: { role } }).then((r) => r.data)

export const downloadUserDocumentsZipApi = async (
  id: string,
  name?: string,
  includeGenerated = false
) => {
  try {
    const res = await api.get(`/admin/users/${id}/documents/zip`, {
      params: includeGenerated ? { include_generated: true } : undefined,
      responseType: "blob",
    })
    const blob = res.data as Blob
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    const safeName = (name || id).replace(/[^a-z0-9_-]+/gi, "_")
    a.download = `${safeName}_documents.zip`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    return { ok: true }
  } catch (err: any) {
    let msg = "Failed to download documents"
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text()
        const json = JSON.parse(text)
        if (json.detail) msg = json.detail
      } catch {
        // fallback
      }
    } else if (err?.response?.data?.detail) {
      msg = err.response.data.detail
    }
    throw new Error(msg)
  }
}

