/** Judge Tournament Arena page (/judge/tournament & /organization/judging/tournament)
 * built strictly with SpacePoint Tailwind theme tokens (.sp-wireframe-header,
 * bg-primary, border-border, border-primary). */
import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Trophy } from "lucide-react"
import { getMyJudgeCohortsApi, type CompetitionJudgeCohort } from "@/api/competitions"
import {
  addTournamentMatchExtraTimeApi,
  endTournamentMatchApi,
  endTournamentSetApi,
  getTournamentDetailApi,
  listCohortTournamentsApi,
  pauseTournamentMatchApi,
  recordTournamentGoalApi,
  resetTournamentMatchApi,
  startTournamentMatchApi,
  undoTournamentGoalApi,
  type GoalSide,
  type TournamentDetail,
} from "@/api/tournaments"
import { TournamentBracketMap } from "@/components/competitions/tournament/TournamentBracketMap"
import { TournamentLeagueTable } from "@/components/competitions/tournament/TournamentLeagueTable"
import { TournamentLiveArena } from "@/components/competitions/tournament/TournamentLiveArena"
import { TournamentMatchCards } from "@/components/competitions/tournament/TournamentMatchCards"
import { TournamentPodiumBanner } from "@/components/competitions/tournament/TournamentPodium"
import { EmptyState, Spinner } from "@/components/ui/primitives"
import { useToast } from "@/components/ui/toast"
import { getErrorMessage } from "@/lib/utils"

type JudgeViewTab = "matches" | "overview"

export default function JudgeTournament() {
  const qc = useQueryClient()
  const toast = useToast()

  const isOrgSurface =
    typeof window !== "undefined" && window.location.pathname.startsWith("/organization")
  const scope = isOrgSurface ? "org" : "all"

  const { data: cohorts = [], isLoading: cohortsLoading } = useQuery<CompetitionJudgeCohort[]>({
    queryKey: ["judge-cohorts", scope],
    queryFn: () => getMyJudgeCohortsApi(scope),
  })

  const [cohortId, setCohortId] = useState<string | null>(null)
  const [tournamentId, setTournamentId] = useState<string | null>(null)
  const [viewTab, setViewTab] = useState<JudgeViewTab>("matches")
  const [activeMatchId, setActiveMatchId] = useState<string | null>(null)

  useEffect(() => {
    if (!cohortId && cohorts.length > 0) setCohortId(cohorts[0].id)
  }, [cohorts, cohortId])

  const { data: tournaments = [], isLoading: tournamentsLoading } = useQuery({
    queryKey: ["cohort-tournaments", "judge", cohortId],
    queryFn: () => listCohortTournamentsApi(cohortId!, "judge"),
    enabled: Boolean(cohortId),
  })

  useEffect(() => {
    if (tournaments.length === 0) {
      setTournamentId(null)
      setActiveMatchId(null)
      return
    }
    if (!tournamentId || !tournaments.some((t) => t.id === tournamentId)) {
      setTournamentId(tournaments[0].id)
      setActiveMatchId(null)
    }
  }, [tournaments, tournamentId])

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ["tournament-detail", "judge", tournamentId],
    queryFn: () => getTournamentDetailApi(tournamentId!, "judge"),
    enabled: Boolean(tournamentId),
    refetchInterval: 5000,
  })

  const syncCache = (updated: TournamentDetail) => {
    qc.setQueryData(["tournament-detail", "judge", updated.tournament.id], updated)
    void qc.invalidateQueries({ queryKey: ["cohort-tournaments", "judge", cohortId] })
  }

  const startMut = useMutation({
    mutationFn: (matchId: string) => startTournamentMatchApi(tournamentId!, matchId, "judge"),
    onSuccess: syncCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to start match")),
  })
  const pauseMut = useMutation({
    mutationFn: (matchId: string) => pauseTournamentMatchApi(tournamentId!, matchId, "judge"),
    onSuccess: syncCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to pause match")),
  })
  const goalMut = useMutation({
    mutationFn: ({ matchId, side }: { matchId: string; side: GoalSide }) =>
      recordTournamentGoalApi(tournamentId!, matchId, side, "judge"),
    onSuccess: syncCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to record goal")),
  })
  const undoGoalMut = useMutation({
    mutationFn: ({ matchId, side }: { matchId: string; side: GoalSide }) =>
      undoTournamentGoalApi(tournamentId!, matchId, side, "judge"),
    onSuccess: syncCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to undo goal")),
  })
  const endMut = useMutation({
    mutationFn: ({ matchId, winnerTeamId }: { matchId: string; winnerTeamId?: string | null }) =>
      endTournamentMatchApi(tournamentId!, matchId, winnerTeamId, "judge"),
    onSuccess: (updated) => {
      syncCache(updated)
      toast.success("Match finished and standings updated")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to end match")),
  })
  const endSetMut = useMutation({
    mutationFn: ({ matchId, winnerTeamId }: { matchId: string; winnerTeamId?: string | null }) =>
      endTournamentSetApi(tournamentId!, matchId, winnerTeamId, "judge"),
    onSuccess: (updated) => {
      syncCache(updated)
      toast.success("Set saved")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to end set")),
  })
  const resetMut = useMutation({
    mutationFn: (matchId: string) => resetTournamentMatchApi(tournamentId!, matchId, "judge"),
    onSuccess: syncCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to reset match")),
  })
  const extraTimeMut = useMutation({
    mutationFn: ({ matchId, extraSeconds }: { matchId: string; extraSeconds: number }) =>
      addTournamentMatchExtraTimeApi(tournamentId!, matchId, extraSeconds, "judge"),
    onSuccess: (updated) => {
      syncCache(updated)
      toast.success("Extra time added")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to add extra time")),
  })

  const activeMatch = useMemo(
    () => detail?.matches.find((m) => m.id === activeMatchId) ?? null,
    [detail, activeMatchId],
  )

  if (cohortsLoading) return <Spinner />
  if (cohorts.length === 0) {
    return (
      <EmptyState
        title="No competitions assigned yet"
        hint="Ask operations to assign you as a judge for a cohort."
      />
    )
  }

  const activeCohort = cohorts.find((c) => c.id === cohortId) ?? cohorts[0]

  if (activeMatch && detail) {
    const isBusy =
      startMut.isPending ||
      pauseMut.isPending ||
      goalMut.isPending ||
      undoGoalMut.isPending ||
      endMut.isPending ||
      endSetMut.isPending ||
      resetMut.isPending ||
      extraTimeMut.isPending

    return (
      <TournamentLiveArena
        match={activeMatch}
        format={detail.tournament.format}
        setsPerMatch={detail.tournament.sets_per_match}
        isBusy={isBusy}
        onBack={() => setActiveMatchId(null)}
        onStart={() => startMut.mutate(activeMatch.id)}
        onPause={() => pauseMut.mutate(activeMatch.id)}
        onGoal={(side) => goalMut.mutate({ matchId: activeMatch.id, side })}
        onUndoGoal={(side) => undoGoalMut.mutate({ matchId: activeMatch.id, side })}
        onEnd={(winnerTeamId) => endMut.mutate({ matchId: activeMatch.id, winnerTeamId })}
        onEndSet={(winnerTeamId) => endSetMut.mutate({ matchId: activeMatch.id, winnerTeamId })}
        onReset={() => resetMut.mutate(activeMatch.id)}
        onExtraTime={(extraSeconds) =>
          extraTimeMut.mutate({ matchId: activeMatch.id, extraSeconds })
        }
      />
    )
  }

  return (
    <div className="space-y-5">
      {/* SpacePoint CohortHeader-Style Judge Arena Header */}
      <div className="sp-wireframe-header relative overflow-hidden -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-10 lg:-mt-10 px-4 sm:px-6 lg:px-10 pt-5 space-y-4">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-64 opacity-10"
        />

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 pb-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/70">
              <Trophy size={14} />
              <span>Judge Arena</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {detail ? detail.tournament.name : activeCohort.name}
            </h1>
            <div className="text-xs font-medium text-white/75">
              {activeCohort.program_name}
            </div>
          </div>

          {detail && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setViewTab("matches")}
                className={`h-9 px-3.5 text-xs font-semibold rounded-[10px] transition-colors cursor-pointer ${
                  viewTab === "matches"
                    ? "bg-primary text-primary-foreground"
                    : "border-2 border-white/40 text-white hover:bg-white/10"
                }`}
              >
                Matches
              </button>
              <button
                type="button"
                onClick={() => setViewTab("overview")}
                className={`h-9 px-3.5 text-xs font-semibold rounded-[10px] transition-colors cursor-pointer ${
                  viewTab === "overview"
                    ? "bg-primary text-primary-foreground"
                    : "border-2 border-white/40 text-white hover:bg-white/10"
                }`}
              >
                {detail.tournament.format === "cup" ? "Tournament Map" : "League Table"}
              </button>
            </div>
          )}
        </div>

        {/* Cohort Switcher (when assigned to multiple cohorts) */}
        {cohorts.length > 1 && (
          <div className="relative z-10 flex items-center gap-1 border-b border-white/15 overflow-x-auto">
            {cohorts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCohortId(c.id)}
                className={`h-9 px-3 -mb-px border-b-2 text-sm font-medium shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                  c.id === cohortId
                    ? "border-white text-white"
                    : "border-transparent text-white/70 hover:text-white"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Tournament Switcher if cohort has >1 tournament */}
      {tournaments.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {tournaments.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTournamentId(t.id)}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer ${
                t.id === tournamentId
                  ? "border-primary text-primary font-bold"
                  : "border border-border text-foreground hover:bg-muted/30"
              }`}
            >
              <span>{t.name}</span>
              <span className="px-1.5 py-0.5 rounded-[10px] bg-primary/15 text-primary uppercase text-[10px] font-bold">
                {t.format === "cup" ? "Cup" : "League"}
              </span>
            </button>
          ))}
        </div>
      )}

      {(tournamentsLoading || detailLoading) && <Spinner />}

      {!tournamentsLoading && tournaments.length === 0 && (
        <EmptyState
          title="No tournaments in this cohort yet"
          hint="Operations can create a Cup or League tournament from the Cohort Judging tab."
        />
      )}

      {detail && viewTab === "matches" && (
        <TournamentMatchCards
          matches={detail.matches}
          mode="judge"
          onStartOrOpenArena={(match) => setActiveMatchId(match.id)}
        />
      )}

      {detail && viewTab === "overview" && (
        <div className="space-y-5">
          <TournamentPodiumBanner
            podium={detail.podium}
            format={detail.tournament.format}
          />
          {detail.tournament.format === "cup" ? (
            <TournamentBracketMap
              matches={detail.matches}
              canManage={false}
              onOpenArena={(match) => setActiveMatchId(match.id)}
            />
          ) : (
            <TournamentLeagueTable
              tournament={detail.tournament}
              standings={detail.standings}
              matches={detail.matches}
            />
          )}
        </div>
      )}
    </div>
  )
}
