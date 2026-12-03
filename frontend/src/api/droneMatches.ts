import { api, apiBaseUrl, tokens } from "./client";

export type DroneMatchMode = "team_vs_team" | "individual_pickup";
export type DroneMatchStatus = "lobby" | "live" | "over";
export type DroneMatchSide = "A" | "B";
export type DroneMatchRole = "S" | "D";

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
  join_code: string;
  mode: DroneMatchMode;
  status: DroneMatchStatus;
  duration_s: number;
  score_a: number;
  score_b: number;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  players: DroneMatchPlayer[];
}

export async function createDroneMatchApi(body: {
  cohort_id: string;
  mode: DroneMatchMode;
  duration_s: number;
}): Promise<DroneMatchOut> {
  const { data } = await api.post<DroneMatchOut>("/missions/drone/matches", body);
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

export function createDroneMatchWs(matchId: string): WebSocket | null {
  const token = tokens.access;
  if (!token) return null;
  const wsUrl = `${apiBaseUrl.replace(/^http/, "ws")}/ws/drone-matches/${matchId}?token=${encodeURIComponent(token)}`;
  return new WebSocket(wsUrl);
}
