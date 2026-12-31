/** Ops Edit Match Modal — built strictly with SpacePoint Tailwind tokens. */
import { useEffect, useState } from "react"
import { Plus, Trash2, X } from "lucide-react"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import type {
  MatchStatus,
  OpsEditMatchPayload,
  TournamentFormat,
  TournamentMatch,
  TournamentSetScore,
  TournamentTeamOption,
} from "@/api/tournaments"

interface EditMatchModalProps {
  match: TournamentMatch | null
  format: TournamentFormat
  setsPerMatch?: number
  teams: TournamentTeamOption[]
  isSaving: boolean
  onClose: () => void
  onSave: (matchId: string, payload: OpsEditMatchPayload) => void
  onDelete: (matchId: string) => void
}

function buildDefaultSets(count: number): TournamentSetScore[] {
  const n = Math.max(1, count)
  return Array.from({ length: n }, (_, idx) => ({
    set_number: idx + 1,
    is_tiebreaker: false,
    score_a: 0,
    score_b: 0,
    winner_side: null,
    status: "scheduled",
  }))
}

export function EditMatchModal({
  match,
  format,
  setsPerMatch = 1,
  teams,
  isSaving,
  onClose,
  onSave,
  onDelete,
}: EditMatchModalProps) {
  const [roundLabel, setRoundLabel] = useState("")
  const [teamAId, setTeamAId] = useState("")
  const [teamBId, setTeamBId] = useState("")
  const [scoreA, setScoreA] = useState(0)
  const [scoreB, setScoreB] = useState(0)
  const [editingSets, setEditingSets] = useState(false)
  const [setsDraft, setSetsDraft] = useState<TournamentSetScore[]>([])
  const [status, setStatus] = useState<MatchStatus>("scheduled")
  const [winnerTeamId, setWinnerTeamId] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!match) return
    setRoundLabel(match.round_label)
    setTeamAId(match.team_a_id ?? "")
    setTeamBId(match.team_b_id ?? "")
    setScoreA(match.score_a)
    setScoreB(match.score_b)
    const hasSets = match.sets_data.length > 0
    setEditingSets(hasSets)
    setSetsDraft(
      hasSets
        ? match.sets_data.map((s) => ({ ...s }))
        : buildDefaultSets(Math.max(2, setsPerMatch)),
    )
    setStatus(match.status)
    setWinnerTeamId(match.score_a === match.score_b ? (match.winner_team_id ?? "") : "")
    setConfirmDelete(false)
  }, [match, setsPerMatch])

  if (!match) return null

  const teamAName = teams.find((t) => t.id === teamAId)?.name ?? "Team 1"
  const teamBName = teams.find((t) => t.id === teamBId)?.name ?? "Team 2"
  const hasTieBreaker = setsDraft.some((s) => s.is_tiebreaker)

  const computedSetsWon = setsDraft.reduce(
    (acc, s) => {
      if (s.score_a > s.score_b || s.winner_side === "a") acc.a += 1
      else if (s.score_b > s.score_a || s.winner_side === "b") acc.b += 1
      return acc
    },
    { a: 0, b: 0 },
  )

  const updateSetScore = (idx: number, side: "a" | "b", value: number) => {
    const clean = Math.max(0, value)
    setSetsDraft((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s
        const nextA = side === "a" ? clean : s.score_a
        const nextB = side === "b" ? clean : s.score_b
        const nextWinner =
          nextA > nextB ? "a" : nextB > nextA ? "b" : s.is_tiebreaker ? s.winner_side : "draw"
        return {
          ...s,
          score_a: nextA,
          score_b: nextB,
          winner_side: nextWinner,
          status: status === "completed" ? "completed" : s.status,
        }
      }),
    )
  }

  const updateSetWinnerSide = (idx: number, side: "a" | "b" | "draw" | null) => {
    setSetsDraft((prev) => prev.map((s, i) => (i === idx ? { ...s, winner_side: side } : s)))
  }

  const addTieBreakerSet = () => {
    if (hasTieBreaker) return
    const maxNum = setsDraft.reduce((mx, s) => Math.max(mx, s.set_number), 0)
    setSetsDraft((prev) => [
      ...prev,
      {
        set_number: maxNum + 1,
        is_tiebreaker: true,
        score_a: 0,
        score_b: 0,
        winner_side: null,
        status: status === "completed" ? "completed" : "scheduled",
      },
    ])
  }

  const removeTieBreakerSet = () => {
    setSetsDraft((prev) => prev.filter((s) => !s.is_tiebreaker))
  }

  const handleSave = () => {
    const payload: OpsEditMatchPayload = {
      round_label: roundLabel.trim() || match.round_label,
      status,
    }
    if (editingSets) {
      payload.sets_data = setsDraft.map((s) => {
        const w =
          s.score_a > s.score_b
            ? "a"
            : s.score_b > s.score_a
            ? "b"
            : s.is_tiebreaker && (s.winner_side === "a" || s.winner_side === "b")
            ? s.winner_side
            : status === "completed"
            ? "draw"
            : s.winner_side
        return {
          ...s,
          winner_side: w,
          status: status === "completed" ? "completed" : s.status,
        }
      })
    } else {
      payload.score_a = Math.max(0, scoreA)
      payload.score_b = Math.max(0, scoreB)
    }
    if (!teamAId) {
      payload.clear_team_a = true
    } else {
      payload.team_a_id = teamAId
    }
    if (!teamBId) {
      payload.clear_team_b = true
    } else {
      payload.team_b_id = teamBId
    }
    if (format === "cup" && winnerTeamId && (winnerTeamId === teamAId || winnerTeamId === teamBId)) {
      payload.winner_team_id = winnerTeamId
    } else if (status !== "completed") {
      payload.clear_winner = true
    }
    onSave(match.id, payload)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-[10px] bg-card border border-border overflow-hidden max-h-[90vh] flex flex-col">
        <div className="sp-wireframe-header px-5 py-4 flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-base font-bold text-white">Edit Match</h3>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-[10px] border border-white/25 flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Round Label
              </label>
              <input
                type="text"
                value={roundLabel}
                onChange={(e) => setRoundLabel(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Status
              </label>
              <SearchableSelect
                value={status}
                onChange={(val) => setStatus(val as MatchStatus)}
                className="w-full bg-background font-medium"
                options={[
                  { value: "scheduled", label: "Scheduled" },
                  { value: "live", label: "Live" },
                  { value: "paused", label: "Paused" },
                  { value: "completed", label: "Completed" },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Team 1
              </label>
              <SearchableSelect
                value={teamAId}
                onChange={setTeamAId}
                searchPlaceholder="Search team..."
                className="w-full bg-background font-medium"
                options={[
                  { value: "", label: "TBD" },
                  ...teams.map((t) => ({
                    value: t.id,
                    label: t.name,
                    disabled: t.id === teamBId,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Team 2
              </label>
              <SearchableSelect
                value={teamBId}
                onChange={setTeamBId}
                searchPlaceholder="Search team..."
                className="w-full bg-background font-medium"
                options={[
                  { value: "", label: "TBD" },
                  ...teams.map((t) => ({
                    value: t.id,
                    label: t.name,
                    disabled: t.id === teamAId,
                  })),
                ]}
              />
            </div>
          </div>

          {editingSets ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-foreground tabular-nums">
                  Per-Set Goals (Sets Won: {computedSetsWon.a} - {computedSetsWon.b})
                </div>
                {match.sets_data.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setEditingSets(false)}
                    className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Use Single Score
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {setsDraft.map((s, idx) => (
                  <div key={s.set_number} className="sp-subcard p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-primary">
                        {s.is_tiebreaker ? "Tie-Breaker" : `Set ${s.set_number}`}
                      </span>
                      {s.is_tiebreaker && (
                        <button
                          type="button"
                          onClick={removeTieBreakerSet}
                          className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove Tie-Breaker
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                          {teamAName}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={s.score_a}
                          onChange={(e) =>
                            updateSetScore(idx, "a", Number(e.target.value) || 0)
                          }
                          className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                          {teamBName}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={s.score_b}
                          onChange={(e) =>
                            updateSetScore(idx, "b", Number(e.target.value) || 0)
                          }
                          className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm font-bold tabular-nums"
                        />
                      </div>
                    </div>
                    {s.is_tiebreaker && s.score_a === s.score_b && (
                      <div>
                        <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                          Tie-Breaker Winner
                        </label>
                        <SearchableSelect
                          value={s.winner_side ?? ""}
                          onChange={(val) =>
                            updateSetWinnerSide(
                              idx,
                              (val || null) as "a" | "b" | null,
                            )
                          }
                          size="sm"
                          className="w-full bg-background text-xs font-medium"
                          options={[
                            { value: "", label: "Not decided" },
                            { value: "a", label: teamAName },
                            { value: "b", label: teamBName },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {!hasTieBreaker && (
                <button
                  type="button"
                  onClick={addTieBreakerSet}
                  className="h-9 px-3 rounded-[10px] border border-border text-xs font-semibold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>Add Tie-Breaker Set</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    {teamAName} Score
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={scoreA}
                    onChange={(e) => setScoreA(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-base font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">
                    {teamBName} Score
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={scoreB}
                    onChange={(e) => setScoreB(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-base font-bold tabular-nums"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingSets(true)}
                className="h-9 px-3 rounded-[10px] border border-primary text-primary text-xs font-semibold hover:bg-primary/5 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus size={13} />
                <span>Edit Per-Set Scores</span>
              </button>
            </div>
          )}

          {format === "cup" && teamAId && teamBId && (
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Advancing Winner
              </label>
              <SearchableSelect
                value={winnerTeamId}
                onChange={setWinnerTeamId}
                className="w-full bg-background font-medium"
                options={[
                  { value: "", label: "Auto from score" },
                  { value: teamAId, label: teamAName },
                  { value: teamBId, label: teamBName },
                ]}
              />
            </div>
          )}

          <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="h-9 px-3 rounded-[10px] text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Delete Match</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => onDelete(match.id)}
                  className="h-9 px-3 rounded-[10px] bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-xs font-semibold text-muted-foreground cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-[10px] border border-border text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-40"
              >
                {isSaving ? "Saving..." : "Save Match"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
