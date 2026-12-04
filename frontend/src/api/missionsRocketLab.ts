/** RocketLab API client (`/missions/rocketlab/*`, instructor & judge read-only detail). */
import { api } from "./client";

export type RocketClass = "water" | "model" | "hpr";
export type RocketStepKey =
  | "basics"
  | "dynamics"
  | "propulsion_lab"
  | "engines_vehicles"
  | "vehicle_design"
  | "flight_campaign"
  | "r2s";
export type RocketFlightKind = "flight_campaign" | "r2s_cold" | "r2s_hot" | "propulsion_sim" | "orbit";

export interface RocketLabFlightRun {
  id: string;
  run_kind: RocketFlightKind | string;
  rocket_class: RocketClass | string;
  passed: boolean;
  max_alt_m: number;
  max_vel_ms: number;
  max_mach: number;
  apogee_t_s: number;
  stability_cal: number;
  peak_thrust_n: number;
  total_impulse_ns: number;
  anomalies: Record<string, unknown>[];
  predictions: Record<string, unknown>;
  telemetry_summary: Record<string, unknown>[];
  logged_by: string | null;
  created_at: string;
}

export interface RocketLabState {
  id: string;
  attempt_id: string;
  mission_id: string;
  variant_id: string;
  attempt_status: string;
  rocket_class: RocketClass;
  rocket_name: string;
  active_step: RocketStepKey;
  design_state: Record<string, unknown>;
  substeps_done: Record<string, Record<string, boolean>>;
  steps_valid: Record<string, boolean>;
  confirmed_steps: string[];
  points_earned: number;
  step_gates: Record<string, boolean>;
  included_steps: Record<string, boolean>;
  frozen_steps: string[];
  flight_runs: RocketLabFlightRun[];
  updated_at: string | null;
  program_assignment_id?: string | null;
}

export interface RocketLabBriefing {
  mission_id: string;
  mission_title: string;
  mission_summary: string | null;
  variant_id: string;
  variant_label: string;
  points: number;
  team_policy: string;
}

export async function fetchRocketLabBriefing(missionId: string, variantId?: string): Promise<RocketLabBriefing> {
  const { data } = await api.get<RocketLabBriefing>(`/missions/rocketlab/briefing/${missionId}`, {
    params: variantId ? { variant_id: variantId } : undefined,
  });
  return data;
}

export async function fetchRocketLabState(attemptId: string): Promise<RocketLabState> {
  const { data } = await api.get<RocketLabState>(`/missions/rocketlab/attempts/${attemptId}`);
  return data;
}

export async function patchRocketLabState(
  attemptId: string,
  body: {
    rocket_class?: RocketClass;
    rocket_name?: string;
    active_step?: RocketStepKey;
    design_state?: Record<string, unknown>;
    points_earned?: number;
  },
): Promise<RocketLabState> {
  const { data } = await api.patch<RocketLabState>(`/missions/rocketlab/attempts/${attemptId}`, body);
  return data;
}

export interface RocketFlightRunIn {
  run_kind: RocketFlightKind;
  rocket_class: RocketClass;
  passed: boolean;
  max_alt_m?: number;
  max_vel_ms?: number;
  max_mach?: number;
  apogee_t_s?: number;
  stability_cal?: number;
  peak_thrust_n?: number;
  total_impulse_ns?: number;
  config_snapshot?: Record<string, unknown>;
  anomalies?: Record<string, unknown>[];
  predictions?: Record<string, unknown>;
  telemetry_summary?: Record<string, unknown>[];
}

export async function logRocketLabFlight(
  attemptId: string,
  body: RocketFlightRunIn,
): Promise<RocketLabState> {
  const { data } = await api.post<RocketLabState>(`/missions/rocketlab/attempts/${attemptId}/flights`, body);
  return data;
}

export async function confirmRocketLabStep(attemptId: string, stepKey: RocketStepKey): Promise<RocketLabState> {
  const { data } = await api.post<RocketLabState>(`/missions/rocketlab/attempts/${attemptId}/steps/${stepKey}/confirm`);
  return data;
}

export async function completeRocketLabMission(attemptId: string): Promise<RocketLabState> {
  const { data } = await api.post<RocketLabState>(`/missions/rocketlab/attempts/${attemptId}/complete`);
  return data;
}

export async function fetchRocketLabDetailInstructor(attemptId: string): Promise<RocketLabState> {
  const { data } = await api.get<RocketLabState>(`/missions/instructor/attempts/${attemptId}/rocketlab-detail`);
  return data;
}

export async function fetchRocketLabDetailJudge(teamId: string, attemptId: string): Promise<RocketLabState> {
  const { data } = await api.get<RocketLabState>(`/competitions/judge/teams/${teamId}/mission-runs/${attemptId}/rocketlab-detail`);
  return data;
}
