/** Concept 1 Ranked League Standings Table using SpacePoint Tailwind tokens.
 * Paginated via the shared PaginationBar contract whenever standings exceed 20 teams. */
import { Fragment, useEffect, useState } from "react"
import { ChevronDown, ChevronRight, Trophy } from "lucide-react"
import type {
  TournamentMatch,
  TournamentStandingRow,
  TournamentSummary,
} from "@/api/tournaments"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"

interface TournamentLeagueTableProps {
  tournament: TournamentSummary
  standings: TournamentStandingRow[]
  matches?: TournamentMatch[]
}

export function TournamentLeagueTable({
  tournament,
  standings,
  matches = [],
}: TournamentLeagueTableProps) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null)

  useEffect(() => {
    setPage(1)
  }, [tournament.id, pageSize])

  const total = standings.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const visible = standings.slice((safePage - 1) * pageSize, safePage * pageSize)
  const hasRubricPoints = standings.some((r) => r.competition_points !== null)
  const isMultiSet =
    tournament.sets_per_match > 1 || matches.some((m) => m.sets_data.length > 0)
  const colCount = (hasRubricPoints ? 11 : 10) + (isMultiSet ? 1 : 0)

  return (
    <div className="rounded-[10px] bg-card overflow-hidden">
      <div className="sp-wireframe-header px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-sm font-bold text-white">
          <Trophy size={15} />
          <span>League Standings</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
          <span className="px-2.5 py-1 rounded-[10px] bg-white/15 text-white">
            Win +{tournament.points_win}
          </span>
          <span className="px-2.5 py-1 rounded-[10px] border border-white/25 text-white/90">
            Draw +{tournament.points_draw}
          </span>
          <span className="px-2.5 py-1 rounded-[10px] border border-white/25 text-white/90">
            Loss {tournament.points_loss}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-border text-xs uppercase text-muted-foreground bg-muted/30">
            <tr>
              {isMultiSet && <th className="py-3 pl-3 pr-1 w-8" />}
              <th className="py-3 px-4">#</th>
              <th className="py-3 px-4">Team</th>
              <th className="py-3 px-3 text-right">P</th>
              <th className="py-3 px-3 text-right">W</th>
              <th className="py-3 px-3 text-right">D</th>
              <th className="py-3 px-3 text-right">L</th>
              {isMultiSet ? (
                <>
                  <th className="py-3 px-3 text-right" title="Sets Won">
                    SW
                  </th>
                  <th className="py-3 px-3 text-right" title="Sets Lost">
                    SL
                  </th>
                  <th className="py-3 px-3 text-right" title="Set Difference">
                    SD
                  </th>
                </>
              ) : (
                <>
                  <th className="py-3 px-3 text-right">GF</th>
                  <th className="py-3 px-3 text-right">GA</th>
                  <th className="py-3 px-3 text-right">GD</th>
                </>
              )}
              <th className="py-3 px-4 text-right font-bold text-foreground">Pts</th>
              {hasRubricPoints && (
                <th className="py-3 px-4 text-right font-bold text-primary">Rubric Pts</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={colCount}
                  className="py-8 px-4 text-center text-sm text-muted-foreground"
                >
                  No teams in this cohort yet.
                </td>
              </tr>
            ) : (
              visible.map((row) => {
                const isExpanded = isMultiSet && expandedTeamId === row.team_id
                const teamMatches = isExpanded
                  ? matches.filter(
                      (m) =>
                        m.status === "completed" &&
                        (m.team_a_id === row.team_id || m.team_b_id === row.team_id),
                    )
                  : []
                const setDiffLabel =
                  row.set_diff > 0 ? `+${row.set_diff}` : String(row.set_diff)
                const goalDiffLabel =
                  row.goal_diff > 0 ? `+${row.goal_diff}` : String(row.goal_diff)

                return (
                  <Fragment key={row.team_id}>
                    <tr
                      onClick={() => {
                        if (!isMultiSet) return
                        setExpandedTeamId((prev) =>
                          prev === row.team_id ? null : row.team_id,
                        )
                      }}
                      className={`${row.rank <= 3 ? "bg-primary/5" : ""} ${
                        isMultiSet ? "cursor-pointer hover:bg-muted/20 transition-colors" : ""
                      }`}
                    >
                      {isMultiSet && (
                        <td className="py-3 pl-3 pr-1 text-muted-foreground">
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </td>
                      )}
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-[10px] text-xs font-bold ${
                            row.rank === 1
                              ? "bg-primary text-primary-foreground"
                              : row.rank <= 3
                              ? "sp-wireframe-header"
                              : "bg-muted text-foreground"
                          }`}
                        >
                          {row.rank}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-foreground">{row.team_name}</td>
                      <td className="py-3 px-3 text-right text-muted-foreground">{row.played}</td>
                      <td className="py-3 px-3 text-right font-semibold text-green-600 dark:text-green-400">
                        {row.won}
                      </td>
                      <td className="py-3 px-3 text-right text-muted-foreground">{row.drawn}</td>
                      <td className="py-3 px-3 text-right text-rose-600 dark:text-rose-400">
                        {row.lost}
                      </td>
                      <td className="py-3 px-3 text-right text-foreground">
                        {isMultiSet ? row.sets_won : row.goals_for}
                      </td>
                      <td className="py-3 px-3 text-right text-foreground">
                        {isMultiSet ? row.sets_lost : row.goals_against}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-foreground">
                        {isMultiSet ? setDiffLabel : goalDiffLabel}
                      </td>
                      <td className="py-3 px-4 text-right font-bold text-base text-foreground">
                        {row.points}
                      </td>
                      {hasRubricPoints && (
                        <td className="py-3 px-4 text-right font-bold text-primary">
                          {row.competition_points !== null
                            ? `+${row.competition_points}`
                            : "—"}
                        </td>
                      )}
                    </tr>

                    {isExpanded && (
                      <tr className="bg-muted/15">
                        <td colSpan={colCount} className="px-4 py-3">
                          <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
                              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-card text-foreground">
                                Goals For {row.goals_for}
                              </span>
                              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-card text-foreground">
                                Goals Against {row.goals_against}
                              </span>
                              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-card text-foreground">
                                Goal Diff {goalDiffLabel}
                              </span>
                            </div>

                            {teamMatches.length === 0 ? (
                              <div className="text-xs text-muted-foreground">
                                No completed matches yet.
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {teamMatches.map((m) => {
                                  const isA = m.team_a_id === row.team_id
                                  const oppName = isA
                                    ? m.team_b_name ?? "TBD"
                                    : m.team_a_name ?? "TBD"
                                  const mySets = isA ? m.score_a : m.score_b
                                  const oppSets = isA ? m.score_b : m.score_a
                                  const didWin = m.winner_team_id === row.team_id
                                  const didDraw = !m.winner_team_id

                                  return (
                                    <div
                                      key={m.id}
                                      className="sp-subcard px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                                    >
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="px-2 py-0.5 rounded-[10px] sp-wireframe-header font-bold">
                                          {m.round_label}
                                        </span>
                                        <span className="font-semibold text-foreground">
                                          vs {oppName}
                                        </span>
                                        <span
                                          className={`px-2 py-0.5 rounded-[10px] font-bold ${
                                            didWin
                                              ? "bg-green-600/15 text-green-600 dark:text-green-400"
                                              : didDraw
                                              ? "border border-border text-muted-foreground"
                                              : "bg-rose-600/15 text-rose-600 dark:text-rose-400"
                                          }`}
                                        >
                                          {didWin ? "W" : didDraw ? "D" : "L"} Sets {mySets}-
                                          {oppSets}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {m.sets_data.map((s) => (
                                          <span
                                            key={s.set_number}
                                            className="px-2 py-0.5 rounded-[10px] border border-border text-muted-foreground font-semibold"
                                          >
                                            {s.is_tiebreaker ? "TB" : `S${s.set_number}`}{" "}
                                            {isA ? s.score_a : s.score_b}-
                                            {isA ? s.score_b : s.score_a}
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {total > DEFAULT_PAGE_SIZE && (
        <div className="p-3 border-t border-border">
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}
    </div>
  )
}
