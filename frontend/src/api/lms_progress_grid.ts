/** Admin progress grid (7B-1, Missions Phase 2B) — thin wrapper over
 * `/lms/admin/progress-grid`. Types mirror `schemas/lms_progress_grid.py`. */
import { api } from "@/api/client";

export interface ProgressGridCourse {
  course_id: string;
  title: string;
}

export interface ProgressGridMission {
  mission_id: string;
  title: string;
}

export interface CourseCell {
  enrolled: boolean;
  pct: number;
}

export type MissionStatus = "in_progress" | "submitted" | "passed" | "failed" | "abandoned";

export interface MissionCell {
  status: MissionStatus;
  score: number | null;
  attempt_no: number;
  /** Design v2 (7D-9) — per-step entry state for design missions. */
  steps?: Record<string, boolean> | null;
}

export interface ProgressGridRow {
  user_id: string;
  full_name: string;
  courses: Record<string, CourseCell>;
  missions: Record<string, MissionCell>;
}

export interface ProgressGrid {
  cohort_id: string;
  courses: ProgressGridCourse[];
  missions: ProgressGridMission[];
  rows: ProgressGridRow[];
}

export const getProgressGridApi = (cohortId: string) =>
  api.get<ProgressGrid>("/lms/admin/progress-grid", { params: { cohort_id: cohortId } }).then((r) => r.data);

// ── all-students single-item views (2026-08-12) ─────────────────────────────

export interface CourseProgressRow {
  user_id: string;
  full_name: string;
  pct: number;
}

export interface CourseProgressAll {
  course_id: string;
  course_title: string;
  rows: CourseProgressRow[];
  total?: number | null;
  page?: number | null;
  page_size?: number | null;
  total_pages?: number | null;
}

export interface MissionProgressRow {
  user_id: string;
  full_name: string;
  status: MissionStatus;
  score: number | null;
  attempt_no: number;
  school_name: string | null;
  grade: string | null;
  invitation_code_used: string | null;
  started_at: string | null;
  /** Per-step entry state; null for mission kinds with no step model. */
  steps: Record<string, boolean> | null;
}

export interface MissionStepLabel {
  key: string;
  label: string;
}

export interface MissionProgressAll {
  mission_id: string;
  mission_title: string;
  /** The step columns to render, in order — sent by the server so the
   * header can never drift from the booleans the rows carry. */
  step_labels: MissionStepLabel[];
  has_steps: boolean;
  rows: MissionProgressRow[];
  total?: number | null;
  page?: number | null;
  page_size?: number | null;
  total_pages?: number | null;
}

export const getCourseProgressApi = (courseId: string, cohortId?: string) =>
  api.get<CourseProgressAll>("/lms/admin/progress/courses", {
    params: { course_id: courseId, cohort_id: cohortId || undefined },
  }).then((r) => r.data);

export const getCourseProgressPagedApi = (
  courseId: string,
  params: { cohort_id?: string; q?: string; page?: number; page_size?: number } = {},
) =>
  api
    .get<CourseProgressAll>("/lms/admin/progress/courses/paged", {
      params: { course_id: courseId, ...params },
    })
    .then((r) => r.data);

export const getMissionProgressApi = (missionId: string) =>
  api.get<MissionProgressAll>(`/lms/admin/progress/missions/${missionId}`).then((r) => r.data);

export const getMissionProgressPagedApi = (
  missionId: string,
  params: { q?: string; page?: number; page_size?: number } = {},
) =>
  api
    .get<MissionProgressAll>(`/lms/admin/progress/missions/${missionId}/paged`, { params })
    .then((r) => r.data);

// ── overview lists (2026-08-14) — the landing view for each tab ────────────

export interface CourseOverviewRow {
  course_id: string;
  title: string;
  enrolled_count: number;
  completed_count: number;
  completion_pct: number;
}

export interface MissionOverviewRow {
  mission_id: string;
  title: string;
  kind: string;
  attempted_count: number;
  passed_count: number;
  completion_pct: number;
}

export const getCoursesOverviewApi = () =>
  api.get<CourseOverviewRow[]>("/lms/admin/progress/courses-overview").then((r) => r.data);

export const getMissionsOverviewApi = () =>
  api.get<MissionOverviewRow[]>("/lms/admin/progress/missions-overview").then((r) => r.data);

// ── Orbit Analytics, Student Activity, Question Bank & Excel Import ──────

export type OrbitPeriod = "today" | "week" | "month";

export interface OrbitDailyBreakdown {
  date: string;
  active_students: number;
  lessons_passed: number;
  attempts: number;
  accuracy_pct: number | null;
  daily_refills_used: number;
  minutes: number;
}

export interface OrbitHardestQuestion {
  question_id: string;
  lesson_id: string;
  lesson_title: string;
  track_title: string;
  kind: string;
  prompt: string;
  attempts: number;
  students: number;
  accuracy_pct: number;
  top_wrong_choice_index: number | null;
  top_wrong_choice_label: string | null;
  top_wrong_share_pct: number | null;
}

export interface OrbitAdminOverview {
  period: OrbitPeriod;
  period_start: string;
  period_end: string;
  active_students: number;
  students_completed_today: number;
  total_lessons_passed: number;
  total_attempts: number;
  avg_accuracy_pct: number | null;
  avg_minutes_per_learner: number;
  daily_missions_used: number;
  daily_missions_refueled: number;
  active_questions: number;
  daily_pool_questions: number;
  daily_breakdown: OrbitDailyBreakdown[];
  hardest_questions: OrbitHardestQuestion[];
}

export interface OrbitStudentRow {
  user_id: string;
  full_name: string;
  email: string;
  orbit_points: number;
  streak: number;
  completed_today: boolean;
  fuel: number;
  daily_refill_used_today: boolean;
  lessons_passed: number;
  total_attempts: number;
  accuracy_pct: number | null;
  days_active: number;
  period_window_days: number;
  minutes_spent: number;
  last_active_at: string | null;
}

export interface OrbitLessonStat {
  lesson_id: string;
  track_id: string;
  track_title: string;
  lesson_title: string;
  level: string;
  question_count: number;
  students_attempted: number;
  students_passed: number;
  pass_rate_pct: number | null;
  avg_score_pct: number | null;
}

export interface OrbitQuestionAdmin {
  id: string;
  lesson_id: string;
  lesson_title: string;
  track_id: string;
  track_title: string;
  kind: string;
  prompt: string;
  explain: string;
  hint: string | null;
  payload: Record<string, unknown>;
  in_daily_pool: boolean;
  is_active: boolean;
  attempts: number;
  accuracy_pct: number | null;
  lapses: number;
}

export interface OrbitCatalogLookupLesson {
  id: string;
  track_id: string;
  track_title: string;
  title: string;
}

export interface OrbitCohortOption {
  id: string;
  name: string;
  program_name: string | null;
  organization_id: string | null;
}

export interface OrbitImportResult {
  dry_run: boolean;
  created: number;
  skipped_duplicates: number;
  errors: string[];
  preview_rows: Array<{
    row_num: number;
    lesson_id: string;
    kind: string;
    prompt: string;
    in_daily_pool: boolean;
    status: "new" | "duplicate";
  }>;
}

export interface OrbitStudentDetail {
  user_id: string;
  full_name: string;
  email: string;
  streak: number;
  completed_today: boolean;
  orbit_points: number;
  fuel: number;
  max_fuel: number;
  daily_mission_used_today: boolean;
  refueled_today: boolean;
  reminder_enabled: boolean;
  reminder_timezone: string;
  lessons_passed: number;
  lessons_attempted: number;
  total_attempts: number;
  accuracy_pct: number | null;
  lessons: Array<{
    lesson_id: string;
    track_id: string;
    track_title: string;
    lesson_title: string;
    passed: boolean;
    best_correct: number;
    best_total: number;
    attempts_count: number;
    last_attempted_at: string | null;
  }>;
  due_reviews: Array<{
    question_id: string;
    prompt: string;
    lesson_title: string;
    box: number;
    due_date: string;
    lapses: number;
  }>;
}

export interface OrbitQuestionQualityItem {
  question_id: string;
  lesson_id: string;
  lesson_title: string;
  track_title: string;
  kind: string;
  prompt: string;
  answers: number;
  accuracy_pct: number;
  flags: Array<"too-hard" | "too-easy" | "unused-option">;
  unused_options: string[];
}

export interface OrbitQuestionQuality {
  total_answers_analyzed: number;
  total_questions_analyzed: number;
  min_answers_threshold: number;
  min_option_answers_threshold: number;
  items: OrbitQuestionQualityItem[];
}

export interface OrbitPagedEnvelope<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export const getOrbitCohortsApi = (scope: "admin" | "instructor") =>
  api.get<OrbitCohortOption[]>(`/lms/${scope}/orbit/cohorts`).then((r) => r.data);

export const getOrbitOverviewApi = (
  scope: "admin" | "instructor",
  period: OrbitPeriod = "today",
  cohortId?: string,
) =>
  api
    .get<OrbitAdminOverview>(`/lms/${scope}/orbit/overview`, {
      params: { period, cohort_id: cohortId || undefined },
    })
    .then((r) => r.data);

export const getOrbitStudentsPagedApi = (
  scope: "admin" | "instructor",
  params: { period?: OrbitPeriod; cohort_id?: string; q?: string; status_filter?: string; page?: number; page_size?: number } = {},
) =>
  api
    .get<OrbitPagedEnvelope<OrbitStudentRow>>(`/lms/${scope}/orbit/students/paged`, { params })
    .then((r) => r.data);

export const getOrbitLessonsPagedApi = (
  scope: "admin" | "instructor",
  params: { period?: OrbitPeriod; cohort_id?: string; q?: string; track_id?: string; page?: number; page_size?: number } = {},
) =>
  api
    .get<OrbitPagedEnvelope<OrbitLessonStat>>(`/lms/${scope}/orbit/lessons/paged`, { params })
    .then((r) => r.data);

export const getOrbitStudentDetailApi = (
  scope: "admin" | "instructor",
  userId: string,
) =>
  api.get<OrbitStudentDetail>(`/lms/${scope}/orbit/students/${userId}`).then((r) => r.data);

export const getOrbitLessonsLookupApi = () =>
  api.get<OrbitCatalogLookupLesson[]>("/lms/admin/orbit/lessons/lookup").then((r) => r.data);

export const getOrbitQuestionsPagedApi = (params: {
  q?: string;
  lesson_id?: string;
  kind?: string;
  include_inactive?: boolean;
  page?: number;
  page_size?: number;
} = {}) =>
  api.get<OrbitPagedEnvelope<OrbitQuestionAdmin>>("/lms/admin/orbit/questions/paged", { params }).then((r) => r.data);

export const createOrbitQuestionApi = (body: {
  lesson_id: string;
  kind: string;
  prompt: string;
  explain: string;
  hint?: string | null;
  payload: Record<string, unknown>;
  in_daily_pool: boolean;
}) => api.post<OrbitQuestionAdmin>("/lms/admin/orbit/questions", body).then((r) => r.data);

export const updateOrbitQuestionApi = (
  questionId: string,
  body: Partial<{
    lesson_id: string;
    kind: string;
    prompt: string;
    explain: string;
    hint: string | null;
    payload: Record<string, unknown>;
    in_daily_pool: boolean;
    is_active: boolean;
  }>,
) => api.patch<OrbitQuestionAdmin>(`/lms/admin/orbit/questions/${encodeURIComponent(questionId)}`, body).then((r) => r.data);

export async function downloadOrbitQuestionTemplateXlsx(): Promise<Blob> {
  const { data } = await api.get("/lms/admin/orbit/questions/template.xlsx", {
    responseType: "blob",
  });
  return data;
}

export const getOrbitQuestionQualityApi = () =>
  api.get<OrbitQuestionQuality>("/lms/admin/orbit/questions/quality").then((r) => r.data);

export async function downloadOrbitQuestionQualityCsv(): Promise<Blob> {
  const { data } = await api.get("/lms/admin/orbit/questions/quality.csv", {
    responseType: "blob",
  });
  return data;
}

export async function importOrbitQuestionsXlsxApi(file: File, dryRun = false): Promise<OrbitImportResult> {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<OrbitImportResult>("/lms/admin/orbit/questions/import-xlsx", form, {
    params: { dry_run: dryRun },
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}
