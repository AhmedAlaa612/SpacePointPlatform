/** Ops Edit Match Modal — built strictly with SpacePoint Tailwind tokens. */
import { useEffect, useState } from "react"
import { Trash2, X } from "lucide-react"
import type {
  MatchStatus,
  OpsEditMatchPayload,
  TournamentFormat,
  TournamentMatch,
  TournamentTeamOption,
} from "@/api/tournaments"

interface EditMatchModalProps {
  match: TournamentMatch | null
  format: TournamentFormat
  teams: TournamentTeamOption[]
  isSaving: boolean
  onClose: () => void
  onSave: (matchId: string, payload: OpsEditMatchPayload) => void
  onDelete: (matchId: string) => void
}

export function EditMatchModal({
  match,
  format,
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
    setStatus(match.status)
    setWinnerTeamId(match.winner_team_id ?? "")
    setConfirmDelete(false)
  }, [match])

  if (!match) return null

  const teamAName = teams.find((t) => t.id === teamAId)?.name ?? "Team 1"
  const teamBName = teams.find((t) => t.id === teamBId)?.name ?? "Team 2"

  const handleSave = () => {
    const payload: OpsEditMatchPayload = {
      round_label: roundLabel.trim() || match.round_label,
      score_a: Math.max(0, scoreA),
      score_b: Math.max(0, scoreB),
      status,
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
    if (winnerTeamId && (winnerTeamId === teamAId || winnerTeamId === teamBId)) {
      payload.winner_team_id = winnerTeamId
    } else if (status !== "completed") {
      payload.clear_winner = true
    }
    onSave(match.id, payload)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-[10px] bg-card border border-border overflow-hidden">
        <div className="sp-wireframe-header px-5 py-4 flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-white">Edit Match</h3>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-[10px] border border-white/25 flex items-center justify-center text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 space-y-4">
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
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MatchStatus)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              >
                <option value="scheduled">Scheduled</option>
                <option value="live">Live</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Team 1
              </label>
              <select
                value={teamAId}
                onChange={(e) => setTeamAId(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              >
                <option value="">TBD</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id} disabled={t.id === teamBId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Team 2
              </label>
              <select
                value={teamBId}
                onChange={(e) => setTeamBId(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              >
                <option value="">TBD</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id} disabled={t.id === teamAId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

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

          {format === "cup" && teamAId && teamBId && (
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">
                Advancing Winner
              </label>
              <select
                value={winnerTeamId}
                onChange={(e) => setWinnerTeamId(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm font-medium"
              >
                <option value="">Auto from score</option>
                <option value={teamAId}>{teamAName}</option>
                <option value={teamBId}>{teamBName}</option>
              </select>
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
