/** Drone Bench API client (`/missions/drone/*`, instructor & judge read-only detail). */
import { api } from "./client";

export type DroneKit = "aio" | "bl" | "br";
export type DroneStepKey = "basics" | "electrical" | "pcb" | "mechanical" | "software" | "flight_lab";

export interface DroneFlightLog {
  id: string;
  mission_id_key: string;
  kit: string;
  passed: boolean;
  score: number;
  duration_s: number;
  metrics: Record<string, unknown>;
  telemetry_summary: Record<string, unknown>[];
  logged_by: string | null;
  created_at: string;
}

export interface DroneRunState {
  id: string;
  attempt_id: string;
  cohort_id?: string | null;
  mission_id: string;
  variant_id: string;
  attempt_status: string;
  active_kit: DroneKit;
  bench_name: string;
  active_step: DroneStepKey;
  state: Record<string, unknown>;
  substeps_done: Record<string, Record<string, boolean>>;
  steps_valid: Record<string, boolean>;
  confirmed_steps: string[];
  pcb_waived: boolean;
  points_earned: number;
  step_gates: Record<string, boolean>;
  included_steps: Record<string, boolean>;
  frozen_steps: string[];
  flight_logs: DroneFlightLog[];
  updated_at: string | null;
  program_assignment_id?: string | null;
}

export interface DroneBriefing {
  mission_id: string;
  mission_title: string;
  mission_summary: string | null;
  variant_id: string;
  variant_label: string;
  points: number;
  team_policy: string;
}

export async function fetchDroneBriefing(missionId: string, variantId?: string): Promise<DroneBriefing> {
  const { data } = await api.get<DroneBriefing>(`/missions/drone/briefing/${missionId}`, {
    params: variantId ? { variant_id: variantId } : undefined,
  });
  return data;
}

export async function fetchDroneState(attemptId: string): Promise<DroneRunState> {
  const { data } = await api.get<DroneRunState>(`/missions/drone/attempts/${attemptId}`);
  return data;
}

export async function patchDroneState(
  attemptId: string,
  body: {
    active_kit?: DroneKit;
    bench_name?: string;
    active_step?: DroneStepKey;
    state?: Record<string, unknown>;
    pcb_waived?: boolean;
    points_earned?: number;
  },
): Promise<DroneRunState> {
  const { data } = await api.patch<DroneRunState>(`/missions/drone/attempts/${attemptId}`, body);
  return data;
}

export async function logDroneFlight(
  attemptId: string,
  body: {
    mission_id_key: string;
    kit: DroneKit;
    passed: boolean;
    score: number;
    duration_s: number;
    metrics: Record<string, unknown>;
    telemetry_summary: Record<string, unknown>[];
  },
): Promise<DroneRunState> {
  const { data } = await api.post<DroneRunState>(`/missions/drone/attempts/${attemptId}/flights`, body);
  return data;
}

export async function confirmDroneStep(attemptId: string, stepKey: DroneStepKey): Promise<DroneRunState> {
  const { data } = await api.post<DroneRunState>(`/missions/drone/attempts/${attemptId}/steps/${stepKey}/confirm`);
  return data;
}

export async function completeDroneMission(attemptId: string): Promise<DroneRunState> {
  const { data } = await api.post<DroneRunState>(`/missions/drone/attempts/${attemptId}/complete`);
  return data;
}

export async function fetchDroneDetailInstructor(attemptId: string): Promise<DroneRunState> {
  const { data } = await api.get<DroneRunState>(`/missions/instructor/attempts/${attemptId}/drone-detail`);
  return data;
}

export async function fetchDroneDetailJudge(teamId: string, attemptId: string): Promise<DroneRunState> {
  const { data } = await api.get<DroneRunState>(`/competitions/judge/teams/${teamId}/mission-runs/${attemptId}/drone-detail`);
  return data;
}
