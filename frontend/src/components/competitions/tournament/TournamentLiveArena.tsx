/** Concept 1 Live Match Arena — reuses SpacePoint's native .sp-wireframe-header
 * + /space-logo-white.png watermark showing Team 1 vs Timer vs Team 2, with
 * Start/Pause, End Game, and Layout A 50/50 +1 Goal / Undo Goal pads directly underneath. */
import { useEffect, useState } from "react"
import { ArrowLeft, Clock, Flag, Pause, Pencil, Play, Plus, RotateCcw, Undo2 } from "lucide-react"
import {
  formatMatchClock,
  type GoalSide,
  type TournamentFormat,
  type TournamentMatch,
} from "@/api/tournaments"

interface TournamentLiveArenaProps {
  match: TournamentMatch
  format: TournamentFormat
  setsPerMatch: number
  isBusy: boolean
  onBack: () => void
  onStart: () => void
  onPause: () => void
  onGoal: (side: GoalSide) => void
  onUndoGoal: (side: GoalSide) => void
  onEnd: (winnerTeamId?: string | null) => void
  onEndSet?: (winnerTeamId?: string | null) => void
  onReset: () => void
  onExtraTime: (extraSeconds: number) => void
  onEdit?: () => void
}

const EXTRA_TIME_OPTIONS = [
  { label: "+1 min", seconds: 60 },
  { label: "+2 min", seconds: 120 },
  { label: "+3 min", seconds: 180 },
  { label: "+5 min", seconds: 300 },
] as const

export function TournamentLiveArena({
  match,
  format,
  setsPerMatch,
  isBusy,
  onBack,
  onStart,
  onPause,
  onGoal,
  onUndoGoal,
  onEnd,
  onEndSet,
  onReset,
  onExtraTime,
  onEdit,
}: TournamentLiveArenaProps) {
  const [displaySeconds, setDisplaySeconds] = useState<number>(match.effective_remaining_seconds)
  const [tiePickerOpen, setTiePickerOpen] = useState(false)
  const [extraTimeOpen, setExtraTimeOpen] = useState(false)

  useEffect(() => {
    setDisplaySeconds(match.effective_remaining_seconds)
  }, [match.id, match.effective_remaining_seconds, match.status, match.timer_started_at])

  useEffect(() => {
    if (match.status !== "live") return
    const startedMs = Date.now()
    const baseSeconds = match.effective_remaining_seconds
    const id = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedMs) / 1000)
      setDisplaySeconds(Math.max(0, baseSeconds - elapsed))
    }, 250)
    return () => window.clearInterval(id)
  }, [match.status, match.effective_remaining_seconds, match.timer_started_at])

  const pct =
    match.duration_seconds > 0
      ? Math.max(0, Math.min(100, (displaySeconds / match.duration_seconds) * 100))
      : 0

  const isCompleted = match.status === "completed"
  const isLive = match.status === "live"
  const isMultiSet = setsPerMatch > 1 || match.sets_data.length > 0
  const activeSet = isMultiSet
    ? match.sets_data.find((s) => s.set_number === match.current_set) ??
      match.sets_data.find((s) => s.status !== "completed") ??
      match.sets_data[match.sets_data.length - 1]
    : undefined

  const activeScoreA = isMultiSet ? (activeSet?.score_a ?? 0) : match.score_a
  const activeScoreB = isMultiSet ? (activeSet?.score_b ?? 0) : match.score_b
  const displayScoreA = isMultiSet && isCompleted ? match.score_a : activeScoreA
  const displayScoreB = isMultiSet && isCompleted ? match.score_b : activeScoreB
  const isTieBreaker = Boolean(activeSet?.is_tiebreaker)
  const isTied = activeScoreA === activeScoreB

  const finishAction = onEndSet ?? onEnd

  const handleEndClick = () => {
    if (isMultiSet) {
      if (isTieBreaker && isTied) {
        setTiePickerOpen(true)
        return
      }
      finishAction(null)
      return
    }
    if (format === "cup" && isTied) {
      setTiePickerOpen(true)
      return
    }
    onEnd(null)
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* SpacePoint CohortHeader-Style Hero Banner */}
      <div className="sp-wireframe-header relative overflow-hidden rounded-[10px] p-5 sm:p-7">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-52 sm:w-64 opacity-10"
        />

        <div className="relative z-10 space-y-5">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-white/75 hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>Matches</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 text-xs font-bold rounded-[10px] bg-white/15 text-white">
                {match.round_label}
              </span>
              {isMultiSet && !isCompleted && activeSet && (
                <span className="px-2.5 py-1 text-xs font-bold rounded-[10px] border-2 border-primary bg-primary/25 text-white tabular-nums">
                  {activeSet.is_tiebreaker
                    ? "Tie-Breaker"
                    : `Set ${activeSet.set_number} of ${setsPerMatch}`}
                </span>
              )}
              {isCompleted ? (
                <span className="px-2.5 py-1 text-xs font-bold rounded-[10px] bg-green-600 text-white">
                  FINAL SCORE
                </span>
              ) : isLive ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold rounded-[10px] bg-green-600 text-white">
                  <span className="w-2 h-2 rounded-full bg-white" />
                  <span>LIVE</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 text-xs font-bold rounded-[10px] border-2 border-white/50 text-white">
                  {match.status === "paused" ? "PAUSED" : "READY"}
                </span>
              )}
              {!isCompleted && onEdit && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="h-8 px-2.5 rounded-[10px] border border-white/30 text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil size={12} />
                  <span>Edit</span>
                </button>
              )}
            </div>
          </div>

          {/* Scoreboard: Team 1 — VS + Timer — Team 2 */}
          <div className="grid grid-cols-3 items-center gap-3 text-center py-2">
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-white/65">Team 1</div>
              <div className="text-base sm:text-xl font-bold leading-snug text-white">
                {match.team_a_name ?? "TBD"}
              </div>
              <div className="text-5xl sm:text-6xl font-bold tabular-nums text-white">
                {displayScoreA}
              </div>
              {isMultiSet && (
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/65 tabular-nums">
                  {isCompleted ? "Sets Won" : `Sets ${match.score_a}`}
                </div>
              )}
            </div>

            <div className="flex flex-col items-center gap-2.5">
              <div className="inline-flex items-center px-3 py-1 rounded-[10px] border-2 border-white/50 text-xs font-bold uppercase tracking-widest">
                {isMultiSet ? `Sets ${match.score_a} - ${match.score_b}` : "VS"}
              </div>
              <div
                className={`text-4xl sm:text-5xl font-bold tabular-nums tracking-tight ${
                  displaySeconds === 0 && !isCompleted ? "text-rose-400" : "text-white"
                }`}
              >
                {formatMatchClock(displaySeconds)}
              </div>
              <div className="w-full max-w-[160px] h-2 rounded-[10px] bg-white/15 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    displaySeconds === 0 ? "bg-rose-500" : "bg-primary"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-white/65">Team 2</div>
              <div className="text-base sm:text-xl font-bold leading-snug text-white">
                {match.team_b_name ?? "TBD"}
              </div>
              <div className="text-5xl sm:text-6xl font-bold tabular-nums text-white">
                {displayScoreB}
              </div>
              {isMultiSet && (
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/65 tabular-nums">
                  {isCompleted ? "Sets Won" : `Sets ${match.score_b}`}
                </div>
              )}
              {!isCompleted && onEdit && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="h-8 px-2.5 rounded-[10px] border border-white/30 text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil size={12} />
                  <span>Edit</span>
                </button>
              )}
            </div>
          </div>

          {isMultiSet && match.sets_data.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {match.sets_data.map((s) => {
                const isActive = !isCompleted && s.set_number === (activeSet?.set_number ?? match.current_set)
                const label = s.is_tiebreaker ? "TB" : `S${s.set_number}`
                return (
                  <span
                    key={s.set_number}
                    className={`px-2.5 py-1 rounded-[10px] text-xs font-bold tabular-nums ${
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : s.status === "completed"
                        ? "bg-white/15 text-white"
                        : "border border-white/25 text-white/70"
                    }`}
                  >
                    {label} {s.score_a}-{s.score_b}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Controls + Layout A 50/50 Scoring Pads Card directly under the hero */}
      <div className="rounded-[10px] bg-card p-4 sm:p-5 space-y-4">
        {/* Clock & Match State Controls */}
        <div className="space-y-2.5">
          {!isCompleted ? (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={isLive ? onPause : onStart}
                className={`h-12 rounded-[10px] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${
                  isLive
                    ? "border border-border text-foreground hover:bg-muted/30"
                    : "bg-primary text-primary-foreground hover:opacity-90"
                }`}
              >
                {isLive ? <Pause size={16} /> : <Play size={16} />}
                <span>
                  {isLive
                    ? "Pause Timer"
                    : isMultiSet && activeSet && activeSet.status === "scheduled"
                    ? activeSet.is_tiebreaker
                      ? "Start Tie-Breaker"
                      : `Start Set ${activeSet.set_number}`
                    : match.status === "paused"
                    ? "Resume Timer"
                    : "Start Game"}
                </span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={handleEndClick}
                className="h-12 rounded-[10px] bg-rose-600 text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                <Flag size={16} />
                <span>
                  {isMultiSet && activeSet
                    ? activeSet.is_tiebreaker
                      ? "End Tie-Breaker"
                      : `End Set ${activeSet.set_number}`
                    : "End Game"}
                </span>
              </button>
            </div>
          ) : (
            <div className={`grid gap-3 ${onEdit ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`}>
              {onEdit && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onEdit}
                  className="h-12 rounded-[10px] bg-primary text-primary-foreground text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  <Pencil size={16} />
                  <span>Edit Sets / Score</span>
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={onReset}
                className="h-12 rounded-[10px] border border-border text-sm font-bold text-foreground inline-flex items-center justify-center gap-2 hover:bg-muted/30 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw size={16} />
                <span>Reset Match</span>
              </button>

              <button
                type="button"
                onClick={onBack}
                className={`h-12 rounded-[10px] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer ${
                  onEdit
                    ? "border border-border text-foreground hover:bg-muted/30"
                    : "bg-primary text-primary-foreground hover:opacity-90"
                }`}
              >
                <ArrowLeft size={16} />
                <span>Back to Matches</span>
              </button>
            </div>
          )}

          {!isCompleted && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setExtraTimeOpen((v) => !v)}
                className={`w-full h-10 rounded-[10px] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                  displaySeconds === 0 || extraTimeOpen
                    ? "border-2 border-primary text-primary"
                    : "border border-border text-foreground hover:bg-muted/30"
                }`}
              >
                <Clock size={14} />
                <span>Extra Time</span>
              </button>

              {(extraTimeOpen || displaySeconds === 0) && (
                <div className="grid grid-cols-4 gap-2">
                  {EXTRA_TIME_OPTIONS.map((opt) => (
                    <button
                      key={opt.seconds}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        onExtraTime(opt.seconds)
                        setExtraTimeOpen(false)
                      }}
                      className="h-10 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold tabular-nums hover:opacity-90 cursor-pointer disabled:opacity-40"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tie-Breaker Picker (shown when ending a tied Cup match or tied Tie-Breaker set) */}
        {tiePickerOpen && !isCompleted && (
          <div className="sp-subcard !border-primary p-4 space-y-3">
            <div className="text-sm font-bold text-foreground">
              {isMultiSet && isTieBreaker
                ? "Tie-Breaker is tied — add Extra Time or pick the match winner"
                : "Match is tied — select the advancing Cup winner"}
            </div>
            {isMultiSet && isTieBreaker && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-muted-foreground">
                  Add Extra Time to keep playing
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {EXTRA_TIME_OPTIONS.map((opt) => (
                    <button
                      key={`tie-et-${opt.seconds}`}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setTiePickerOpen(false)
                        onExtraTime(opt.seconds)
                      }}
                      className="h-9 rounded-[10px] border border-border text-xs font-bold tabular-nums text-foreground hover:bg-muted/30 cursor-pointer disabled:opacity-40"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {match.team_a_id && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setTiePickerOpen(false)
                    finishAction(match.team_a_id)
                  }}
                  className="h-11 px-4 rounded-[10px] bg-primary text-primary-foreground text-sm font-bold cursor-pointer"
                >
                  {isMultiSet ? `Winner: ${match.team_a_name}` : `Advance ${match.team_a_name}`}
                </button>
              )}
              {match.team_b_id && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setTiePickerOpen(false)
                    finishAction(match.team_b_id)
                  }}
                  className="h-11 px-4 rounded-[10px] bg-primary text-primary-foreground text-sm font-bold cursor-pointer"
                >
                  {isMultiSet ? `Winner: ${match.team_b_name}` : `Advance ${match.team_b_name}`}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTiePickerOpen(false)}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Layout A 50/50 Giant Scoring Pads */}
        <div className="grid grid-cols-2 gap-3">
          {/* Team 1 Pad */}
          <div className="sp-subcard p-3.5 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-primary text-center">
              {match.team_a_name ?? "Team 1"}
            </div>
            <button
              type="button"
              disabled={isBusy || isCompleted || !match.team_a_id}
              onClick={() => onGoal("a")}
              className="w-full h-16 rounded-[10px] bg-primary text-primary-foreground text-base font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 active:scale-[0.99] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={18} />
              <span>1 Goal</span>
            </button>
            <button
              type="button"
              disabled={isBusy || isCompleted || activeScoreA === 0}
              onClick={() => onUndoGoal("a")}
              className="w-full h-10 rounded-[10px] border border-border text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Undo2 size={14} />
              <span>Undo Goal</span>
            </button>
          </div>

          {/* Team 2 Pad */}
          <div className="sp-subcard p-3.5 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-foreground text-center">
              {match.team_b_name ?? "Team 2"}
            </div>
            <button
              type="button"
              disabled={isBusy || isCompleted || !match.team_b_id}
              onClick={() => onGoal("b")}
              className="w-full h-16 rounded-[10px] bg-primary text-primary-foreground text-base font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 active:scale-[0.99] transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={18} />
              <span>1 Goal</span>
            </button>
            <button
              type="button"
              disabled={isBusy || isCompleted || activeScoreB === 0}
              onClick={() => onUndoGoal("b")}
              className="w-full h-10 rounded-[10px] border border-border text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center justify-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Undo2 size={14} />
              <span>Undo Goal</span>
            </button>
          </div>
        </div>

        {/* Timestamped Goal Event Log */}
        <div className="pt-3 border-t border-border space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
            <span>Goal Log</span>
            <span className="tabular-nums">{match.goals.length} logged</span>
          </div>
          {match.goals.length === 0 ? (
            <div className="text-xs text-muted-foreground py-1">No goals recorded yet.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {match.goals.map((g) => (
                <span
                  key={g.id}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-[10px] tabular-nums ${
                    g.side === "a"
                      ? "bg-primary/15 text-primary"
                      : "border border-border text-foreground"
                  }`}
                >
                  {isMultiSet && (
                    <span className="px-1.5 py-0.5 rounded-[10px] border border-current/25 text-[10px] font-bold">
                      {g.set_number > setsPerMatch ? "TB" : `S${g.set_number}`}
                    </span>
                  )}
                  <strong className="font-bold">{formatMatchClock(g.elapsed_seconds)}</strong>
                  <span>{g.team_name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
