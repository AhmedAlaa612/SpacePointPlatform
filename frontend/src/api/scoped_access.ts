import { api } from "./client";

export type ScopedAccessMode = "lms" | "operations";

export interface EligibleInstructor {
  id: string;
  full_name: string;
  email: string;
  photo_url?: string | null;
  roles: string[];
}

export interface ScopedGrant {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  photo_url?: string | null;
  roles: string[];
  scope_type: "program" | "cohort";
  program_id?: string | null;
  program_name?: string | null;
  cohort_id?: string | null;
  cohort_name?: string | null;
  parent_program_id?: string | null;
  mode: ScopedAccessMode;
  can_author_courses: boolean;
  created_at: string;
}

export interface ScopedGrantUpsertInput {
  user_id: string;
  mode: ScopedAccessMode;
  can_author_courses: boolean;
}

export interface AdminScopedGrantCreateInput extends ScopedGrantUpsertInput {
  scope_type: "program" | "cohort";
  target_id: string;
}

export interface ProgramGrantsResponse {
  program_id: string;
  grants: ScopedGrant[];
  eligible_instructors: EligibleInstructor[];
}

export interface CohortGrantsResponse {
  cohort_id: string;
  direct_grants: ScopedGrant[];
  inherited_program_grants: ScopedGrant[];
  eligible_instructors: EligibleInstructor[];
}

export interface AdminTargetProgram {
  id: string;
  name: string;
  code?: string | null;
}

export interface AdminTargetCohort {
  id: string;
  name: string;
  program_id: string;
  program_name?: string | null;
}

export interface AdminGrantsOverviewResponse {
  grants: ScopedGrant[];
  eligible_instructors: EligibleInstructor[];
  programs: AdminTargetProgram[];
  cohorts: AdminTargetCohort[];
}

export interface MyAccessSummary {
  has_any_grant: boolean;
  has_ops_grant: boolean;
  can_author_courses: boolean;
  program_grants: ScopedGrant[];
  cohort_grants: ScopedGrant[];
  effective_cohort_modes: Record<string, ScopedAccessMode>;
}

export const getMyAccessSummaryApi = () =>
  api.get<MyAccessSummary>("/access-grants/me").then((r) => r.data);

export const getAdminAccessGrantsApi = () =>
  api.get<AdminGrantsOverviewResponse>("/access-grants/admin").then((r) => r.data);

export const upsertAdminAccessGrantApi = (data: AdminScopedGrantCreateInput) =>
  api.post<AdminGrantsOverviewResponse>("/access-grants/admin", data).then((r) => r.data);

export const deleteAdminAccessGrantApi = (grantId: string) =>
  api.delete<void>(`/access-grants/admin/${grantId}`).then((r) => r.data);

export const getProgramAccessGrantsApi = (programId: string) =>
  api.get<ProgramGrantsResponse>(`/access-grants/programs/${programId}`).then((r) => r.data);

export const upsertProgramAccessGrantApi = (programId: string, data: ScopedGrantUpsertInput) =>
  api.put<ProgramGrantsResponse>(`/access-grants/programs/${programId}`, data).then((r) => r.data);

export const deleteProgramAccessGrantApi = (programId: string, userId: string) =>
  api.delete<void>(`/access-grants/programs/${programId}/users/${userId}`).then((r) => r.data);

export const getCohortAccessGrantsApi = (cohortId: string) =>
  api.get<CohortGrantsResponse>(`/access-grants/cohorts/${cohortId}`).then((r) => r.data);

export const upsertCohortAccessGrantApi = (cohortId: string, data: ScopedGrantUpsertInput) =>
  api.put<CohortGrantsResponse>(`/access-grants/cohorts/${cohortId}`, data).then((r) => r.data);

export const deleteCohortAccessGrantApi = (cohortId: string, userId: string) =>
  api.delete<void>(`/access-grants/cohorts/${cohortId}/users/${userId}`).then((r) => r.data);
