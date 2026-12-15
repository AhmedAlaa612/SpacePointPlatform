/** Concept 3 Spotlight Stadium 2-Column VS Arena Match Cards — built strictly
 * with SpacePoint Tailwind tokens (bg-primary, border-border, sp-subcard, sp-wireframe-header). */
import { useEffect, useMemo, useState } from "react"
import { Pencil, Play, Search } from "lucide-react"
import {
  formatMatchClock,
  teamInitials,
  type MatchStatus,
  type TournamentMatch,
} from "@/api/tournaments"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { EmptyState } from "@/components/ui/primitives"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"

interface TournamentMatchCardsProps {
  matches: TournamentMatch[]
  mode: "ops" | "judge"
  onStartOrOpenArena: (match: TournamentMatch) => void
  onEditMatch?: (match: TournamentMatch) => void
}

function MatchStatusBadge({ status }: { status: MatchStatus }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold rounded-[10px] bg-green-600 text-white">
        <span className="w-1.5 h-1.5 rounded-full bg-white" />
        <span>LIVE</span>
      </span>
    )
  }
  if (status === "completed") {
    return (
      <span className="px-2.5 py-0.5 text-xs font-semibold rounded-[10px] bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300">
        Completed
      </span>
    )
  }
  if (status === "paused") {
    return (
      <span className="px-2.5 py-0.5 text-xs font-semibold rounded-[10px] border border-border text-foreground">
        Paused
      </span>
    )
  }
  return (
    <span className="px-2.5 py-0.5 text-xs font-semibold rounded-[10px] border border-border text-muted-foreground">
      Scheduled
    </span>
  )
}

export function TournamentMatchCards({
  matches,
  mode,
  onStartOrOpenArena,
  onEditMatch,
}: TournamentMatchCardsProps) {
  const [roundFilter, setRoundFilter] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  const roundOptions = useMemo(() => {
    const seen = new Map<string, number>()
    for (const m of matches) {
      if (!seen.has(m.round_label)) seen.set(m.round_label, m.round_number)
    }
    return Array.from(seen.entries())
      .sort((a, b) => a[1] - b[1])
      .map(([label]) => label)
  }, [matches])

  useEffect(() => {
    setPage(1)
  }, [roundFilter, statusFilter, debouncedSearch, pageSize])

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    return matches.filter((m) => {
      if (roundFilter !== "all" && m.round_label !== roundFilter) return false
      if (statusFilter !== "all" && m.status !== statusFilter) return false
      if (!q) return true
      return (
        (m.team_a_name ?? "").toLowerCase().includes(q) ||
        (m.team_b_name ?? "").toLowerCase().includes(q) ||
        m.round_label.toLowerCase().includes(q)
      )
    })
  }, [matches, roundFilter, statusFilter, debouncedSearch])

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)

  if (matches.length === 0) {
    return (
      <EmptyState
        title="No matches scheduled yet"
        hint={
          mode === "ops"
            ? "Generate rounds, generate a bracket, or add matches above."
            : "Matches will appear here once operations schedules the tournament."
        }
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search team"
              className="h-9 !w-44 pl-8 pr-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            />
          </div>

          {roundOptions.length > 1 && (
            <select
              value={roundFilter}
              onChange={(e) => setRoundFilter(e.target.value)}
              className="h-9 !w-auto min-w-[132px] px-3 rounded-[10px] border border-border bg-background text-sm text-foreground shrink-0"
            >
              <option value="all">All Rounds</option>
              {roundOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "All"],
                ["scheduled", "Upcoming"],
                ["live", "Live"],
                ["completed", "Done"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`h-9 px-3 text-xs font-semibold rounded-[10px] transition-colors cursor-pointer ${
                  statusFilter === val
                    ? "border-primary text-primary font-bold"
                    : "border border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
          {filtered.length} matches
        </span>
      </div>

      {/* 2-Column Concept 3 VS Arena Match Cards */}
      {visible.length === 0 ? (
        <EmptyState title="No matching games" hint="Try adjusting the round or status filter." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visible.map((m) => {
            const canLaunch = Boolean(m.team_a_id && m.team_b_id)
            const wA = Boolean(m.winner_team_id && m.winner_team_id === m.team_a_id)
            const wB = Boolean(m.winner_team_id && m.winner_team_id === m.team_b_id)

            return (
              <div
                key={m.id}
                className={`sp-subcard p-4 space-y-3.5 transition-colors ${
                  m.status === "live" ? "!border-green-600" : ""
                }`}
              >
                {/* Card Top: Round Pill + Status */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="sp-wireframe-header px-2.5 py-1 text-xs font-bold rounded-[10px]">
                      {m.round_label}
                    </span>
                    {m.sets_data.length > 0 && m.status !== "completed" && (
                      <span className="px-2 py-0.5 text-[11px] font-bold rounded-[10px] border border-primary text-primary tabular-nums">
                        {m.sets_data.find((s) => s.set_number === m.current_set)?.is_tiebreaker
                          ? "Tie-Breaker"
                          : `Set ${m.current_set}`}
                      </span>
                    )}
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      {formatMatchClock(m.effective_remaining_seconds)}
                    </span>
                  </div>
                  <MatchStatusBadge status={m.status} />
                </div>

                {/* Team 1 [Score] Team 2 VS Row */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-[10px] text-xs font-bold flex items-center justify-center shrink-0 ${
                        wA
                          ? "bg-primary text-primary-foreground"
                          : "sp-wireframe-header"
                      }`}
                    >
                      {teamInitials(m.team_a_name)}
                    </span>
                    <span
                      className={`text-sm leading-snug ${
                        wA ? "font-bold text-foreground" : "font-semibold text-foreground"
                      }`}
                    >
                      {m.team_a_name ?? "TBD"}
                    </span>
                  </div>

                  <div className="sp-wireframe-header px-3.5 py-1.5 rounded-[10px] text-sm font-bold tabular-nums shrink-0">
                    {m.score_a} - {m.score_b}
                  </div>

                  <div className="flex items-center justify-end gap-2.5 min-w-0">
                    <span
                      className={`text-sm leading-snug text-right ${
                        wB ? "font-bold text-foreground" : "font-semibold text-foreground"
                      }`}
                    >
                      {m.team_b_name ?? "TBD"}
                    </span>
                    <span
                      className={`w-9 h-9 rounded-[10px] text-xs font-bold flex items-center justify-center shrink-0 ${
                        wB
                          ? "bg-primary text-primary-foreground"
                          : "bg-secondary text-secondary-foreground border border-border"
                      }`}
                    >
                      {teamInitials(m.team_b_name)}
                    </span>
                  </div>
                </div>

                {/* Per-Set Goal Breakdown Chips (multi-set matches) */}
                {m.sets_data.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {m.sets_data.map((s) => (
                      <span
                        key={s.set_number}
                        className={`px-2 py-0.5 rounded-[10px] text-xs font-semibold tabular-nums ${
                          m.status !== "completed" && s.set_number === m.current_set
                            ? "border border-primary text-primary font-bold"
                            : "border border-border text-muted-foreground"
                        }`}
                      >
                        {s.is_tiebreaker ? "TB" : `S${s.set_number}`} {s.score_a}-{s.score_b}
                      </span>
                    ))}
                  </div>
                )}

                {/* Goal Timestamps Preview (if goals logged) */}
                {m.goals.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {m.goals.slice(0, 6).map((g) => (
                      <span
                        key={g.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-[10px] tabular-nums ${
                          g.side === "a"
                            ? "bg-primary/15 text-primary"
                            : "border border-border text-muted-foreground"
                        }`}
                      >
                        {m.sets_data.length > 0 && (
                          <span className="font-bold">
                            {g.set_number > m.sets_data.filter((s) => !s.is_tiebreaker).length
                              ? "TB"
                              : `S${g.set_number}`}
                          </span>
                        )}
                        <strong className="font-bold">{formatMatchClock(g.elapsed_seconds)}</strong>
                        <span>{g.team_name}</span>
                      </span>
                    ))}
                    {m.goals.length > 6 && (
                      <span className="px-2 py-0.5 text-xs font-semibold rounded-[10px] border border-border text-muted-foreground tabular-nums">
                        +{m.goals.length - 6} more
                      </span>
                    )}
                  </div>
                )}

                {/* Card Footer Actions */}
                <div className="pt-3 border-t border-border flex flex-wrap items-center justify-end gap-2">
                  {mode === "ops" && onEditMatch && (
                    <button
                      type="button"
                      onClick={() => onEditMatch(m)}
                      className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-semibold text-foreground inline-flex items-center gap-1.5 hover:bg-muted/30 transition-colors cursor-pointer"
                    >
                      <Pencil size={13} />
                      <span>Edit Score</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!canLaunch}
                    onClick={() => onStartOrOpenArena(m)}
                    className={`h-9 px-4 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      m.status === "live"
                        ? "bg-green-600 text-white hover:opacity-90"
                        : "bg-primary text-primary-foreground hover:opacity-90"
                    }`}
                  >
                    <Play size={13} />
                    <span>
                      {m.status === "live"
                        ? "Resume Arena"
                        : m.status === "paused"
                        ? "Resume Match"
                        : m.status === "completed"
                        ? "Open Match"
                        : "Start Match"}
                    </span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {total > DEFAULT_PAGE_SIZE && (
        <PaginationBar
          page={safePage}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  )
}
