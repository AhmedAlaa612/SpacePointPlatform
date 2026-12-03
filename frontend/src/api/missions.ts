/** Missions student API (P5-4) — thin wrappers over `/missions/*`. Types
 * mirror `schemas/missions.py` field for field.
 */
import { api } from "./client";
import type { Team } from "./teams";

export interface MissionVariantSummary {
  id: string;
  label: string;
  position: number;
  points: number;
}

export type MissionTeamPolicy = "solo" | "team" | "either";

export type MultiStepMissionKind = "design" | "rocketlab" | "drone";

export interface MissionCatalogItem {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  kind:
    | "design"
    | "rocketlab"
    | "drone"
    | "submission"
    | "quiz"
    | "checklist"
    | "operate"
    | "external"
    | "ground_station";
  track: string | null;
  image_url: string | null;
  variants: MissionVariantSummary[];
  locked: boolean;
  team_policy: MissionTeamPolicy;
}

export interface MissionSubStepMeta {
  key: string;
  label: string;
  optional: boolean;
}

export interface MissionStepMeta {
  key: string;
  label: string;
  attachable: boolean;
  selectable: boolean;
  gateable: boolean;
  prereqs: string[];
  substeps: MissionSubStepMeta[];
}

export type MissionStepsCatalog = Record<string, MissionStepMeta[]>;

export interface MissionPrerequisite {
  item_type: "course" | "mission";
  item_id: string;
  title: string;
  satisfied: boolean;
}

export interface MissionGraphNode {
  id: string;
  title: string;
  kind: MissionCatalogItem["kind"];
  track: string | null;
  locked: boolean;
  requires: string[];
}

export interface MissionQuizQuestion {
  prompt: string;
  options: { text: string }[];
}

/** A submission variant's brief — the one non-quiz config a student is
 * meant to read, because it *is* the assignment (Design v2, D6). */
export interface MissionSubmissionBrief {
  brief: string;
  deliverables: { title: string; detail: string }[];
  rubric: { criterion: string; detail: string }[];
  accepted_formats: string;
}

export type MissionVariantConfig =
  | Record<string, never>
  | { pass_threshold: number; questions: MissionQuizQuestion[] }
  | MissionSubmissionBrief;

export function submissionBrief(config: MissionVariantConfig): MissionSubmissionBrief | null {
  return "brief" in config ? (config as MissionSubmissionBrief) : null;
}

export interface MissionVariant {
  id: string;
  label: string;
  position: number;
  points: number;
  config: MissionVariantConfig;
}

export interface MissionAttempt {
  id: string;
  mission_id: string;
  variant_id: string;
  variant_label: string;
  attempt_no: number;
  status: "in_progress" | "submitted" | "passed" | "failed" | "abandoned";
  score: number | null;
  payload: Record<string, unknown>;
  started_at: string | null;
  submitted_at: string | null;
  decided_at: string | null;
  team_id: string | null;
  team_name: string | null;
  // Design-kind attempts only — the student's own name for this run. Null
  // for every other mission kind.
  design_name: string | null;
}

export interface MissionDetail {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  description: string | null;
  kind: MissionCatalogItem["kind"];
  track: string | null;
  image_url: string | null;
  variants: MissionVariant[];
  attempts: MissionAttempt[];
  prerequisites: MissionPrerequisite[];
  locked: boolean;
  team_policy: MissionTeamPolicy;
  my_teams: Team[];
}

export interface MissionQuizReviewQuestion {
  prompt: string | null;
  selected: number;
  correct: boolean;
  explanation: string | null;
  correct_text: string | null;
}

export interface MissionQuizReview {
  score: number;
  passed: boolean;
  questions: MissionQuizReviewQuestion[];
}

export interface MissionAttemptSubmitResult {
  attempt: MissionAttempt;
  review: MissionQuizReview | null;
}

export async function fetchMissionCatalog(): Promise<MissionCatalogItem[]> {
  const { data } = await api.get<MissionCatalogItem[]>("/missions");
  return data;
}

export async function fetchMissionStepsCatalog(): Promise<MissionStepsCatalog> {
  const { data } = await api.get<MissionStepsCatalog>("/missions/steps-catalog");
  return data;
}

export async function fetchMissionGraph(): Promise<MissionGraphNode[]> {
  const { data } = await api.get<MissionGraphNode[]>("/missions/graph");
  return data;
}

export async function fetchMission(missionId: string): Promise<MissionDetail> {
  const { data } = await api.get<MissionDetail>(`/missions/${missionId}`);
  return data;
}

export async function startMissionAttempt(
  missionId: string, variantId: string, teamId?: string, forceNew?: boolean,
): Promise<MissionAttempt> {
  const { data } = await api.post<MissionAttempt>(`/missions/${missionId}/attempts`, {
    variant_id: variantId, team_id: teamId || null, force_new: !!forceNew,
  });
  return data;
}

export async function fetchMyTeams(): Promise<Team[]> {
  const { data } = await api.get<Team[]>("/missions/teams/mine");
  return data;
}

export async function createTeam(name: string, memberIds: string[] = []): Promise<Team> {
  const { data } = await api.post<Team>("/missions/teams", { name, member_ids: memberIds });
  return data;
}

export async function fetchMissionAttempt(attemptId: string): Promise<MissionAttempt> {
  const { data } = await api.get<MissionAttempt>(`/missions/attempts/${attemptId}`);
  return data;
}

export async function submitQuizAttempt(attemptId: string, answers: number[]): Promise<MissionAttemptSubmitResult> {
  const { data } = await api.post<MissionAttemptSubmitResult>(`/missions/attempts/${attemptId}/submit`, { answers });
  return data;
}

export async function submitSubmissionAttempt(
  attemptId: string, artifactUrl: string, notes?: string,
): Promise<MissionAttemptSubmitResult> {
  const { data } = await api.post<MissionAttemptSubmitResult>(`/missions/attempts/${attemptId}/submit`, {
    artifact_url: artifactUrl, notes: notes || null,
  });
  return data;
}
