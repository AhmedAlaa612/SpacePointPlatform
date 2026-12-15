/** Cohort Tournament Management API client (2026-12) — mirrors
 * backend/app/schemas/tournaments.py and routers/competitions/tournaments.py. */
import { api } from "@/api/client"

export type TournamentFormat = "cup" | "league"
export type TournamentStatus = "draft" | "active" | "completed"
export type MatchStatus = "scheduled" | "live" | "paused" | "completed"
export type GoalSide = "a" | "b"
export type TournamentRoleSurface = "admin" | "judge"

export interface TournamentSummary {
  id: string
  cohort_id: string
  name: string
  format: TournamentFormat
  match_duration_seconds: number
  sets_per_match: number
  tiebreaker_duration_seconds: number
  points_win: number
  points_draw: number
  points_loss: number
  rubric_criterion_key: string | null
  rank_points_config: Record<string, number>
  excluded_team_ids: string[]
  status: TournamentStatus
  total_matches: number
  completed_matches: number
  live_matches: number
  created_at: string
  updated_at: string
}

export interface TournamentTeamOption {
  id: string
  name: string
  roster_team_id: string | null
  is_observer: boolean
}

export interface TournamentGoal {
  id: string
  match_id: string
  team_id: string
  team_name: string
  side: GoalSide
  set_number: number
  elapsed_seconds: number
  remaining_seconds: number
  scored_at: string
}

export interface TournamentSetScore {
  set_number: number
  is_tiebreaker: boolean
  score_a: number
  score_b: number
  winner_side: "a" | "b" | "draw" | null
  status: MatchStatus
}

export interface TournamentMatch {
  id: string
  tournament_id: string
  round_number: number
  round_label: string
  match_order: number
  is_third_place: boolean
  team_a_id: string | null
  team_a_name: string | null
  team_b_id: string | null
  team_b_name: string | null
  score_a: number
  score_b: number
  current_set: number
  sets_data: TournamentSetScore[]
  winner_team_id: string | null
  next_match_id: string | null
  next_match_slot: "a" | "b" | null
  status: MatchStatus
  duration_seconds: number
  remaining_seconds: number
  effective_remaining_seconds: number
  timer_started_at: string | null
  started_at: string | null
  ended_at: string | null
  goals: TournamentGoal[]
}

export interface TournamentStandingRow {
  rank: number
  team_id: string
  team_name: string
  played: number
  won: number
  drawn: number
  lost: number
  sets_won: number
  sets_lost: number
  set_diff: number
  goals_for: number
  goals_against: number
  goal_diff: number
  points: number
  competition_points: number | null
}

export interface TournamentPodiumEntry {
  rank: number
  team_id: string
  team_name: string
  competition_points: number | null
}

export interface TournamentPodium {
  mode: "none" | "winner_only" | "full"
  first: TournamentPodiumEntry | null
  second: TournamentPodiumEntry | null
  third: TournamentPodiumEntry | null
}

export interface TournamentRubricCriterionOption {
  key: string
  label: string
  max_points: number
  scored_by: string
}

export interface TournamentDetail {
  tournament: TournamentSummary
  teams: TournamentTeamOption[]
  matches: TournamentMatch[]
  standings: TournamentStandingRow[]
  podium: TournamentPodium
  rubric_criteria: TournamentRubricCriterionOption[]
  played_pairs: [string, string][]
}

export interface TournamentCreatePayload {
  name: string
  format: TournamentFormat
  match_duration_seconds: number
  sets_per_match?: number
  tiebreaker_duration_seconds?: number
  points_win: number
  points_draw: number
  points_loss: number
  rubric_criterion_key?: string | null
  rank_points_config?: Record<string, number>
  excluded_team_ids?: string[]
}

export interface TournamentUpdatePayload {
  name?: string
  format?: TournamentFormat
  match_duration_seconds?: number
  sets_per_match?: number
  tiebreaker_duration_seconds?: number
  points_win?: number
  points_draw?: number
  points_loss?: number
  rubric_criterion_key?: string | null
  clear_rubric_criterion?: boolean
  rank_points_config?: Record<string, number>
  excluded_team_ids?: string[]
  status?: TournamentStatus
}

export interface OpsEditMatchPayload {
  round_label?: string
  team_a_id?: string | null
  team_b_id?: string | null
  clear_team_a?: boolean
  clear_team_b?: boolean
  score_a?: number
  score_b?: number
  sets_data?: TournamentSetScore[]
  current_set?: number
  status?: MatchStatus
  winner_team_id?: string | null
  clear_winner?: boolean
  duration_seconds?: number
}

export interface ApplyRubricResult {
  criterion_key: string
  criterion_label: string
  updated_teams: number
  scores_applied: Record<string, number>
}

function basePrefix(surface: TournamentRoleSurface): string {
  return surface === "judge" ? "/competitions/judge" : "/competitions/admin"
}

export async function listCohortTournamentsApi(
  cohortId: string,
  surface: TournamentRoleSurface = "admin",
): Promise<TournamentSummary[]> {
  const { data } = await api.get<TournamentSummary[]>(
    `${basePrefix(surface)}/cohorts/${cohortId}/tournaments`,
  )
  return data
}

export async function createCohortTournamentApi(
  cohortId: string,
  payload: TournamentCreatePayload,
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `/competitions/admin/cohorts/${cohortId}/tournaments`,
    payload,
  )
  return data
}

export async function getTournamentDetailApi(
  tournamentId: string,
  surface: TournamentRoleSurface = "admin",
): Promise<TournamentDetail> {
  const { data } = await api.get<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}`,
  )
  return data
}

export async function updateTournamentApi(
  tournamentId: string,
  payload: TournamentUpdatePayload,
): Promise<TournamentDetail> {
  const { data } = await api.patch<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}`,
    payload,
  )
  return data
}

export async function deleteTournamentApi(tournamentId: string): Promise<void> {
  await api.delete(`/competitions/admin/tournaments/${tournamentId}`)
}

export async function generateCupBracketApi(
  tournamentId: string,
  payload: {
    team_ids?: string[]
    include_third_place?: boolean
    shuffle_teams?: boolean
    reset?: boolean
  },
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/generate-cup`,
    payload,
  )
  return data
}

export async function generateLeagueRoundsApi(
  tournamentId: string,
  payload: { num_rounds: number; team_ids?: string[] },
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/generate-rounds`,
    payload,
  )
  return data
}

export async function addRoundMatchesApi(
  tournamentId: string,
  payload: {
    round_number?: number
    round_label?: string
    pairings: { team_a_id: string; team_b_id: string }[]
  },
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/round-matches`,
    payload,
  )
  return data
}

export async function addManualMatchApi(
  tournamentId: string,
  payload: {
    round_number: number
    round_label?: string
    team_a_id?: string | null
    team_b_id?: string | null
    duration_seconds?: number
    is_third_place?: boolean
  },
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/matches`,
    payload,
  )
  return data
}

export async function editTournamentMatchApi(
  tournamentId: string,
  matchId: string,
  payload: OpsEditMatchPayload,
): Promise<TournamentDetail> {
  const { data } = await api.patch<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/matches/${matchId}`,
    payload,
  )
  return data
}

export async function deleteTournamentMatchApi(
  tournamentId: string,
  matchId: string,
): Promise<TournamentDetail> {
  const { data } = await api.delete<TournamentDetail>(
    `/competitions/admin/tournaments/${tournamentId}/matches/${matchId}`,
  )
  return data
}

export async function startTournamentMatchApi(
  tournamentId: string,
  matchId: string,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/start`,
  )
  return data
}

export async function pauseTournamentMatchApi(
  tournamentId: string,
  matchId: string,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/pause`,
  )
  return data
}

export async function addTournamentMatchExtraTimeApi(
  tournamentId: string,
  matchId: string,
  extraSeconds: number,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/extra-time`,
    { extra_seconds: extraSeconds },
  )
  return data
}

export async function recordTournamentGoalApi(
  tournamentId: string,
  matchId: string,
  side: GoalSide,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/goal`,
    { side },
  )
  return data
}

export async function undoTournamentGoalApi(
  tournamentId: string,
  matchId: string,
  side: GoalSide,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/undo-goal`,
    { side },
  )
  return data
}

export async function endTournamentMatchApi(
  tournamentId: string,
  matchId: string,
  winnerTeamId?: string | null,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/end`,
    { winner_team_id: winnerTeamId ?? null },
  )
  return data
}

export async function endTournamentSetApi(
  tournamentId: string,
  matchId: string,
  winnerTeamId?: string | null,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/end-set`,
    { winner_team_id: winnerTeamId ?? null },
  )
  return data
}

export async function resetTournamentMatchApi(
  tournamentId: string,
  matchId: string,
  surface: TournamentRoleSurface = "judge",
): Promise<TournamentDetail> {
  const { data } = await api.post<TournamentDetail>(
    `${basePrefix(surface)}/tournaments/${tournamentId}/matches/${matchId}/reset`,
  )
  return data
}

export async function applyTournamentRubricApi(
  tournamentId: string,
): Promise<ApplyRubricResult> {
  const { data } = await api.post<ApplyRubricResult>(
    `/competitions/admin/tournaments/${tournamentId}/apply-rubric`,
  )
  return data
}

export function formatMatchClock(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

export function teamInitials(name: string | null | undefined): string {
  if (!name) return "?"
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase()
}
