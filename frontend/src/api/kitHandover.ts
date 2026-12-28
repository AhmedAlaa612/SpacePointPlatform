import { api } from "@/api/client"

export interface KitTemplateOption {
  id: string
  name: string
  code: string
}

export interface KitReferencePhoto {
  id: string
  caption: string | null
  position: number
  url: string | null
}

export interface KitBomItem {
  item_id: string
  name: string
  category: string
  required_qty: number
  description: string | null
  image_url: string | null
  has_datasheet: boolean
}

export interface KitHandoverLogEntry {
  id: string
  allocation_id: string
  kit_id: string | null
  kit_label: string | null
  program_item_id: string | null
  program_item_title: string | null
  event_type: "handover" | "issue_update" | "ops_confirm"
  status: "ok" | "issue"
  comment: string | null
  photo_urls: string[]
  logged_by_user_id: string | null
  logged_by_name: string | null
  ops_resolution: "resolved" | "inventory_updated" | "ignored" | null
  ops_note: string | null
  ops_resolved_by_name: string | null
  ops_resolved_at: string | null
  created_at: string | null
}

export interface StudentKitState {
  scope: "team" | "individual"
  team_id: string | null
  team_name: string | null
  needs_team: boolean
  allow_datasheets: boolean
  allocation: {
    id: string
    kit_id: string | null
    kit_label: string | null
    kit_status: string | null
    current_state: "ok" | "issue"
    updated_at: string | null
  } | null
  duplicate_holders: string[]
  template: {
    id: string
    name: string
    code: string
    reference_photos: KitReferencePhoto[]
  } | null
  bom_items: KitBomItem[]
  logs: KitHandoverLogEntry[]
}

export interface KitLookupResult {
  kit_id: string
  label: string
  status: string
  template_id: string
  template_name: string
  duplicate_holders: string[]
  template: StudentKitState["template"]
  bom_items: KitBomItem[]
}

export interface UploadedKitPhoto {
  bucket: string
  path: string
  url: string | null
}

export interface CohortHandoverStepState {
  item_id: string
  title: string
  done: boolean
  completed_at: string | null
  latest_log: KitHandoverLogEntry | null
}

export interface CohortKitHandoverRow {
  row_key: string
  name: string
  email: string | null
  team_id: string | null
  user_id: string | null
  member_count: number | null
  allocation_id: string | null
  kit_id: string | null
  kit_label: string | null
  kit_status: string | null
  kit_template_name: string | null
  current_state: "unassigned" | "ok" | "issue"
  open_issue_count: number
  duplicate_holders: string[]
  step_states: CohortHandoverStepState[]
  logs: KitHandoverLogEntry[]
}

export interface CohortKitHandoverOverview {
  scope: "team" | "individual"
  handover_steps: { id: string; title: string; scope: string }[]
  rows: CohortKitHandoverRow[]
  conflicts: { kit_id: string; kit_label: string; holders: string[] }[]
  available_kits: {
    id: string
    label: string
    status: string
    template_name: string
    is_cohort_default: boolean
  }[]
  summary: {
    total_rows: number
    assigned_count: number
    completed_handovers: number
    total_handovers: number
    open_issues_count: number
    conflict_count: number
  }
}

/* ── LMS Authoring ─────────────────────────────────────────────────────── */

export const listLmsKitTemplatesApi = () =>
  api.get<KitTemplateOption[]>("/lms/admin/kit-templates").then((r) => r.data)

/* ── Student Endpoints ─────────────────────────────────────────────────── */

export const getProgramKitApi = (assignmentId: string, itemId?: string) =>
  api
    .get<StudentKitState>(`/lms/programs/${assignmentId}/kit`, {
      params: itemId ? { item_id: itemId } : undefined,
    })
    .then((r) => r.data)

export const lookupProgramKitApi = (assignmentId: string, q: string) =>
  api
    .get<KitLookupResult>(`/lms/programs/${assignmentId}/kit/lookup`, { params: { q } })
    .then((r) => r.data)

export const uploadKitHandoverPhotoApi = (assignmentId: string, file: File) => {
  const form = new FormData()
  form.append("file", file)
  return api
    .post<UploadedKitPhoto>(`/lms/programs/${assignmentId}/kit/photos`, form)
    .then((r) => r.data)
}

export const submitKitHandoverApi = (
  assignmentId: string,
  itemId: string,
  body: {
    kit_id?: string | null
    kit_query?: string | null
    status: "ok" | "issue"
    comment?: string | null
    photos: { bucket: string; path: string }[]
  },
) =>
  api
    .post<StudentKitState>(`/lms/programs/${assignmentId}/items/${itemId}/kit-handover`, body)
    .then((r) => r.data)

export const reportKitIssueApi = (
  assignmentId: string,
  body: {
    kit_id?: string | null
    kit_query?: string | null
    status: "ok" | "issue"
    comment?: string | null
    photos: { bucket: string; path: string }[]
  },
) =>
  api
    .post<StudentKitState>(`/lms/programs/${assignmentId}/kit/report`, body)
    .then((r) => r.data)

export const getKitItemDatasheetUrlApi = (assignmentId: string, itemId: string) =>
  api
    .get<{ url: string; filename: string; item_name: string }>(
      `/lms/programs/${assignmentId}/kit/items/${itemId}/datasheet-url`,
    )
    .then((r) => r.data)

/* ── Cohort Ops / Instructor Endpoints ─────────────────────────────────── */

export const getCohortKitsHandoverApi = (cohortId: string) =>
  api
    .get<CohortKitHandoverOverview>(`/lms/cohorts/${cohortId}/kits-handover`)
    .then((r) => r.data)

export const opsAssignCohortKitApi = (
  cohortId: string,
  body: { team_id?: string | null; user_id?: string | null; kit_id: string | null },
) =>
  api
    .put<{ allocation_id: string; kit_id: string | null }>(
      `/lms/cohorts/${cohortId}/kits-handover/assign`,
      body,
    )
    .then((r) => r.data)

export const opsConfirmKitHandoverStepApi = (
  cohortId: string,
  body: {
    program_item_id: string
    team_id?: string | null
    user_id?: string | null
    kit_id?: string | null
    comment?: string | null
  },
) =>
  api
    .post<{ ok: boolean; log_id: string }>(
      `/lms/cohorts/${cohortId}/kits-handover/confirm-step`,
      body,
    )
    .then((r) => r.data)

export const opsResolveKitHandoverLogApi = (
  cohortId: string,
  logId: string,
  body: { resolution: "resolved" | "inventory_updated" | "ignored"; note?: string | null },
) =>
  api
    .post<{ ok: boolean; current_state: string }>(
      `/lms/cohorts/${cohortId}/kits-handover/logs/${logId}/resolve`,
      body,
    )
    .then((r) => r.data)

export const opsMarkCohortKitDamagedApi = (
  cohortId: string,
  kitId: string,
  body: { note?: string | null; log_id?: string | null },
) =>
  api
    .post<{ ok: boolean; kit_id: string; kit_status: string }>(
      `/lms/cohorts/${cohortId}/kits-handover/kits/${kitId}/mark-damaged`,
      body,
    )
    .then((r) => r.data)
