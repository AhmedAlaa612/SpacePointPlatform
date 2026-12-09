/** Concept 1 Ranked League Standings Table using SpacePoint Tailwind tokens.
 * Paginated via the shared PaginationBar contract whenever standings exceed 20 teams. */
import { useEffect, useState } from "react"
import { Trophy } from "lucide-react"
import type { TournamentStandingRow, TournamentSummary } from "@/api/tournaments"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"

interface TournamentLeagueTableProps {
  tournament: TournamentSummary
  standings: TournamentStandingRow[]
}

export function TournamentLeagueTable({ tournament, standings }: TournamentLeagueTableProps) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [tournament.id, pageSize])

  const total = standings.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages)
  const visible = standings.slice((safePage - 1) * pageSize, safePage * pageSize)
  const hasRubricPoints = standings.some((r) => r.competition_points !== null)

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
              <th className="py-3 px-4">#</th>
              <th className="py-3 px-4">Team</th>
              <th className="py-3 px-3 text-right">P</th>
              <th className="py-3 px-3 text-right">W</th>
              <th className="py-3 px-3 text-right">D</th>
              <th className="py-3 px-3 text-right">L</th>
              <th className="py-3 px-3 text-right">GF</th>
              <th className="py-3 px-3 text-right">GA</th>
              <th className="py-3 px-3 text-right">GD</th>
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
                  colSpan={hasRubricPoints ? 11 : 10}
                  className="py-8 px-4 text-center text-sm text-muted-foreground"
                >
                  No teams in this cohort yet.
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr key={row.team_id} className={row.rank <= 3 ? "bg-primary/5" : ""}>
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
                  <td className="py-3 px-3 text-right text-foreground">{row.goals_for}</td>
                  <td className="py-3 px-3 text-right text-foreground">{row.goals_against}</td>
                  <td className="py-3 px-3 text-right font-semibold text-foreground">
                    {row.goal_diff > 0 ? `+${row.goal_diff}` : row.goal_diff}
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-base text-foreground">
                    {row.points}
                  </td>
                  {hasRubricPoints && (
                    <td className="py-3 px-4 text-right font-bold text-primary">
                      {row.competition_points !== null ? `+${row.competition_points}` : "—"}
                    </td>
                  )}
                </tr>
              ))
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
