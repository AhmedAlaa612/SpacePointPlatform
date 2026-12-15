import { api, toWsBaseUrl, tokens } from "./client";

export type DroneMatchMode = "team_vs_team" | "individual_pickup";
export type DroneMatchStatus = "lobby" | "live" | "over" | "cancelled";
export type DroneMatchSide = "A" | "B";
export type DroneMatchRole = "S" | "D";
export type DroneMatchHandling = "easy" | "medium" | "hard" | "fpv";

export interface DroneMatchPlayer {
  id: string;
  user_id: string;
  team_id: string | null;
  side: DroneMatchSide;
  role: DroneMatchRole;
  callsign: string;
  goals: number;
  joined_at: string;
}

export interface DroneMatchOut {
  id: string;
  cohort_id: string;
  created_by: string | null;
  join_code: string;
  mode: DroneMatchMode;
  title: string | null;
  max_per_side: number;
  handling: DroneMatchHandling;
  sensitivity: number;
  status: DroneMatchStatus;
  duration_s: number;
  score_a: number;
  score_b: number;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  can_manage: boolean;
  departed_sides?: DroneMatchSide[];
  players: DroneMatchPlayer[];
}

export interface DroneMatchStandingRowOut {
  rank: number;
  user_id: string;
  callsign: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  goals_for: number;
  goals_against: number;
  points: number;
}

export interface DroneMatchStandingsOut {
  cohort_id: string;
  running_matches: number;
  completed_matches: number;
  points_win: number;
  points_draw: number;
  points_loss: number;
  standings: DroneMatchStandingRowOut[];
}

export interface StudentMatchCohortOut {
  id: string;
  name: string;
  program_name: string | null;
}

export interface StudentDroneMatchesOverviewOut {
  cohorts: StudentMatchCohortOut[];
  matches: DroneMatchOut[];
}

export async function createDroneMatchApi(body: {
  cohort_id: string;
  mode: DroneMatchMode;
  duration_s: number;
  title?: string;
  max_per_side?: number;
  handling?: DroneMatchHandling;
  sensitivity?: number;
}): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>("/missions/drone/matches", body);
  return data;
}

export async function getStudentDroneMatchesOverviewApi(): Promise<StudentDroneMatchesOverviewOut> {
  const { data } = await api.get<StudentDroneMatchesOverviewOut>("/missions/drone/matches/overview");
  return data;
}

export async function getCohortDroneMatchStandingsApi(
  cohortId: string,
  params?: { points_win?: number; points_draw?: number; points_loss?: number },
): Promise<DroneMatchStandingsOut> {
  const { data } = await api.get<DroneMatchStandingsOut>(`/missions/drone/matches/cohort/${cohortId}/standings`, {
    params,
  });
  return data;
}

export async function listCohortDroneMatchesApi(cohortId: string): Promise<DroneMatchOut[]> {
  const { data } = await api.get<DroneMatchOut[]>(`/missions/drone/matches/cohort/${cohortId}`);
  return data;
}

export async function getDroneMatchByCodeApi(joinCode: string): Promise<DroneMatchOut> {
  const code = joinCode.trim().toUpperCase();
  const { data } = await api.get<DroneMatchOut>(`/missions/drone/matches/code/${encodeURIComponent(code)}`);
  return data;
}

export async function joinDroneMatchApi(
  matchId: string,
  body: { side: DroneMatchSide; role: DroneMatchRole; callsign?: string },
): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/join`, body);
  return data;
}

export async function leaveDroneMatchApi(matchId: string): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/leave`);
  return data;
}

export async function startDroneMatchApi(matchId: string): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/start`);
  return data;
}

export async function scoreDroneMatchGoalApi(
  matchId: string,
  side: DroneMatchSide,
): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/goal`, { side });
  return data;
}

export async function endDroneMatchApi(matchId: string): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/end`);
  return data;
}

export async function resolveDroneMatchApi(
  matchId: string,
  action: "claim_win" | "cancel",
): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>(`/missions/drone/matches/${matchId}/resolve`, { action });
  return data;
}

export function createDroneMatchWs(matchId: string): WebSocket | null {
  const token = tokens.access;
  if (!token) return null;
  const wsUrl = `${toWsBaseUrl()}/ws/drone-matches/${matchId}?token=${encodeURIComponent(token)}`;
  return new WebSocket(wsUrl);
}
