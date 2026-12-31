import { useMemo, useState, useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import * as XLSX from "xlsx"
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts"
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Circle, Clock, ExternalLink, Eye, FileSpreadsheet, Flag, Loader2, Lock, Search,
  Rocket, Users, X, Maximize2,
} from "lucide-react"
import {
  getCohortTeamAnalyticsApi, downloadCohortQuizAnswersWorkbookApi,
  lockTeamApi, unlockTeamApi, lockTeamCheckpointApi, unlockTeamCheckpointApi,
  type CompetitionAnalytics, type CompetitionAnalyticsItem, type CompetitionAnalyticsTeam,
  type CompetitionAnalyticsDeliverable, type CompetitionMissionRun, type CompetitionTeamQuizSubmission,
  type CompetitionAnalyticsTeamMember,
} from "@/api/competitions"
import { getAssignmentItemsApi, type LmsAssignmentItemDetail } from "@/api/lms_admin"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { AnalysisFunnelWidget } from "@/components/ui/AnalysisFunnelWidget"
import { Spinner, EmptyState } from "@/components/ui/primitives"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { ensureAbsoluteUrl, getErrorMessage } from "@/lib/utils"
import { MissionRunInspector } from "@/pages/lms-authoring/components/MissionRunInspector"
import { QuizAnswersReview, AssignmentItemRow, ExportSubmissionsMenu } from "@/pages/lms-authoring/components/LmsProgressAndMissions"

/* ================================================================== */
/* Analysis tab (2026-09-16)                                           */
/*                                                                     */
/* The team-first half of "how is this competition going". Per-student  */
/* checklist progress already has a home (the cohort's LMS > Progress   */
/* tab, one expandable row per student); nothing before this showed the */
/* other axis — how many teams there are, how far each has got, and     */
/* which single deliverable the cohort as a whole is stuck on.          */
/*                                                                     */
/* One fetch, one payload — see `services/competitions/analytics.py`    */
/* for where each number comes from, and in particular why mission_run  */
/* items are reported as their own block rather than as completion-rate */
/* bars (their real completion is per-design-step, and a stale bar      */
/* labelled "Build the CubeSat" is worse than no bar).                  */
/* ================================================================== */

/* ── Chart palette ──────────────────────────────────────────────────
 * Status encoding, not a categorical one: done / awaiting confirmation /
 * not submitted. Both modes are *selected* rather than auto-flipped, and
 * each pair was validated against the surface it actually renders on —
 * white for light, the dark theme's own card (#1A0F26) for dark:
 *
 *   light  done #047857 + awaiting #d97706 — CVD ΔE 11.0, both >= 3:1 on white
 *   dark   done #199e70 + awaiting #c98500 — CVD ΔE  8.4, both >= 3:1 on #1A0F26
 *
 * "Not submitted" is deliberately a neutral track, not a third hue: it's
 * the unfilled remainder of the bar, not a series competing for identity.
 * Colour never carries the meaning alone — every segment is in the legend
 * and every bar is directly labelled.
 *
 * Recharts needs concrete colours (a CSS var in an SVG `fill` doesn't
 * resolve reliably), which is why these are hex here rather than theme
 * tokens — same reason `instructors/admin/Overview.tsx` hardcodes its own. */
const CHART = {
  light: { done: "#059669", awaiting: "#d97706", track: "#e2e8f0", accent: "#653F84", grid: "#e1e0d9", ink: "#898781" },
  dark: { done: "#199e70", awaiting: "#c98500", track: "#2e2440", accent: "#A77DFF", grid: "#2c2c2a", ink: "#898781" },
} as const

/** The app toggles dark mode by putting `.dark` on <html> imperatively
 * (see components/layout/ThemeToggle.tsx) — there's no context to read,
 * so the charts watch the class attribute instead. */
export function useIsDark(): boolean {
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    const observer = new MutationObserver(() => setIsDark(document.documentElement.classList.contains("dark")))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return isDark
}

/** Recharts' `YAxis width` is a fixed pixel prop, not CSS — a label
 * column wide enough for a full checklist-item title on desktop (180px)
 * leaves almost nothing for the bar itself on a ~360px phone. Watched
 * live (2026-09-17) rather than read once, so rotating a phone doesn't
 * strand the chart in its old layout. */
function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 640)
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640)
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])
  return isMobile
}

export function SectionCard({ title, hint, action, children }: {
  title: string; hint?: string; action?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">{title}</h3>
          {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
        </div>
        {action && <div className="w-full sm:w-auto shrink-0">{action}</div>}
      </div>
      {children}
    </div>
  )
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: color }} />
      {label}
    </span>
  )
}

function ChartTooltip({ active, payload, label, unit }: {
  active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; unit?: string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 shadow-lg">
      <p className="text-xs font-semibold text-foreground mb-1">{label}</p>
      {payload.map((entry) => (
        <p key={entry.name} className="text-xs text-muted-foreground flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: entry.color }} />
          {entry.name}: <span className="font-semibold text-foreground tabular-nums">{entry.value}</span>
          {unit && ` ${unit}`}
        </p>
      ))}
    </div>
  )
}

/* ── Completion-rate bars ─────────────────────────────────────────── */

/** One horizontal stacked bar per checklist item, in checklist order —
 * "which deliverable is the cohort stuck on" in one glance. A team-scoped
 * item's bar counts teams; an individual one counts students (the item's
 * own `denominator` says which, so this never infers it). */
export function computeBottleneck(items: CompetitionAnalyticsItem[]): { title: string; dropPct: number } | null {
  let bottleneck: { title: string; dropPct: number } | null = null
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1]
    const curr = items[i]
    if (prev.done > 0 && curr.done < prev.done) {
      const dropPct = Math.round(((prev.done - curr.done) / prev.done) * 100)
      if (dropPct >= 20 && (!bottleneck || dropPct > bottleneck.dropPct)) {
        bottleneck = { title: curr.title, dropPct }
      }
    }
  }
  return bottleneck
}

export function CompletionRateChart({ items, isDark }: { items: CompetitionAnalyticsItem[]; isDark: boolean }) {
  const c = isDark ? CHART.dark : CHART.light
  const isMobile = useIsMobile()
  const maxChars = isMobile ? 16 : 28
  const rows = items.map((item) => ({
    ...item,
    // Truncated for the axis; the tooltip and the row label carry the full title.
    shortTitle: item.title.length > maxChars ? `${item.title.slice(0, maxChars - 1)}…` : item.title,
  }))

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4 flex-wrap">
        <LegendSwatch color={c.done} label="Done" />
        <LegendSwatch color={c.awaiting} label="Awaiting confirmation" />
        <LegendSwatch color={c.track} label="Not submitted" />
      </div>
      <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 38)}>
        <BarChart
          data={rows} layout="vertical"
          margin={{ top: 4, right: isMobile ? 32 : 56, bottom: 4, left: 8 }} barCategoryGap="28%"
        >
          <CartesianGrid horizontal={false} stroke={c.grid} />
          <XAxis type="number" tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} allowDecimals={false} />
          <YAxis
            type="category" dataKey="shortTitle" width={isMobile ? 108 : 180}
            tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} interval={0}
          />
          <Tooltip
            cursor={{ fill: c.track, opacity: 0.35 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as (typeof rows)[number] | undefined
              if (!active || !row) return null
              return (
                <div className="rounded-xl border border-border bg-popover px-3 py-2 shadow-lg max-w-xs">
                  <p className="text-xs font-semibold text-foreground">{row.title}</p>
                  <p className="text-[11px] text-muted-foreground mb-1">
                    {row.scope === "team" ? "Team deliverable" : "Individual item"} · {row.item_type}
                    {row.optional && " · optional"}
                  </p>
                  <p className="text-xs text-foreground tabular-nums">
                    {row.done} of {row.total} {row.denominator} done ({row.pct}%)
                  </p>
                  {row.awaiting > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">{row.awaiting} awaiting confirmation</p>
                  )}
                </div>
              )
            }}
          />
          {/* 2px stroke in the surface colour is the mandated gap between
              stacked segments — without it adjacent fills read as one. */}
          <Bar dataKey="done" stackId="a" name="Done" fill={c.done} stroke="transparent" strokeWidth={2} />
          <Bar dataKey="awaiting" stackId="a" name="Awaiting" fill={c.awaiting} stroke="transparent" strokeWidth={2} />
          <Bar
            dataKey="pending" stackId="a" name="Not submitted" fill={c.track}
            stroke="transparent" strokeWidth={2} radius={[0, 4, 4, 0]}
          >
            {/* Direct label on the end of the whole stack — the mandated
                secondary encoding, so done-vs-awaiting never rests on
                hue alone. */}
            <LabelList
              dataKey="pct" position="right" fontSize={11} fill={c.ink}
              formatter={(value) => `${value ?? 0}%`}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ── Distribution + activity ──────────────────────────────────────── */

const BUCKETS = [
  { label: "0%", test: (p: number) => p === 0 },
  { label: "1–25%", test: (p: number) => p > 0 && p <= 25 },
  { label: "26–50%", test: (p: number) => p > 25 && p <= 50 },
  { label: "51–75%", test: (p: number) => p > 50 && p <= 75 },
  { label: "76–99%", test: (p: number) => p > 75 && p < 100 },
  { label: "100%", test: (p: number) => p === 100 },
]

/** Teams bucketed by completion — the shape of the cohort, which the
 * average hides: "62% average" reads very differently when it's eight
 * teams at 0% and eight at 100%. */
function DistributionChart({ teams, isDark }: { teams: CompetitionAnalyticsTeam[]; isDark: boolean }) {
  const c = isDark ? CHART.dark : CHART.light
  const data = BUCKETS.map((bucket) => ({
    label: bucket.label,
    teams: teams.filter((t) => bucket.test(t.pct)).length,
  }))
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 12, right: 8, bottom: 4, left: -20 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={c.grid} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} />
        <YAxis tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} allowDecimals={false} />
        <Tooltip cursor={{ fill: c.track, opacity: 0.35 }} content={<ChartTooltip unit="" />} />
        <Bar dataKey="teams" name="Teams" fill={c.accent} radius={[4, 4, 0, 0]}>
          {/* The 100% bucket wears the "done" green — it's the same state
              the completion bars call done, so it should read the same. */}
          {data.map((row) => (
            <Cell key={row.label} fill={row.label === "100%" ? c.done : c.accent} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Deliverables touched per day. `updated_at` is a last-write timestamp,
 * not an event log (a team that replaced a link three times counts once,
 * on the last day it touched that item) — enough to see the crunch and
 * the teams that went quiet, which is what this is for. */
function ActivityChart({ activity, isDark }: { activity: CompetitionAnalytics["activity"]; isDark: boolean }) {
  const c = isDark ? CHART.dark : CHART.light
  const hasMultiSignal = activity.some(
    (p) => (p.team_deliverables ?? 0) > 0 || (p.quiz_submissions ?? 0) > 0 || (p.course_completions ?? 0) > 0,
  )
  const data = activity.map((point) => ({
    ...point,
    team_deliverables: point.team_deliverables ?? (hasMultiSignal ? 0 : point.updates),
    quiz_submissions: point.quiz_submissions ?? 0,
    course_completions: point.course_completions ?? 0,
    label: new Date(point.date).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
  }))
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-4 flex-wrap">
        <LegendSwatch color={c.accent} label="Team deliverables" />
        <LegendSwatch color={c.done} label="Quiz submissions" />
        <LegendSwatch color={c.awaiting} label="Course completions" />
      </div>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={data} margin={{ top: 12, right: 8, bottom: 4, left: -20 }} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: c.ink }} stroke={c.grid} interval="preserveStartEnd" minTickGap={24} />
          <YAxis tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} allowDecimals={false} />
          <Tooltip cursor={{ fill: c.track, opacity: 0.35 }} content={<ChartTooltip />} />
          <Bar dataKey="team_deliverables" stackId="act" name="Team deliverables" fill={c.accent} stroke="transparent" strokeWidth={1.5} />
          <Bar dataKey="quiz_submissions" stackId="act" name="Quiz submissions" fill={c.done} stroke="transparent" strokeWidth={1.5} />
          <Bar dataKey="course_completions" stackId="act" name="Course completions" fill={c.awaiting} stroke="transparent" strokeWidth={1.5} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/* ── Team table ───────────────────────────────────────────────────── */

function relativeTime(iso: string | null): string {
  if (!iso) return "—"
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return "just now"
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return "yesterday"
  if (days < 30) return `${days}d ago`
  return new Date(iso).toLocaleDateString()
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

/** Every required deliverable, not just what's missing — a done or
 * awaiting item shows what the team actually submitted (a link, several
 * labelled links, or free text) instead of making ops open the checklist
 * to find out. */
function DeliverableList({ deliverables }: { deliverables: CompetitionAnalyticsDeliverable[] }) {
  return (
    <div className="flex flex-col gap-2">
      {deliverables.map((d) => {
        const isDone = d.status === "done"
        const isAwaiting = d.status === "awaiting_confirmation"
        const hasLinks = Boolean(d.submitted_links && d.submitted_links.length > 0)
        const hasUrl = Boolean(d.submitted_url)
        const hasText = Boolean(d.submitted_text)
        const hasSubmissions = hasLinks || hasUrl || hasText

        return (
          <div
            key={d.item_id}
            className="p-2.5 sm:p-3 rounded-xl bg-card/60 border border-border/60 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 hover:border-border transition-all"
          >
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              {isDone ? (
                <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0">
                  <CheckCircle2 size={15} />
                </div>
              ) : isAwaiting ? (
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0">
                  <Clock size={15} />
                </div>
              ) : (
                <div className="w-7 h-7 rounded-lg bg-muted text-muted-foreground flex items-center justify-center border border-border/50 shrink-0">
                  <Circle size={15} />
                </div>
              )}

              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
                    {d.title}
                  </span>
                  {d.optional && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/50 shrink-0">
                      Optional
                    </span>
                  )}
                </div>
                {hasSubmissions && d.updated_at && (
                  <span className="text-[11px] text-muted-foreground truncate">
                    Submitted at {formatDateTime(d.updated_at)}{d.updated_by_name ? ` by ${d.updated_by_name}` : ""}
                  </span>
                )}
              </div>

              <span
                className={`text-[10px] sm:hidden font-bold uppercase tracking-wider px-2 py-0.5 rounded-md shrink-0 ${
                  isDone
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                    : isAwaiting
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                      : "bg-muted text-muted-foreground border border-border/40"
                }`}
              >
                {d.status.replace("_", " ")}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0 justify-end sm:justify-start">
              {hasSubmissions ? (
                <div className="flex items-center gap-2 flex-wrap shrink-0 w-full sm:w-auto pt-1 sm:pt-0 border-t sm:border-t-0 border-border/30">
                  {hasLinks ? (
                    d.submitted_links!.map((link, i) =>
                      link.text ? (
                        <span
                          key={i}
                          title={link.text}
                          className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg border border-border/60 bg-muted/40 text-foreground text-xs font-semibold flex items-center gap-1.5 shrink-0 max-w-[200px]"
                        >
                          <span className="truncate">{link.label || `Field ${i + 1}`}: {link.text}</span>
                        </span>
                      ) : (
                        <a
                          key={i}
                          href={ensureAbsoluteUrl(link.url ?? "")}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/20 transition-colors shrink-0 max-w-[220px]"
                          title={link.label || link.url || `Link ${i + 1}`}
                        >
                          <ExternalLink size={12} className="shrink-0" />
                          <span className="truncate">{link.label || `Link ${i + 1}`}</span>
                        </a>
                      ),
                    )
                  ) : hasUrl ? (
                    <a
                      href={ensureAbsoluteUrl(d.submitted_url!)}
                      target="_blank"
                      rel="noreferrer"
                      className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/20 transition-colors shrink-0 max-w-[240px]"
                    >
                      <ExternalLink size={12} className="shrink-0" />
                      <span className="truncate">View submission</span>
                    </a>
                  ) : hasText ? (
                    <span
                      title={d.submitted_text!}
                      className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-lg border border-border/60 bg-muted/40 text-foreground text-xs font-semibold flex items-center gap-1.5 shrink-0 max-w-[240px]"
                    >
                      <span className="truncate">{d.submitted_text}</span>
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="text-xs text-muted-foreground italic px-1">
                  Not submitted
                </span>
              )}

              <span
                className={`hidden sm:inline-block text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-md shrink-0 ${
                  isDone
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
                    : isAwaiting
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                      : "bg-muted text-muted-foreground border border-border/40"
                }`}
              >
                {d.status.replace("_", " ")}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

const MISSION_RUN_STATUS_LABEL: Record<string, string> = {
  not_started: "Not started", in_progress: "In progress", submitted: "Submitted", passed: "Passed", failed: "Failed",
}

/** One team-scoped Design mission run — a thin wrapper around
 * `DesignRunDetail`, same expand-on-click pattern the judge team-detail
 * view uses (`JudgeTeamDetail.tsx`'s MissionRunRow). No custom fetchFn
 * needed here: `DesignRunDetail` already defaults to the ops/instructor
 * design-detail endpoint, which `operations`/`admin` (this tab's own
 * gate) can already call. */
function MissionRunRow({ run }: { run: CompetitionMissionRun }) {
  const [expanded, setExpanded] = useState(false)
  const isPassed = run.status === "passed" || run.status === "submitted"
  const isInProgress = run.status === "in_progress"

  return (
    <div className="rounded-[10px] border border-border bg-card overflow-hidden">
      <div className="p-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0 flex-1 flex-wrap">
          {isPassed ? (
            <div className="w-7 h-7 rounded-[10px] bg-[#DCFCE7] dark:bg-[#15803D]/20 text-[#16A34A] flex items-center justify-center border border-[#16A34A]/30 shrink-0">
              <CheckCircle2 size={15} />
            </div>
          ) : isInProgress ? (
            <div className="w-7 h-7 rounded-[10px] bg-[#F5F3FF] dark:bg-[#2E1065] text-[#7C3AED] flex items-center justify-center border border-[#7C3AED]/30 shrink-0">
              <Clock size={15} />
            </div>
          ) : (
            <div className="w-7 h-7 rounded-[10px] bg-muted text-muted-foreground flex items-center justify-center border border-border shrink-0">
              <Circle size={15} />
            </div>
          )}

          <span className="text-sm font-semibold text-foreground">{run.title}</span>

          {(run.steps_total ?? 0) > 0 && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-[10px] border border-border bg-muted text-foreground">
              Steps {run.steps_done ?? 0}/{run.steps_total}
            </span>
          )}
          {(run.substeps_total ?? 0) > 0 && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-[10px] border border-border bg-muted text-muted-foreground">
              Sub-steps {run.substeps_done ?? 0}/{run.substeps_total}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {run.attempt_id ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExpanded((v) => !v)}
              className="h-7 text-xs font-semibold gap-1.5 rounded-[10px] shrink-0"
            >
              <Eye size={12} className="text-[#7C3AED]" />
              {expanded ? "Hide run" : "View run"}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground px-1">Not started</span>
          )}

          <span
            className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-1 rounded-[10px] shrink-0 border ${
              isPassed
                ? "bg-[#DCFCE7] dark:bg-[#15803D]/20 text-[#15803D] dark:text-[#16A34A] border-[#16A34A]/30"
                : isInProgress
                  ? "bg-[#F5F3FF] dark:bg-[#2E1065] text-[#7C3AED] dark:text-[#C4B5FD] border-[#7C3AED]/30"
                  : "bg-muted text-muted-foreground border-border"
            }`}
          >
            {MISSION_RUN_STATUS_LABEL[run.status] ?? run.status}
          </span>
        </div>
      </div>

      {expanded && run.attempt_id && (
        <div className="p-3 border-t border-border bg-muted/20">
          <MissionRunInspector
            attemptId={run.attempt_id}
            missionKind={run.mission_kind}
            queryKeySuffix="analysis"
          />
        </div>
      )}
    </div>
  )
}

/** One student's quiz submission under an expanded Team row.
 * If submitted, shows score and an expand button to inspect per-question
 * answers (QuizAnswersReview), mirroring individual progress in LMS tab. */
function TeamQuizSubmissionRow({
  submission, cohortId,
}: {
  submission: CompetitionTeamQuizSubmission; cohortId: string
}) {
  const [showAnswers, setShowAnswers] = useState(false)
  const isSubmitted = submission.status === "submitted"
  const isInProgress = submission.status === "in_progress"
  const canViewAnswers = isSubmitted && !!submission.assignment_id

  return (
    <div className="border border-border/70 rounded-xl bg-card/60 overflow-hidden shadow-xs">
      <div className="p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          {isSubmitted ? (
            <div className="w-6 h-6 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0 mt-0.5 sm:mt-0">
              <CheckCircle2 size={13} />
            </div>
          ) : isInProgress ? (
            <div className="w-6 h-6 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/30 shrink-0 mt-0.5 sm:mt-0">
              <Clock size={13} />
            </div>
          ) : (
            <div className="w-6 h-6 rounded-md bg-muted text-muted-foreground flex items-center justify-center border border-border/50 shrink-0 mt-0.5 sm:mt-0">
              <Circle size={13} />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="font-semibold text-foreground text-xs sm:text-sm break-words">
                {submission.student_name}
              </span>
              <span className="text-muted-foreground text-[11px] truncate">
                · {submission.quiz_title}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-[34px] sm:pl-0 w-full sm:w-auto">
          {isSubmitted && submission.score !== null && submission.total !== null && submission.total > 0 && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
              {submission.score} / {submission.total} correct
              {` (${Math.round((submission.score / submission.total) * 100)}%)`}
            </span>
          )}
          {isSubmitted && (submission.total === 0 || submission.total === null) && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
              Completed (Opinion)
            </span>
          )}

          {!isSubmitted && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-muted-foreground border border-border/40 capitalize shrink-0">
              {submission.status.replace("_", " ")}
            </span>
          )}

          {canViewAnswers && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowAnswers((v) => !v)}
              className="h-7 text-xs font-semibold gap-1.5 shrink-0"
            >
              <Eye size={12} className="text-primary" />
              {showAnswers ? "Hide answers" : "View answers"}
            </Button>
          )}
        </div>
      </div>

      {showAnswers && submission.assignment_id && (
        <div className="p-3 border-t border-border/60 bg-muted/20">
          <QuizAnswersReview
            cohortId={cohortId}
            assignmentId={submission.assignment_id}
            itemId={submission.item_id}
          />
        </div>
      )}
    </div>
  )
}

type SortKey = "pct" | "name" | "members" | "activity"

function MemberProgressDetail({
  member,
  cohortId,
  teamName,
  onOpenModal,
}: {
  member: CompetitionAnalyticsTeamMember
  cohortId: string
  teamName: string
  onOpenModal?: () => void
}) {
  const navigate = useNavigate()
  const assignmentId = member.assignment_id

  const { data: items, isLoading } = useQuery<LmsAssignmentItemDetail[]>({
    queryKey: ["assignment-items", cohortId, assignmentId],
    queryFn: () => getAssignmentItemsApi(cohortId, assignmentId!),
    enabled: !!assignmentId && !!cohortId,
  })

  const doneCount = items ? items.filter((i) => i.status === "done").length : (member.items_done ?? 0)
  const totalCount = items ? items.length : (member.items_total ?? 0)
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : (member.pct ?? 0)

  return (
    <div className="flex flex-col gap-3">
      {/* Overview header stats */}
      <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border/70 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary font-bold flex items-center justify-center text-xs shrink-0">
            {member.name.trim().slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-foreground text-xs sm:text-sm truncate">{member.name}</p>
            <p className="text-[11px] text-muted-foreground truncate">
              Team: <span className="text-foreground font-medium">{teamName}</span>
              {member.last_login_at && (
                <> · Active {relativeTime(member.last_login_at)}</>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {member.user_id && (
            <button
              type="button"
              onClick={() => {
                const from = typeof window !== "undefined" ? (window.location.pathname + window.location.search) : undefined
                void navigate({
                  to: `/lms-authoring/students/${member.user_id}`,
                  search: (from ? { from } : {}) as never,
                })
              }}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-border bg-background text-[11px] font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
              title="Open student manage page"
            >
              <ExternalLink size={12} />
              <span>Full Profile</span>
            </button>
          )}

          {onOpenModal && (
            <button
              type="button"
              onClick={onOpenModal}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-border bg-background text-[11px] font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
              title="Open in modal dialog"
            >
              <Maximize2 size={12} />
              <span className="hidden sm:inline">Dialog view</span>
            </button>
          )}
        </div>
      </div>

      {/* Completion bar */}
      <div className="flex flex-col gap-1.5 px-0.5">
        <div className="flex items-center justify-between text-xs font-mono font-bold">
          <span className="text-muted-foreground">{doneCount} / {totalCount} completed</span>
          <span className={pct === 100 ? "text-emerald-500 font-extrabold" : "text-foreground"}>{pct}%</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${pct === 100 ? "bg-emerald-500" : "bg-primary"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Items list */}
      {!assignmentId ? (
        <div className="p-4 rounded-xl border border-dashed border-border/70 text-center">
          <p className="text-xs text-muted-foreground italic">
            No LMS checklist assigned for this student in this cohort yet.
          </p>
        </div>
      ) : isLoading ? (
        <div className="py-6 flex justify-center"><Spinner /></div>
      ) : (items ?? []).length === 0 ? (
        <div className="p-4 rounded-xl border border-dashed border-border/70 text-center">
          <p className="text-xs text-muted-foreground italic">
            No checklist items found on this assignment.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2 pt-1 max-h-[420px] overflow-y-auto pr-1">
          {(items ?? []).map((item) => (
            <AssignmentItemRow
              key={item.item_id}
              item={item}
              cohortId={cohortId}
              assignmentId={assignmentId}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function MemberProgressDrilldown({
  member,
  cohortId,
  teamName,
  onClose,
  onOpenModal,
}: {
  member: CompetitionAnalyticsTeamMember
  cohortId: string
  teamName: string
  onClose: () => void
  onOpenModal?: () => void
}) {
  return (
    <div className="mt-3 p-3.5 sm:p-4 rounded-2xl border-2 border-primary/30 bg-primary/5 flex flex-col gap-3 shadow-xs animate-in fade-in-50 duration-200">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-primary/15">
        <div className="flex items-center gap-2">
          <Eye size={14} className="text-primary" />
          <span className="font-bold text-xs uppercase tracking-wider text-foreground">
            Drill-down: {member.name}'s Individual Progress
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/80 transition-colors cursor-pointer"
          title="Close drill-down"
        >
          <X size={15} />
        </button>
      </div>

      <MemberProgressDetail
        member={member}
        cohortId={cohortId}
        teamName={teamName}
        onOpenModal={onOpenModal}
      />
    </div>
  )
}

export function TeamAnalysisCard({
  team,
  cohortId,
  cohortName,
  joinCode,
  isExpanded,
  onToggleExpand,
}: {
  team: CompetitionAnalyticsTeam
  cohortId: string
  cohortName?: string | null
  joinCode?: string | null
  isExpanded?: boolean
  onToggleExpand?: () => void
}) {
  const isDark = useIsDark()
  const c = isDark ? CHART.dark : CHART.light
  const [localExpanded, setLocalExpanded] = useState(false)
  const [drilledMember, setDrilledMember] = useState<CompetitionAnalyticsTeamMember | null>(null)
  const [modalMember, setModalMember] = useState<CompetitionAnalyticsTeamMember | null>(null)
  const [lockModalTarget, setLockModalTarget] = useState<
    | { kind: "final" }
    | { kind: "checkpoint"; checkpointItemId: string; title: string }
    | null
  >(null)
  const [penaltyPointsStr, setPenaltyPointsStr] = useState("")
  const [penaltyNotes, setPenaltyNotes] = useState("")
  const expanded = isExpanded !== undefined ? isExpanded : localExpanded
  const handleToggle = onToggleExpand ?? (() => setLocalExpanded((v) => !v))
  const toast = useToast()
  const queryClient = useQueryClient()

  const invalidateTeamLockQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["competitions-team-analytics", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-teams", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-leaderboard", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-team-breakdown", cohortId, team.team_id] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-team-checkpoints", team.team_id] })
  }

  const toggleDrillMember = (m: CompetitionAnalyticsTeamMember) => {
    setDrilledMember((prev) => {
      if (prev && prev.name === m.name && (prev.user_id === m.user_id || (!prev.user_id && !m.user_id))) {
        return null
      }
      return m
    })
  }
  const lockMutation = useMutation({
    mutationFn: (args: { teamId: string; penalty_points?: number | null; notes?: string | null }) =>
      lockTeamApi(args.teamId, { penalty_points: args.penalty_points, notes: args.notes }),
    onSuccess: (_data, vars) => {
      const pen = vars.penalty_points ? -Math.abs(vars.penalty_points) : 0
      toast.success(
        pen < 0
          ? `Final submission locked with ${pen} pts penalty`
          : "Final submission locked",
      )
      setLockModalTarget(null)
      setPenaltyPointsStr("")
      setPenaltyNotes("")
      invalidateTeamLockQueries()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to lock this team")),
  })
  const unlockMutation = useMutation({
    mutationFn: (teamId: string) => unlockTeamApi(teamId),
    onSuccess: () => {
      toast.success("Team's checklist reopened for editing")
      invalidateTeamLockQueries()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to unlock this team")),
  })
  const lockCheckpointMutation = useMutation({
    mutationFn: (args: {
      teamId: string
      checkpointItemId: string
      penalty_points?: number | null
      notes?: string | null
    }) =>
      lockTeamCheckpointApi(args.teamId, args.checkpointItemId, {
        penalty_points: args.penalty_points,
        notes: args.notes,
      }),
    onSuccess: (_data, vars) => {
      const pen = vars.penalty_points ? -Math.abs(vars.penalty_points) : 0
      toast.success(
        pen < 0
          ? `Checkpoint locked with ${pen} pts penalty`
          : "Checkpoint locked",
      )
      setLockModalTarget(null)
      setPenaltyPointsStr("")
      setPenaltyNotes("")
      invalidateTeamLockQueries()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to lock this checkpoint")),
  })
  const unlockCheckpointMutation = useMutation({
    mutationFn: (args: { teamId: string; checkpointItemId: string }) =>
      unlockTeamCheckpointApi(args.teamId, args.checkpointItemId),
    onSuccess: () => {
      toast.success("Checkpoint reopened — later checkpoints and the final lock reopened too")
      invalidateTeamLockQueries()
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to unlock this checkpoint")),
  })
  const checkpointLockedCount = team.checkpoints?.filter((c) => c.locked).length ?? 0

  const parsedPenaltyVal = penaltyPointsStr.trim() !== "" ? parseFloat(penaltyPointsStr) : 0
  const effectivePenaltyDeduction =
    !isNaN(parsedPenaltyVal) && parsedPenaltyVal !== 0 ? -Math.abs(parsedPenaltyVal) : 0

  const handleConfirmLock = (e: React.FormEvent) => {
    e.preventDefault()
    if (!lockModalTarget) return
    if (penaltyPointsStr.trim() !== "" && isNaN(parsedPenaltyVal)) {
      toast.error("Please enter a valid number for penalty points")
      return
    }
    const penaltyToSend = effectivePenaltyDeduction !== 0 ? effectivePenaltyDeduction : null
    const notesToSend = penaltyNotes.trim() || null
    if (lockModalTarget.kind === "final") {
      lockMutation.mutate({
        teamId: team.team_id,
        penalty_points: penaltyToSend,
        notes: notesToSend,
      })
    } else {
      lockCheckpointMutation.mutate({
        teamId: team.team_id,
        checkpointItemId: lockModalTarget.checkpointItemId,
        penalty_points: penaltyToSend,
        notes: notesToSend,
      })
    }
  }

  return (
    <div className="rounded-2xl border border-border/70 bg-background/40 overflow-hidden shadow-xs hover:border-border transition-all">
      <button
        onClick={handleToggle}
        className="w-full flex items-center gap-3 p-3 sm:p-3.5 text-left hover:bg-muted/40 transition-colors cursor-pointer"
      >
        <div className="p-1 rounded-lg bg-muted/60 text-muted-foreground shrink-0">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </div>

        <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 text-primary font-bold flex items-center justify-center text-xs shrink-0">
          {team.team_name.trim().slice(0, 2).toUpperCase()}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <p className="text-sm font-semibold text-foreground truncate max-w-full">
              {team.team_name}
            </p>
            {team.is_observer && (
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                Observer
              </span>
            )}
            {team.roster_team_id && team.roster_team_id !== team.team_name && (
              <span className="text-xs font-normal text-muted-foreground font-mono shrink-0">
                ({team.roster_team_id})
              </span>
            )}
            {team.locked && (
              <span
                className="inline-flex sm:hidden items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0"
                title={team.locked_at ? `Locked on ${formatDateTime(team.locked_at)}${team.locked_by_name ? ` by ${team.locked_by_name}` : ""}` : "Final submission locked"}
              >
                <Lock size={10} /> Locked
              </span>
            )}
            {team.checkpoints && team.checkpoints.length > 0 && (
              <span
                className={
                  checkpointLockedCount > 0
                    ? "inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold px-1.5 sm:px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0"
                    : "inline-flex items-center text-[10px] sm:text-[11px] font-semibold px-1.5 sm:px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border/60 shrink-0"
                }
                title={checkpointLockedCount > 0 ? `${checkpointLockedCount} of ${team.checkpoints.length} checkpoints locked` : "Checkpoints"}
              >
                {checkpointLockedCount > 0 && <Lock size={10} />}
                {checkpointLockedCount}/{team.checkpoints.length} checkpoints
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate mt-0.5">
            {cohortName ? `${cohortName} · ` : ""}
            {team.member_count} {team.member_count === 1 ? "member" : "members"}
            {joinCode ? <> · Code: <span className="font-mono">{joinCode}</span></> : null}
          </p>
          {team.mission_name && team.mission_name.trim() && team.mission_name.trim() !== team.team_name && (
            <p className="text-xs text-primary font-medium truncate mt-0.5" title={team.mission_summary ?? undefined}>
              {team.mission_name}
            </p>
          )}
        </div>

        {team.locked && (
          <span
            className="hidden sm:flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0"
            title={team.locked_at ? `Locked on ${formatDateTime(team.locked_at)}${team.locked_by_name ? ` by ${team.locked_by_name}` : ""}` : "Final submission locked"}
          >
            <Lock size={11} /> Locked
          </span>
        )}
        {team.collaboration_status === "solo_carried" && (
          <span
            className="hidden sm:flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 shrink-0"
            title="Only one active member is driving submissions on a multi-member team"
          >
            Solo-carried
          </span>
        )}
        {team.stalled && (
          <span className="hidden sm:flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
            <Clock size={11} /> Stalled
          </span>
        )}
        {team.awaiting > 0 && (
          <span className="hidden sm:inline text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
            {team.awaiting} to confirm
          </span>
        )}

        <div className="w-24 sm:w-44 md:w-48 shrink-0">
          <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums mb-1">
            <span className="text-muted-foreground">{team.items_done}/{team.items_total}</span>
            <span className={team.pct === 100 ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}>
              {team.pct}%
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: c.track }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${team.pct}%`, backgroundColor: team.pct === 100 ? c.done : c.accent }}
            />
          </div>
          {(team.optional_total ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted-foreground tabular-nums mt-1 font-medium">
              <span><span className="font-semibold text-foreground">{team.items_done}/{team.items_total}</span> req</span>
              <span className="text-border" aria-hidden="true">&bull;</span>
              <span><span className="font-semibold text-foreground">{team.optional_done}/{team.optional_total}</span> opt</span>
              <span className="text-border" aria-hidden="true">&bull;</span>
              <span><span className="font-semibold text-foreground">{team.all_done}/{team.all_total}</span> tot</span>
            </div>
          )}
        </div>
      </button>

      {expanded && (
        <div className="p-3 sm:p-4 border-t border-border/50 bg-muted/15 flex flex-col gap-4 text-xs">
          {/* Roster */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
              <Users size={13} />
              <span>Team Roster ({team.members.length})</span>
            </div>
            {team.members.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No members yet</p>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {team.members.map((m, i) => {
                    const isDrilled = drilledMember !== null && drilledMember.name === m.name && (drilledMember.user_id === m.user_id || (!drilledMember.user_id && !m.user_id))
                    return (
                      <div
                        key={m.name + i}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all max-w-full min-w-0 ${
                          isDrilled
                            ? "border-primary bg-primary/10 ring-1 ring-primary/40 shadow-xs"
                            : "border-border/60 bg-card/60 shadow-2xs hover:border-border"
                        }`}
                      >
                        <div className="w-6 h-6 rounded-lg bg-primary/10 border border-primary/20 text-primary font-bold flex items-center justify-center text-[10px] shrink-0">
                          {m.name.trim().slice(0, 2).toUpperCase()}
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleDrillMember(m)}
                          className="font-semibold text-foreground text-xs truncate hover:text-primary transition-colors cursor-pointer text-left"
                          title={`Click to ${isDrilled ? "hide" : "view"} ${m.name}'s individual progress`}
                        >
                          {m.name}
                        </button>

                        {m.pct !== undefined && m.pct !== null && (
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                              m.pct === 100
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                                : "bg-muted text-muted-foreground border border-border/50"
                            }`}
                            title={
                              (m.optional_total ?? 0) > 0
                                ? `Required: ${m.items_done ?? 0}/${m.items_total ?? 0} · Optional: ${m.optional_done ?? 0}/${m.optional_total ?? 0} · Total: ${m.all_done ?? 0}/${m.all_total ?? 0} (${m.pct}%)`
                                : `${m.items_done ?? 0}/${m.items_total ?? 0} items completed (${m.pct}%)`
                            }
                          >
                            {m.pct}%
                          </span>
                        )}

                        {m.last_login_at ? (
                          <span className="text-[11px] text-muted-foreground shrink-0 hidden md:inline">
                            {relativeTime(m.last_login_at)}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 shrink-0 hidden md:inline">
                            never logged in
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleDrillMember(m)}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                            isDrilled
                              ? "bg-primary text-primary-foreground border-primary shadow-xs"
                              : "bg-primary/10 text-primary hover:bg-primary/20 border-primary/20"
                          }`}
                          title={isDrilled ? `Hide ${m.name}'s progress` : `View ${m.name}'s progress`}
                        >
                          <Eye size={11} />
                          <span>{isDrilled ? "Hide progress" : "View progress"}</span>
                        </button>
                      </div>
                    )
                  })}
                </div>

                {drilledMember && (
                  <MemberProgressDrilldown
                    member={drilledMember}
                    cohortId={cohortId}
                    teamName={team.team_name}
                    onClose={() => setDrilledMember(null)}
                    onOpenModal={() => setModalMember(drilledMember)}
                  />
                )}
              </div>
            )}
          </div>

          {/* Deliverables */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
              <FileSpreadsheet size={13} />
              <span>Deliverables ({team.items_done}/{team.items_total})</span>
            </div>
            {team.deliverables.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No deliverables</p>
            ) : (
              <DeliverableList deliverables={team.deliverables} />
            )}
          </div>

          {/* Mission runs */}
          {team.mission_runs.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                <Rocket size={13} />
                <span>Mission Runs ({team.mission_runs.length})</span>
              </div>
              <div className="flex flex-col gap-2">
                {team.mission_runs.map((run) => (
                  <MissionRunRow key={run.mission_id} run={run} />
                ))}
              </div>
            </div>
          )}

          {/* Quiz submissions */}
          {team.quiz_submissions && team.quiz_submissions.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                <CheckCircle2 size={13} />
                <span>Quiz Submissions ({team.quiz_submissions.length})</span>
              </div>
              <div className="flex flex-col gap-2">
                {team.quiz_submissions.map((sub) => (
                  <TeamQuizSubmissionRow
                    key={`${sub.user_id}-${sub.item_id}`}
                    submission={sub}
                    cohortId={cohortId}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Checkpoint locks */}
          {team.checkpoints && team.checkpoints.length > 0 && (
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">
                <Flag size={13} />
                <span>Checkpoints ({team.checkpoints.filter((c) => c.locked).length}/{team.checkpoints.length} locked)</span>
              </div>
              <div className="flex flex-col gap-2">
                {team.checkpoints.map((cp) => cp.locked ? (
                  <div key={cp.item_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0">
                        <Lock size={14} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                          <span>{cp.title} locked</span>
                          {cp.locked_at && (
                            <span className="text-[11px] font-normal text-muted-foreground">· {relativeTime(cp.locked_at)}</span>
                          )}
                          {cp.penalty_points !== undefined && cp.penalty_points !== null && cp.penalty_points !== 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                              Penalty: {cp.penalty_points > 0 ? `+${cp.penalty_points}` : cp.penalty_points} pts
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 flex flex-wrap gap-x-1">
                          {cp.locked_at && (
                            <span>Locked on <strong className="text-foreground font-medium">{formatDateTime(cp.locked_at)}</strong></span>
                          )}
                          {cp.locked_by_name && (
                            <span>
                              by <strong className="text-foreground font-medium">{cp.locked_by_name}</strong>
                              {cp.locked_by_email ? <span> ({cp.locked_by_email})</span> : ""}
                            </span>
                          )}
                          {cp.penalty_notes && (
                            <span className="text-rose-600/90 dark:text-rose-400/90 italic">
                              · Note: {cp.penalty_notes}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (confirm(`Unlock "${cp.title}" for "${team.team_name}"? Later checkpoints and the final lock reopen too.`)) {
                          unlockCheckpointMutation.mutate({ teamId: team.team_id, checkpointItemId: cp.item_id })
                        }
                      }}
                      disabled={unlockCheckpointMutation.isPending}
                      className="h-8 text-xs font-semibold gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      <Lock size={12} /> Unlock checkpoint
                    </Button>
                  </div>
                ) : (
                  <div key={cp.item_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-border/60 bg-muted/30 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-1.5 rounded-lg bg-muted text-muted-foreground shrink-0"><Flag size={14} /></div>
                      <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-foreground">{cp.title}</span>
                        <span className="text-muted-foreground italic">· Not locked yet</span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPenaltyPointsStr("")
                        setPenaltyNotes("")
                        setLockModalTarget({ kind: "checkpoint", checkpointItemId: cp.item_id, title: cp.title })
                      }}
                      disabled={lockCheckpointMutation.isPending}
                      className="h-8 text-xs font-semibold gap-1.5 border-primary/40 text-primary hover:bg-primary/10 shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      <Lock size={12} /> Lock checkpoint
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Final submission lock / unlock banner */}
          {team.locked ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0">
                  <Lock size={14} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 flex-wrap">
                    <span>Final submission locked</span>
                    {team.locked_at && (
                      <span className="text-[11px] font-normal text-muted-foreground">
                        · {relativeTime(team.locked_at)}
                      </span>
                    )}
                    {team.final_lock_penalty !== undefined && team.final_lock_penalty !== null && team.final_lock_penalty !== 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                        Penalty: {team.final_lock_penalty > 0 ? `+${team.final_lock_penalty}` : team.final_lock_penalty} pts
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5 flex flex-wrap gap-x-1 gap-y-0.5">
                    {team.locked_at && (
                      <span>
                        Locked on <strong className="text-foreground font-medium">{formatDateTime(team.locked_at)}</strong>
                      </span>
                    )}
                    {team.locked_by_name && (
                      <span>
                        by <strong className="text-foreground font-medium">{team.locked_by_name}</strong>
                        {team.locked_by_email ? <span className="text-muted-foreground"> ({team.locked_by_email})</span> : ""}
                      </span>
                    )}
                    {!team.locked_at && !team.locked_by_name && (
                      <span>Checklist is finalized and locked.</span>
                    )}
                    {team.final_lock_notes && (
                      <span className="text-rose-600/90 dark:text-rose-400/90 italic">
                        · Note: {team.final_lock_notes}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (confirm(`Reopen "${team.team_name}"'s checklist for editing?`)) {
                    unlockMutation.mutate(team.team_id)
                  }
                }}
                disabled={unlockMutation.isPending}
                className="h-8 text-xs font-semibold gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 shrink-0 self-start sm:self-center cursor-pointer"
              >
                <Lock size={12} /> Unlock final submission
              </Button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-border/60 bg-muted/30 text-xs">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg bg-muted text-muted-foreground shrink-0 mt-0.5 sm:mt-0">
                  <Lock size={14} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                    <span>Final submission not locked</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Checklist is still open for editing. You can lock it on behalf of the team (with an optional penalty).
                  </p>
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setPenaltyPointsStr("")
                  setPenaltyNotes("")
                  setLockModalTarget({ kind: "final" })
                }}
                disabled={lockMutation.isPending}
                className="h-8 text-xs font-semibold gap-1.5 border-primary/40 text-primary hover:bg-primary/10 shrink-0 self-start sm:self-center cursor-pointer"
              >
                <Lock size={12} /> Lock final submission
              </Button>
            </div>
          )}

          {/* Footer metadata */}
          <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-border/40 text-xs">
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Clock size={12} className="text-muted-foreground/70" />
              <span>Last activity: <strong className="text-foreground font-medium">{relativeTime(team.last_activity_at)}</strong></span>
            </div>

            {!team.locked && (
              <span className="text-[11px] text-muted-foreground italic">
                Submission not locked
              </span>
            )}
          </div>
        </div>
      )}

      {lockModalTarget && (
        <Dialog open={!!lockModalTarget} onOpenChange={(open) => !open && setLockModalTarget(null)}>
          <DialogContent className="sm:max-w-md bg-card border-border p-6">
            <DialogHeader>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-full">
                  Operations Lock
                </span>
              </div>
              <DialogTitle className="text-lg font-bold text-foreground">
                {lockModalTarget.kind === "final"
                  ? `Lock Final Submission — ${team.team_name}`
                  : `Lock "${lockModalTarget.title}" — ${team.team_name}`}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                {lockModalTarget.kind === "final"
                  ? `Finalize and lock "${team.team_name}"'s checklist. You can optionally apply a penalty deduction to their competition score.`
                  : `Lock checkpoint "${lockModalTarget.title}" for "${team.team_name}". Team items in this section will be frozen. You can optionally apply a penalty deduction.`}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleConfirmLock} className="mt-3 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Penalty Points Deduction (Optional)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[0, 1, 2, 3, 5, 10].map((preset) => {
                    const isSelected =
                      preset === 0
                        ? effectivePenaltyDeduction === 0
                        : Math.abs(effectivePenaltyDeduction) === preset
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPenaltyPointsStr(preset === 0 ? "" : String(preset))}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          isSelected
                            ? preset === 0
                              ? "bg-primary/15 border-primary/40 text-primary"
                              : "bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400"
                            : "bg-muted/40 border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {preset === 0 ? "No penalty" : `-${preset} pt${preset > 1 ? "s" : ""}`}
                      </button>
                    )
                  })}
                </div>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={penaltyPointsStr}
                  onChange={(e) => setPenaltyPointsStr(e.target.value)}
                  placeholder="0 (no penalty) — e.g. 2, 5, 10"
                  className="w-full h-10 px-3 rounded-xl border border-border bg-background text-foreground text-sm font-mono focus:outline-none focus:border-primary"
                />
                {effectivePenaltyDeduction < 0 ? (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1.5">
                    Will deduct <strong>{effectivePenaltyDeduction} pts</strong> from {team.team_name}&apos;s competition score.
                  </p>
                ) : (
                  <p className="text-[11px] text-muted-foreground mt-1.5">
                    Leave blank or 0 to lock without any point deduction.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Reason / Audit Note (Optional)
                </label>
                <input
                  type="text"
                  value={penaltyNotes}
                  onChange={(e) => setPenaltyNotes(e.target.value)}
                  placeholder="e.g. Late lock requested after deadline"
                  className="w-full h-9 px-3 rounded-xl border border-border bg-background text-foreground text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLockModalTarget(null)}
                  className="h-9 text-xs cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={lockMutation.isPending || lockCheckpointMutation.isPending}
                  className={`h-9 text-xs font-bold gap-1.5 cursor-pointer ${
                    effectivePenaltyDeduction < 0
                      ? "bg-rose-600 hover:bg-rose-700 text-white"
                      : ""
                  }`}
                >
                  <Lock size={12} />
                  {lockMutation.isPending || lockCheckpointMutation.isPending
                    ? "Locking…"
                    : effectivePenaltyDeduction < 0
                    ? `Lock & Apply ${effectivePenaltyDeduction} pts`
                    : "Lock without Penalty"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {modalMember && (
        <Dialog open={!!modalMember} onOpenChange={(open) => !open && setModalMember(null)}>
          <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span>{modalMember.name}</span>
                <span className="text-xs font-normal text-muted-foreground">• Individual Progress</span>
              </DialogTitle>
              <DialogDescription>
                Cohort LMS checklist progress for team {team.team_name}
              </DialogDescription>
            </DialogHeader>
            <MemberProgressDetail
              member={modalMember}
              cohortId={cohortId}
              teamName={team.team_name}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function TeamTable({
  teams, cohortId, cohortName,
}: {
  teams: CompetitionAnalyticsTeam[]; isDark?: boolean; cohortId: string; cohortName?: string
}) {
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<SortKey>("pct")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [exportingQuiz, setExportingQuiz] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)

  useEffect(() => {
    setPage(1)
  }, [search, sort, pageSize, teams.length])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = q
      ? teams.filter((t) =>
          t.team_name.toLowerCase().includes(q) ||
          (t.mission_name ?? "").toLowerCase().includes(q) ||
          (t.roster_team_id ?? "").toLowerCase().includes(q) ||
          t.members.some((m) => m.name.toLowerCase().includes(q)))
      : teams
    const sorted = [...filtered]
    if (sort === "pct") sorted.sort((a, b) => b.pct - a.pct || a.team_name.localeCompare(b.team_name))
    if (sort === "name") sorted.sort((a, b) => a.team_name.localeCompare(b.team_name))
    if (sort === "members") sorted.sort((a, b) => b.member_count - a.member_count)
    if (sort === "activity") {
      sorted.sort((a, b) =>
        new Date(b.last_activity_at ?? 0).getTime() - new Date(a.last_activity_at ?? 0).getTime())
    }
    return sorted
  }, [teams, search, sort])

  const exportQuizAnswers = async () => {
    try {
      setExportingQuiz(true)
      await downloadCohortQuizAnswersWorkbookApi(cohortId, cohortName || "cohort")
    } catch (e) {
      console.error("Failed to export quiz answers", e)
    } finally {
      setExportingQuiz(false)
    }
  }

  const exportXlsx = () => {
    const sheet = XLSX.utils.json_to_sheet(rows.map((t) => ({
      Team: t.team_name,
      "Mission name": t.mission_name ?? "",
      "Mission summary": t.mission_summary ?? "",
      "Team ID": t.roster_team_id ?? "",
      Members: t.member_count,
      "Never logged in": t.never_logged_in,
      Done: t.items_done,
      Total: t.items_total,
      "Completion %": t.pct,
      "Awaiting confirmation": t.awaiting,
      Missing: t.deliverables.filter((d) => !d.optional && d.status !== "done").map((d) => d.title).join("; "),
      "Optional submitted": t.deliverables.filter((d) => d.optional && d.status === "done").map((d) => d.title).join("; "),
      "Last activity": t.last_activity_at ? new Date(t.last_activity_at).toISOString().slice(0, 10) : "",
      Stalled: t.stalled ? "yes" : "",
      Locked: t.locked ? "yes" : "no",
      "Locked at": t.locked_at ? formatDateTime(t.locked_at) : "",
      "Locked by": t.locked_by_name ? `${t.locked_by_name}${t.locked_by_email ? ` (${t.locked_by_email})` : ""}` : "",
      Roster: t.members.map((m) => `${m.name} (${m.last_login_at ? relativeTime(m.last_login_at) : "never logged in"})`).join("; "),
    })))
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, "Team progress")
    XLSX.writeFile(book, "team_progress.xlsx")
  }

  return (
    <SectionCard
      title="Team progress"
      action={
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <button
            onClick={exportQuizAnswers}
            disabled={exportingQuiz}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 h-9 px-3 border border-border rounded-xl text-xs sm:text-sm font-medium text-foreground hover:bg-muted transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
            title="Export all quiz answers grouped by team and quiz"
          >
            {exportingQuiz ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
            <span>Export Quiz Answers</span>
          </button>
          <button
            onClick={exportXlsx}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 h-9 px-3 border border-border rounded-xl text-xs sm:text-sm font-medium text-foreground hover:bg-muted transition-colors shrink-0 cursor-pointer"
          >
            <FileSpreadsheet size={14} /> <span>Export Progress</span>
          </button>
        </div>
      }
    >
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by team, team ID or student…"
            className="w-full h-9 pl-8 pr-3 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </div>
        <SearchableSelect
          value={sort}
          onChange={(val) => setSort(val as SortKey)}
          size="sm"
          className="bg-background text-xs font-medium"
          options={[
            { value: "pct", label: "Sort: completion" },
            { value: "name", label: "Sort: name" },
            { value: "members", label: "Sort: members" },
            { value: "activity", label: "Sort: last activity" },
          ]}
        />
      </div>

      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-6">No teams match "{search}".</p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            {rows.slice((page - 1) * pageSize, page * pageSize).map((team) => (
              <TeamAnalysisCard
                key={team.team_id}
                team={team}
                cohortId={cohortId}
                isExpanded={expanded === team.team_id}
                onToggleExpand={() => setExpanded(expanded === team.team_id ? null : team.team_id)}
              />
            ))}
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={rows.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="teams"
          />
        </>
      )}
    </SectionCard>
  )
}

/* ── Missions ─────────────────────────────────────────────────────── */

export function MissionsBlock({ missions, isDark }: { missions: CompetitionAnalytics["missions"]; isDark: boolean }) {
  const c = isDark ? CHART.dark : CHART.light
  const isMobile = useIsMobile()
  const [expandedStepKey, setExpandedStepKey] = useState<string | null>(null)

  const passedColor = "#16A34A"
  const startedColor = "#7C3AED"

  return (
    <SectionCard title="Mission runs">
      <div className="flex items-center gap-4 flex-wrap">
        <LegendSwatch color={passedColor} label="Passed" />
        <LegendSwatch color={startedColor} label="Started" />
        <LegendSwatch color={c.track} label="Not started" />
      </div>
      <ResponsiveContainer width="100%" height={Math.max(120, missions.length * 48)}>
        <BarChart
          data={missions}
          layout="vertical"
          margin={{ top: 4, right: isMobile ? 24 : 40, bottom: 4, left: 8 }}
          barCategoryGap="28%"
        >
          <CartesianGrid horizontal={false} stroke={c.grid} />
          <XAxis type="number" tick={{ fontSize: 11, fill: c.ink }} stroke={c.grid} allowDecimals={false} />
          <YAxis
            type="category"
            dataKey="title"
            width={isMobile ? 120 : 185}
            tick={{ fontSize: 11, fill: c.ink }}
            stroke={c.grid}
            interval={0}
          />
          <Tooltip cursor={{ fill: c.track, opacity: 0.35 }} content={<ChartTooltip />} />
          <Bar dataKey="passed" stackId="m" name="Passed" fill={passedColor} stroke="transparent" strokeWidth={2} />
          <Bar dataKey="in_progress" stackId="m" name="Started" fill={startedColor} stroke="transparent" strokeWidth={2} />
          <Bar dataKey="not_started" stackId="m" name="Not started" fill={c.track} stroke="transparent" strokeWidth={2} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>

      {missions.map((m) => (
        <div key={`${m.mission_id}-${m.scope}`} className="pt-4 border-t border-border flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-foreground">{m.title}</span>
              {m.mission_kind && (
                <span className="px-2 py-0.5 rounded-[10px] bg-[#F5F3FF] dark:bg-[#2E1065] text-[#7C3AED] dark:text-[#C4B5FD] text-xs font-semibold uppercase">
                  {m.mission_kind}
                </span>
              )}
            </div>
            <span className="text-xs font-medium text-muted-foreground">
              {m.total} {m.scope === "team" ? "teams" : "students"}
            </span>
          </div>

          {m.step_funnel && m.step_funnel.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {m.step_funnel.map((step, sIdx) => {
                const subList = step.substeps ?? []
                const composite = `${m.mission_id}:${m.scope}:${step.step_key}`
                const isOpen = expandedStepKey === composite
                const hasSubs = subList.length > 0
                return (
                  <div key={step.step_key} className="rounded-[10px] border border-border bg-muted/20 flex flex-col">
                    <button
                      type="button"
                      onClick={() => hasSubs && setExpandedStepKey(isOpen ? null : composite)}
                      className={`p-3 flex flex-col gap-2 text-left rounded-[10px] ${hasSubs ? "cursor-pointer hover:bg-muted/40" : "cursor-default"}`}
                    >
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground leading-snug">
                          {sIdx + 1}. {step.label}
                        </span>
                        <span className="font-mono text-xs font-semibold text-foreground shrink-0">
                          {step.confirmed_count} ({step.pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-[10px] overflow-hidden" style={{ backgroundColor: c.track }}>
                        <div
                          className="h-full rounded-[10px] transition-all"
                          style={{ width: `${step.pct}%`, backgroundColor: step.pct >= 70 ? passedColor : startedColor }}
                        />
                      </div>
                      {hasSubs && (
                        <div className="flex items-center justify-between text-xs text-[#7C3AED]">
                          <span>{subList.length} sub-steps</span>
                          <ChevronDown size={14} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                        </div>
                      )}
                    </button>
                    {hasSubs && isOpen && (
                      <div className="px-3 pb-3 pt-2 border-t border-border flex flex-col gap-2 bg-background rounded-b-[10px]">
                        {subList.map((sub) => (
                          <div key={sub.substep_key} className="flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-foreground">
                                {sub.label}
                                {sub.optional ? " (Optional)" : ""}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground shrink-0">
                                {sub.completed_count} ({sub.pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-[10px] overflow-hidden" style={{ backgroundColor: c.track }}>
                              <div
                                className="h-full rounded-[10px]"
                                style={{ width: `${sub.pct}%`, backgroundColor: sub.pct >= 70 ? passedColor : startedColor }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ))}
    </SectionCard>
  )
}

/* ── Page ─────────────────────────────────────────────────────────── */

export function CompetitionAnalysisTab({
  cohortId,
  view = "all",
}: {
  cohortId: string
  view?: "analysis" | "progress" | "all"
}) {
  const { currentUser, activeRole } = useAuth()
  const isInstructor = activeRole === "instructor" || currentUser?.role === "instructor"
  const isDark = useIsDark()
  const [mode, setMode] = useState<"participant" | "observer" | "all">("participant")
  const { data, isLoading, isError } = useQuery({
    queryKey: ["competitions-team-analytics", cohortId, mode, isInstructor],
    queryFn: () => getCohortTeamAnalyticsApi(cohortId, mode, isInstructor),
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center p-1 bg-muted/60 border border-border/80 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => setMode("participant")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
              mode === "participant" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Students
          </button>
          <button
            type="button"
            onClick={() => setMode("observer")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
              mode === "observer" ? "bg-background text-indigo-600 dark:text-indigo-400 shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Observers
          </button>
          <button
            type="button"
            onClick={() => setMode("all")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
              mode === "all" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            All
          </button>
        </div>
        <ExportSubmissionsMenu cohortId={cohortId} mode={mode} />
      </div>

      {isLoading ? (
        <Spinner />
      ) : isError || !data ? (
        <EmptyState title="Couldn't load the analysis" hint="Try reloading the page." />
      ) : data.totals.teams === 0 ? (
        <EmptyState
          title={mode === "observer" ? "No observer teams yet" : "No teams yet"}
          hint={mode === "observer" ? "No observer sandbox teams exist in this cohort." : "Import a roster or add a team first — everything on this tab is measured per team."}
        />
      ) : (
        <>
          {(() => {
            const { totals } = data
            const requiredItems = data.items.filter((i) => !i.optional && i.scope === "team")
            const visibleMissions = data.missions.filter((m) => m.scope === "team")
            const teamsStarted = Math.max(0, totals.teams - totals.teams_not_started)
            const startedPct = totals.teams > 0 ? Math.round((teamsStarted / totals.teams) * 1000) / 10 : 0
            const completePct = totals.teams > 0 ? Math.round((totals.teams_complete / totals.teams) * 1000) / 10 : 0
            const teamSubmitted = totals.deliverables_done + totals.deliverables_awaiting
            const teamTotalDeliverables = totals.teams * totals.deliverables_per_team
            const teamSubmissionRate =
              teamTotalDeliverables > 0 ? Math.round((teamSubmitted / teamTotalDeliverables) * 1000) / 10 : 0
            const bottleneck = computeBottleneck(requiredItems)
            const showAnalysis = view === "analysis" || view === "all"
            const showProgress = view === "progress" || view === "all"
            return (
              <>
                {showAnalysis && (
                  <>
                    <AnalysisFunnelWidget
                      stages={[
                        { label: "Total teams", value: totals.teams, weight: Math.max(totals.teams, 1) },
                        { label: "Teams started", value: teamsStarted, weight: teamsStarted },
                        { label: "Teams completed", value: totals.teams_complete, weight: totals.teams_complete },
                      ]}
                      sideCards={[
                        {
                          title: "Submission rate",
                          badge: "Live",
                          subtitle: `${teamSubmitted} / ${teamTotalDeliverables} deliverables`,
                          value: `${teamSubmissionRate}%`,
                          ok: teamSubmissionRate >= 60,
                        },
                        {
                          title: "Started rate",
                          subtitle: `${teamsStarted} of ${totals.teams} teams`,
                          value: `${startedPct}%`,
                          ok: startedPct >= 50,
                        },
                        {
                          title: "Average completion",
                          subtitle: `${completePct}% fully done`,
                          value: `${totals.avg_team_pct}%`,
                          ok: totals.avg_team_pct >= 60,
                        },
                      ]}
                    />

                    {requiredItems.length > 0 ? (
                      <SectionCard
                        title="Checklist completion rate"
                        action={
                          bottleneck ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                              <AlertTriangle size={13} />
                              Bottleneck: {bottleneck.title} (-{bottleneck.dropPct}%)
                            </span>
                          ) : undefined
                        }
                      >
                        <CompletionRateChart items={requiredItems} isDark={isDark} />
                      </SectionCard>
                    ) : (
                      <SectionCard title="Checklist completion rate">
                        <p className="text-sm text-muted-foreground">
                          This cohort's checklist has no required items yet — add some from the cohort's LMS tab.
                        </p>
                      </SectionCard>
                    )}

                    <div className="grid gap-4 lg:grid-cols-2">
                      <SectionCard title="Team completion distribution">
                        <DistributionChart teams={data.teams} isDark={isDark} />
                      </SectionCard>
                      <SectionCard title="Submission activity">
                        <ActivityChart activity={data.activity} isDark={isDark} />
                      </SectionCard>
                    </div>

                    {visibleMissions.length > 0 && <MissionsBlock missions={visibleMissions} isDark={isDark} />}
                  </>
                )}

                {showProgress && (
                  <TeamTable teams={data.teams} isDark={isDark} cohortId={cohortId} cohortName={data.cohort_name} />
                )}
              </>
            )
          })()}
        </>
      )}
    </div>
  )
}
