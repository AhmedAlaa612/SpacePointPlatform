/** Concept 1 Knockout Bracket Map built strictly with SpacePoint Tailwind tokens
 * (.sp-wireframe-header, bg-card, bg-primary, border-primary). */
import { useMemo } from "react"
import { Check, Pencil, Play, Trophy } from "lucide-react"
import type { TournamentMatch } from "@/api/tournaments"

interface TournamentBracketMapProps {
  matches: TournamentMatch[]
  canManage: boolean
  onPickWinner?: (match: TournamentMatch, winnerTeamId: string) => void
  onEditMatch?: (match: TournamentMatch) => void
  onOpenArena?: (match: TournamentMatch) => void
}

interface BracketRoundGroup {
  roundNumber: number
  label: string
  matches: TournamentMatch[]
}

export function TournamentBracketMap({
  matches,
  canManage,
  onPickWinner,
  onEditMatch,
  onOpenArena,
}: TournamentBracketMapProps) {
  const { rounds, thirdPlaceMatch } = useMemo(() => {
    const main = matches.filter((m) => !m.is_third_place)
    const third = matches.find((m) => m.is_third_place) ?? null
    const map = new Map<number, TournamentMatch[]>()
    for (const m of main) {
      const list = map.get(m.round_number) ?? []
      list.push(m)
      map.set(m.round_number, list)
    }
    const sortedRounds: BracketRoundGroup[] = Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([roundNumber, list]) => {
        const sorted = [...list].sort((a, b) => a.match_order - b.match_order)
        return {
          roundNumber,
          label: sorted[0]?.round_label ?? `Round ${roundNumber}`,
          matches: sorted,
        }
      })
    return { rounds: sortedRounds, thirdPlaceMatch: third }
  }, [matches])

  if (rounds.length === 0) return null

  const maxRoundNumber = rounds[rounds.length - 1]?.roundNumber ?? 1

  const renderNode = (match: TournamentMatch, isFinal: boolean) => {
    const wA = Boolean(match.winner_team_id && match.winner_team_id === match.team_a_id)
    const wB = Boolean(match.winner_team_id && match.winner_team_id === match.team_b_id)
    const canPickA = canManage && Boolean(match.team_a_id) && Boolean(onPickWinner)
    const canPickB = canManage && Boolean(match.team_b_id) && Boolean(onPickWinner)
    const canLaunch = Boolean(onOpenArena && match.team_a_id && match.team_b_id)

    return (
      <div
        key={match.id}
        className={`sp-wireframe-header w-[256px] rounded-[10px] overflow-hidden ${
          isFinal
            ? "border-2 border-primary"
            : match.status === "live"
            ? "border-2 border-green-500"
            : "border border-white/15"
        }`}
      >
        {/* Node top bar */}
        <div className="px-3 py-1.5 flex items-center justify-between gap-2 bg-black/25 border-b border-white/10 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-white/80">
            {match.status === "live" && (
              <span className="inline-block w-2 h-2 rounded-full bg-green-500" />
            )}
            <span>{match.round_label}</span>
          </div>
          <div className="flex items-center gap-1">
            {canLaunch && (
              <button
                type="button"
                onClick={() => onOpenArena?.(match)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] bg-primary text-primary-foreground hover:opacity-90 text-xs font-semibold cursor-pointer"
                title="Open Live Match Arena"
              >
                <Play size={11} />
                <span>{match.status === "live" ? "Live" : "Arena"}</span>
              </button>
            )}
            {canManage && onEditMatch && (
              <button
                type="button"
                onClick={() => onEditMatch(match)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                title="Edit match teams or score"
              >
                <Pencil size={11} />
                <span>Edit</span>
              </button>
            )}
          </div>
        </div>

        {/* Team A Row */}
        <button
          type="button"
          disabled={!canPickA}
          onClick={() => {
            if (canPickA && match.team_a_id) onPickWinner?.(match, match.team_a_id)
          }}
          className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
            wA ? "bg-white/15 text-white font-bold" : "text-white/80"
          } ${canPickA ? "hover:bg-white/10 cursor-pointer" : "cursor-default"}`}
        >
          <span className="text-sm leading-snug">
            {match.team_a_name ?? "TBD"}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {wA && <Check size={14} className="text-green-400" />}
            <span
              className={`w-7 h-7 rounded-[10px] flex items-center justify-center text-xs font-bold tabular-nums ${
                wA ? "bg-primary text-primary-foreground" : "bg-white/10 text-white/85"
              }`}
            >
              {match.score_a}
            </span>
          </div>
        </button>

        <div className="h-px bg-white/10" />

        {/* Team B Row */}
        <button
          type="button"
          disabled={!canPickB}
          onClick={() => {
            if (canPickB && match.team_b_id) onPickWinner?.(match, match.team_b_id)
          }}
          className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
            wB ? "bg-white/15 text-white font-bold" : "text-white/80"
          } ${canPickB ? "hover:bg-white/10 cursor-pointer" : "cursor-default"}`}
        >
          <span className="text-sm leading-snug">
            {match.team_b_name ?? "TBD"}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {wB && <Check size={14} className="text-green-400" />}
            <span
              className={`w-7 h-7 rounded-[10px] flex items-center justify-center text-xs font-bold tabular-nums ${
                wB ? "bg-primary text-primary-foreground" : "bg-white/10 text-white/85"
              }`}
            >
              {match.score_b}
            </span>
          </div>
        </button>

        {match.sets_data.length > 0 && (
          <div className="px-3 py-1.5 border-t border-white/10 bg-white/5 flex flex-wrap items-center gap-1.5">
            {match.sets_data.map((s) => (
              <span
                key={s.set_number}
                className="px-1.5 py-0.5 rounded-[10px] bg-white/10 text-white/85 text-[11px] font-semibold tabular-nums"
              >
                {s.is_tiebreaker ? "TB" : `S${s.set_number}`} {s.score_a}-{s.score_b}
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-[10px] bg-card p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-[10px] bg-primary" />
          <h3 className="text-sm font-bold uppercase tracking-wider text-foreground">
            Tournament Map
          </h3>
        </div>
        {canManage && (
          <span className="text-xs font-medium text-muted-foreground">
            Click a team row to advance winner
          </span>
        )}
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="inline-flex items-stretch gap-0 min-w-full py-2">
          {rounds.map((round, roundIdx) => {
            const isFinalRound = round.roundNumber === maxRoundNumber && round.matches.length === 1
            const hasNextRound = roundIdx < rounds.length - 1
            const nextRoundCount = hasNextRound ? rounds[roundIdx + 1].matches.length : 0

            return (
              <div key={round.roundNumber} className="flex items-stretch">
                {/* Round column */}
                <div className="flex flex-col gap-3">
                  <div
                    className={`w-[256px] px-3 py-2 rounded-[10px] text-xs font-bold uppercase tracking-wider text-center inline-flex items-center justify-center gap-1.5 ${
                      isFinalRound
                        ? "bg-primary text-primary-foreground"
                        : "sp-wireframe-header"
                    }`}
                  >
                    {isFinalRound && <Trophy size={13} />}
                    <span>{round.label}</span>
                  </div>

                  <div className="flex-1 flex flex-col justify-around gap-4 py-1">
                    {round.matches.map((m) => renderNode(m, isFinalRound))}
                  </div>
                </div>

                {/* Orthogonal SVG connector column into next round */}
                {hasNextRound && nextRoundCount > 0 && (
                  <div className="w-12 flex flex-col pt-11">
                    <div className="flex-1 flex flex-col justify-around">
                      {Array.from({ length: nextRoundCount }).map((_, pairIdx) => (
                        <svg
                          key={pairIdx}
                          viewBox="0 0 48 120"
                          preserveAspectRatio="none"
                          className="w-12 flex-1 min-h-[84px] text-primary/60"
                          aria-hidden="true"
                        >
                          <path
                            d="M 0 30 H 24 V 60 H 48"
                            stroke="currentColor"
                            strokeWidth="2"
                            fill="none"
                            vectorEffect="non-scaling-stroke"
                          />
                          <path
                            d="M 0 90 H 24 V 60"
                            stroke="currentColor"
                            strokeWidth="2"
                            fill="none"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Optional 3rd Place Match Node */}
      {thirdPlaceMatch && (
        <div className="pt-4 border-t border-border space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            3rd Place Playoff
          </div>
          {renderNode(thirdPlaceMatch, false)}
        </div>
      )}
    </div>
  )
}
