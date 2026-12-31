import { useEffect, useRef, useState } from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useParams } from "@tanstack/react-router"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { ArrowLeft, ArrowUpRight, Award, Copy, Download, Eye, FileText, Mail, Megaphone, MessageSquare, Plus, RefreshCw, Search, Trash2, Trophy, Upload, UserPlus, UserMinus, Pencil, X, Check, RotateCcw } from "lucide-react"
import { getCohortApi, getCohortsApi } from "@/api/sessions/cohorts"
import type { CcMode, Cohort } from "@/types/sessions"
import { CcRecipientsPicker } from "@/components/ui/CcRecipientsPicker"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { searchStaffApi, listCohortInviteCodesApi, type StaffOption } from "@/api/lms_admin"
import { getOrganizationTeamApi, memberOrgRoles, type OrgTeamMember } from "@/api/websiteEvents"
import { UserProfileModal } from "@/components/UserProfileModal"
import { CompetitionCertificatesModal } from "@/pages/admin/components/CompetitionCertificatesModal"
import { TeamScoreBreakdownModal } from "@/components/competitions/TeamScoreBreakdownModal"
import { TeamCheckpointGates } from "@/components/competitions/TeamCheckpointGates"
import { TeamOperationsScoreModal } from "@/components/competitions/TeamOperationsScoreModal"
import { PublishResultsModal } from "@/components/competitions/PublishResultsModal"
import { TimingOverrideModal } from "@/components/competitions/TimingOverrideModal"
import { ExcuseLetterModal } from "@/components/competitions/ExcuseLetterModal"
import {
  advanceCohortTeamsApi, createCohortTeamApi, deleteTeamApi, downloadCohortResultsWorkbookApi,
  downloadCohortDetailedResultsWorkbookApi, downloadCohortTeamsWorkbookApi, registerUsersToCohortApi,
  type ExcuseLetterConfig,
  downloadCompetitionRosterTemplateApi,
  getCohortExcuseLetterTemplateApi,
  confirmCohortRegistrationImportApi,
  getCohortRegistrationImportBatchStatusApi,
  getCohortJudgesApi, getCohortLeaderboardApi, getCohortPublicationApi, getCohortTeamsApi, getCohortTeamsPagedApi, getCohortRubricApi,
  getCohortAdvanceOptionsApi,
  previewCohortRegistrationImportApi, searchAssignableStudentsApi,
  inviteCohortJudgeApi, putCohortRubricApi, registerAndAddTeamMemberApi, addExistingTeamMemberApi,
  removeTeamMemberApi, renameTeamApi, resendJudgeOnboardingEmailApi, revokeCohortJudgeApi, unpublishCohortResultsApi,
  resetObserverTeamApi, regenerateTeamCodeApi, updateTeamMissionSummaryApi,
  type CompetitionAssignStudentsResult, type CompetitionImportPreviewRow, type CompetitionImportResult,
  type CompetitionJudgeProgress,
  type CompetitionLeaderboardRow, type CompetitionPublication, type CompetitionRubric, type CompetitionTeam,
} from "@/api/competitions"
import { CompetitionAnalysisTab } from "@/pages/admin/components/CompetitionAnalysis"
import { OpsTournamentTab } from "@/components/competitions/tournament/OpsTournamentTab"
import { PageHeader, Spinner, EmptyState } from "@/components/ui/primitives"
import { Field } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { getErrorMessage } from "@/lib/utils"

type JudgingTab = "roster" | "assign" | "teams" | "analysis" | "rubric" | "judges" | "results" | "tournament"
const TABS: { key: JudgingTab; label: string }[] = [
  { key: "roster", label: "Roster" },
  { key: "assign", label: "Assign" },
  { key: "teams", label: "Teams" },
  // Analysis (2026-09-16) — read-only team progress across the whole
  // cohort. Sits next to Teams because it answers the question the
  // Teams tab makes you ask ("how are they all actually doing?"), and
  // before the judging tabs because it is about the run-up, not the
  // scoring.
  { key: "analysis", label: "Analysis" },
  { key: "rubric", label: "Rubric" },
  { key: "judges", label: "Judges" },
  { key: "results", label: "Results" },
  { key: "tournament", label: "Tournament" },
]

export default function CompetitionJudging() {
  const { cohortId } = useParams({ strict: false }) as { cohortId: string }
  const [tab, setTab] = useState<JudgingTab>("roster")
  const [certificatesOpen, setCertificatesOpen] = useState(false)
  const { activeRole } = useAuth()
  const isOrg = activeRole === "organization" || (typeof window !== "undefined" && (window.location.pathname.startsWith("/organization") || localStorage.getItem("active_role") === "organization"))
  const visibleTabs = isOrg ? TABS.filter((t) => t.key !== "assign") : TABS

  useEffect(() => {
    if (isOrg && tab === "assign") {
      setTab("roster")
    }
  }, [isOrg, tab])

  const { data: cohort, isLoading } = useQuery({
    queryKey: ["sessions-cohort", cohortId],
    queryFn: () => getCohortApi(cohortId),
  })

  if (isLoading) return <Spinner />
  if (!cohort) {
    return (
      <div className="flex flex-col gap-4">
        <Link to="/operations/cohorts" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={14} /> Cohorts
        </Link>
        <p className="text-sm text-muted-foreground">Cohort not found.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={isOrg ? "/organization/programs/$cohortId" : "/operations/cohorts/$cohortId"}
        params={{ cohortId: cohort.id }}
        className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft size={14} /> Back to Cohort ({cohort.name})
      </Link>

      <PageHeader
        title={`Judging — ${cohort.name}`}
        subtitle={cohort.program_name ?? "—"}
        action={
          <button
            onClick={() => setCertificatesOpen(true)}
            className="flex items-center gap-1.5 h-9 px-3.5 border border-border rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors shrink-0"
            title="Issue and email completion certificates"
          >
            <Award size={14} className="text-primary" /> Certificates
          </button>
        }
      />

      {/* overflow-x-auto + shrink-0 (2026-09-17) — seven tabs since Analysis
          landed no longer fits a phone width; without this the row just
          clipped past "Results" with no way to reach it by touch. */}
      <div className="flex gap-1 border-b border-border overflow-x-auto">
        {visibleTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors shrink-0 whitespace-nowrap ${tab === t.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "roster" && <RosterTab cohortId={cohort.id} />}
      {tab === "assign" && !isOrg && <AssignTab cohortId={cohort.id} isOrgScope={Boolean(cohort.organization_id)} />}
      {tab === "teams" && <TeamsTab cohortId={cohort.id} cohortName={cohort.name} />}
      {tab === "analysis" && <CompetitionAnalysisTab cohortId={cohort.id} />}
      {tab === "rubric" && <RubricTab cohortId={cohort.id} />}
      {tab === "judges" && <JudgesTab cohortId={cohort.id} />}
      {tab === "results" && (
        <ResultsTab
          cohortId={cohort.id}
          cohortName={cohort.name}
          programId={cohort.program_id}
          onOpenCertificates={() => setCertificatesOpen(true)}
        />
      )}
      {tab === "tournament" && (
        <OpsTournamentTab cohortId={cohort.id} cohortName={cohort.name} />
      )}

      <CompetitionCertificatesModal
        cohortId={cohort.id}
        cohortName={cohort.name}
        programName={cohort.program_name ?? undefined}
        program={
          cohort.program_id
            ? { id: cohort.program_id, name: cohort.program_name ?? cohort.name }
            : null
        }
        open={certificatesOpen}
        onClose={() => setCertificatesOpen(false)}
      />
    </div>
  )
}

/* ================================================================== */
/* Roster (registration import)                                        */
/* ================================================================== */
const IMPORT_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// Missing required fields and team-name / capacity collisions stop a row from
// being written — mirrors registration_import.py's blocking checks. A
// malformed-but-present email or duplicate-email note is a warning: ops can
// still confirm and keep it (fix the address for that student later).
const BLOCKING_ISSUES = new Set(["Member name is required", "Email is required"])
const isBlockingIssue = (issue: string) =>
  BLOCKING_ISSUES.has(issue) ||
  issue.includes("already exists in this sheet") ||
  issue.includes("already exists in this cohort") ||
  issue.includes("Cohort is at full capacity")

const PREVIEW_FIELDS: { key: keyof Omit<CompetitionImportPreviewRow, "row_number" | "issues">; label: string; minWidth: string }[] = [
  { key: "team_id", label: "Team ID", minWidth: "min-w-[90px]" },
  { key: "team_name", label: "Team name", minWidth: "min-w-[140px]" },
  { key: "member_name", label: "Member", minWidth: "min-w-[160px]" },
  { key: "email", label: "Email", minWidth: "min-w-[200px]" },
  { key: "phone", label: "Phone", minWidth: "min-w-[120px]" },
  { key: "school", label: "University / Organization", minWidth: "min-w-[180px]" },
  { key: "nationality", label: "Nationality", minWidth: "min-w-[130px]" },
  { key: "gender", label: "Gender", minWidth: "min-w-[90px]" },
]

function recomputePreviewIssues(rows: CompetitionImportPreviewRow[]): CompetitionImportPreviewRow[] {
  const teamsByEmail = new Map<string, Set<string>>()
  const emailTeamCounts = new Map<string, number>()
  const teamNamesById = new Map<string, string[]>()
  const firstTeamForId = new Map<string, string>()

  for (const r of rows) {
    const norm = r.email?.trim().toLowerCase() || ""
    const tid = r.team_id?.trim() || ""
    const tname = r.team_name?.trim() || ""
    if (norm && tid) {
      if (!teamsByEmail.has(norm)) teamsByEmail.set(norm, new Set())
      teamsByEmail.get(norm)!.add(tid)
      const k = `${norm}::${tid}`
      emailTeamCounts.set(k, (emailTeamCounts.get(k) ?? 0) + 1)
    }
    if (tid) {
      if (tname) {
        const list = teamNamesById.get(tid) ?? []
        if (!list.includes(tname)) list.push(tname)
        teamNamesById.set(tid, list)
      }
      if (!firstTeamForId.has(tid)) {
        firstTeamForId.set(tid, tname || tid)
      } else if (firstTeamForId.get(tid) === tid && tname) {
        firstTeamForId.set(tid, tname)
      }
    }
  }

  const ownerTidByLowerName = new Map<string, string>()
  for (const [tid, effName] of firstTeamForId.entries()) {
    const k = effName.trim().toLowerCase()
    if (!ownerTidByLowerName.has(k)) ownerTidByLowerName.set(k, tid)
  }

  return rows.map((row) => {
    const issues: string[] = []
    const tid = row.team_id?.trim() || ""
    const member = row.member_name?.trim() || ""
    const email = row.email?.trim() || ""
    const norm = email.toLowerCase()

    if (!member) issues.push("Member name is required")
    if (!email) issues.push("Email is required")
    else if (!IMPORT_EMAIL_RE.test(email)) issues.push("Email is not valid")

    if (norm && tid) {
      if ((teamsByEmail.get(norm)?.size ?? 0) > 1) {
        issues.push("Same email appears under multiple Team IDs — import keeps only the last team")
      } else if ((emailTeamCounts.get(`${norm}::${tid}`) ?? 0) > 1) {
        issues.push("Duplicate email in the same team — duplicate row will be matched")
      }
    }

    if (tid) {
      const distinctNames = teamNamesById.get(tid) ?? []
      if (distinctNames.length > 1) {
        issues.push(`Team ID '${tid}' has conflicting team names in this sheet (${distinctNames.join(", ")})`)
      }
      const effName = firstTeamForId.get(tid) ?? (row.team_name?.trim() || tid)
      const ownerTid = ownerTidByLowerName.get(effName.trim().toLowerCase())
      if (ownerTid && ownerTid !== tid) {
        issues.push(`Team name '${effName}' already exists in this sheet under Team ID '${ownerTid}'`)
      }
    }

    // Preserve server-detected DB cohort issues if still applicable
    for (const prevIssue of row.issues) {
      if (
        (prevIssue.includes("already exists in this cohort") || prevIssue.includes("Cohort is at full capacity")) &&
        !issues.includes(prevIssue)
      ) {
        issues.push(prevIssue)
      }
    }

    return { ...row, issues }
  })
}

export function RosterTab({ cohortId }: { cohortId: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [previewRows, setPreviewRows] = useState<CompetitionImportPreviewRow[] | null>(null)
  const [result, setResult] = useState<CompetitionImportResult | null>(null)
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null)
  const [sendWelcomeEmail, setSendWelcomeEmail] = useState(true)
  const [sendTicketEmail, setSendTicketEmail] = useState(true)
  const [ccUserIds, setCcUserIds] = useState<string[]>([])
  const [ccMode, setCcMode] = useState<CcMode>("summary")

  const previewMutation = useMutation({
    mutationFn: (file: File) => previewCohortRegistrationImportApi(cohortId, file),
    onSuccess: (res) => { setResult(null); setActiveBatchId(null); setPreviewRows(res.rows) },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to read this file")),
  })

  const invalidateCohortRoster = () => {
    void queryClient.invalidateQueries({ queryKey: ["competitions-teams", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-cohort-teams", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-assignable-students", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-analytics", cohortId] })
  }

  const confirmMutation = useMutation({
    mutationFn: (rows: CompetitionImportPreviewRow[]) =>
      confirmCohortRegistrationImportApi(cohortId, rows.map(({ issues, ...rest }) => rest), {
        send_welcome_email: sendWelcomeEmail,
        send_ticket_email: sendTicketEmail,
        async_mode: true,
        cc_user_ids: (sendWelcomeEmail || sendTicketEmail) && ccUserIds.length > 0 ? ccUserIds : undefined,
        cc_mode: (sendWelcomeEmail || sendTicketEmail) && ccUserIds.length > 0
          ? (sendTicketEmail ? ccMode : "summary")
          : undefined,
      }),
    onSuccess: (res) => {
      setPreviewRows(null)
      setSendWelcomeEmail(true)
      setSendTicketEmail(true)
      setCcUserIds([])
      setCcMode("summary")
      if (res.batch_id && (res.status === "queued" || res.status === "running")) {
        setActiveBatchId(res.batch_id)
        setResult(res)
      } else {
        setResult(res)
        invalidateCohortRoster()
        toast.success(`Imported: ${res.summary.created} created, ${res.summary.matched} matched, ${res.summary.error} errors`)
      }
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to import roster")),
  })

  const { data: batchPoll } = useQuery({
    queryKey: ["competition-import-batch", cohortId, activeBatchId],
    queryFn: () => getCohortRegistrationImportBatchStatusApi(cohortId, activeBatchId!),
    enabled: !!activeBatchId,
    refetchInterval: 1000,
  })

  useEffect(() => {
    if (!batchPoll || !activeBatchId) return
    setResult(batchPoll)
    if (batchPoll.status === "committed") {
      setActiveBatchId(null)
      invalidateCohortRoster()
      toast.success(
        `Imported: ${batchPoll.summary.created} created, ${batchPoll.summary.matched} matched, ${batchPoll.summary.error} errors`,
      )
    } else if (batchPoll.status === "failed") {
      setActiveBatchId(null)
      toast.error(batchPoll.error || "Background roster import failed")
    }
  }, [batchPoll, activeBatchId])

  const updateRow = (rowNumber: number, field: keyof CompetitionImportPreviewRow, value: string) => {
    setPreviewRows((rows) => {
      const next = (rows ?? []).map((r) => {
        if (r.row_number !== rowNumber) return r
        const trimmed = value || null
        const filteredPrevIssues = (r.issues ?? []).filter(
          (iss) => !(field === "team_name" || field === "team_id" ? iss.includes("already exists in this cohort") : false),
        )
        return { ...r, [field]: trimmed, issues: filteredPrevIssues }
      })
      return recomputePreviewIssues(next)
    })
  }

  const issueCount = previewRows?.filter((r) => r.issues.length > 0).length ?? 0
  const blockingCount = previewRows?.filter((r) => r.issues.some(isBlockingIssue)).length ?? 0
  const uniqueTeamsCount = new Set(
    (previewRows ?? []).map((r) => r.team_id?.trim()).filter(Boolean),
  ).size
  const isBackgroundRunning = !!activeBatchId && (result?.status === "queued" || result?.status === "running")

  return (
    <div className="flex flex-col gap-4 w-full">
      {!previewRows && !isBackgroundRunning && (
        <div className="flex flex-col gap-4 max-w-4xl">
          <p className="text-sm text-muted-foreground">
            Upload the final roster exported from the registration form — required columns <code>Student Name</code>{" "}
            and <code>Email</code>, and optional fields (<code>Team ID</code>, <code>Team Name</code>,{" "}
            <code>Phone</code>, <code>University</code>, <code>Nationality</code>, <code>Gender</code>). Rows with no{" "}
            <code>Team ID</code> are registered with no team; a team with a <code>Team ID</code> and no{" "}
            <code>Team Name</code> yet gets its <code>Team ID</code> as a placeholder.
          </p>
          <input
            ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) previewMutation.mutate(file); e.target.value = "" }}
          />
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => void downloadCompetitionRosterTemplateApi()}
              className="flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground rounded-xl text-sm font-medium hover:bg-muted transition-colors cursor-pointer"
            >
              <Download size={14} className="text-primary" /> Download roster template (.xlsx)
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={previewMutation.isPending}
              className="flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Upload size={14} /> {previewMutation.isPending ? "Reading…" : "Upload roster (.xlsx)"}
            </button>
          </div>
        </div>
      )}

      {previewRows && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-sm font-medium text-foreground">
              {previewRows.length} student rows · {uniqueTeamsCount} team(s) detected
              {blockingCount > 0 && (
                <span className="text-red-600 dark:text-red-400"> · {blockingCount} row(s) blocked until fixed</span>
              )}
              {issueCount > blockingCount && (
                <span className="text-amber-600 dark:text-amber-400">
                  {" "}· {issueCount - blockingCount} warning(s) flagged — importable as-is, or fix first
                </span>
              )}
            </p>
            <button
              onClick={() => setPreviewRows(null)}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Start over
            </button>
          </div>

          {previewRows.some((r) => r.issues.length > 0) && (
            <div className="p-3 rounded-xl border border-border bg-card flex flex-col gap-1 max-h-48 overflow-y-auto">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Preview Diagnostics ({issueCount} row{issueCount === 1 ? "" : "s"} with issues)
              </p>
              <ul className="text-xs flex flex-col gap-0.5">
                {previewRows.filter((r) => r.issues.length > 0).map((r) => (
                  <li key={r.row_number} className={r.issues.some(isBlockingIssue) ? "text-red-600 dark:text-red-400 font-medium" : "text-amber-600 dark:text-amber-400"}>
                    Row {r.row_number} ({r.member_name || "Unnamed"} — {r.team_name || r.team_id || "No team"}): {r.issues.join("; ")}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                  <th className="py-2 pl-3 pr-2">Row</th>
                  {PREVIEW_FIELDS.map((col) => (
                    <th key={col.key} className={`py-2 pr-2 whitespace-nowrap ${col.minWidth}`}>{col.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((r) => {
                  const blocked = r.issues.some(isBlockingIssue)
                  return (
                    <tr key={r.row_number} className={`border-b border-border/50 ${blocked ? "bg-red-50 dark:bg-red-950/20" : r.issues.length > 0 ? "bg-amber-50 dark:bg-amber-950/20" : ""
                      }`}>
                      <td className="py-1.5 pl-3 pr-2 text-muted-foreground align-top pt-3">{r.row_number}</td>
                      {PREVIEW_FIELDS.map(({ key: field, minWidth }) => {
                        const hasFieldIssue =
                          (field === "team_id" && r.issues.some((i) => i.toLowerCase().includes("team id"))) ||
                          (field === "team_name" && r.issues.some((i) => i.toLowerCase().includes("team name"))) ||
                          (field === "member_name" && r.issues.some((i) => i.toLowerCase().includes("member name"))) ||
                          (field === "email" && r.issues.some((i) => i.toLowerCase().includes("email")))
                        return (
                          <td key={field} className={`py-1.5 pr-2 ${minWidth}`}>
                            <input
                              value={r[field] ?? ""}
                              onChange={(e) => updateRow(r.row_number, field, e.target.value)}
                              className={`w-full h-8 px-2 rounded-lg border bg-background text-sm ${hasFieldIssue
                                ? (blocked ? "border-red-400 dark:border-red-700" : "border-amber-400 dark:border-amber-700")
                                : "border-border"
                                }`}
                            />
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
              <input
                type="checkbox" checked={sendWelcomeEmail}
                onChange={(e) => setSendWelcomeEmail(e.target.checked)}
              />
              Send LMS onboarding mail
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
              <input
                type="checkbox" checked={sendTicketEmail}
                onChange={(e) => setSendTicketEmail(e.target.checked)}
              />
              Send Ticket
            </label>
          </div>

          {(sendWelcomeEmail || sendTicketEmail) && (
            <CcRecipientsPicker
              cohortId={cohortId}
              selectedIds={ccUserIds}
              onChangeIds={setCcUserIds}
              ccMode={ccMode}
              onChangeMode={setCcMode}
              allowPerEmail={sendTicketEmail}
            />
          )}

          <button
            onClick={() => confirmMutation.mutate(previewRows)}
            disabled={confirmMutation.isPending}
            className="self-start flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Check size={14} /> {confirmMutation.isPending ? "Queueing import…" : "Confirm import"}
          </button>
        </div>
      )}

      {isBackgroundRunning && result && (
        <div className="p-4 rounded-xl border border-border bg-card flex flex-col gap-2 max-w-xl">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <RefreshCw size={15} className="animate-spin text-primary" />
            <span>
              Importing roster in background…{" "}
              {result.progress
                ? `${result.progress.processed} / ${result.progress.total} rows processed`
                : "Starting worker job…"}
            </span>
          </div>
          {result.progress && result.progress.total > 0 && (
            <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${Math.min(100, Math.round((result.progress.processed / result.progress.total) * 100))}%` }}
              />
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Creating student accounts, assigning LMS checklists, forming teams, and dispatching emails via ARQ.
          </p>
        </div>
      )}

      {result && !isBackgroundRunning && (
        <div className="flex flex-col gap-2 max-w-4xl">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-foreground">
              {result.summary.total} rows · {result.summary.created} created · {result.summary.matched} matched ·{" "}
              {result.summary.error} errors
            </p>
            <button
              onClick={() => setResult(null)}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Import another file
            </button>
          </div>
          {result.error && (
            <p className="text-xs text-red-600 dark:text-red-400">{result.error}</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                  <th className="py-2 pr-3">Row</th>
                  <th className="py-2 pr-3">Team ID</th>
                  <th className="py-2 pr-3">Team</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.row_number} className="border-b border-border/50">
                    <td className="py-2 pr-3 text-muted-foreground">{r.row_number}</td>
                    <td className="py-2 pr-3">{r.team_id ?? "—"}</td>
                    <td className="py-2 pr-3">{r.team_name ?? "—"}</td>
                    <td className="py-2 pr-3">{r.email ?? "—"}</td>
                    <td className={`py-2 pr-3 ${r.disposition === "error" ? "text-red-600 dark:text-red-400" : "text-foreground"}`}>
                      {r.disposition === "error" ? r.reason : r.disposition}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/* ================================================================== */
/* Assign (existing self-registered students → team + registration)   */
/* ================================================================== */
// (2026-09-14) Requirements changed again: ops no longer holds student
// info at all — students self-register with an invite code first
// (routers/auth.py::student_signup), then ops finds them here and types
// in a Team ID per row, same editable-cell feel as the Roster table
// above. Team *naming* stays entirely the student's own deadline-gated
// step (the `team_setup` checklist item) — this tab only ever assigns a
// Team ID, never a display name.
type TeamStatusFilter = "all" | "has_team" | "no_team"
type LoginStatusFilter = "all" | "never" | "has_logged_in"
type AssignMode = "student" | "staff" | "observer"
type AssignSort = "full_name" | "card_number" | "created_at" | "email"

const STAFF_ROLE_OPTIONS = [
  "instructor", "intern", "operations", "facilitator", "admin",
  "lms_author", "judge", "ambassador", "teacher", "leader", "coo", "storekeeper",
]

// Org team members only carry global role `organization`; what they actually
// do is `users.org_role` (see services/org_access.py). The picker must offer
// those sandbox roles, not the portal's global list, or filtering returns zero.
const ORG_STAFF_ROLE_OPTIONS = ["coordinator", "instructor", "judge"]

export function AssignTab({ cohortId, isOrgScope = false }: { cohortId: string; isOrgScope?: boolean }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [query, setQuery] = useState("")
  const [inviteCode, setInviteCode] = useState("")
  const [teamStatus, setTeamStatus] = useState<TeamStatusFilter>("all")
  const [loginStatus, setLoginStatus] = useState<LoginStatusFilter>("all")
  // Rebuild (2026-10): Students | Staff (literally not a student, with a
  // role filter) | Observers (has the observer role). No All — the role
  // sets and team pools are disjoint per toggle.
  const [mode, setMode] = useState<AssignMode>("student")
  const [role, setRole] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [sort, setSort] = useState<AssignSort>("full_name")
  const [direction, setDirection] = useState<"asc" | "desc">("asc")
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [rowTeam, setRowTeam] = useState<Record<string, string>>({})
  const [bulkTeam, setBulkTeam] = useState("")
  const [newTeamName, setNewTeamName] = useState("")
  const [sendWelcomeEmail, setSendWelcomeEmail] = useState(true)
  const [sendTicketEmail, setSendTicketEmail] = useState(true)
  const [ccUserIds, setCcUserIds] = useState<string[]>([])
  const [ccMode, setCcMode] = useState<CcMode>("summary")
  const [result, setResult] = useState<CompetitionAssignStudentsResult | null>(null)
  // Snapshot of who each result row refers to, taken at click time — the
  // list refreshes after the mutation, so looking names up from the live
  // page afterwards would fall back to raw UUIDs.
  const [resultNames, setResultNames] = useState<Record<string, { name: string; email: string; card_id: string | null }>>({})
  const snapshotNames = (ids: string[]) => {
    const map: Record<string, { name: string; email: string; card_id: string | null }> = {}
    ids.forEach((id) => {
      const s = students.find((row) => row.id === id)
      if (s) map[id] = { name: s.full_name, email: s.email, card_id: s.card_id }
    })
    setResultNames(map)
  }

  // Any filter/mode change restarts at page 1.
  useEffect(() => { setPage(1); setSelected({}) }, [query, inviteCode, teamStatus, loginStatus, mode, role, pageSize, sort, direction])

  const { data: assignPage, isLoading } = useQuery({
    queryKey: ["competitions-assignable-students", cohortId, query, inviteCode, teamStatus, loginStatus, mode, role, page, pageSize, sort, direction],
    queryFn: () => searchAssignableStudentsApi(cohortId, {
      q: query || undefined, invite_code: inviteCode || undefined,
      team_status: teamStatus, login_status: loginStatus, mode,
      role: mode === "staff" && role ? role : undefined,
      page, page_size: pageSize, sort, direction,
    }),
  })
  const students = assignPage?.items ?? []
  const total = assignPage?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const { data: codes = [] } = useQuery({
    queryKey: ["lms-admin-invite-codes", cohortId],
    queryFn: () => listCohortInviteCodesApi(cohortId),
  })
  const { data: allTeams = [] } = useQuery({
    queryKey: ["competitions-cohort-teams", cohortId],
    queryFn: () => getCohortTeamsApi(cohortId),
  })
  // Team pool is partitioned like the toggles: students get student teams,
  // staff/observers get observer sandbox teams (the backend still enforces
  // the partition — this just keeps the dropdown honest).
  const teamPool = allTeams.filter((t) => mode === "student" ? !t.is_observer : !!t.is_observer)

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["competitions-assignable-students", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["competitions-cohort-teams", cohortId] })
  }

  // Add to program without a team (register + LMS assignment; staff gain
  // the observer role + a mode="observer" assignment server-side).
  const registerMutation = useMutation({
    mutationFn: (userIds: string[]) =>
      registerUsersToCohortApi(cohortId, userIds, {
        send_welcome_email: sendWelcomeEmail,
        send_ticket_email: sendTicketEmail,
        cc_user_ids: (sendWelcomeEmail || sendTicketEmail) && ccUserIds.length > 0 ? ccUserIds : undefined,
        cc_mode: (sendWelcomeEmail || sendTicketEmail) && ccUserIds.length > 0
          ? (sendTicketEmail ? ccMode : "summary")
          : undefined,
      }),
    onSuccess: (res) => {
      setResult(res)
      setSelected({})
      setCcUserIds([])
      setCcMode("summary")
      invalidate()
      toast.success(`Added: ${res.summary.created} newly registered, ${res.summary.matched} already in program, ${res.summary.error} errors`)
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to add to program")),
  })

  // Put user(s) on an existing team by UUID — the server registers them
  // first when needed (same interchangeable rule as add-to-program) and
  // enforces the single-team-per-cohort move.
  const moveMutation = useMutation({
    mutationFn: async (moves: { user_id: string; team_id: string }[]) => {
      for (const m of moves) await addExistingTeamMemberApi(m.team_id, m.user_id)
      return moves.length
    },
    onSuccess: (n) => {
      setSelected({})
      setRowTeam({})
      setBulkTeam("")
      invalidate()
      toast.success(n === 1 ? "Moved to team" : `Moved ${n} to team`)
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to move to team")),
  })

  const createTeamMutation = useMutation({
    mutationFn: (name: string) => createCohortTeamApi(cohortId, name, mode !== "student"),
    onSuccess: (team) => {
      setNewTeamName("")
      invalidate()
      toast.success(`Team "${team.name}" created`)
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to create team")),
  })

  const selectedIds = Object.keys(selected).filter((id) => selected[id])
  const toggleSort = (key: AssignSort) => {
    if (sort === key) setDirection((d) => (d === "asc" ? "desc" : "asc"))
    else { setSort(key); setDirection("asc") }
  }
  const sortArrow = (key: AssignSort) => (sort === key ? (direction === "asc" ? " ↑" : " ↓") : "")

  const allOnPageSelected = students.length > 0 && students.every((s) => selected[s.id])

  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-md flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${mode === "student" ? "students" : mode === "staff" ? "staff" : "observers"} by name, email, or card ID...`}
            className="w-full h-10 pl-8 pr-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </div>
        <SearchableSelect
          value={inviteCode}
          onChange={setInviteCode}
          searchPlaceholder="Search batch or code..."
          className="w-auto shrink-0"
          options={[
            { value: "", label: "All batches" },
            ...codes.map((c) => ({
              value: c.code,
              label: c.label ? `${c.label} (${c.code})` : c.code,
            })),
            { value: "none", label: "No code" },
          ]}
        />
        <SearchableSelect
          value={teamStatus}
          onChange={(val) => setTeamStatus(val as TeamStatusFilter)}
          searchPlaceholder="Search team status..."
          className="w-auto shrink-0"
          options={[
            { value: "all", label: "Any team status" },
            { value: "no_team", label: "No team yet" },
            { value: "has_team", label: "Has a team" },
          ]}
        />
        <SearchableSelect
          value={loginStatus}
          onChange={(val) => setLoginStatus(val as LoginStatusFilter)}
          searchPlaceholder="Search login status..."
          className="w-auto shrink-0"
          options={[
            { value: "all", label: "Any login status" },
            { value: "never", label: "Never logged in" },
            { value: "has_logged_in", label: "Has logged in" },
          ]}
        />

        <div className="flex items-center p-1 bg-muted/60 border border-border/80 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => { setMode("student"); setRole("") }}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "student" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Students
          </button>
          <button
            type="button"
            onClick={() => setMode("staff")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "staff" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Staff
          </button>
          <button
            type="button"
            onClick={() => { setMode("observer"); setRole("") }}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "observer" ? "bg-background text-indigo-600 dark:text-indigo-400 shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Observers
          </button>
        </div>
        {mode === "staff" && (
          <SearchableSelect
            value={role}
            onChange={setRole}
            searchPlaceholder="Search role..."
            className="w-auto shrink-0"
            options={[
              { value: "", label: "All roles" },
              ...(isOrgScope ? ORG_STAFF_ROLE_OPTIONS : STAFF_ROLE_OPTIONS).map((r) => ({ value: r, label: r })),
            ]}
          />
        )}
      </div>

      {/* Team bar: existing teams + create — on top, applies to selection or per row */}
      <div className="flex flex-wrap items-center gap-3 p-3 bg-muted/40 border border-border rounded-xl">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {mode === "student" ? "Student teams" : "Observer teams"} ({teamPool.length})
        </span>
        <SearchableSelect
          value={bulkTeam}
          onChange={setBulkTeam}
          placeholder="Select a team..."
          searchPlaceholder="Search team..."
          size="sm"
          className="min-w-[180px]"
          options={[
            { value: "", label: "Select a team..." },
            ...teamPool.map((t) => ({
              value: t.id,
              label: t.name,
              sublabel: `${t.member_ids.length} members`,
            })),
          ]}
        />
        <div className="flex items-center gap-2">
          <input
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
            placeholder="New team name…"
            className="h-9 px-2 border border-border bg-card text-foreground rounded-lg text-sm w-44 focus:outline-none focus:border-primary transition-colors"
          />
          <button
            type="button"
            onClick={() => newTeamName.trim() && createTeamMutation.mutate(newTeamName.trim())}
            disabled={!newTeamName.trim() || createTeamMutation.isPending}
            className="h-9 px-3 rounded-lg bg-secondary text-secondary-foreground text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Plus size={13} className="inline mr-1" />Team
          </button>
        </div>
        {selectedIds.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => { snapshotNames(selectedIds); registerMutation.mutate(selectedIds) }}
              disabled={registerMutation.isPending}
              className="h-9 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Check size={13} className="inline mr-1" />
              {registerMutation.isPending ? "Adding…" : `Add to program (${selectedIds.length})`}
            </button>
            <button
              type="button"
              onClick={() => bulkTeam && moveMutation.mutate(selectedIds.map((id) => ({ user_id: id, team_id: bulkTeam })))}
              disabled={!bulkTeam || moveMutation.isPending}
              className="h-9 px-3 rounded-lg border border-border bg-card text-foreground text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50 cursor-pointer"
            >
              {moveMutation.isPending ? "Moving…" : `Move to team (${selectedIds.length})`}
            </button>
          </>
        )}
        <div className="flex flex-wrap items-center gap-3 ml-auto">
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input type="checkbox" checked={sendWelcomeEmail} onChange={(e) => setSendWelcomeEmail(e.target.checked)} />
            LMS mail
          </label>
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
            <input type="checkbox" checked={sendTicketEmail} onChange={(e) => setSendTicketEmail(e.target.checked)} />
            Ticket
          </label>
          {(sendWelcomeEmail || sendTicketEmail) && (
            <CcRecipientsPicker
              cohortId={cohortId}
              selectedIds={ccUserIds}
              onChangeIds={setCcUserIds}
              ccMode={ccMode}
              onChangeMode={setCcMode}
              allowPerEmail={sendTicketEmail}
              compact
              align="right"
            />
          )}
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : students.length === 0 ? (
        <EmptyState
          title={mode === "staff" ? "No staff found" : mode === "observer" ? "No observers found" : "No students found"}
          hint={
            query || inviteCode ? "Try a different search or batch." : "No accounts match the selected filters."
          }
        />
      ) : (
        <div className="overflow-x-auto border border-border rounded-xl w-full">
          <table className="w-full min-w-[980px] text-sm table-fixed">
            <thead>
              <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                <th className="py-2 pl-3 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={(e) => {
                      const next: Record<string, boolean> = { ...selected }
                      students.forEach((s) => { next[s.id] = e.target.checked })
                      setSelected(next)
                    }}
                  />
                </th>
                <th className="py-2 pr-2 w-[22%]">
                  <button type="button" onClick={() => toggleSort("full_name")} className="cursor-pointer hover:text-foreground">
                    Name{sortArrow("full_name")}
                  </button>
                </th>
                <th className="py-2 pr-2 w-[18%]">Email</th>
                <th className="py-2 pr-2 w-[12%]">
                  <button type="button" onClick={() => toggleSort("card_number")} className="cursor-pointer hover:text-foreground">
                    Card ID{sortArrow("card_number")}
                  </button>
                </th>
                <th className="py-2 pr-2 w-[10%]">Code used</th>
                <th className="py-2 pr-2 w-[14%]">Status</th>
                <th className="py-2 pr-2 w-[11%]">Login</th>
                <th className="py-2 pr-3 w-[13%]">Team</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id} className="border-b border-border/50">
                  <td className="py-1.5 pl-3 pr-2">
                    <input
                      type="checkbox"
                      checked={!!selected[s.id]}
                      onChange={(e) => setSelected((prev) => ({ ...prev, [s.id]: e.target.checked }))}
                    />
                  </td>
                  <td className="py-1.5 pr-2 align-top pt-3 font-medium text-foreground break-words">
                    <div className="flex items-start gap-1.5 flex-wrap">
                      <span className="break-words">{s.full_name}</span>
                      {s.is_observer && (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                          Observer
                        </span>
                      )}
                      {mode === "staff" && s.roles.length > 0 && (
                        <span
                          className="inline-flex items-center gap-1 flex-wrap"
                          title={s.roles.join(", ")}
                        >
                          {s.roles.slice(0, 2).map((r) => (
                            <span key={r} className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground whitespace-nowrap">
                              {r}
                            </span>
                          ))}
                          {s.roles.length > 2 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground whitespace-nowrap">
                              +{s.roles.length - 2}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-1.5 pr-2 align-top pt-3 text-muted-foreground truncate max-w-0" title={s.email}>{s.email}</td>
                  <td className="py-1.5 pr-2 align-top pt-3 text-muted-foreground whitespace-nowrap font-mono text-xs">
                    {s.card_id ?? "—"}
                  </td>
                  <td className="py-1.5 pr-2 align-top pt-3 text-muted-foreground">
                    {s.invite_codes && s.invite_codes.length > 0 ? (
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {s.invite_codes.map((inv) => (
                          <span
                            key={inv.code}
                            className="text-[11px] font-mono font-medium px-1.5 py-0.5 rounded bg-muted text-foreground border border-border"
                            title={inv.label ?? undefined}
                          >
                            {inv.label ? `${inv.code} (${inv.label})` : inv.code}
                          </span>
                        ))}
                      </div>
                    ) : s.invite_code ? (
                      <span className="whitespace-nowrap">{s.invite_label ?? s.invite_code}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-1.5 pr-2 align-top pt-3 whitespace-nowrap">
                    {/* "In program" is interchangeable: a Registration, this
                    cohort's LMS assignment, or a team seat here all count —
                    some flows (try-as-observer) team people up without ever
                    writing a Registration row. The button only shows when
                    none of those exist; clicking it backfills the missing
                    Registration server-side. */}
                    {s.registered || s.lms_access || s.team_uuid ? (
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">In program</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { snapshotNames([s.id]); registerMutation.mutate([s.id]) }}
                        disabled={registerMutation.isPending}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer disabled:opacity-50"
                      >
                        + Add to program
                      </button>
                    )}
                    {s.team_name && (
                      <span className="block text-xs text-muted-foreground">{s.team_name}</span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 align-top pt-3 whitespace-nowrap">
                    {s.last_login_at ? (
                      <span className="text-muted-foreground">{new Date(s.last_login_at).toLocaleDateString()}</span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 whitespace-nowrap">
                        NEVER LOGGED IN
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-3">
                    <SearchableSelect
                      value={rowTeam[s.id] ?? s.team_uuid ?? ""}
                      onChange={(teamId) => {
                        setRowTeam((prev) => ({ ...prev, [s.id]: teamId }))
                        if (teamId) moveMutation.mutate([{ user_id: s.id, team_id: teamId }])
                      }}
                      searchPlaceholder="Search team..."
                      size="sm"
                      className="bg-background min-w-[150px]"
                      options={[
                        s.team_uuid
                          ? { value: s.team_uuid, label: s.team_name ?? "Current team" }
                          : { value: "", label: "No team" },
                        ...teamPool.filter((t) => t.id !== s.team_uuid).map((t) => ({ value: t.id, label: t.name })),
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      <PaginationBar
        page={page}
        pageSize={pageSize}
        total={total}
        totalPages={totalPages}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        itemLabel="results"
        alwaysShow={total > 0}
      />

      {result && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-foreground">
              {result.summary.total} rows · {result.summary.created} newly registered · {result.summary.matched} already in program ·{" "}
              {result.summary.error} errors
            </p>
            <button
              onClick={() => setResult(null)}
              className="text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Card ID</th>
                  <th className="py-2 pr-3">Result</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const snap = r.user_id ? resultNames[r.user_id] : undefined
                  const live = r.user_id ? students.find((s) => s.id === r.user_id) : undefined
                  const name = snap ? `${snap.name} (${snap.email})` : live ? `${live.full_name} (${live.email})` : (r.user_id ?? "—")
                  const card = snap?.card_id ?? live?.card_id ?? "—"
                  return (
                    <tr key={r.row_number} className="border-b border-border/50">
                      <td className="py-2 pr-3">
                        {name}
                        {r.team_name ? <span className="text-muted-foreground"> → {r.team_name}</span> : null}
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs text-muted-foreground">{card}</td>
                      <td className={`py-2 pr-3 ${r.disposition === "error" ? "text-red-600 dark:text-red-400" : "text-foreground"}`}>
                        {r.disposition === "error" ? r.reason : r.disposition === "created" ? "added to program" : "already in program"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

/* ================================================================== */
/* Teams (manual management — complements Roster import)               */
/* ================================================================== */
/** Same chip shape `CohortDetail.tsx`'s own counter row uses — read-only
 * here, since every number is already visible in the list below it. */
function TeamStatChip({ label, value, tone = "default" }: {
  label: string; value: React.ReactNode; tone?: "default" | "alert"
}) {
  return (
    <div
      className={`flex items-center justify-center gap-1.5 h-9 px-4 rounded-[10px] border-[2px] text-sm bg-transparent ${tone === "alert"
        ? "border-amber-500/50 text-amber-600 dark:text-amber-400"
        : "border-[#D7D2CB] text-foreground"
        }`}
    >
      <span className="font-semibold tabular-nums leading-none flex items-center">{value}</span>
      <span className="text-xs text-muted-foreground leading-none flex items-center">{label}</span>
    </div>
  )
}

export function TeamsTab({ cohortId, cohortName }: { cohortId: string; cohortName?: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["competitions-teams", cohortId] })

  const [newTeamName, setNewTeamName] = useState("")
  const [isObserverTeam, setIsObserverTeam] = useState(false)
  const [teamFilter, setTeamFilter] = useState<"all" | "student" | "observer">("student")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, teamFilter, pageSize, cohortId])

  const { data: teamsPage, isLoading, isFetching } = useQuery({
    queryKey: ["competitions-teams", cohortId, "paged", teamFilter, debouncedSearch, page, pageSize],
    queryFn: () =>
      getCohortTeamsPagedApi(cohortId, {
        q: debouncedSearch.trim() || undefined,
        team_filter: teamFilter,
        page,
        page_size: pageSize,
      }),
    placeholderData: keepPreviousData,
  })

  const filteredTeams = teamsPage?.items ?? []
  const totalTeams = teamsPage?.total ?? 0
  const totalPages = teamsPage?.total_pages ?? 1

  const handleExportTeams = async () => {
    setExporting(true)
    try {
      await downloadCohortTeamsWorkbookApi(cohortId, cohortName || "cohort")
    } catch (e: any) {
      toast.error(getErrorMessage(e, "Failed to export teams"))
    } finally {
      setExporting(false)
    }
  }
  const createMutation = useMutation({
    mutationFn: () => createCohortTeamApi(cohortId, newTeamName.trim(), isObserverTeam),
    onSuccess: () => { setNewTeamName(""); setIsObserverTeam(false); invalidate() },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to create team")),
  })

  if (isLoading && !teamsPage) return <Spinner />

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      {totalTeams > 0 && (
        <div className="flex flex-wrap gap-2">
          <TeamStatChip label={totalTeams === 1 ? "team" : "teams"} value={totalTeams} />
        </div>
      )}

      <div className="flex flex-col gap-2 p-3.5 bg-card border border-border rounded-xl">
        <div className="flex items-end gap-2 flex-wrap">
          <Field label="New team name">
            <input
              value={newTeamName} onChange={(e) => setNewTeamName(e.target.value)} placeholder="Falcon Eye"
              className="w-64 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <button
            onClick={() => createMutation.mutate()}
            disabled={createMutation.isPending || !newTeamName.trim()}
            className="flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Plus size={14} /> Add team
          </button>
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isObserverTeam}
            onChange={(e) => setIsObserverTeam(e.target.checked)}
            className="accent-primary"
          />
          Create as observer sandbox team (testing & rehearsal only)
        </label>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="relative max-w-sm flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by team or student name..."
            className="w-full h-10 pl-8 pr-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setTeamFilter("all")}
            className={`h-9 px-3 rounded-[10px] border-[2px] bg-transparent font-medium transition-colors cursor-pointer ${teamFilter === "all" ? "border-primary text-primary font-semibold" : "border-[#D7D2CB] text-muted-foreground hover:text-foreground"
              }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setTeamFilter("student")}
            className={`h-9 px-3 rounded-[10px] border-[2px] bg-transparent font-medium transition-colors cursor-pointer ${teamFilter === "student" ? "border-primary text-primary font-semibold" : "border-[#D7D2CB] text-muted-foreground hover:text-foreground"
              }`}
          >
            Students
          </button>
          <button
            type="button"
            onClick={() => setTeamFilter("observer")}
            className={`h-9 px-3 rounded-[10px] border-[2px] bg-transparent font-medium transition-colors cursor-pointer ${teamFilter === "observer" ? "border-primary text-primary font-semibold" : "border-[#D7D2CB] text-muted-foreground hover:text-foreground"
              }`}
          >
            Observers
          </button>
        </div>

        <button
          onClick={handleExportTeams}
          disabled={exporting || totalTeams === 0}
          className="flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground rounded-xl text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50 shrink-0"
          title="Export all teams and students with contact info to Excel"
        >
          <Download size={14} /> {exporting ? "Exporting…" : "Export Excel"}
        </button>
      </div>

      <div className="flex flex-col gap-3">
        {filteredTeams.map((team) => (
          <TeamCard key={team.id} team={team} cohortId={cohortId} onChanged={invalidate} />
        ))}
        {filteredTeams.length === 0 && (
          <EmptyState
            title={
              search
                ? "No teams found"
                : teamFilter === "student"
                  ? "No student teams yet"
                  : teamFilter === "observer"
                    ? "No observer teams yet"
                    : "No teams yet"
            }
            hint={
              search
                ? "Try a different search term."
                : teamFilter === "student"
                  ? "No student teams exist in this cohort. Switch to Observers to see observer teams."
                  : teamFilter === "observer"
                    ? "No observer teams exist in this cohort."
                    : "Add one above, or import a roster from the Roster tab."
            }
          />
        )}
      </div>

      <PaginationBar
        page={page}
        pageSize={pageSize}
        total={totalTeams}
        totalPages={totalPages}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        itemLabel="teams"
        isFetching={isFetching}
      />
    </div>
  )
}

function TeamCard({ team, cohortId, onChanged }: { team: CompetitionTeam; cohortId: string; onChanged: () => void }) {
  const toast = useToast()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(team.name)
  // Ops-side mission identity edit (2026-12) — sits next to rename, but is
  // deliberately allowed after the student deadline and after the team's
  // final lock (see the backend service's own docstring).
  const [editingMission, setEditingMission] = useState(false)
  const [missionNameValue, setMissionNameValue] = useState(team.mission_name ?? "")
  const [missionSummaryValue, setMissionSummaryValue] = useState(team.mission_summary ?? "")
  const [adding, setAdding] = useState(false)
  const [addMode, setAddMode] = useState<"pick" | "new">("pick")
  const [studentSearch, setStudentSearch] = useState("")
  const [memberName, setMemberName] = useState("")
  const [memberEmail, setMemberEmail] = useState("")
  const [memberSendWelcomeEmail, setMemberSendWelcomeEmail] = useState(true)
  const [memberSendTicketEmail, setMemberSendTicketEmail] = useState(true)
  const [memberCcUserIds, setMemberCcUserIds] = useState<string[]>([])
  const [memberCcMode, setMemberCcMode] = useState<CcMode>("each")
  const [profileUserId, setProfileUserId] = useState<string | null>(null)

  const isObserverTeam = !!team.is_observer
  const memberMode = isObserverTeam ? "observer" : "student"

  const { data: assignablePage, isLoading: isSearchingStudents } = useQuery({
    queryKey: ["competitions-assignable-students-team", cohortId, studentSearch, memberMode],
    queryFn: () => searchAssignableStudentsApi(cohortId, {
      q: studentSearch.trim() || undefined,
      mode: memberMode,
      page_size: 50,
    }),
    enabled: adding && addMode === "pick",
  })

  const existingMemberIds = new Set(team.member_ids)
  const candidateStudents = (assignablePage?.items ?? []).filter((s) => !existingMemberIds.has(s.id))

  const addExistingMemberMutation = useMutation({
    mutationFn: (userId: string) => addExistingTeamMemberApi(team.id, userId),
    onSuccess: () => {
      setStudentSearch("")
      setAdding(false)
      onChanged()
      toast.success(isObserverTeam ? "Observer added to team" : "Team member added")
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to add member")),
  })

  const renameMutation = useMutation({
    mutationFn: () => renameTeamApi(team.id, name.trim()),
    onSuccess: () => { setRenaming(false); onChanged() },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to rename team")),
  })
  const missionMutation = useMutation({
    mutationFn: () => updateTeamMissionSummaryApi(team.id, {
      mission_name: missionNameValue.trim(),
      summary: missionSummaryValue.trim(),
    }),
    onSuccess: () => {
      setEditingMission(false)
      onChanged()
      toast.success("Mission title & summary updated")
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to update mission summary")),
  })
  const deleteMutation = useMutation({
    mutationFn: () => deleteTeamApi(team.id),
    onSuccess: onChanged,
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to delete team")),
  })
  const addMemberMutation = useMutation({
    mutationFn: () => registerAndAddTeamMemberApi(team.id, {
      full_name: memberName.trim(), email: memberEmail.trim(),
      send_welcome_email: memberSendWelcomeEmail, send_ticket_email: memberSendTicketEmail,
      cc_user_ids: (memberSendWelcomeEmail || memberSendTicketEmail) && memberCcUserIds.length > 0 ? memberCcUserIds : undefined,
      cc_mode: (memberSendWelcomeEmail || memberSendTicketEmail) && memberCcUserIds.length > 0
        ? (memberSendTicketEmail ? memberCcMode : "summary")
        : undefined,
    }),
    onSuccess: () => {
      setMemberName(""); setMemberEmail(""); setAdding(false)
      setMemberSendWelcomeEmail(true); setMemberSendTicketEmail(true)
      setMemberCcUserIds([]); setMemberCcMode("each")
      onChanged()
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to add member")),
  })
  const removeMemberMutation = useMutation({
    mutationFn: (userId: string) => removeTeamMemberApi(team.id, userId),
    onSuccess: onChanged,
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to remove member")),
  })
  const resetObserverTeamMutation = useMutation({
    mutationFn: () => resetObserverTeamApi(team.id),
    onSuccess: () => {
      onChanged()
      toast.success("Observer team deliverables, scores, and lock reset")
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to reset observer team")),
  })
  const regenCodeMutation = useMutation({
    mutationFn: () => regenerateTeamCodeApi(team.id),
    onSuccess: () => { onChanged(); toast.success("New team code generated") },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to regenerate code")),
  })

  return (
    <div className="p-4 bg-card border border-border rounded-2xl flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        {renaming ? (
          <div className="flex items-center gap-2 flex-1">
            <input
              value={name} onChange={(e) => setName(e.target.value)} autoFocus
              className="flex-1 h-9 px-3 border border-border bg-card text-foreground rounded-lg text-sm focus:outline-none focus:border-primary"
            />
            <button
              onClick={() => renameMutation.mutate()} disabled={renameMutation.isPending || !name.trim()}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
            >
              <Check size={14} />
            </button>
            <button
              onClick={() => { setRenaming(false); setName(team.name) }}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-foreground">{team.name}</p>
              {team.is_observer && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                  Observer
                </span>
              )}
              {team.join_code && (
                <button
                  type="button"
                  title="Copy team code"
                  onClick={() => {
                    const c = team.join_code as string
                    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(c).then(() => toast.success(`Code ${c} copied`)).catch(() => toast.success(`Code: ${c}`))
                    else toast.success(`Code: ${c}`)
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-mono font-bold tracking-[0.15em] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border hover:text-foreground transition-colors cursor-pointer"
                >
                  <Copy size={11} /> {team.join_code}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => { if (confirm(`Generate a new join code for "${team.name}"? Old code stops working.`)) regenCodeMutation.mutate() }}
                disabled={regenCodeMutation.isPending}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                title="Regenerate join code"
              >
                <RefreshCw size={14} className={regenCodeMutation.isPending ? "animate-spin" : ""} />
              </button>
              {team.is_observer && (
                <button
                  onClick={() => {
                    if (confirm(`Reset deliverables, scores, and unlock observer team "${team.name}"?`)) {
                      resetObserverTeamMutation.mutate()
                    }
                  }}
                  disabled={resetObserverTeamMutation.isPending}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer"
                  title="Reset observer deliverables & scores"
                >
                  <RotateCcw size={14} className={resetObserverTeamMutation.isPending ? "animate-spin" : ""} />
                </button>
              )}
              <button
                onClick={() => setRenaming(true)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                title="Rename"
              >
                <Pencil size={14} />
              </button>
              <button
                onClick={() => { if (confirm(`Delete team "${team.name}"?`)) deleteMutation.mutate() }}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
                title="Delete team"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Mission identity (2026-12) — the judge-facing name + brief, editable
          by ops at any time (including after the student deadline and after
          the team's final lock). */}
      {editingMission ? (
        <div className="flex flex-col gap-2 p-2.5 rounded-[10px] border border-primary/30 bg-primary/5">
          <input
            value={missionNameValue}
            onChange={(e) => setMissionNameValue(e.target.value)}
            maxLength={150}
            placeholder="Mission title"
            className="h-9 px-3 border border-border bg-card text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
          <textarea
            value={missionSummaryValue}
            onChange={(e) => setMissionSummaryValue(e.target.value)}
            rows={4}
            placeholder="Mission summary for judges"
            className="px-3 py-2 border border-border bg-card text-foreground rounded-[10px] text-sm resize-y focus:outline-none focus:border-primary"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => missionMutation.mutate()}
              disabled={missionMutation.isPending}
              className="h-8 px-3 bg-primary text-primary-foreground rounded-[10px] text-xs font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {missionMutation.isPending ? "Saving…" : "Save mission"}
            </button>
            <button
              onClick={() => {
                setEditingMission(false)
                setMissionNameValue(team.mission_name ?? "")
                setMissionSummaryValue(team.mission_summary ?? "")
              }}
              className="h-8 px-3 border border-border rounded-[10px] text-xs font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {team.mission_name && team.mission_name.trim() && team.mission_name.trim() !== team.name && (
              <p className="text-xs font-semibold text-primary">{team.mission_name}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {team.mission_summary ? team.mission_summary : "No mission summary yet."}
            </p>
          </div>
          <button
            onClick={() => setEditingMission(true)}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer shrink-0"
            title="Edit mission title & summary"
          >
            <Megaphone size={14} />
          </button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        {team.member_names.map((memberFullName, i) => (
          <div key={team.member_ids[i]} className="flex items-center justify-between text-sm">
            <div>
              <button
                onClick={() => setProfileUserId(team.member_ids[i])}
                className="text-foreground hover:text-primary hover:underline transition-colors cursor-pointer"
              >
                {memberFullName}
              </button>
              <span className="text-muted-foreground text-xs ml-2">{team.member_emails[i]}</span>
            </div>
            <button
              onClick={() => { if (confirm(`Remove ${memberFullName} from ${team.name}?`)) removeMemberMutation.mutate(team.member_ids[i]) }}
              className="p-1 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
              title="Remove from team"
            >
              <UserMinus size={13} />
            </button>
          </div>
        ))}
        {team.member_names.length === 0 && <p className="text-xs text-muted-foreground">No members yet.</p>}
      </div>

      {adding ? (
        <div className="flex flex-col gap-3 pt-2 border-t border-border/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center p-0.5 bg-muted/60 border border-border/80 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setAddMode("pick")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${addMode === "pick" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                {isObserverTeam ? "Pick from observers" : "Pick from students"}
              </button>
              <button
                type="button"
                onClick={() => setAddMode("new")}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${addMode === "new" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                {isObserverTeam ? "New observer" : "New student"}
              </button>
            </div>

            <button
              type="button"
              onClick={() => { setAdding(false); setStudentSearch("") }}
              className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              title="Cancel"
            >
              <X size={14} />
            </button>
          </div>

          {addMode === "pick" ? (
            <div className="flex flex-col gap-2">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder={isObserverTeam ? "Search observers by name or email…" : "Search students by name or email…"}
                  className="w-full h-9 pl-8 pr-3 border border-border bg-background text-foreground rounded-lg text-sm focus:outline-none focus:border-primary transition-colors"
                  autoFocus
                />
              </div>

              {isSearchingStudents ? (
                <div className="p-3 text-center text-xs text-muted-foreground">
                  {isObserverTeam ? "Searching observers…" : "Searching students…"}
                </div>
              ) : candidateStudents.length === 0 ? (
                <div className="p-3 text-center text-xs text-muted-foreground bg-muted/30 rounded-lg border border-border/50">
                  {studentSearch
                    ? (isObserverTeam ? "No matching observers found." : "No matching students found.")
                    : (isObserverTeam ? "No available observers to add." : "No available students to add.")}
                </div>
              ) : (
                <div className="flex flex-col gap-1 max-h-48 overflow-y-auto border border-border rounded-xl p-1 bg-background/50">
                  {candidateStudents.slice(0, 30).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-muted/70 transition-colors gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-medium text-foreground">{s.full_name}</span>
                          {s.is_observer && (
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                              Observer
                            </span>
                          )}
                          {s.team_name && (
                            <span className="text-[10px] text-muted-foreground">
                              (in {s.team_name})
                            </span>
                          )}
                        </div>
                        <p className="text-muted-foreground truncate text-[11px]">{s.email}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => addExistingMemberMutation.mutate(s.id)}
                        disabled={addExistingMemberMutation.isPending}
                        className="h-7 px-2.5 bg-primary text-primary-foreground rounded-md text-xs font-medium hover:opacity-90 transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        {addExistingMemberMutation.isPending ? "Adding…" : "Add"}
                      </button>
                    </div>
                  ))}
                  {candidateStudents.length > 30 && (
                    <p className="text-[11px] text-center text-muted-foreground py-1">
                      Showing first 30 matches — type to narrow search
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-end gap-2 flex-wrap">
                <Field label="Name">
                  <input
                    value={memberName} onChange={(e) => setMemberName(e.target.value)}
                    className="w-40 h-9 px-2 border border-border bg-card text-foreground rounded-lg text-sm focus:outline-none focus:border-primary"
                  />
                </Field>
                <Field label="Email">
                  <input
                    value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} type="email"
                    className="w-56 h-9 px-2 border border-border bg-card text-foreground rounded-lg text-sm focus:outline-none focus:border-primary"
                  />
                </Field>
                <button
                  onClick={() => addMemberMutation.mutate()}
                  disabled={addMemberMutation.isPending || !memberName.trim() || !memberEmail.trim()}
                  className="h-9 px-3 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {addMemberMutation.isPending ? "Adding…" : "Add"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox" checked={memberSendWelcomeEmail}
                    onChange={(e) => setMemberSendWelcomeEmail(e.target.checked)}
                  />
                  Send LMS onboarding mail
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox" checked={memberSendTicketEmail}
                    onChange={(e) => setMemberSendTicketEmail(e.target.checked)}
                  />
                  Send Ticket
                </label>
              </div>
              {(memberSendWelcomeEmail || memberSendTicketEmail) && (
                <CcRecipientsPicker
                  cohortId={cohortId}
                  selectedIds={memberCcUserIds}
                  onChangeIds={setMemberCcUserIds}
                  ccMode={memberCcMode}
                  onChangeMode={setMemberCcMode}
                  allowPerEmail={memberSendTicketEmail}
                  compact
                />
              )}
            </div>
          )}
        </div>
      ) : (
        <button
          onClick={() => { setAdding(true); setAddMode("pick") }}
          className="self-start flex items-center gap-1.5 text-xs font-medium text-primary hover:opacity-80 pt-1 border-t border-border/50 w-full justify-start cursor-pointer"
        >
          <UserPlus size={13} /> {isObserverTeam ? "Add observer" : "Add member"}
        </button>
      )}
      <TeamCheckpointGates teamId={team.id} cohortId={cohortId} />
      {profileUserId && (
        <UserProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />
      )}
    </div>
  )
}

/* ================================================================== */
/* Rubric                                                               */
/* ================================================================== */
export function RubricTab({ cohortId }: { cohortId: string }) {
  const toast = useToast()
  const { data: rubric, isLoading } = useQuery<CompetitionRubric | null>({
    queryKey: ["competitions-rubric", cohortId],
    queryFn: () => getCohortRubricApi(cohortId).catch((e) => {
      if (e?.response?.status === 404) return null
      throw e
    }),
  })

  interface RubricSubForm { key: string; label: string; max_points: number }
  interface RubricCriterionForm {
    key: string; label: string; max_points: number
    scored_by: "judge" | "operations"; sub_criteria: RubricSubForm[]
  }

  const [name, setName] = useState("")
  const [criteria, setCriteria] = useState<RubricCriterionForm[]>([])
  // Which criteria are expanded to show their sub-criteria editor.
  const [expanded, setExpanded] = useState<Set<number>>(new Set())

  useEffect(() => {
    setName(rubric?.name ?? "Competition Rubric")
    setCriteria(
      rubric?.criteria.map((c) => ({
        key: c.key,
        label: c.label,
        max_points: c.max_points,
        scored_by: c.scored_by === "operations" ? "operations" : "judge",
        sub_criteria: (c.sub_criteria ?? []).map((s) => ({
          key: s.key, label: s.label, max_points: s.max_points,
        })),
      })) ?? [],
    )
    setExpanded(new Set())
  }, [rubric])

  const queryClient = useQueryClient()
  const saveMutation = useMutation({
    mutationFn: () => putCohortRubricApi(cohortId, {
      name,
      criteria: criteria.map((c) => ({
        key: c.key.trim(),
        label: c.label.trim(),
        max_points: Number(c.max_points) || 0,
        scored_by: c.scored_by,
        sub_criteria: c.sub_criteria.map((s) => ({
          key: s.key.trim(), label: s.label.trim(), max_points: Number(s.max_points) || 0,
        })),
      })),
    }),
    onSuccess: () => {
      toast.success("Rubric saved for this cohort")
      queryClient.invalidateQueries({ queryKey: ["competitions-rubric", cohortId] })
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to save rubric")),
  })

  if (isLoading) return <Spinner />

  const total = criteria.reduce((sum, c) => sum + (Number(c.max_points) || 0), 0)
  const judgeTotal = criteria
    .filter((c) => c.scored_by === "judge")
    .reduce((sum, c) => sum + (Number(c.max_points) || 0), 0)
  const operationsTotal = total - judgeTotal
  const subSum = (c: RubricCriterionForm) =>
    c.sub_criteria.reduce((sum, s) => sum + (Number(s.max_points) || 0), 0)
  const subKeys = (c: RubricCriterionForm, skip?: number) => {
    const keys = c.sub_criteria.map((s) => s.key.trim()).filter(Boolean)
    if (skip !== undefined) keys.splice(skip, 1)
    return keys
  }
  const criterionInvalid = (c: RubricCriterionForm) => {
    if (!c.key.trim() || !c.label.trim()) return true
    if (c.sub_criteria.length > 0) {
      if (subSum(c) !== (Number(c.max_points) || 0)) return true
      if (c.sub_criteria.some((s) => !s.key.trim() || !s.label.trim())) return true
      const keys = c.sub_criteria.map((s) => s.key.trim()).filter(Boolean)
      if (new Set(keys).size !== keys.length) return true
    }
    return false
  }
  const anyInvalid = criteria.some(criterionInvalid)

  const toggleExpanded = (i: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <Field label="Rubric name">
        <input
          value={name} onChange={(e) => setName(e.target.value)}
          className="w-full h-10 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
        />
      </Field>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <label className="text-xs text-muted-foreground font-medium uppercase tracking-wider">
            Criteria · Judge {judgeTotal} pts · Operations {operationsTotal} pts · Total {total} pts
          </label>
          <button
            onClick={() => setCriteria((c) => [...c, { key: `criterion_${c.length + 1}`, label: "", max_points: 10, scored_by: "judge", sub_criteria: [] }])}
            className="flex items-center gap-1 text-xs font-medium text-primary hover:opacity-80"
          >
            <Plus size={12} /> Add criterion
          </button>
        </div>
        {criteria.map((c, i) => {
          const isOperations = c.scored_by === "operations"
          const hasSubs = c.sub_criteria.length > 0
          const sum = subSum(c)
          const sumMismatch = hasSubs && sum !== (Number(c.max_points) || 0)
          return (
            <div key={i} className={`border rounded-xl overflow-hidden ${isOperations ? "border-foreground/25 bg-foreground/[0.04]" : "border-border bg-card"}`}>
              <div className="flex flex-wrap items-center gap-2 p-2">
                <input
                  value={c.key} placeholder="key"
                  onChange={(e) => setCriteria((cs) => cs.map((x, j) => j === i ? { ...x, key: e.target.value } : x))}
                  className="w-28 shrink-0 h-9 px-2 border border-border bg-background text-foreground rounded-lg text-xs font-mono focus:outline-none focus:border-primary"
                />
                <input
                  value={c.label} placeholder="Label"
                  onChange={(e) => setCriteria((cs) => cs.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                  className="flex-1 min-w-[140px] h-9 px-2 border border-border bg-background text-foreground rounded-lg text-sm focus:outline-none focus:border-primary"
                />
                <input
                  value={c.max_points} type="number" min={0}
                  onChange={(e) => setCriteria((cs) => cs.map((x, j) => j === i ? { ...x, max_points: Number(e.target.value) } : x))}
                  className="w-20 shrink-0 h-9 px-2 border border-border bg-background text-foreground rounded-lg text-sm focus:outline-none focus:border-primary"
                />
                {/* Grader toggle — who scores this criterion. Sub-criteria always inherit it. */}
                <div className="flex rounded-lg border border-border overflow-hidden shrink-0" title="Who grades this criterion">
                  {(["judge", "operations"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setCriteria((cs) => cs.map((x, j) => j === i ? { ...x, scored_by: g } : x))}
                      className={`h-9 px-2.5 text-xs font-medium transition-colors ${c.scored_by === g
                        ? g === "operations"
                          ? "bg-foreground text-background"
                          : "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                        }`}
                    >
                      {g === "judge" ? "Judge" : "Operations"}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => toggleExpanded(i)}
                  title={hasSubs ? "Edit sub-criteria" : "Add sub-criteria"}
                  className={`h-9 px-2 rounded-lg text-xs font-medium border transition-colors ${hasSubs ? "border-primary/40 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                >
                  {hasSubs ? `Subs (${c.sub_criteria.length})` : "+ Subs"}
                </button>
                <button
                  onClick={() => setCriteria((cs) => cs.filter((_, j) => j !== i))}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              {expanded.has(i) && (
                <div className="px-3 pb-3 pt-1 flex flex-col gap-1.5 border-t border-border/50">
                  {sumMismatch && (
                    <p className="text-[11px] text-red-600 dark:text-red-400 font-medium pt-1.5">
                      Sub-points must sum to {c.max_points}.
                    </p>
                  )}
                  {c.sub_criteria.map((s, si) => {
                    const dup = s.key.trim() && subKeys(c, si).includes(s.key.trim())
                    return (
                      <div key={si} className="flex flex-wrap items-center gap-2 pl-4">
                        <span className="text-muted-foreground text-xs w-4 shrink-0">↳</span>
                        <input
                          value={s.key} placeholder="key"
                          onChange={(e) => setCriteria((cs) => cs.map((x, j) =>
                            j === i ? { ...x, sub_criteria: x.sub_criteria.map((y, k) => k === si ? { ...y, key: e.target.value } : y) } : x))}
                          className={`w-28 shrink-0 h-8 px-2 border bg-background text-foreground rounded-lg text-xs font-mono focus:outline-none focus:border-primary ${dup ? "border-red-400 dark:border-red-700" : "border-border"
                            }`}
                        />
                        <input
                          value={s.label} placeholder="Label"
                          onChange={(e) => setCriteria((cs) => cs.map((x, j) =>
                            j === i ? { ...x, sub_criteria: x.sub_criteria.map((y, k) => k === si ? { ...y, label: e.target.value } : y) } : x))}
                          className="flex-1 min-w-[140px] h-8 px-2 border border-border bg-background text-foreground rounded-lg text-xs focus:outline-none focus:border-primary"
                        />
                        <input
                          value={s.max_points} type="number" min={0}
                          onChange={(e) => setCriteria((cs) => cs.map((x, j) =>
                            j === i ? { ...x, sub_criteria: x.sub_criteria.map((y, k) => k === si ? { ...y, max_points: Number(e.target.value) } : y) } : x))}
                          className="w-20 shrink-0 h-8 px-2 border border-border bg-background text-foreground rounded-lg text-xs focus:outline-none focus:border-primary"
                        />
                        <button
                          onClick={() => setCriteria((cs) => cs.map((x, j) =>
                            j === i ? { ...x, sub_criteria: x.sub_criteria.filter((_, k) => k !== si) } : x))}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )
                  })}
                  <button
                    onClick={() => setCriteria((cs) => cs.map((x, j) =>
                      j === i ? { ...x, sub_criteria: [...x.sub_criteria, { key: `sub_${x.sub_criteria.length + 1}`, label: "", max_points: 5 }] } : x))}
                    className="self-start flex items-center gap-1 text-xs font-medium text-primary hover:opacity-80 pl-8"
                  >
                    <Plus size={12} /> Add sub-criterion
                  </button>
                </div>
              )}
            </div>
          )
        })}
        {criteria.length === 0 && (
          <p className="text-xs text-muted-foreground">No criteria yet — add at least one before judges can score.</p>
        )}
      </div>

      <button
        onClick={() => saveMutation.mutate()}
        disabled={saveMutation.isPending || anyInvalid}
        title={anyInvalid ? "Fix highlighted criteria first (empty fields, duplicate sub-keys, or sub-points not summing to the parent max)" : undefined}
        className="self-start h-10 px-4 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50"
      >
        {saveMutation.isPending ? "Saving…" : "Save rubric"}
      </button>
    </div>
  )
}

/* ================================================================== */
/* Judges                                                               */
/* ================================================================== */
export function JudgesTab({ cohortId }: { cohortId: string }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const isOrgSurface =
    typeof window !== "undefined" && window.location.pathname.startsWith("/organization")
  const { data: judges = [], isLoading } = useQuery<CompetitionJudgeProgress[]>({
    queryKey: ["competitions-judges", cohortId],
    queryFn: () => getCohortJudgesApi(cohortId),
  })

  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [sendJudgeEmail, setSendJudgeEmail] = useState(true)
  const [staffQuery, setStaffQuery] = useState("")
  const { data: staffOptions = [] } = useQuery<StaffOption[]>({
    queryKey: ["staff-search-for-judge", staffQuery],
    queryFn: () => searchStaffApi({ q: staffQuery.trim() }),
    enabled: !isOrgSurface && staffQuery.trim().length >= 2,
  })
  const { data: orgTeam = [] } = useQuery<OrgTeamMember[]>({
    queryKey: ["org-team-members", cohortId],
    queryFn: () => getOrganizationTeamApi({ cohort_id: cohortId }),
    enabled: isOrgSurface,
  })
  const alreadyJudging = new Set(judges.map((j) => j.email))
  const orgJudgeCandidates = orgTeam.filter(
    (m) => memberOrgRoles(m).includes("judge") && !alreadyJudging.has(m.email),
  )

  const invalidateJudges = () => {
    void queryClient.invalidateQueries({ queryKey: ["competitions-judges", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["org-cohort-staff", cohortId] })
    void queryClient.invalidateQueries({ queryKey: ["org-team-members", cohortId] })
  }

  const inviteMutation = useMutation({
    mutationFn: (override?: { name: string; email: string }) =>
      inviteCohortJudgeApi(cohortId, {
        name: (override?.name ?? name).trim(),
        email: (override?.email ?? email).trim(),
        send_email: sendJudgeEmail,
      }),
    onSuccess: () => {
      toast.success("Judge added")
      setName(""); setEmail(""); setStaffQuery(""); setSendJudgeEmail(true)
      invalidateJudges()
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to add judge")),
  })
  const revokeMutation = useMutation({
    mutationFn: (userId: string) => revokeCohortJudgeApi(cohortId, userId),
    onSuccess: () => invalidateJudges(),
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to remove judge")),
  })
  const resendOnboardingMutation = useMutation({
    mutationFn: (userId: string) => resendJudgeOnboardingEmailApi(cohortId, userId),
    onSuccess: (res) => {
      if (res.sent) {
        toast.success("Onboarding email sent")
        queryClient.invalidateQueries({ queryKey: ["competitions-judges", cohortId] })
      } else {
        toast.error("Send failed — check SMTP")
      }
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to send onboarding email")),
  })

  if (isLoading) return <Spinner />

  return (
    <div className="flex flex-col gap-6 max-w-2xl lg:max-w-none lg:grid lg:grid-cols-2 lg:items-start">
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 flex flex-col gap-4 min-w-0">
        <h3 className="text-sm font-bold text-foreground">Add a Judge</h3>

        {isOrgSurface ? (
          <div className="flex flex-col gap-2">
            <Field label="Assign an organization judge">
              <div className="flex items-center gap-2">
                <SearchableSelect
                  value=""
                  onChange={(val) => {
                    const picked = orgJudgeCandidates.find((m) => m.id === val)
                    if (picked) {
                      inviteMutation.mutate({ name: picked.full_name, email: picked.email })
                    }
                  }}
                  placeholder={
                    orgJudgeCandidates.length === 0
                      ? "No unassigned judges on org team — invite below"
                      : "Pick an org judge to assign..."
                  }
                  searchPlaceholder="Search org judge..."
                  className="w-full bg-background"
                  options={orgJudgeCandidates.map((m) => ({
                    value: m.id,
                    label: m.full_name,
                    sublabel: m.email,
                  }))}
                />
              </div>
            </Field>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Field label="Add an existing staff account">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={staffQuery} onChange={(e) => setStaffQuery(e.target.value)}
                  placeholder="Search staff by name or email…"
                  className="w-full h-10 pl-9 pr-3 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
                />
              </div>
            </Field>
            {staffQuery.trim().length >= 2 && (
              <div className="flex flex-col gap-1 border border-border rounded-xl p-1.5 bg-background max-h-56 overflow-y-auto">
                {staffOptions.length === 0 ? (
                  <p className="text-xs text-muted-foreground px-2 py-1.5">No matching staff account.</p>
                ) : (
                  staffOptions.map((u) => {
                    const already = alreadyJudging.has(u.email)
                    return (
                      <button
                        key={u.id}
                        type="button"
                        disabled={already}
                        onClick={() => { setName(u.full_name); setEmail(u.email); setStaffQuery("") }}
                        className="flex items-center justify-between text-left px-2.5 py-2 rounded-lg text-sm hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed gap-2 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-foreground font-medium truncate text-sm">{u.full_name}</p>
                          <p className="text-muted-foreground text-xs truncate">{u.email}</p>
                        </div>
                        {already && <span className="text-xs text-muted-foreground shrink-0 font-medium">Already judging</span>}
                      </button>
                    )
                  })
                )}
              </div>
            )}
          </div>
        )}

        <div className="relative flex items-center my-0.5">
          <div className="flex-grow border-t border-border" />
          <span className="flex-shrink mx-3 text-[11px] text-muted-foreground uppercase tracking-wider font-semibold">
            or add someone new
          </span>
          <div className="flex-grow border-t border-border" />
        </div>

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Name">
              <input
                value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr. Amina Al Suwaidi"
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
            <Field label="Email">
              <input
                value={email} onChange={(e) => setEmail(e.target.value)} placeholder="amina@example.com" type="email"
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </Field>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sendJudgeEmail}
                onChange={(e) => setSendJudgeEmail(e.target.checked)}
                className="rounded border-border"
              />
              <span>Send onboarding invite email</span>
            </label>

            <button
              type="button"
              onClick={() => inviteMutation.mutate(undefined)}
              disabled={inviteMutation.isPending || !name.trim() || !email.trim()}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 h-10 px-5 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              <UserPlus size={15} /> {inviteMutation.isPending ? "Adding…" : "Add as judge"}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">
            Assigned Judges {judges.length > 0 && `(${judges.length})`}
          </h3>
        </div>

        {judges.length === 0 ? (
          <EmptyState title="No judges yet" hint="Invite a judge above to get started." />
        ) : (
          <div className="flex flex-col gap-2">
            {judges.map((j) => (
              <div
                key={j.user_id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-card border border-border rounded-2xl gap-3 hover:border-border/80 transition-all"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-foreground truncate">{j.full_name}</p>
                    {j.onboarding_sent ? (
                      <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-400">
                        Onboarding sent
                      </span>
                    ) : (
                      <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
                        No onboarding email
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{j.email}</p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-border/40">
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {j.scored_count} / {j.team_count} teams scored
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => resendOnboardingMutation.mutate(j.user_id)}
                      disabled={resendOnboardingMutation.isPending}
                      className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors disabled:opacity-50 cursor-pointer"
                      title={j.onboarding_sent ? "Resend onboarding email" : "Send onboarding email"}
                      aria-label="Send onboarding email"
                    >
                      <Mail size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => { if (confirm(`Remove ${j.full_name} from this cohort's judges?`)) revokeMutation.mutate(j.user_id) }}
                      className="p-2 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors cursor-pointer"
                      title="Remove judge"
                      aria-label="Remove judge"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ================================================================== */
/* Results                                                              */
/* ================================================================== */
export function ResultsTab({
  cohortId,
  cohortName,
  programId,
}: {
  cohortId: string
  cohortName: string
  programId: string
  onOpenCertificates?: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [toCohortId, setToCohortId] = useState("")
  const [sendTicketOnAdvance, setSendTicketOnAdvance] = useState(true)
  const [sendWelcomeOnAdvance, setSendWelcomeOnAdvance] = useState(true)
  const [attachExcuseOnAdvance, setAttachExcuseOnAdvance] = useState(false)
  const [advanceCcUserIds, setAdvanceCcUserIds] = useState<string[]>([])
  const [advanceCcMode, setAdvanceCcMode] = useState<CcMode>("summary")
  // Mission carry-over (2026-12) — opt-in, and only visible when the
  // source cohort actually has a mission_summary step (see the
  // advance-options query below).
  const [copyMissionOnAdvance, setCopyMissionOnAdvance] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportingDetailed, setExportingDetailed] = useState(false)

  const [mode, setMode] = useState<"participant" | "observer" | "all">("participant")
  const { data: board = [], isLoading } = useQuery<CompetitionLeaderboardRow[]>({
    queryKey: ["competitions-leaderboard", cohortId, mode],
    queryFn: () => getCohortLeaderboardApi(cohortId, mode),
  })
  const { data: siblingCohorts = [] } = useQuery<Cohort[]>({
    queryKey: ["sessions-cohorts", programId],
    queryFn: () => getCohortsApi(programId),
  })
  const advanceTargets = siblingCohorts.filter((c) => c.id !== cohortId)

  const { data: advanceOptions } = useQuery({
    queryKey: ["competitions-advance-options", cohortId],
    queryFn: () => getCohortAdvanceOptionsApi(cohortId),
    enabled: !!cohortId,
  })
  const hasMissionSummaryStep = advanceOptions?.has_mission_summary_step ?? false

  const { data: publication } = useQuery<CompetitionPublication>({
    queryKey: ["competitions-publication", cohortId],
    queryFn: () => getCohortPublicationApi(cohortId),
  })
  const isPublished = publication?.published ?? false

  const invalidatePublication = () => {
    queryClient.invalidateQueries({ queryKey: ["competitions-publication", cohortId] })
    queryClient.invalidateQueries({ queryKey: ["competitions-leaderboard", cohortId] })
  }
  const unpublishMutation = useMutation({
    mutationFn: () => unpublishCohortResultsApi(cohortId),
    onSuccess: () => { toast.success("Results unpublished — judges can score again"); invalidatePublication() },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to unpublish results")),
  })
  const [excuseModalTeam, setExcuseModalTeam] = useState<{ id: string; name: string } | null>(null)
  const [advanceExcuseModalOpen, setAdvanceExcuseModalOpen] = useState(false)

  // Current cohort's excuse letter config (to gate Excuse Letter download on current teams)
  const { data: currentCohortTemplate } = useQuery({
    queryKey: ["competitions-excuse-template", cohortId],
    queryFn: () => getCohortExcuseLetterTemplateApi(cohortId),
    enabled: !!cohortId,
  })

  // Target cohort's excuse letter config (to gate Attach Excuse Letter checkbox on advance)
  const { data: targetCohortTemplate } = useQuery({
    queryKey: ["competitions-excuse-template", toCohortId],
    queryFn: () => getCohortExcuseLetterTemplateApi(toCohortId),
    enabled: !!toCohortId,
  })

  const advanceMutation = useMutation({
    mutationFn: (advanceOpts: {
      mode?: "team" | "individual" | "both"
      overrides?: ExcuseLetterConfig
      saveAsDefault?: boolean
    } | void) => advanceCohortTeamsApi(cohortId, {
      team_ids: [...selected], to_cohort_id: toCohortId,
      send_ticket_email: sendTicketOnAdvance, send_welcome_email: sendWelcomeOnAdvance,
      attach_excuse_letter: attachExcuseOnAdvance,
      excuse_letter_mode: advanceOpts?.mode || "team",
      excuse_letter_overrides: advanceOpts?.overrides,
      save_letter_config_as_default: advanceOpts?.saveAsDefault,
      copy_mission_summary: copyMissionOnAdvance,
      cc_user_ids: advanceCcUserIds.length > 0 ? advanceCcUserIds : undefined,
      cc_mode: advanceCcUserIds.length > 0 ? advanceCcMode : undefined,
    }),
    onSuccess: (results) => {
      const targetName = advanceTargets.find((c) => c.id === toCohortId)?.name ?? "the next stage"
      toast.success(`Advanced ${results.length} team(s) to ${targetName}`)
      setSelected(new Set())
      setToCohortId("")
      setSendTicketOnAdvance(true)
      setSendWelcomeOnAdvance(true)
      setAttachExcuseOnAdvance(false)
      setCopyMissionOnAdvance(false)
      setAdvanceCcUserIds([])
      setAdvanceCcMode("summary")
      setAdvanceExcuseModalOpen(false)
    },
    onError: (e: any) => toast.error(getErrorMessage(e, "Failed to advance teams")),
  })

  const handleDownloadExcuseLetter = (teamId: string, teamName: string) => {
    setExcuseModalTeam({ id: teamId, name: teamName })
  }

  const handleAdvanceClick = () => {
    if (attachExcuseOnAdvance && targetCohortTemplate?.enabled) {
      setAdvanceExcuseModalOpen(true)
    } else {
      advanceMutation.mutate()
    }
  }

  const [breakdownTeamId, setBreakdownTeamId] = useState<string | null>(null)
  const [overrideTeam, setOverrideTeam] = useState<CompetitionLeaderboardRow | null>(null)
  const [gradingTeam, setGradingTeam] = useState<CompetitionLeaderboardRow | null>(null)
  const [publishModalOpen, setPublishModalOpen] = useState(false)
  const [publishModalMode, setPublishModalMode] = useState<"publish" | "edit">("publish")

  // Rubric for the operations grading modal (which criteria are
  // operations-graded and whether they have sub-criteria).
  const { data: rubric = null } = useQuery<CompetitionRubric | null>({
    queryKey: ["competitions-rubric", cohortId],
    queryFn: () => getCohortRubricApi(cohortId).catch((e: any) => {
      if (e?.response?.status === 404) return null
      throw e
    }),
    enabled: !!cohortId,
  })

  if (isLoading) return <Spinner />

  const toggleTeam = (teamId: string) => {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(teamId)) next.delete(teamId); else next.add(teamId)
      return next
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap">
        <span
          className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${isPublished ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            }`}
        >
          <Trophy size={12} />
          {isPublished
            ? `Published${publication?.published_at ? ` · ${new Date(publication.published_at).toLocaleDateString()}` : ""}`
            : "Not published"}
        </span>
        {isPublished ? (
          <>
            <button
              onClick={() => {
                setPublishModalMode("edit")
                setPublishModalOpen(true)
              }}
              className="flex items-center gap-1.5 h-9 px-3.5 border border-border rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors cursor-pointer"
              title="Edit which results, scores, and comments are visible to students"
            >
              <Eye size={14} className="text-primary" /> Edit visibility
            </button>
            <button
              onClick={() => {
                if (confirm("Are you sure you want to unpublish these results? Scoring will be reopened.")) {
                  unpublishMutation.mutate()
                }
              }}
              disabled={unpublishMutation.isPending}
              className="h-9 px-3.5 border border-border rounded-xl text-sm font-medium text-muted-foreground hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {unpublishMutation.isPending ? "Unpublishing…" : "Unpublish"}
            </button>
          </>
        ) : (
          <button
            onClick={() => {
              setPublishModalMode("publish")
              setPublishModalOpen(true)
            }}
            className="h-9 px-4 rounded-xl text-sm font-medium transition-colors bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
          >
            Publish results
          </button>
        )}
        <div className="flex items-center p-1 bg-muted/60 border border-border/80 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => setMode("participant")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "participant" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Students
          </button>
          <button
            type="button"
            onClick={() => setMode("observer")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "observer" ? "bg-background text-indigo-600 dark:text-indigo-400 shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            Observers
          </button>
          <button
            type="button"
            onClick={() => setMode("all")}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${mode === "all" ? "bg-background text-foreground shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
          >
            All
          </button>
        </div>
        <button
          onClick={async () => {
            setExporting(true)
            try {
              await downloadCohortResultsWorkbookApi(cohortId, cohortName)
            } catch (e: any) {
              toast.error(getErrorMessage(e, "Failed to export results"))
            } finally {
              setExporting(false)
            }
          }}
          disabled={exporting}
          title="Summary workbook: Scores sheet (every judge's score, Judges Avg, operations breakdown, timing, Total Score and Z-Score) + Submissions sheet"
          className="flex items-center gap-1.5 h-9 px-4 border border-border rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          <Download size={14} /> {exporting ? "Exporting…" : "Export summary"}
        </button>
        <button
          onClick={async () => {
            setExportingDetailed(true)
            try {
              await downloadCohortDetailedResultsWorkbookApi(cohortId, cohortName)
            } catch (e: any) {
              toast.error(getErrorMessage(e, "Failed to export detailed results"))
            } finally {
              setExportingDetailed(false)
            }
          }}
          disabled={exportingDetailed}
          title="Detailed workbook: one row per Team × Judge with every criterion & sub-criterion score, comments, bonus points, judge notes, operations breakdown, timing, Total Score and Z-Score"
          className="flex items-center gap-1.5 h-9 px-4 border border-border rounded-xl text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
        >
          <Download size={14} /> {exportingDetailed ? "Exporting…" : "Export detailed"}
        </button>
      </div>

      {advanceTargets.length > 0 ? (
        <div className="flex items-center gap-2 p-3 bg-card border border-border rounded-xl flex-wrap">
          <span className="text-sm text-foreground font-medium">
            {selected.size > 0 ? `${selected.size} team(s) selected` : "Select teams below to advance"}
          </span>
          <SearchableSelect
            value={toCohortId}
            onChange={(val) => {
              setToCohortId(val)
              setAttachExcuseOnAdvance(false)
            }}
            placeholder="Advance to..."
            searchPlaceholder="Search target cohort..."
            size="sm"
            className="min-w-[180px]"
            options={[
              { value: "", label: "Advance to..." },
              ...advanceTargets.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={sendWelcomeOnAdvance}
              onChange={(e) => setSendWelcomeOnAdvance(e.target.checked)}
            />
            Send LMS onboarding mail
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox" checked={sendTicketOnAdvance}
              onChange={(e) => setSendTicketOnAdvance(e.target.checked)}
            />
            Send Ticket
          </label>
          {toCohortId && targetCohortTemplate?.enabled && (
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
              <input
                type="checkbox" checked={attachExcuseOnAdvance}
                onChange={(e) => setAttachExcuseOnAdvance(e.target.checked)}
              />
              Attach Excuse Letter
            </label>
          )}
          {toCohortId && hasMissionSummaryStep && (
            <label
              className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none"
              title="Copy each team's mission title and summary onto its team in the next stage"
            >
              <input
                type="checkbox" checked={copyMissionOnAdvance}
                onChange={(e) => setCopyMissionOnAdvance(e.target.checked)}
              />
              Carry over mission title &amp; summary
            </label>
          )}
          <CcRecipientsPicker
            cohortId={cohortId}
            selectedIds={advanceCcUserIds}
            onChangeIds={setAdvanceCcUserIds}
            ccMode={advanceCcMode}
            onChangeMode={setAdvanceCcMode}
            allowPerEmail
            compact
          />
          <button
            type="button"
            onClick={handleAdvanceClick}
            disabled={advanceMutation.isPending || selected.size === 0 || !toCohortId}
            className="h-9 px-4 bg-primary text-primary-foreground rounded-xl text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {advanceMutation.isPending ? "Advancing…" : "Advance selected teams"}
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between p-3 bg-card border border-dashed border-border rounded-xl">
          <p className="text-xs text-muted-foreground">
            No other cohort exists yet under this program to advance teams into — create one (e.g. a Finalist
            stage) on the Cohorts page first, and this control appears here.
          </p>
        </div>
      )}

      <LeaderboardTable
        rows={board}
        selected={selected}
        onToggle={toggleTeam}
        onInspectTeam={(teamId) => setBreakdownTeamId(teamId)}
        onEditTiming={(team) => setOverrideTeam(team)}
        hasOperationsCriteria={(rubric?.criteria ?? []).some((c) => (c.scored_by ?? "judge") === "operations")}
        onGradeOperations={(team) => setGradingTeam(team)}
        onDownloadExcuseLetter={currentCohortTemplate?.enabled ? handleDownloadExcuseLetter : undefined}
        mode={mode}
      />

      <TeamScoreBreakdownModal
        cohortId={cohortId}
        teamId={breakdownTeamId}
        open={!!breakdownTeamId}
        onClose={() => setBreakdownTeamId(null)}
      />

      <TimingOverrideModal
        cohortId={cohortId}
        team={overrideTeam}
        open={!!overrideTeam}
        onClose={() => setOverrideTeam(null)}
      />

      <TeamOperationsScoreModal
        cohortId={cohortId}
        team={gradingTeam}
        rubric={rubric}
        open={!!gradingTeam}
        onClose={() => setGradingTeam(null)}
      />

      <PublishResultsModal
        cohortId={cohortId}
        open={publishModalOpen}
        onClose={() => setPublishModalOpen(false)}
        isPublished={publishModalMode === "edit"}
        currentSettings={publication?.visibility_settings}
      />

      <ExcuseLetterModal
        cohortId={cohortId}
        open={!!excuseModalTeam}
        onClose={() => setExcuseModalTeam(null)}
        team={excuseModalTeam}
      />

      <ExcuseLetterModal
        cohortId={toCohortId || cohortId}
        open={advanceExcuseModalOpen}
        onClose={() => setAdvanceExcuseModalOpen(false)}
        advanceContext={{
          toCohortId,
          toCohortName: advanceTargets.find((c) => c.id === toCohortId)?.name ?? "the next stage",
          teamCount: selected.size,
          isPending: advanceMutation.isPending,
          onConfirm: (options) => advanceMutation.mutate(options),
        }}
      />
    </div>
  )
}

function LeaderboardTable({
  rows,
  selected,
  onToggle,
  onInspectTeam,
  onEditTiming,
  hasOperationsCriteria,
  onGradeOperations,
  onDownloadExcuseLetter,
  mode,
}: {
  rows: CompetitionLeaderboardRow[]
  selected?: Set<string>
  onToggle?: (teamId: string) => void
  onInspectTeam?: (teamId: string) => void
  onEditTiming?: (team: CompetitionLeaderboardRow) => void
  hasOperationsCriteria?: boolean
  onGradeOperations?: (team: CompetitionLeaderboardRow) => void
  onDownloadExcuseLetter?: (teamId: string, teamName: string) => void
  mode?: "participant" | "observer" | "all"
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title={mode === "observer" ? "No observer teams yet" : mode === "participant" ? "No student teams yet" : "No teams yet"}
        hint={
          mode === "observer"
            ? "Observer sandbox teams will appear here once scored."
            : mode === "participant"
              ? "Student teams appear here once they're formed and scored for this cohort. Switch to Observers to see observer teams."
              : "Teams appear here once they're formed and scored for this cohort."
        }
      />
    )
  }
  const hasTournamentPoints = rows.some((r) => (r.tournament_points ?? 0) !== 0)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground uppercase tracking-wider border-b border-border">
            {onToggle && <th className="py-2 pr-3 w-8" />}
            <th className="py-2 pr-3">Rank</th>
            <th className="py-2 pr-3">Team</th>
            <th className="py-2 pr-3">Final Score</th>
            <th className="py-2 pr-3">Rubric Score</th>
            <th className="py-2 pr-3">Operations</th>
            {hasTournamentPoints && <th className="py-2 pr-3">Tournament</th>}
            <th className="py-2 pr-3">Timing Adj.</th>
            <th className="py-2 pr-3">Per Judge</th>
            <th className="py-2 pr-3 text-right">Inspection</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.team_id} className="border-b border-border/50 hover:bg-muted/15 transition-colors">
              {onToggle && (
                <td className="py-2 pr-3 align-top">
                  <input
                    type="checkbox" checked={selected?.has(r.team_id) ?? false}
                    onChange={() => onToggle(r.team_id)}
                  />
                </td>
              )}
              <td className="py-2 pr-3 font-semibold tabular-nums align-top">{r.rank}</td>
              <td className="py-2 pr-3 text-foreground align-top">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-medium">{r.team_name}</span>
                  {r.is_observer && (
                    <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                      Observer
                    </span>
                  )}
                  {r.qualification && (
                    <span
                      className={`inline-flex items-center text-[10px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 whitespace-nowrap border ${r.qualification.toLowerCase().includes("top 10")
                        ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
                        : r.qualification.toLowerCase().includes("top")
                          ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30"
                          : "bg-muted text-muted-foreground border-border"
                        }`}
                    >
                      {r.qualification}
                    </span>
                  )}
                  {r.advanced_to && (
                    <span
                      title={`Advanced to ${r.advanced_to}`}
                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-1.5 py-0.5 whitespace-nowrap"
                    >
                      <ArrowUpRight size={10} /> Advanced
                    </span>
                  )}
                </div>
                {r.mission_name && r.mission_name.trim() && r.mission_name.trim() !== r.team_name && (
                  <p className="text-xs text-muted-foreground mt-0.5 max-w-[260px]" title={r.mission_summary ?? undefined}>
                    {r.mission_name}
                  </p>
                )}
              </td>
              {/* Final Score */}
              <td className="py-2 pr-3 tabular-nums align-top">
                <div className="flex flex-col">
                  <span className="font-bold text-foreground">{r.score ?? "—"}</span>
                  {r.z_score !== null && r.z_score !== undefined && (
                    <span className="text-xs text-muted-foreground font-normal" title="Standardized Judge Z-Score">
                      Z: {r.z_score > 0 ? `+${r.z_score.toFixed(2)}` : r.z_score.toFixed(2)}
                    </span>
                  )}
                </div>
              </td>
              {/* Rubric Score (pure judge average) */}
              <td className="py-2 pr-3 tabular-nums align-top text-muted-foreground">
                <span>{r.raw_judge_score !== null && r.raw_judge_score !== undefined ? r.raw_judge_score : "—"}</span>
              </td>
              {/* Operations Score & Feedback (clickable to grade or leave feedback) */}
              <td className="py-2 pr-3 align-top">
                {hasOperationsCriteria ? (
                  <button
                    type="button"
                    onClick={() => onGradeOperations?.(r)}
                    title="Grade operations criteria and leave feedback"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full border border-foreground/25 bg-foreground/[0.06] text-foreground transition-transform hover:scale-105 cursor-pointer tabular-nums"
                  >
                    <span>
                      {r.ops_score !== null && r.ops_score !== undefined
                        ? `${r.ops_score}${r.ops_max_points ? ` / ${r.ops_max_points}` : ""}`
                        : "Grade"}
                    </span>
                    {r.ops_criterion_notes ? (
                      <span title={r.ops_criterion_notes} className="inline-flex items-center text-primary">
                        <MessageSquare size={10} />
                      </span>
                    ) : (
                      <Pencil size={10} className="opacity-70" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onGradeOperations?.(r)}
                    title={r.ops_criterion_notes ? `Feedback: ${r.ops_criterion_notes}` : "Add operations comments for this team"}
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border transition-transform hover:scale-105 cursor-pointer ${r.ops_criterion_notes
                      ? "bg-primary/10 text-primary border-primary/30 font-semibold"
                      : "text-muted-foreground hover:text-foreground border-dashed border-border hover:border-primary/40"
                      }`}
                  >
                    {r.ops_criterion_notes ? (
                      <>
                        <MessageSquare size={10} />
                        <span>Commented</span>
                        <Pencil size={9} className="opacity-70 ml-0.5" />
                      </>
                    ) : (
                      <>
                        <Plus size={10} />
                        <span>Add note</span>
                      </>
                    )}
                  </button>
                )}
              </td>
              {/* Tournament Rank Points (clickable to open breakdown) */}
              {hasTournamentPoints && (
                <td className="py-2 pr-3 align-top tabular-nums">
                  {(r.tournament_points ?? 0) !== 0 ? (
                    <button
                      type="button"
                      onClick={() => onInspectTeam?.(r.team_id)}
                      title="Click to inspect tournament rank bonus breakdown"
                      className="inline-flex items-center px-2 py-0.5 rounded-[10px] bg-primary/15 text-primary text-xs font-bold cursor-pointer hover:bg-primary/25 transition-colors"
                    >
                      +{r.tournament_points}
                    </button>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
              )}
              {/* Timing Adjustment (clickable to override) */}
              <td className="py-2 pr-3 align-top">
                <button
                  type="button"
                  onClick={() => onEditTiming?.(r)}
                  title="Click to manually override or inspect timing points"
                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border transition-transform hover:scale-105 cursor-pointer ${(r.timing_adjustment ?? 0) > 0
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                    : (r.timing_adjustment ?? 0) < 0
                      ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                      : "bg-muted text-muted-foreground border-border"
                    }`}
                >
                  <span>
                    {(r.timing_adjustment ?? 0) > 0 ? `+${r.timing_adjustment}` : (r.timing_adjustment ?? 0)}
                  </span>
                  {r.is_timing_override && (
                    <span className="text-[9px] bg-purple-500/20 text-purple-300 px-1 rounded uppercase font-bold">
                      Override
                    </span>
                  )}
                  <Pencil size={10} className="text-muted-foreground hover:text-foreground ml-0.5" />
                </button>
              </td>
              {/* Per Judge chips (clicking opens breakdown) */}
              <td className="py-2 pr-3 align-top">
                {r.judge_scores.length === 0 ? (
                  <span className="text-muted-foreground text-xs">Not scored yet</span>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {r.judge_scores.map((js) => (
                      <button
                        type="button"
                        key={js.judge_user_id}
                        onClick={() => onInspectTeam?.(r.team_id)}
                        title={`Click to inspect ${js.judge_name}'s rubric breakdown and comments`}
                        className="inline-flex items-center gap-1 text-xs bg-muted/60 hover:bg-primary/20 hover:border-primary/40 border border-transparent rounded-full px-2 py-0.5 whitespace-nowrap transition-colors cursor-pointer"
                      >
                        <span className="text-muted-foreground">{js.judge_name}</span>
                        <span className="font-semibold tabular-nums text-foreground">{js.total_points}</span>
                      </button>
                    ))}
                  </div>
                )}
              </td>
              {/* Inspection & Letter buttons */}
              <td className="py-2 pr-3 text-right align-top">
                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                  {onDownloadExcuseLetter && (
                    <button
                      type="button"
                      onClick={() => onDownloadExcuseLetter(r.team_id, r.team_name)}
                      title="Download official University Excuse & Invitation Letter PDF"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <FileText size={12} className="text-emerald-500" />
                      <span>Excuse Letter</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onInspectTeam?.(r.team_id)}
                    title="Inspect criteria breakdown and judge comments"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                  >
                    <Eye size={12} className="text-primary" />
                    <span>Breakdown</span>
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
