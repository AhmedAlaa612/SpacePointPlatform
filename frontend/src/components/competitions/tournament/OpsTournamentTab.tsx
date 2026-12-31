/** Operations & Admin Tournament Management Tab — built strictly with native
 * SpacePoint Tailwind theme tokens (bg-primary, border-border, border-primary,
 * bg-card, sp-wireframe-header). */
import { useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import {
  Award,
  Check,
  LayoutGrid,
  Plus,
  Settings,
  Shuffle,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react"
import {
  addManualMatchApi,
  addRoundMatchesApi,
  addTournamentMatchExtraTimeApi,
  applyTournamentRubricApi,
  createCohortTournamentApi,
  deleteTournamentApi,
  deleteTournamentMatchApi,
  editTournamentMatchApi,
  endTournamentMatchApi,
  endTournamentSetApi,
  formatMatchClock,
  generateCupBracketApi,
  generateLeagueRoundsApi,
  getTournamentDetailApi,
  listCohortTournamentsApi,
  pauseTournamentMatchApi,
  recordTournamentGoalApi,
  resetTournamentMatchApi,
  startTournamentMatchApi,
  undoTournamentGoalApi,
  updateTournamentApi,
  type GoalSide,
  type OpsEditMatchPayload,
  type TournamentDetail,
  type TournamentFormat,
  type TournamentMatch,
} from "@/api/tournaments"
import { EditMatchModal } from "@/components/competitions/tournament/EditMatchModal"
import { RoundMatchesBuilderModal } from "@/components/competitions/tournament/RoundMatchesBuilderModal"
import { TournamentBracketMap } from "@/components/competitions/tournament/TournamentBracketMap"
import { TournamentLeagueTable } from "@/components/competitions/tournament/TournamentLeagueTable"
import { TournamentLiveArena } from "@/components/competitions/tournament/TournamentLiveArena"
import { TournamentMatchCards } from "@/components/competitions/tournament/TournamentMatchCards"
import { TournamentPodiumBanner } from "@/components/competitions/tournament/TournamentPodium"
import { EmptyState, Spinner } from "@/components/ui/primitives"
import { useToast } from "@/components/ui/toast"
import { getErrorMessage } from "@/lib/utils"

interface OpsTournamentTabProps {
  cohortId: string
  cohortName?: string
  readOnly?: boolean
}

export function OpsTournamentTab({
  cohortId,
  cohortName,
  readOnly = false,
}: OpsTournamentTabProps) {
  const qc = useQueryClient()
  const toast = useToast()

  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cupGenOpen, setCupGenOpen] = useState(false)
  const [roundBuilderOpen, setRoundBuilderOpen] = useState(false)
  const [manualMatchOpen, setManualMatchOpen] = useState(false)
  const [editingMatch, setEditingMatch] = useState<TournamentMatch | null>(null)
  const [activeArenaMatchId, setActiveArenaMatchId] = useState<string | null>(null)

  const [newName, setNewName] = useState(
    cohortName ? `${cohortName} Tournament` : "Drone Soccer Tournament",
  )
  const [newFormat, setNewFormat] = useState<TournamentFormat>("league")
  const [newDurationMin, setNewDurationMin] = useState(2)
  const [newSetsPerMatch, setNewSetsPerMatch] = useState(2)
  const [newTiebreakerMin, setNewTiebreakerMin] = useState(1)
  const [newWinPts, setNewWinPts] = useState(3)
  const [newDrawPts, setNewDrawPts] = useState(1)
  const [newLossPts, setNewLossPts] = useState(0)

  const [genRoundsCount, setGenRoundsCount] = useState(3)

  const [cupSelectedTeamIds, setCupSelectedTeamIds] = useState<string[]>([])
  const [cupThirdPlace, setCupThirdPlace] = useState(true)
  const [cupShuffle, setCupShuffle] = useState(true)
  const [leagueSelectedTeamIds, setLeagueSelectedTeamIds] = useState<string[]>([])
  const [leagueTeamsOpen, setLeagueTeamsOpen] = useState(false)
  const excludedReqSeqRef = useRef(0)

  const [manualRound, setManualRound] = useState(1)
  const [manualLabel, setManualLabel] = useState("Round 1")
  const [manualTeamA, setManualTeamA] = useState("")
  const [manualTeamB, setManualTeamB] = useState("")

  const [cfgName, setCfgName] = useState("")
  const [cfgDurationMin, setCfgDurationMin] = useState(2)
  const [cfgSetsPerMatch, setCfgSetsPerMatch] = useState(2)
  const [cfgTiebreakerMin, setCfgTiebreakerMin] = useState(1)
  const [cfgWinPts, setCfgWinPts] = useState(3)
  const [cfgDrawPts, setCfgDrawPts] = useState(1)
  const [cfgLossPts, setCfgLossPts] = useState(0)
  const [cfgRubricKey, setCfgRubricKey] = useState("")
  const [cfgRankRows, setCfgRankRows] = useState<{ rank: string; points: string }[]>([])
  const [confirmDeleteTourney, setConfirmDeleteTourney] = useState(false)

  const { data: tournaments = [], isLoading: listLoading } = useQuery({
    queryKey: ["cohort-tournaments", "admin", cohortId],
    queryFn: () => listCohortTournamentsApi(cohortId, "admin"),
  })

  useEffect(() => {
    if (tournaments.length === 0) {
      setSelectedTournamentId(null)
      return
    }
    if (!selectedTournamentId || !tournaments.some((t) => t.id === selectedTournamentId)) {
      setSelectedTournamentId(tournaments[0].id)
    }
  }, [tournaments, selectedTournamentId])

  const { data: detail, isLoading: detailLoading } = useQuery({
    queryKey: ["tournament-detail", "admin", selectedTournamentId],
    queryFn: () => getTournamentDetailApi(selectedTournamentId!, "admin"),
    enabled: Boolean(selectedTournamentId),
    refetchInterval: activeArenaMatchId ? 5000 : 15000,
  })

  useEffect(() => {
    if (!detail) return
    const t = detail.tournament
    setCfgName(t.name)
    setCfgDurationMin(Math.max(1, Math.round(t.match_duration_seconds / 60)))
    setCfgSetsPerMatch(t.sets_per_match ?? 1)
    setCfgTiebreakerMin(Math.max(1, Math.round((t.tiebreaker_duration_seconds ?? 60) / 60)))
    setCfgWinPts(t.points_win)
    setCfgDrawPts(t.points_draw)
    setCfgLossPts(t.points_loss)
    setCfgRubricKey(t.rubric_criterion_key ?? "")
    const entries = Object.entries(t.rank_points_config ?? {})
    if (entries.length > 0) {
      setCfgRankRows(
        entries
          .sort((a, b) => {
            if (a[0] === "default") return 1
            if (b[0] === "default") return -1
            return Number(a[0]) - Number(b[0])
          })
          .map(([rank, pts]) => ({ rank, points: String(pts) })),
      )
    } else {
      setCfgRankRows([
        { rank: "1", points: "" },
        { rank: "2", points: "" },
        { rank: "3", points: "" },
        { rank: "default", points: "" },
      ])
    }
  }, [detail?.tournament.id, detail?.tournament.updated_at])

  useEffect(() => {
    if (!detail) return
    const excludedSet = new Set(detail.tournament.excluded_team_ids ?? [])
    const included = detail.teams
      .filter((tm) => !excludedSet.has(tm.id))
      .map((tm) => tm.id)
    setCupSelectedTeamIds(included)
    setLeagueSelectedTeamIds(included)
    setLeagueTeamsOpen(detail.tournament.format === "league" && detail.matches.length === 0)
    setCupGenOpen(detail.tournament.format === "cup" && detail.matches.length === 0)
  }, [detail?.tournament.id])

  const syncDetailCache = (updated: TournamentDetail) => {
    qc.setQueryData(["tournament-detail", "admin", updated.tournament.id], updated)
    void qc.invalidateQueries({ queryKey: ["cohort-tournaments", "admin", cohortId] })
  }

  const createMut = useMutation({
    mutationFn: () =>
      createCohortTournamentApi(cohortId, {
        name: newName.trim() || "Drone Soccer Tournament",
        format: newFormat,
        match_duration_seconds: Math.max(30, Math.round(newDurationMin * 60)),
        sets_per_match: newSetsPerMatch,
        tiebreaker_duration_seconds: Math.max(15, Math.round(newTiebreakerMin * 60)),
        points_win: newWinPts,
        points_draw: newDrawPts,
        points_loss: newLossPts,
      }),
    onSuccess: (created) => {
      setCreating(false)
      setSelectedTournamentId(created.tournament.id)
      syncDetailCache(created)
      toast.success(`Created ${created.tournament.name}`)
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to create tournament")),
  })

  const updateMut = useMutation({
    mutationFn: () => {
      const rankMap: Record<string, number> = {}
      for (const row of cfgRankRows) {
        const key = row.rank.trim()
        const num = Number(row.points)
        if (key && row.points.trim() !== "" && Number.isFinite(num)) {
          rankMap[key] = num
        }
      }
      return updateTournamentApi(selectedTournamentId!, {
        name: cfgName.trim() || undefined,
        match_duration_seconds: Math.max(30, Math.round(cfgDurationMin * 60)),
        sets_per_match: cfgSetsPerMatch,
        tiebreaker_duration_seconds: Math.max(15, Math.round(cfgTiebreakerMin * 60)),
        points_win: cfgWinPts,
        points_draw: cfgDrawPts,
        points_loss: cfgLossPts,
        rubric_criterion_key: cfgRubricKey || null,
        clear_rubric_criterion: !cfgRubricKey,
        rank_points_config: rankMap,
      })
    },
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setSettingsOpen(false)
      toast.success("Tournament settings saved")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to save settings")),
  })

  const deleteTourneyMut = useMutation({
    mutationFn: () => deleteTournamentApi(selectedTournamentId!),
    onSuccess: () => {
      setConfirmDeleteTourney(false)
      setSettingsOpen(false)
      setSelectedTournamentId(null)
      void qc.invalidateQueries({ queryKey: ["cohort-tournaments", "admin", cohortId] })
      toast.success("Tournament deleted")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to delete tournament")),
  })

  const genCupMut = useMutation({
    mutationFn: () =>
      generateCupBracketApi(selectedTournamentId!, {
        team_ids: cupSelectedTeamIds,
        include_third_place: cupThirdPlace,
        shuffle_teams: cupShuffle,
        reset: true,
      }),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setCupGenOpen(false)
      toast.success("Knockout bracket generated")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to generate bracket")),
  })

  const saveExcludedMut = useMutation({
    mutationFn: ({ excludedIds }: { excludedIds: string[]; seq: number }) =>
      updateTournamentApi(selectedTournamentId!, { excluded_team_ids: excludedIds }),
    onSuccess: (updated, vars) => {
      if (vars.seq === excludedReqSeqRef.current) {
        syncDetailCache(updated)
      }
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to save team selection")),
  })

  const applyLeagueTeamSelection = (nextIncludedIds: string[]) => {
    if (!detail) return
    setLeagueSelectedTeamIds(nextIncludedIds)
    const nextIncludedSet = new Set(nextIncludedIds)
    const nextExcluded = detail.teams
      .filter((tm) => !nextIncludedSet.has(tm.id))
      .map((tm) => tm.id)
    excludedReqSeqRef.current += 1
    const seq = excludedReqSeqRef.current
    saveExcludedMut.mutate({ excludedIds: nextExcluded, seq })
  }

  const genRoundsMut = useMutation({
    mutationFn: (numRounds: number) =>
      generateLeagueRoundsApi(selectedTournamentId!, {
        num_rounds: numRounds,
        team_ids: leagueSelectedTeamIds,
      }),
    onSuccess: (updated, numRounds) => {
      syncDetailCache(updated)
      toast.success(`Generated ${numRounds} round${numRounds === 1 ? "" : "s"}`)
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to generate rounds")),
  })

  const addRoundMatchesMut = useMutation({
    mutationFn: (payload: {
      round_number: number
      round_label: string
      pairings: { team_a_id: string; team_b_id: string }[]
    }) => addRoundMatchesApi(selectedTournamentId!, payload),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setRoundBuilderOpen(false)
      toast.success("Round matches added")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to add round matches")),
  })

  const addManualMut = useMutation({
    mutationFn: () =>
      addManualMatchApi(selectedTournamentId!, {
        round_number: manualRound,
        round_label: manualLabel.trim() || `Round ${manualRound}`,
        team_a_id: manualTeamA || null,
        team_b_id: manualTeamB || null,
      }),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setManualMatchOpen(false)
      setManualTeamA("")
      setManualTeamB("")
      toast.success("Match added")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to add match")),
  })

  const editMatchMut = useMutation({
    mutationFn: ({ matchId, payload }: { matchId: string; payload: OpsEditMatchPayload }) =>
      editTournamentMatchApi(selectedTournamentId!, matchId, payload),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setEditingMatch(null)
      toast.success("Match updated")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to update match")),
  })

  const deleteMatchMut = useMutation({
    mutationFn: (matchId: string) => deleteTournamentMatchApi(selectedTournamentId!, matchId),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      setEditingMatch(null)
      toast.success("Match deleted")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to delete match")),
  })

  const applyRubricMut = useMutation({
    mutationFn: () => applyTournamentRubricApi(selectedTournamentId!),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["competition-leaderboard", cohortId] })
      toast.success(`Applied ${res.criterion_label} points to ${res.updated_teams} teams`)
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to apply rubric points")),
  })

  const startMatchMut = useMutation({
    mutationFn: (matchId: string) => startTournamentMatchApi(selectedTournamentId!, matchId, "admin"),
    onSuccess: syncDetailCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to start match")),
  })
  const pauseMatchMut = useMutation({
    mutationFn: (matchId: string) => pauseTournamentMatchApi(selectedTournamentId!, matchId, "admin"),
    onSuccess: syncDetailCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to pause match")),
  })
  const goalMut = useMutation({
    mutationFn: ({ matchId, side }: { matchId: string; side: GoalSide }) =>
      recordTournamentGoalApi(selectedTournamentId!, matchId, side, "admin"),
    onSuccess: syncDetailCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to log goal")),
  })
  const undoGoalMut = useMutation({
    mutationFn: ({ matchId, side }: { matchId: string; side: GoalSide }) =>
      undoTournamentGoalApi(selectedTournamentId!, matchId, side, "admin"),
    onSuccess: syncDetailCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to undo goal")),
  })
  const endMatchMut = useMutation({
    mutationFn: ({ matchId, winnerTeamId }: { matchId: string; winnerTeamId?: string | null }) =>
      endTournamentMatchApi(selectedTournamentId!, matchId, winnerTeamId, "admin"),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      toast.success("Match result saved")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to end match")),
  })
  const endSetMut = useMutation({
    mutationFn: ({ matchId, winnerTeamId }: { matchId: string; winnerTeamId?: string | null }) =>
      endTournamentSetApi(selectedTournamentId!, matchId, winnerTeamId, "admin"),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      toast.success("Set result saved")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to end set")),
  })
  const resetMatchMut = useMutation({
    mutationFn: (matchId: string) => resetTournamentMatchApi(selectedTournamentId!, matchId, "admin"),
    onSuccess: syncDetailCache,
    onError: (err) => toast.error(getErrorMessage(err, "Failed to reset match")),
  })
  const extraTimeMut = useMutation({
    mutationFn: ({ matchId, extraSeconds }: { matchId: string; extraSeconds: number }) =>
      addTournamentMatchExtraTimeApi(selectedTournamentId!, matchId, extraSeconds, "admin"),
    onSuccess: (updated) => {
      syncDetailCache(updated)
      toast.success("Extra time added")
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to add extra time")),
  })

  const nextRoundNumber = useMemo(() => {
    if (!detail || detail.matches.length === 0) return 1
    return Math.max(...detail.matches.map((m) => m.round_number)) + 1
  }, [detail])

  const activeArenaMatch = useMemo(
    () => detail?.matches.find((m) => m.id === activeArenaMatchId) ?? null,
    [detail, activeArenaMatchId],
  )

  const opsRubricCriteria = useMemo(
    () => (detail?.rubric_criteria ?? []).filter((c) => c.scored_by === "operations"),
    [detail],
  )

  const participatingTeams = useMemo(() => {
    if (!detail) return []
    const allowedIds = new Set(
      detail.tournament.format === "league" ? leagueSelectedTeamIds : cupSelectedTeamIds,
    )
    return detail.teams.filter((tm) => allowedIds.has(tm.id))
  }, [detail, leagueSelectedTeamIds, cupSelectedTeamIds])

  if (listLoading) return <Spinner />

  if (activeArenaMatch && detail) {
    const busy =
      startMatchMut.isPending ||
      pauseMatchMut.isPending ||
      goalMut.isPending ||
      undoGoalMut.isPending ||
      endMatchMut.isPending ||
      endSetMut.isPending ||
      resetMatchMut.isPending ||
      extraTimeMut.isPending
    return (
      <>
        <TournamentLiveArena
          match={activeArenaMatch}
          format={detail.tournament.format}
          setsPerMatch={detail.tournament.sets_per_match}
          isBusy={busy}
          onBack={() => setActiveArenaMatchId(null)}
          onStart={() => startMatchMut.mutate(activeArenaMatch.id)}
          onPause={() => pauseMatchMut.mutate(activeArenaMatch.id)}
          onGoal={(side) => goalMut.mutate({ matchId: activeArenaMatch.id, side })}
          onUndoGoal={(side) => undoGoalMut.mutate({ matchId: activeArenaMatch.id, side })}
          onEnd={(winnerTeamId) =>
            endMatchMut.mutate({ matchId: activeArenaMatch.id, winnerTeamId })
          }
          onEndSet={(winnerTeamId) =>
            endSetMut.mutate({ matchId: activeArenaMatch.id, winnerTeamId })
          }
          onReset={() => resetMatchMut.mutate(activeArenaMatch.id)}
          onExtraTime={(extraSeconds) =>
            extraTimeMut.mutate({ matchId: activeArenaMatch.id, extraSeconds })
          }
          onEdit={!readOnly ? () => setEditingMatch(activeArenaMatch) : undefined}
        />
        <EditMatchModal
          match={editingMatch}
          format={detail.tournament.format}
          setsPerMatch={detail.tournament.sets_per_match}
          teams={detail.teams}
          isSaving={editMatchMut.isPending || deleteMatchMut.isPending}
          onClose={() => setEditingMatch(null)}
          onSave={(matchId, payload) => editMatchMut.mutate({ matchId, payload })}
          onDelete={(matchId) => {
            deleteMatchMut.mutate(matchId)
            if (matchId === activeArenaMatchId) setActiveArenaMatchId(null)
          }}
        />
      </>
    )
  }

  return (
    <div className="space-y-5">
      {/* Top Tournament Selector + New Tournament CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {tournaments.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSelectedTournamentId(t.id)
                setCreating(false)
                setSettingsOpen(false)
              }}
              className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                t.id === selectedTournamentId && !creating
                  ? "border-primary text-primary font-bold"
                  : "border border-border text-foreground hover:bg-muted/30"
              }`}
            >
              <Trophy size={13} />
              <span>{t.name}</span>
              <span className="px-1.5 py-0.5 rounded-[10px] bg-primary/15 text-primary uppercase text-[10px] font-bold">
                {t.format === "cup" ? "Cup" : "League"}
              </span>
            </button>
          ))}
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            {creating ? <X size={14} /> : <Plus size={14} />}
            <span>{creating ? "Cancel" : "New Tournament"}</span>
          </button>
        )}
      </div>

      {/* Direct-on-background Create Tournament Form */}
      {creating && !readOnly && (
        <div className="p-5 rounded-[10px] border border-border space-y-4">
          <h3 className="text-base font-bold text-foreground">Create Tournament</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Tournament Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Format
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewFormat("league")}
                  className={`h-10 px-3 rounded-[10px] text-xs font-semibold cursor-pointer ${
                    newFormat === "league"
                      ? "border-primary text-primary font-bold"
                      : "border border-border text-foreground"
                  }`}
                >
                  League (Points)
                </button>
                <button
                  type="button"
                  onClick={() => setNewFormat("cup")}
                  className={`h-10 px-3 rounded-[10px] text-xs font-semibold cursor-pointer ${
                    newFormat === "cup"
                      ? "border-primary text-primary font-bold"
                      : "border border-border text-foreground"
                  }`}
                >
                  Loser Out (Cup)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Sets / Match
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={newSetsPerMatch}
                  onChange={(e) =>
                    setNewSetsPerMatch(Math.min(5, Math.max(1, Number(e.target.value) || 2)))
                  }
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Set Min
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={newDurationMin}
                  onChange={(e) => setNewDurationMin(Math.max(1, Number(e.target.value) || 2))}
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Tie-Break Min
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={newTiebreakerMin}
                  onChange={(e) => setNewTiebreakerMin(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
            </div>
          </div>

          {newFormat === "league" && (
            <div className="grid grid-cols-3 gap-3 max-w-md">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Win Points
                </label>
                <input
                  type="number"
                  min={0}
                  value={newWinPts}
                  onChange={(e) => setNewWinPts(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Draw Points
                </label>
                <input
                  type="number"
                  min={0}
                  value={newDrawPts}
                  onChange={(e) => setNewDrawPts(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Loss Points
                </label>
                <input
                  type="number"
                  min={0}
                  value={newLossPts}
                  onChange={(e) => setNewLossPts(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-9 px-4 rounded-[10px] border border-border text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={createMut.isPending}
              onClick={() => createMut.mutate()}
              className="h-9 px-5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40"
            >
              {createMut.isPending ? "Creating..." : "Create Tournament"}
            </button>
          </div>
        </div>
      )}

      {/* Empty State when no tournament exists */}
      {tournaments.length === 0 && !creating && (
        <div className="space-y-4">
          <EmptyState
            title="No tournament configured yet"
            hint="Create a Knockout Cup (Loser Out) or Points League tournament for this cohort's teams."
          />
          {!readOnly && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                <Plus size={14} />
                <span>Create Tournament</span>
              </button>
            </div>
          )}
        </div>
      )}

      {selectedTournamentId && detailLoading && <Spinner />}

      {detail && !creating && (
        <div className="space-y-5">
          {/* Active Tournament Meta + Ops Action Bar */}
          <div className="rounded-[10px] bg-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-base font-bold text-foreground">{detail.tournament.name}</span>
              <span className="sp-wireframe-header px-2.5 py-0.5 rounded-[10px] text-xs font-bold uppercase">
                {detail.tournament.format === "cup" ? "Loser Out Cup" : "Points League"}
              </span>
              {detail.tournament.sets_per_match > 1 ? (
                <>
                  <span className="px-2.5 py-0.5 rounded-[10px] border border-border text-xs font-semibold text-foreground tabular-nums">
                    {detail.tournament.sets_per_match} sets
                  </span>
                  <span className="px-2.5 py-0.5 rounded-[10px] border border-border text-xs font-semibold text-foreground tabular-nums">
                    {formatMatchClock(detail.tournament.match_duration_seconds)} per set
                  </span>
                  <span className="px-2.5 py-0.5 rounded-[10px] border border-border text-xs font-semibold text-foreground tabular-nums">
                    {formatMatchClock(detail.tournament.tiebreaker_duration_seconds)} tie-breaker
                  </span>
                </>
              ) : (
                <span className="px-2.5 py-0.5 rounded-[10px] border border-border text-xs font-semibold text-foreground tabular-nums">
                  {formatMatchClock(detail.tournament.match_duration_seconds)} per game
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-[10px] border border-border text-xs font-semibold text-muted-foreground tabular-nums">
                {detail.tournament.completed_matches}/{detail.tournament.total_matches} completed
              </span>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                {detail.tournament.rubric_criterion_key && (
                  <button
                    type="button"
                    disabled={applyRubricMut.isPending}
                    onClick={() => applyRubricMut.mutate()}
                    className="h-9 px-3.5 rounded-[10px] bg-green-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer disabled:opacity-40"
                  >
                    <Award size={14} />
                    <span>
                      {applyRubricMut.isPending ? "Applying..." : "Apply to Competition Results"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen((v) => !v)}
                  className={`h-9 px-3.5 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    settingsOpen
                      ? "border-primary text-primary font-bold"
                      : "border border-border text-foreground hover:bg-muted/30"
                  }`}
                >
                  <Settings size={14} />
                  <span>Settings &amp; Rubric</span>
                </button>
              </div>
            )}
          </div>

          {/* Direct-on-background Settings & Rubric Rank-Points Mapping Panel */}
          {settingsOpen && !readOnly && (
            <div className="p-5 rounded-[10px] border border-border space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <h4 className="text-sm font-bold text-foreground">Tournament Settings</h4>
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-muted-foreground mb-1">
                        Name
                      </label>
                      <input
                        type="text"
                        value={cfgName}
                        onChange={(e) => setCfgName(e.target.value)}
                        className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Sets / Match
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          value={cfgSetsPerMatch}
                          onChange={(e) =>
                            setCfgSetsPerMatch(
                              Math.min(5, Math.max(1, Number(e.target.value) || 1)),
                            )
                          }
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Set Min
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={cfgDurationMin}
                          onChange={(e) =>
                            setCfgDurationMin(Math.max(1, Number(e.target.value) || 2))
                          }
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Tie-Break Min
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={cfgTiebreakerMin}
                          onChange={(e) =>
                            setCfgTiebreakerMin(Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Win Pts
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfgWinPts}
                          onChange={(e) => setCfgWinPts(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Draw Pts
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfgDrawPts}
                          onChange={(e) => setCfgDrawPts(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1">
                          Loss Pts
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfgLossPts}
                          onChange={(e) => setCfgLossPts(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Rubric Rank-Points Mapping */}
                <div className="space-y-4">
                  <h4 className="text-sm font-bold text-foreground">
                    Rubric Competition Standing Points
                  </h4>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">
                      Linked Operations Rubric Criterion
                    </label>
                    <SearchableSelect
                      value={cfgRubricKey}
                      onChange={setCfgRubricKey}
                      searchPlaceholder="Search rubric criterion..."
                      className="w-full bg-background font-medium"
                      options={[
                        { value: "", label: "Not linked" },
                        ...opsRubricCriteria.map((c) => ({
                          value: c.key,
                          label: c.label,
                          sublabel: `max ${c.max_points} pts`,
                        })),
                      ]}
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Points by Rank
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCfgRankRows((prev) => [
                            ...prev,
                            { rank: String(prev.length + 1), points: "" },
                          ])
                        }
                        className="text-xs font-bold text-primary hover:underline cursor-pointer"
                      >
                        + Add Rank Row
                      </button>
                    </div>
                    <div className="space-y-2">
                      {cfgRankRows.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                          <input
                            type="text"
                            value={row.rank}
                            onChange={(e) =>
                              setCfgRankRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, rank: e.target.value } : r,
                                ),
                              )
                            }
                            placeholder="Rank (1, 2, 3 or default)"
                            className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold"
                          />
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={row.points}
                            onChange={(e) =>
                              setCfgRankRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, points: e.target.value } : r,
                                ),
                              )
                            }
                            placeholder="Points"
                            className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-bold tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setCfgRankRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="h-9 w-9 rounded-[10px] border border-border flex items-center justify-center text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2">
                {!confirmDeleteTourney ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTourney(true)}
                    className="h-9 px-3 rounded-[10px] text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Delete Tournament</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleteTourneyMut.isPending}
                      onClick={() => deleteTourneyMut.mutate()}
                      className="h-9 px-3.5 rounded-[10px] bg-rose-600 text-white text-xs font-bold cursor-pointer"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTourney(false)}
                      className="text-xs font-semibold text-muted-foreground cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="h-9 px-4 rounded-[10px] border border-border text-xs font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={updateMut.isPending}
                    onClick={() => updateMut.mutate()}
                    className="h-9 px-5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40"
                  >
                    {updateMut.isPending ? "Saving..." : "Save Settings"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Concept 1 Podium Banner */}
          <TournamentPodiumBanner
            podium={detail.podium}
            format={detail.tournament.format}
          />

          {/* CUP MODE: Generator Toolbar + Concept 1 Bracket Map */}
          {detail.tournament.format === "cup" && (
            <div className="space-y-4">
              {!readOnly && (
                <div className="rounded-[10px] bg-card p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCupGenOpen((v) => !v)}
                        className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                      >
                        <Shuffle size={14} />
                        <span>
                          {detail.matches.length > 0
                            ? "Regenerate First Round"
                            : "Generate First Round"}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManualRound(nextRoundNumber)
                          setManualLabel(`Round ${nextRoundNumber}`)
                          setManualMatchOpen(true)
                        }}
                        className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-semibold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>Add Match</span>
                      </button>
                    </div>
                    <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                      {detail.teams.length} cohort teams
                    </span>
                  </div>

                  {cupGenOpen && (
                    <div className="pt-4 border-t border-border space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground">
                          Select Participating Teams ({cupSelectedTeamIds.length} selected)
                        </span>
                        <div className="flex items-center gap-3 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => setCupSelectedTeamIds(detail.teams.map((t) => t.id))}
                            className="text-primary hover:underline cursor-pointer"
                          >
                            Select All
                          </button>
                          <button
                            type="button"
                            onClick={() => setCupSelectedTeamIds([])}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {detail.teams.map((tm) => {
                          const selected = cupSelectedTeamIds.includes(tm.id)
                          return (
                            <button
                              key={tm.id}
                              type="button"
                              onClick={() =>
                                setCupSelectedTeamIds((prev) =>
                                  selected
                                    ? prev.filter((id) => id !== tm.id)
                                    : [...prev, tm.id],
                                )
                              }
                              className={`h-8 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                selected
                                  ? "border-primary text-primary font-bold"
                                  : "border border-border text-muted-foreground"
                              }`}
                            >
                              {selected && <Check size={12} />}
                              <span>{tm.name}</span>
                            </button>
                          )
                        })}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-foreground">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cupThirdPlace}
                              onChange={(e) => setCupThirdPlace(e.target.checked)}
                            />
                            <span>Include 3rd Place Match</span>
                          </label>
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cupShuffle}
                              onChange={(e) => setCupShuffle(e.target.checked)}
                            />
                            <span>Shuffle Seeding</span>
                          </label>
                        </div>

                        <button
                          type="button"
                          disabled={cupSelectedTeamIds.length < 2 || genCupMut.isPending}
                          onClick={() => genCupMut.mutate()}
                          className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40"
                        >
                          {genCupMut.isPending ? "Generating..." : "Build Knockout Bracket"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <TournamentBracketMap
                matches={detail.matches}
                canManage={!readOnly}
                onPickWinner={(match, winnerTeamId) => {
                  const scoreA =
                    winnerTeamId === match.team_a_id
                      ? Math.max(match.score_a, match.score_b + 1)
                      : match.score_a
                  const scoreB =
                    winnerTeamId === match.team_b_id
                      ? Math.max(match.score_b, match.score_a + 1)
                      : match.score_b
                  editMatchMut.mutate({
                    matchId: match.id,
                    payload: {
                      status: "completed",
                      winner_team_id: winnerTeamId,
                      score_a: scoreA,
                      score_b: scoreB,
                    },
                  })
                }}
                onEditMatch={(match) => setEditingMatch(match)}
                onOpenArena={(match) => setActiveArenaMatchId(match.id)}
              />
            </div>
          )}

          {/* LEAGUE MODE: Round Generator + Pairing Builder + Concept 1 Standings Table */}
          {detail.tournament.format === "league" && (
            <div className="space-y-4">
              {!readOnly && (
                <div className="rounded-[10px] bg-card p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={leagueSelectedTeamIds.length < 2}
                        onClick={() => setRoundBuilderOpen(true)}
                        className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer disabled:opacity-40"
                      >
                        <LayoutGrid size={14} />
                        <span>Add Round Matches</span>
                      </button>

                      <button
                        type="button"
                        disabled={leagueSelectedTeamIds.length < 2 || genRoundsMut.isPending}
                        onClick={() => genRoundsMut.mutate(1)}
                        className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-semibold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 cursor-pointer disabled:opacity-40"
                      >
                        <Shuffle size={14} />
                        <span>Generate Next Round</span>
                      </button>

                      <div className="inline-flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={genRoundsCount}
                          onChange={(e) =>
                            setGenRoundsCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))
                          }
                          aria-label="Number of rounds to generate"
                          className="w-16 h-9 px-2 text-center text-xs font-bold tabular-nums rounded-[10px] border border-border bg-background"
                        />
                        <button
                          type="button"
                          disabled={leagueSelectedTeamIds.length < 2 || genRoundsMut.isPending}
                          onClick={() => genRoundsMut.mutate(genRoundsCount)}
                          className="h-9 px-3 rounded-[10px] border border-border text-xs font-semibold text-foreground hover:bg-muted/30 cursor-pointer disabled:opacity-40"
                        >
                          Generate Rounds
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setManualRound(nextRoundNumber)
                          setManualLabel(`Round ${nextRoundNumber}`)
                          setManualMatchOpen(true)
                        }}
                        className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-semibold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>Manual Match</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setLeagueTeamsOpen((v) => !v)}
                      className={`h-9 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer tabular-nums ${
                        leagueTeamsOpen || leagueSelectedTeamIds.length < detail.teams.length
                          ? "border-primary text-primary font-bold"
                          : "border border-border text-foreground hover:bg-muted/30"
                      }`}
                    >
                      <Users size={14} />
                      <span>
                        Teams ({leagueSelectedTeamIds.length}/{detail.teams.length})
                      </span>
                    </button>
                  </div>

                  {leagueTeamsOpen && (
                    <div className="pt-4 border-t border-border space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground tabular-nums">
                          Select Participating Teams ({leagueSelectedTeamIds.length} selected)
                        </span>
                        <div className="flex items-center gap-3 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() =>
                              applyLeagueTeamSelection(detail.teams.map((tm) => tm.id))
                            }
                            className="text-primary hover:underline cursor-pointer"
                          >
                            Select All
                          </button>
                          <button
                            type="button"
                            onClick={() => applyLeagueTeamSelection([])}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {detail.teams.map((tm) => {
                          const selected = leagueSelectedTeamIds.includes(tm.id)
                          return (
                            <button
                              key={tm.id}
                              type="button"
                              onClick={() =>
                                applyLeagueTeamSelection(
                                  selected
                                    ? leagueSelectedTeamIds.filter((id) => id !== tm.id)
                                    : [...leagueSelectedTeamIds, tm.id],
                                )
                              }
                              className={`h-8 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                                selected
                                  ? "border-primary text-primary font-bold"
                                  : "border border-border text-muted-foreground"
                              }`}
                            >
                              {selected && <Check size={12} />}
                              <span>{tm.name}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <TournamentLeagueTable
                tournament={detail.tournament}
                standings={detail.standings}
                matches={detail.matches}
              />
            </div>
          )}

          {/* Concept 3 Spotlight Stadium 2-Column VS Arena Matches List */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">
              Tournament Matches
            </h3>
            <TournamentMatchCards
              matches={detail.matches}
              mode={readOnly ? "judge" : "ops"}
              onStartOrOpenArena={(match) => setActiveArenaMatchId(match.id)}
              onEditMatch={!readOnly ? (match) => setEditingMatch(match) : undefined}
            />
          </div>
        </div>
      )}

      {/* + Add Round Matches Visual Card Pairing Builder */}
      {detail && (
        <RoundMatchesBuilderModal
          open={roundBuilderOpen}
          nextRoundNumber={nextRoundNumber}
          teams={participatingTeams}
          playedPairs={detail.played_pairs}
          isSaving={addRoundMatchesMut.isPending}
          onClose={() => setRoundBuilderOpen(false)}
          onSubmit={(payload) => addRoundMatchesMut.mutate(payload)}
        />
      )}

      {/* Single Manual Match Modal */}
      {manualMatchOpen && detail && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[10px] bg-card border border-border overflow-hidden">
            <div className="sp-wireframe-header px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Add Manual Match</h3>
              <button
                type="button"
                onClick={() => setManualMatchOpen(false)}
                className="h-8 w-8 rounded-[10px] border border-white/25 flex items-center justify-center text-white cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Round Number
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={manualRound}
                    onChange={(e) => {
                      const n = Math.max(1, Number(e.target.value) || 1)
                      setManualRound(n)
                      setManualLabel(`Round ${n}`)
                    }}
                    className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Round Label
                  </label>
                  <input
                    type="text"
                    value={manualLabel}
                    onChange={(e) => setManualLabel(e.target.value)}
                    className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Team 1
                  </label>
                  <SearchableSelect
                    value={manualTeamA}
                    onChange={setManualTeamA}
                    searchPlaceholder="Search team..."
                    className="w-full bg-background font-medium"
                    options={[
                      { value: "", label: "TBD" },
                      ...participatingTeams.map((t) => ({
                        value: t.id,
                        label: t.name,
                        disabled: t.id === manualTeamB,
                      })),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    Team 2
                  </label>
                  <SearchableSelect
                    value={manualTeamB}
                    onChange={setManualTeamB}
                    searchPlaceholder="Search team..."
                    className="w-full bg-background font-medium"
                    options={[
                      { value: "", label: "TBD" },
                      ...participatingTeams.map((t) => ({
                        value: t.id,
                        label: t.name,
                        disabled: t.id === manualTeamA,
                      })),
                    ]}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualMatchOpen(false)}
                  className="h-9 px-4 rounded-[10px] border border-border text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={addManualMut.isPending}
                  onClick={() => addManualMut.mutate()}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-40"
                >
                  {addManualMut.isPending ? "Adding..." : "Add Match"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ops Edit Match Modal */}
      {detail && (
        <EditMatchModal
          match={editingMatch}
          format={detail.tournament.format}
          setsPerMatch={detail.tournament.sets_per_match}
          teams={detail.teams}
          isSaving={editMatchMut.isPending || deleteMatchMut.isPending}
          onClose={() => setEditingMatch(null)}
          onSave={(matchId, payload) => editMatchMut.mutate({ matchId, payload })}
          onDelete={(matchId) => deleteMatchMut.mutate(matchId)}
        />
      )}
    </div>
  )
}
