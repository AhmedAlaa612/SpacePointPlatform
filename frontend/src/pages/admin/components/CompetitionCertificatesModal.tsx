import { useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Circle,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Mail,
  Plus,
  SendHorizonal,
  X,
} from "lucide-react"
import {
  type CompetitionCertificateRecipient,
  type CompetitionCertificateTeam,
  downloadCompetitionCertificatesApi,
  getCohortCertificateRecipientsApi,
  sendCohortCertificatesApi,
  sendTestCertificateEmailApi,
} from "@/api/competitions"
import { CcRecipientsPicker } from "@/components/ui/CcRecipientsPicker"
import { MultiFilterPopover, type MultiFilterGroup } from "@/components/ui/MultiFilterPopover"
import { SearchableSelect } from "@/components/ui/SearchableSelect"
import { SplitSelectButton } from "@/components/ui/SplitButton"
import { useToast } from "@/components/ui/toast"
import { getErrorMessage } from "@/lib/utils"
import type { CcMode } from "@/types/sessions"
import { CertificateEmailTemplatesModal } from "@/pages/admin/components/CertificateEmailTemplatesModal"
import {
  ProgramCertificateStudioModal,
  type StudioProgramRef,
} from "@/pages/admin/components/ProgramCertificateStudioModal"

interface CompetitionCertificatesModalProps {
  cohortId: string
  cohortName: string
  programName?: string
  program?: StudioProgramRef | null
  open?: boolean
  onClose?: () => void
  embedded?: boolean
  readOnly?: boolean
}

type ViewMode = "students" | "teams"
type MatchMode = "all" | "any"

function matchesProgramCriterion(
  reqDone: number,
  reqTotal: number,
  optDone: number,
  optTotal: number,
  key: string,
): boolean {
  const mandDone = reqTotal > 0 && reqDone >= reqTotal
  const allDone = mandDone && optDone >= optTotal
  if (key === "completed_mandatory") return mandDone
  if (key === "completed_all") return allDone
  if (key === "has_submission") return reqDone >= 1
  return true
}

function evalGlobalRules(checks: boolean[], matchMode: MatchMode): boolean {
  if (checks.length === 0) return true
  return matchMode === "all" ? checks.every(Boolean) : checks.some(Boolean)
}

export function CompetitionCertificatesModal({
  cohortId,
  cohortName,
  programName,
  program = null,
  open = true,
  onClose = () => {},
  embedded = false,
  readOnly = false,
}: CompetitionCertificatesModalProps) {
  const toast = useToast()
  const queryClient = useQueryClient()

  const [view, setView] = useState<ViewMode>("students")
  const [issueKind, setIssueKind] = useState<"individual" | "team">("individual")
  const [search, setSearch] = useState("")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Multi-filter state (with Option C per-option include/exclude + global All/Any match mode)
  const [filterMatchMode, setFilterMatchMode] = useState<MatchMode>("all")
  const [programInc, setProgramInc] = useState<string[]>([])
  const [programExc, setProgramExc] = useState<string[]>([])

  const [cpInc, setCpInc] = useState<string[]>([])
  const [cpExc, setCpExc] = useState<string[]>([])

  const [certInc, setCertInc] = useState<string[]>([])
  const [certExc, setCertExc] = useState<string[]>([])

  const [lockInc, setLockInc] = useState<string[]>([])
  const [lockExc, setLockExc] = useState<string[]>([])

  const [teamInc, setTeamInc] = useState<string[]>([])
  const [teamExc, setTeamExc] = useState<string[]>([])

  const [rankingInc, setRankingInc] = useState<string[]>([])
  const [rankingExc, setRankingExc] = useState<string[]>([])

  const [primaryTemplateOverride, setPrimaryTemplateId] = useState<string | null>(null)
  const [primaryEmailOverride, setPrimaryEmailTemplateId] = useState<string | null>(null)
  const [deliveryMode, setDeliveryMode] = useState<"email" | "publish">("email")
  const [notifyByEmail, setNotifyByEmail] = useState(false)

  const [alsoSendOther, setAlsoSendOther] = useState(false)
  const [secondaryTemplateOverride, setSecondaryTemplateId] = useState<string | null>(null)
  const willSendEmail = deliveryMode === "email" || notifyByEmail

  const [skipAlreadyIssued, setSkipAlreadyIssued] = useState(true)
  const [ccUserIds, setCcUserIds] = useState<string[]>([])
  const [ccMode, setCcMode] = useState<CcMode>("each")
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [studioModalOpen, setStudioModalOpen] = useState(false)
  const [exportingExcel, setExportingExcel] = useState(false)
  const [testEmailAddress, setTestEmailAddress] = useState("")
  const [showTestInput, setShowTestInput] = useState(false)

  const { data: summary, isLoading } = useQuery({
    queryKey: ["cohort-certificate-recipients", cohortId],
    queryFn: () => getCohortCertificateRecipientsApi(cohortId, "all"),
    enabled: open && !!cohortId,
  })

  const allTemplates = useMemo(() => summary?.templates ?? [], [summary?.templates])
  const emailTemplates = useMemo(() => summary?.email_templates ?? [], [summary?.email_templates])
  const checkpoints = useMemo(() => summary?.checkpoints ?? [], [summary?.checkpoints])

  const defaultPrimaryTemplateId = useMemo(() => {
    if (!summary) return "dark"
    return (
      (issueKind === "team" ? summary.default_team_template_id : null) ||
      summary.default_template_id ||
      allTemplates.find((t) => t.is_default)?.id ||
      allTemplates[0]?.id ||
      "dark"
    )
  }, [summary, issueKind, allTemplates])

  const defaultSecondaryTemplateId = useMemo(() => {
    if (!summary) return "dark"
    return (
      (issueKind === "individual" ? summary.default_team_template_id : summary.default_template_id) ||
      allTemplates.find((t) => t.is_default)?.id ||
      allTemplates[0]?.id ||
      "dark"
    )
  }, [summary, issueKind, allTemplates])

  const defaultPrimaryEmailTemplateId = useMemo(() => {
    if (emailTemplates.length === 0) return ""
    const wantedPrimaryKind = deliveryMode === "publish" ? "profile" : issueKind
    const pMatch =
      emailTemplates.find((e) => e.kind === wantedPrimaryKind && e.is_default) ||
      emailTemplates.find((e) => e.kind === wantedPrimaryKind) ||
      emailTemplates[0]
    return pMatch?.id ?? ""
  }, [emailTemplates, issueKind, deliveryMode])

  const primaryTemplateId = primaryTemplateOverride ?? defaultPrimaryTemplateId
  const secondaryTemplateId = secondaryTemplateOverride ?? defaultSecondaryTemplateId
  const primaryEmailTemplateId = primaryEmailOverride ?? defaultPrimaryEmailTemplateId

  const recipients = useMemo(() => summary?.recipients ?? [], [summary?.recipients])
  const teams = useMemo(() => summary?.teams ?? [], [summary?.teams])

  const clearAllFilters = () => {
    setProgramInc([])
    setProgramExc([])
    setCpInc([])
    setCpExc([])
    setCertInc([])
    setCertExc([])
    setLockInc([])
    setLockExc([])
    setTeamInc([])
    setTeamExc([])
    setRankingInc([])
    setRankingExc([])
  }

  const hasActiveFilters =
    programInc.length > 0 ||
    programExc.length > 0 ||
    cpInc.length > 0 ||
    cpExc.length > 0 ||
    certInc.length > 0 ||
    certExc.length > 0 ||
    lockInc.length > 0 ||
    lockExc.length > 0 ||
    (view === "students" && (teamInc.length > 0 || teamExc.length > 0)) ||
    rankingInc.length > 0 ||
    rankingExc.length > 0

  const matchStudentCert = (r: CompetitionCertificateRecipient, key: string) => {
    const issued =
      issueKind === "team"
        ? (r.team_cert_issued ?? false)
        : (r.student_cert_issued ?? r.certificate_issued)
    if (key === "issued") return issued
    return true
  }

  const matchTeamCert = (t: CompetitionCertificateTeam, key: string) => {
    if (issueKind === "team") {
      if (key === "issued") return t.team_cert_issued
      return true
    }
    if (key === "all_issued") {
      return t.member_count > 0 && t.member_student_certs_issued >= t.member_count
    }
    if (key === "partial_issued") {
      return t.member_student_certs_issued > 0 && t.member_student_certs_issued < t.member_count
    }
    if (key === "none_issued") return t.member_student_certs_issued === 0
    return true
  }

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase()
    return recipients.filter((r) => {
      if (q) {
        const hit =
          r.student_name.toLowerCase().includes(q) ||
          (r.email ?? "").toLowerCase().includes(q) ||
          (r.team_name ?? "").toLowerCase().includes(q)
        if (!hit) return false
      }
      const checks: boolean[] = []
      const reqDone = r.required_submissions_done ?? r.submissions_done
      const reqTotal = r.required_submissions_total
      const optDone = r.optional_submissions_done ?? 0
      const optTotal = r.optional_submissions_total ?? 0
      for (const k of programInc) checks.push(matchesProgramCriterion(reqDone, reqTotal, optDone, optTotal, k))
      for (const k of programExc) checks.push(!matchesProgramCriterion(reqDone, reqTotal, optDone, optTotal, k))

      const doneIds = r.completed_checkpoint_ids ?? []
      for (const id of cpInc) checks.push(doneIds.includes(id))
      for (const id of cpExc) checks.push(!doneIds.includes(id))

      for (const k of certInc) checks.push(matchStudentCert(r, k))
      for (const k of certExc) checks.push(!matchStudentCert(r, k))

      for (const k of lockInc) checks.push(k === "locked" ? r.team_locked : true)
      for (const k of lockExc) checks.push(k === "locked" ? !r.team_locked : false)

      for (const k of teamInc) checks.push(k === "has_team" ? Boolean(r.team_id) : true)
      for (const k of teamExc) checks.push(k === "has_team" ? !r.team_id : false)

      for (const k of rankingInc) checks.push(k === "ranked" ? r.team_rank != null : true)
      for (const k of rankingExc) checks.push(k === "ranked" ? r.team_rank == null : false)

      return evalGlobalRules(checks, filterMatchMode)
    })
  }, [
    recipients,
    search,
    filterMatchMode,
    programInc,
    programExc,
    cpInc,
    cpExc,
    certInc,
    certExc,
    lockInc,
    lockExc,
    teamInc,
    teamExc,
    rankingInc,
    rankingExc,
    issueKind,
  ])

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase()
    return teams.filter((t) => {
      if (q && !t.team_name.toLowerCase().includes(q)) return false
      const checks: boolean[] = []
      for (const k of programInc) {
        checks.push(
          matchesProgramCriterion(
            t.required_submissions_done,
            t.required_submissions_total,
            t.optional_submissions_done,
            t.optional_submissions_total,
            k,
          ),
        )
      }
      for (const k of programExc) {
        checks.push(
          !matchesProgramCriterion(
            t.required_submissions_done,
            t.required_submissions_total,
            t.optional_submissions_done,
            t.optional_submissions_total,
            k,
          ),
        )
      }

      const doneIds = t.completed_checkpoint_ids ?? []
      for (const id of cpInc) checks.push(doneIds.includes(id))
      for (const id of cpExc) checks.push(!doneIds.includes(id))

      for (const k of certInc) checks.push(matchTeamCert(t, k))
      for (const k of certExc) checks.push(!matchTeamCert(t, k))

      for (const k of lockInc) checks.push(k === "locked" ? t.team_locked : true)
      for (const k of lockExc) checks.push(k === "locked" ? !t.team_locked : false)

      for (const k of rankingInc) checks.push(k === "ranked" ? t.rank != null : true)
      for (const k of rankingExc) checks.push(k === "ranked" ? t.rank == null : false)

      return evalGlobalRules(checks, filterMatchMode)
    })
  }, [
    teams,
    search,
    filterMatchMode,
    programInc,
    programExc,
    cpInc,
    cpExc,
    certInc,
    certExc,
    lockInc,
    lockExc,
    rankingInc,
    rankingExc,
    issueKind,
  ])

  const filterGroups = useMemo<MultiFilterGroup[]>(() => {
    const baseTotal = view === "students" ? recipients.length : teams.length
    const withNegCount = (value: string, label: string, count: number) => ({
      value,
      label,
      count,
      excludedCount: Math.max(0, baseTotal - count),
    })

    const countProgram = (key: string) =>
      view === "students"
        ? recipients.filter((r) =>
            matchesProgramCriterion(
              r.required_submissions_done ?? r.submissions_done,
              r.required_submissions_total,
              r.optional_submissions_done ?? 0,
              r.optional_submissions_total ?? 0,
              key,
            ),
          ).length
        : teams.filter((t) =>
            matchesProgramCriterion(
              t.required_submissions_done,
              t.required_submissions_total,
              t.optional_submissions_done,
              t.optional_submissions_total,
              key,
            ),
          ).length

    const groups: MultiFilterGroup[] = [
      {
        key: "program",
        label: "Program",
        searchable: false,
        options: [
          withNegCount("completed_mandatory", "Completed mandatory", countProgram("completed_mandatory")),
          withNegCount("completed_all", "Completed all (incl. optional)", countProgram("completed_all")),
          withNegCount("has_submission", "Has ≥ 1 submission", countProgram("has_submission")),
        ],
        selected: programInc,
        onChange: setProgramInc,
        excluded: programExc,
        onExcludedChange: setProgramExc,
      },
    ]

    if (checkpoints.length > 0) {
      const baseRows = view === "students" ? recipients : teams
      groups.push({
        key: "checkpoints",
        label: "Checkpoints",
        searchPlaceholder: "Search checkpoints...",
        options: checkpoints.map((cp) => {
          const cnt = baseRows.filter((row) => (row.completed_checkpoint_ids ?? []).includes(cp.item_id)).length
          return withNegCount(cp.item_id, cp.title, cnt)
        }),
        selected: cpInc,
        onChange: setCpInc,
        excluded: cpExc,
        onExcludedChange: setCpExc,
      })
    }

    const certOptions =
      view === "teams" && issueKind === "individual"
        ? [
            withNegCount("all_issued", "All members issued", teams.filter((t) => matchTeamCert(t, "all_issued")).length),
            withNegCount("partial_issued", "Partially issued", teams.filter((t) => matchTeamCert(t, "partial_issued")).length),
            withNegCount("none_issued", "None issued", teams.filter((t) => matchTeamCert(t, "none_issued")).length),
          ]
        : [
            withNegCount(
              "issued",
              "Certificate issued",
              view === "students"
                ? recipients.filter((r) => matchStudentCert(r, "issued")).length
                : teams.filter((t) => matchTeamCert(t, "issued")).length,
            ),
          ]

    groups.push(
      {
        key: "cert",
        label: "Certificate",
        searchable: false,
        options: certOptions,
        selected: certInc,
        onChange: setCertInc,
        excluded: certExc,
        onExcludedChange: setCertExc,
      },
      {
        key: "lock",
        label: "Submission Lock",
        searchable: false,
        options: [
          withNegCount(
            "locked",
            "Locked",
            (view === "students" ? recipients : teams).filter((row) => row.team_locked).length,
          ),
        ],
        selected: lockInc,
        onChange: setLockInc,
        excluded: lockExc,
        onExcludedChange: setLockExc,
      },
    )

    if (view === "students") {
      groups.push({
        key: "team",
        label: "Team",
        searchable: false,
        options: [
          withNegCount("has_team", "Has a team", recipients.filter((r) => Boolean(r.team_id)).length),
        ],
        selected: teamInc,
        onChange: setTeamInc,
        excluded: teamExc,
        onExcludedChange: setTeamExc,
      })
    }

    groups.push({
      key: "ranking",
      label: "Ranking",
      searchable: false,
      options: [
        withNegCount(
          "ranked",
          "Ranked",
          view === "students"
            ? recipients.filter((r) => r.team_rank != null).length
            : teams.filter((t) => t.rank != null).length,
        ),
      ],
      selected: rankingInc,
      onChange: setRankingInc,
      excluded: rankingExc,
      onExcludedChange: setRankingExc,
    })

    return groups
  }, [
    view,
    issueKind,
    recipients,
    teams,
    checkpoints,
    programInc,
    programExc,
    cpInc,
    cpExc,
    certInc,
    certExc,
    lockInc,
    lockExc,
    teamInc,
    teamExc,
    rankingInc,
    rankingExc,
  ])

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; excluded?: boolean; onRemove: () => void }> = []
    for (const g of filterGroups) {
      if (g.type === "date-range") continue
      for (const val of g.selected) {
        const opt = g.options.find((o) => o.value === val)
        if (!opt) continue
        chips.push({
          key: `${g.key}-inc-${val}`,
          label: `${g.label}: ${opt.label}`,
          onRemove: () => g.onChange(g.selected.filter((x) => x !== val)),
        })
      }
      const excList = g.excluded ?? []
      for (const val of excList) {
        const opt = g.options.find((o) => o.value === val)
        if (!opt) continue
        chips.push({
          key: `${g.key}-exc-${val}`,
          label: `${g.label}: NOT ${opt.label}`,
          excluded: true,
          onRemove: () => g.onExcludedChange?.(excList.filter((x) => x !== val)),
        })
      }
    }
    return chips
  }, [filterGroups])

  const switchView = (next: ViewMode) => {
    setView(next)
    setSelectedIds(new Set())
    setCertInc([])
    setCertExc([])
    if (next === "teams") {
      setTeamInc([])
      setTeamExc([])
    }
  }

  const switchIssueKind = (next: "individual" | "team") => {
    setIssueKind(next)
    setPrimaryEmailTemplateId(null)
    if (view === "teams") {
      setCertInc([])
      setCertExc([])
    }
  }

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllMatching = () => {
    const ids =
      view === "students"
        ? filteredStudents.map((r) => r.registration_id)
        : filteredTeams.map((t) => t.team_id)
    setSelectedIds((prev) => new Set([...prev, ...ids]))
  }

  const refreshTemplatesAndSummary = () => {
    queryClient.invalidateQueries({ queryKey: ["cohort-certificate-recipients", cohortId] })
    if (program?.id) {
      queryClient.invalidateQueries({ queryKey: ["program-certificate-templates", program.id] })
    }
  }

  const handleExportExcel = async () => {
    const safeCell = (val: string | number | null | undefined) => {
      if (val === null || val === undefined) return ""
      if (typeof val === "number") return val
      const s = String(val)
      return s && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
    }

    try {
      setExportingExcel(true)
      const XLSX = await import("xlsx")
      const rows: Record<string, string | number>[] =
        view === "students"
          ? filteredStudents.map((r) => {
              const sIssued = r.student_cert_issued ?? r.certificate_issued
              const tIssued = r.team_cert_issued ?? false
              const doneSet = new Set(r.completed_checkpoint_ids ?? [])
              const row: Record<string, string | number> = {
                "Student Name": safeCell(r.student_name),
                Email: safeCell(r.email ?? ""),
                Team: safeCell(r.team_name ?? "No team"),
                Rank: r.team_rank != null ? r.team_rank : "",
                "Mandatory Done": r.required_submissions_done ?? r.submissions_done,
                "Mandatory Total": r.required_submissions_total,
                "Optional Done": r.optional_submissions_done ?? 0,
                "Optional Total": r.optional_submissions_total ?? 0,
                Locked: r.team_locked ? "Yes" : "No",
              }
              for (const cp of checkpoints) {
                row[cp.title] = doneSet.has(cp.item_id) ? "Yes" : "No"
              }
              row["Student Cert"] = sIssued ? "Issued" : "Not issued"
              row["Student Cert Date"] = r.student_cert_generated_at
                ? r.student_cert_generated_at.slice(0, 10)
                : r.certificate_generated_at
                  ? r.certificate_generated_at.slice(0, 10)
                  : ""
              row["Team Cert"] = !r.team_id ? "N/A" : tIssued ? "Issued" : "Not issued"
              row["Team Cert Date"] = r.team_cert_generated_at ? r.team_cert_generated_at.slice(0, 10) : ""
              return row
            })
          : filteredTeams.map((t) => {
              const doneSet = new Set(t.completed_checkpoint_ids ?? [])
              const row: Record<string, string | number> = {
                Rank: t.rank != null ? t.rank : "",
                Team: safeCell(t.team_name),
                Members: t.member_count,
                "Mandatory Done": t.required_submissions_done,
                "Mandatory Total": t.required_submissions_total,
                "Optional Done": t.optional_submissions_done,
                "Optional Total": t.optional_submissions_total,
                Locked: t.team_locked ? "Yes" : "No",
              }
              for (const cp of checkpoints) {
                row[cp.title] = doneSet.has(cp.item_id) ? "Yes" : "No"
              }
              row["Team Cert"] = t.team_cert_issued ? "Issued" : "Not issued"
              row["Team Cert Date"] = t.team_cert_generated_at ? t.team_cert_generated_at.slice(0, 10) : ""
              row["Member Certs Issued"] = `${t.member_student_certs_issued} / ${t.member_count}`
              return row
            })

      const ws = XLSX.utils.json_to_sheet(rows)
      const headers = rows.length > 0 ? Object.keys(rows[0]) : []
      ws["!cols"] = headers.map((h) => {
        const maxLen = Math.max(
          h.length,
          ...rows.map((r) => String(r[h] ?? "").length),
        )
        return { wch: Math.max(10, Math.min(maxLen + 3, 44)) }
      })

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, view === "students" ? "Students" : "Teams")
      const safeName = (cohortName || "cohort").replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "") || "cohort"
      XLSX.writeFile(wb, `${safeName}_${view}_certificates.xlsx`)
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, "Failed to export Excel"))
    } finally {
      setExportingExcel(false)
    }
  }

  const sendMutation = useMutation({
    mutationFn: () => {
      const ids = Array.from(selectedIds)
      return sendCohortCertificatesApi(cohortId, {
        filter: "custom",
        registration_ids: view === "students" ? ids : undefined,
        team_ids: view === "teams" ? ids : undefined,
        primary_kind: issueKind,
        primary_template_id: primaryTemplateId,
        primary_email_template_id: primaryEmailTemplateId || null,
        also_send_other: alsoSendOther,
        secondary_template_id: alsoSendOther ? secondaryTemplateId : null,
        secondary_email_template_id: alsoSendOther ? (primaryEmailTemplateId || null) : null,
        delivery_mode: deliveryMode,
        notify_by_email: deliveryMode === "publish" ? notifyByEmail : true,
        skip_already_issued: skipAlreadyIssued,
        ...(willSendEmail && ccUserIds.length > 0
          ? { cc_user_ids: ccUserIds, cc_mode: ccMode }
          : {}),
      })
    },
    onSuccess: (res) => {
      if (res.status === "queued") {
        toast.success(`Sending certificates to ${res.total_targeted} recipients`)
      } else {
        toast.success(`Sent ${res.sent_count}, skipped ${res.skipped_count}`)
      }
      queryClient.invalidateQueries({ queryKey: ["cohort-certificate-recipients", cohortId] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to send certificates")),
  })

  const downloadMutation = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selectedIds)
      if (view === "students") {
        const targetRegIds =
          ids.length > 0
            ? ids
            : search.trim() || hasActiveFilters
              ? filteredStudents.map((r) => r.registration_id)
              : undefined
        await downloadCompetitionCertificatesApi(
          cohortId,
          programName || cohortName,
          "all",
          "dark",
          targetRegIds,
          primaryTemplateId,
          null,
          issueKind,
        )
      } else {
        const targetTeams =
          ids.length > 0 ? filteredTeams.filter((t) => ids.includes(t.team_id)) : filteredTeams
        const regIds = targetTeams.flatMap((t) => t.registration_ids)
        await downloadCompetitionCertificatesApi(
          cohortId,
          programName || cohortName,
          "all",
          "dark",
          regIds.length > 0 ? regIds : undefined,
          primaryTemplateId,
          null,
          issueKind,
        )
      }
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to download PDF")),
  })

  const testEmailMutation = useMutation({
    mutationFn: () => {
      if (!testEmailAddress.trim()) throw new Error("Enter an email address")
      return sendTestCertificateEmailApi(cohortId, {
        to_email: testEmailAddress.trim(),
        template_id: primaryTemplateId,
        kind: issueKind,
        email_template_id: primaryEmailTemplateId || null,
        delivery_mode: deliveryMode,
        notify_by_email: deliveryMode === "publish" ? notifyByEmail : true,
      })
    },
    onSuccess: (res) => {
      toast.success(`Test email sent to ${res.to}`)
      setShowTestInput(false)
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e, "Failed to send test email")),
  })

  const unrankedSelected = useMemo(() => {
    if (view !== "teams") return false
    if (issueKind !== "team" && !alsoSendOther) return false
    return teams.some((t) => selectedIds.has(t.team_id) && t.rank == null)
  }, [view, issueKind, alsoSendOther, teams, selectedIds])

  const selectedTeamMemberCount = useMemo(() => {
    if (view !== "teams") return 0
    return teams.filter((t) => selectedIds.has(t.team_id)).reduce((acc, t) => acc + t.member_count, 0)
  }, [view, teams, selectedIds])

  if (!open) return null

  const templateSelectOptions = allTemplates.map((t) => ({
    value: t.id,
    label: t.name,
  }))
  const emailSelectOptions = emailTemplates.map((et) => ({
    value: et.id,
    label: et.name,
  }))

  const visibleCount = view === "students" ? filteredStudents.length : filteredTeams.length
  const totalCount = view === "students" ? recipients.length : teams.length

  const renderProgressChips = (
    reqDone: number,
    reqTotal: number,
    optDone: number,
    optTotal: number,
    locked: boolean,
  ) => {
    const reqComplete = reqTotal > 0 && reqDone >= reqTotal
    const optComplete = optTotal > 0 && optDone >= optTotal
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span
          className={`px-2 py-0.5 rounded-[10px] border ${
            reqComplete ? "border-emerald-500/50 text-emerald-500" : "border-border text-foreground"
          }`}
        >
          Mandatory {reqDone}/{reqTotal}
        </span>
        {optTotal > 0 && (
          <span
            className={`px-2 py-0.5 rounded-[10px] border ${
              optComplete ? "border-emerald-500/50 text-emerald-500" : "border-border text-muted-foreground"
            }`}
          >
            Optional {optDone}/{optTotal}
          </span>
        )}
        {locked && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-emerald-500/50 text-emerald-500">
            <Lock className="w-3 h-3" />
            <span>Locked</span>
          </span>
        )}
      </div>
    )
  }

  const renderStatus = (issued: boolean, dateStr?: string | null, na?: boolean) => {
    if (na) return <span className="text-xs text-muted-foreground">N/A</span>
    if (issued) {
      const formatted = dateStr
        ? new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric" })
        : "Issued"
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500">
          <Check className="w-3.5 h-3.5" />
          <span>{formatted}</span>
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Circle className="w-3.5 h-3.5" />
        <span>Not issued</span>
      </span>
    )
  }

  const body = (
    <div className="space-y-4">
      {!readOnly && (
        <div className="bg-card border border-border rounded-[10px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-border">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-muted-foreground">Certificate to issue</span>
              <div className="inline-flex rounded-[10px] border border-border overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => switchIssueKind("individual")}
                  className={`px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                    issueKind === "individual"
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted/50"
                  }`}
                >
                  Individual certificates
                </button>
                <button
                  type="button"
                  onClick={() => switchIssueKind("team")}
                  className={`px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                    issueKind === "team"
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted/50"
                  }`}
                >
                  Team certificates
                </button>
              </div>
            </div>
            {view === "teams" && issueKind === "individual" && (
              <span className="text-xs text-muted-foreground">
                Members of selected teams will each receive an individual certificate.
              </span>
            )}
          </div>

          <div className={`grid grid-cols-1 ${willSendEmail ? "md:grid-cols-2" : ""} gap-4`}>
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground block">1. Certificate template</span>
              {program ? (
                <SplitSelectButton
                  value={primaryTemplateId}
                  options={templateSelectOptions}
                  onChange={setPrimaryTemplateId}
                  actionLabel={
                    <>
                      <Plus size={13} />
                      <span>New</span>
                    </>
                  }
                  onAction={() => setStudioModalOpen(true)}
                  placeholder="Select certificate template..."
                  ariaLabel="Certificate template"
                />
              ) : (
                <SearchableSelect
                  value={primaryTemplateId}
                  onChange={setPrimaryTemplateId}
                  searchPlaceholder="Search certificate template..."
                  className="w-full bg-background"
                  options={allTemplates.map((t) => ({ value: t.id, label: t.name }))}
                />
              )}
            </div>

            {willSendEmail && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground block">2. Email template</span>
                <SplitSelectButton
                  value={primaryEmailTemplateId}
                  options={emailSelectOptions}
                  onChange={setPrimaryEmailTemplateId}
                  actionLabel="Manage"
                  onAction={() => setEmailModalOpen(true)}
                  placeholder="Select email template..."
                  ariaLabel="Email template"
                />
                <div className="flex items-center gap-4 text-xs text-primary pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowTestInput((v) => !v)}
                    className="hover:underline cursor-pointer"
                  >
                    Send test email
                  </button>
                </div>
                {showTestInput && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="email"
                      value={testEmailAddress}
                      onChange={(e) => setTestEmailAddress(e.target.value)}
                      placeholder="you@example.com"
                      className="flex-1 h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => testEmailMutation.mutate()}
                      disabled={testEmailMutation.isPending}
                      className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      {testEmailMutation.isPending ? "Sending..." : "Send"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-border text-sm">
            <span className="text-xs font-medium text-muted-foreground">3. Delivery</span>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name={`delivery-${cohortId}`}
                checked={deliveryMode === "email"}
                onChange={() => {
                  setDeliveryMode("email")
                  setPrimaryEmailTemplateId(null)
                }}
                className="accent-primary"
              />
              <span>Email with PDF attached</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name={`delivery-${cohortId}`}
                checked={deliveryMode === "publish"}
                onChange={() => {
                  setDeliveryMode("publish")
                  setPrimaryEmailTemplateId(null)
                }}
                className="accent-primary"
              />
              <span>Publish to profile only</span>
            </label>
            {deliveryMode === "publish" && (
              <label className="inline-flex items-center gap-2 cursor-pointer pl-2 border-l border-border text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={notifyByEmail}
                  onChange={(e) => setNotifyByEmail(e.target.checked)}
                  className="accent-primary"
                />
                <span>Notify by email</span>
              </label>
            )}
          </div>
        </div>
      )}

      {/* Recipients Toolbar: View toggle + Search + MultiFilterPopover + Download PDF */}
      <div className="space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-[10px] border border-border bg-card overflow-hidden text-sm shrink-0">
              <button
                type="button"
                onClick={() => switchView("students")}
                className={`px-4 py-1.5 font-medium transition-colors cursor-pointer ${
                  view === "students" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted/50"
                }`}
              >
                Students
              </button>
              <button
                type="button"
                onClick={() => switchView("teams")}
                className={`px-4 py-1.5 font-medium transition-colors cursor-pointer ${
                  view === "teams" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted/50"
                }`}
              >
                Teams
              </button>
            </div>
            <div className="md:hidden flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleExportExcel()}
                disabled={exportingExcel || visibleCount === 0}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exportingExcel ? "…" : "Excel"}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadMutation.mutate()}
                disabled={downloadMutation.isPending}
                className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadMutation.isPending ? "…" : "PDF"}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-0">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={view === "students" ? "Search students, email, or team..." : "Search teams..."}
              className="h-9 px-3 flex-1 min-w-0 md:max-w-xs rounded-[10px] border border-border bg-card text-xs sm:text-sm text-foreground focus:outline-none focus:border-primary transition-colors"
            />
            <MultiFilterPopover
              groups={filterGroups}
              onClearAll={clearAllFilters}
              matchMode={filterMatchMode}
              onMatchModeChange={setFilterMatchMode}
              panelClassName="sm:w-[540px]"
            />
            <div className="hidden md:flex items-center gap-2 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => void handleExportExcel()}
                disabled={exportingExcel || visibleCount === 0}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] border border-border bg-card text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exportingExcel ? "Exporting..." : "Export Excel"}</span>
              </button>
              <button
                type="button"
                onClick={() => downloadMutation.mutate()}
                disabled={downloadMutation.isPending}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] border border-border bg-card text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadMutation.isPending ? "Preparing..." : "Download PDF"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Active filter chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeChips.length > 1 && (
              <button
                type="button"
                onClick={() => setFilterMatchMode((m) => (m === "all" ? "any" : "all"))}
                title="Click to switch between matching All (AND) and Any (OR)"
                className="inline-flex items-center px-2 py-1 rounded-[10px] border border-border bg-card text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:border-primary/60 transition-colors cursor-pointer"
              >
                Match: {filterMatchMode === "all" ? "All (AND)" : "Any (OR)"}
              </button>
            )}
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] border text-xs font-medium transition-colors cursor-pointer ${
                  chip.excluded
                    ? "border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15"
                    : "border-primary/40 bg-primary/5 text-foreground hover:bg-primary/10"
                }`}
              >
                <span>{chip.label}</span>
                <X size={11} className={chip.excluded ? "opacity-75" : "text-muted-foreground"} />
              </button>
            ))}
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Match count + one-click Select all matching */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-muted-foreground tabular-nums">
              Showing {visibleCount} of {totalCount} {view}
            </span>
            {!readOnly && visibleCount > 0 && (
              <button
                type="button"
                onClick={selectAllMatching}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                Select all {visibleCount} matching
              </button>
            )}
            {!readOnly && selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear selection ({selectedIds.size})
              </button>
            )}
          </div>
          {!readOnly && (
            <span className="text-muted-foreground tabular-nums">{selectedIds.size} selected</span>
          )}
        </div>
      </div>

      <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
        {isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            <span className="text-sm">Loading...</span>
          </div>
        ) : view === "students" ? (
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground bg-background border-b border-border">
              <tr>
                {!readOnly && (
                  <th className="p-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Toggle all students"
                      checked={
                        filteredStudents.length > 0 &&
                        filteredStudents.every((r) => selectedIds.has(r.registration_id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds((prev) => new Set([...prev, ...filteredStudents.map((r) => r.registration_id)]))
                        } else {
                          const visibleSet = new Set(filteredStudents.map((r) => r.registration_id))
                          setSelectedIds((prev) => new Set([...prev].filter((id) => !visibleSet.has(id))))
                        }
                      }}
                      className="accent-primary"
                    />
                  </th>
                )}
                <th className="p-3 text-left">Student</th>
                <th className="p-3 text-left">Team</th>
                <th className="p-3 text-left">Progress</th>
                <th className="p-3 text-left">Student cert</th>
                <th className="p-3 text-left">Team cert</th>
              </tr>
            </thead>
            <tbody>
              {filteredStudents.map((r: CompetitionCertificateRecipient) => {
                const sIssued = r.student_cert_issued ?? r.certificate_issued
                const tIssued = r.team_cert_issued ?? false
                const primaryIssued = issueKind === "team" ? tIssued : sIssued
                const checked = selectedIds.has(r.registration_id)
                return (
                  <tr
                    key={r.registration_id}
                    className={`border-t border-border ${primaryIssued && skipAlreadyIssued ? "opacity-65" : ""}`}
                  >
                    {!readOnly && (
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRow(r.registration_id)}
                          className="accent-primary"
                        />
                      </td>
                    )}
                    <td className="p-3">
                      <div className="font-medium text-foreground">{r.student_name}</div>
                      {r.email && <div className="text-xs text-muted-foreground">{r.email}</div>}
                    </td>
                    <td className="p-3">
                      {r.team_name ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-foreground">{r.team_name}</span>
                          <span className="px-2 py-0.5 rounded-[10px] border border-border text-xs text-muted-foreground">
                            {r.team_rank != null ? `#${r.team_rank}` : "Unranked"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">No team</span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderProgressChips(
                          r.required_submissions_done ?? r.submissions_done,
                          r.required_submissions_total,
                          r.optional_submissions_done ?? 0,
                          r.optional_submissions_total ?? 0,
                          r.team_locked,
                        )}
                        {checkpoints.length > 0 && r.team_id && (
                          <span
                            className={`px-2 py-0.5 rounded-[10px] border text-xs ${
                              (r.completed_checkpoint_ids?.length ?? 0) >= checkpoints.length
                                ? "border-emerald-500/50 text-emerald-500"
                                : "border-border text-muted-foreground"
                            }`}
                          >
                            Checkpoints {r.completed_checkpoint_ids?.length ?? 0}/{checkpoints.length}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">{renderStatus(sIssued, r.student_cert_generated_at ?? r.certificate_generated_at)}</td>
                    <td className="p-3">{renderStatus(tIssued, r.team_cert_generated_at, !r.team_id)}</td>
                  </tr>
                )
              })}
              {filteredStudents.length === 0 && (
                <tr>
                  <td colSpan={readOnly ? 5 : 6} className="p-6 text-center text-sm text-muted-foreground">
                    No matching students
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground bg-background border-b border-border">
              <tr>
                {!readOnly && (
                  <th className="p-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Toggle all teams"
                      checked={
                        filteredTeams.length > 0 &&
                        filteredTeams.every((t) => selectedIds.has(t.team_id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds((prev) => new Set([...prev, ...filteredTeams.map((t) => t.team_id)]))
                        } else {
                          const visibleSet = new Set(filteredTeams.map((t) => t.team_id))
                          setSelectedIds((prev) => new Set([...prev].filter((id) => !visibleSet.has(id))))
                        }
                      }}
                      className="accent-primary"
                    />
                  </th>
                )}
                <th className="p-3 text-left">Rank</th>
                <th className="p-3 text-left">Team</th>
                <th className="p-3 text-left">Members</th>
                <th className="p-3 text-left">Progress</th>
                <th className="p-3 text-left">Team cert</th>
                <th className="p-3 text-left">Member certs</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeams.map((t: CompetitionCertificateTeam) => {
                const checked = selectedIds.has(t.team_id)
                const allMembersHaveStudentCert = t.member_count > 0 && t.member_student_certs_issued >= t.member_count
                const primaryIssued = issueKind === "individual" ? allMembersHaveStudentCert : t.team_cert_issued
                const doneCheckpoints = t.completed_checkpoint_ids?.length ?? 0
                return (
                  <tr
                    key={t.team_id}
                    className={`border-t border-border ${primaryIssued && skipAlreadyIssued ? "opacity-65" : ""}`}
                  >
                    {!readOnly && (
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRow(t.team_id)}
                          className="accent-primary"
                        />
                      </td>
                    )}
                    <td className="p-3 font-medium">{t.rank != null ? t.rank : "—"}</td>
                    <td className="p-3 font-medium text-foreground">{t.team_name}</td>
                    <td className="p-3 text-foreground">{t.member_count}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderProgressChips(
                          t.required_submissions_done,
                          t.required_submissions_total,
                          t.optional_submissions_done,
                          t.optional_submissions_total,
                          t.team_locked,
                        )}
                        {checkpoints.length > 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-[10px] border text-xs ${
                              doneCheckpoints >= checkpoints.length
                                ? "border-emerald-500/50 text-emerald-500"
                                : "border-border text-muted-foreground"
                            }`}
                          >
                            Checkpoints {doneCheckpoints}/{checkpoints.length}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">{renderStatus(t.team_cert_issued, t.team_cert_generated_at)}</td>
                    <td className="p-3 text-xs text-muted-foreground">
                      {t.member_student_certs_issued} of {t.member_count}
                    </td>
                  </tr>
                )
              })}
              {filteredTeams.length === 0 && (
                <tr>
                  <td colSpan={readOnly ? 6 : 7} className="p-6 text-center text-sm text-muted-foreground">
                    No matching teams
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {!readOnly && (
        <div className="bg-card border border-border rounded-[10px] p-4 space-y-3">
          <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
            <label className="inline-flex items-center gap-2.5 min-h-9 text-sm font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={alsoSendOther}
                onChange={(e) => setAlsoSendOther(e.target.checked)}
                className="w-[18px] h-[18px] accent-primary cursor-pointer"
              />
              <span>
                {issueKind === "individual"
                  ? "Also send team certificate"
                  : "Also send each member their student certificate"}
              </span>
            </label>

            <label className="inline-flex items-center gap-2.5 min-h-9 text-sm font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={skipAlreadyIssued}
                onChange={(e) => setSkipAlreadyIssued(e.target.checked)}
                className="w-[18px] h-[18px] accent-primary cursor-pointer"
              />
              <span>Skip already issued</span>
            </label>

            {willSendEmail && (
              <CcRecipientsPicker
                cohortId={cohortId}
                selectedIds={ccUserIds}
                onChangeIds={setCcUserIds}
                ccMode={ccMode}
                onChangeMode={setCcMode}
                allowPerEmail
                compact
                dropdownPlacement="up"
                disabled={sendMutation.isPending}
              />
            )}
          </div>

          {willSendEmail &&
            ccUserIds.length > 0 &&
            ccMode === "each" &&
            (view === "teams" ? selectedTeamMemberCount : selectedIds.size) > 50 && (
              <div className="rounded-[10px] border border-yellow-500/50 bg-yellow-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-yellow-800 dark:text-yellow-300">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-snug">
                    Each CC&apos;d team member will receive{" "}
                    <strong className="tabular-nums">
                      {view === "teams" ? selectedTeamMemberCount : selectedIds.size}
                    </strong>{" "}
                    separate emails. Switch to <strong>Single summary</strong> to send 1 summary email, or ignore and send anyway.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCcMode("summary")}
                  className="shrink-0 h-8 px-3 rounded-[10px] border border-yellow-600/40 bg-yellow-500/20 hover:bg-yellow-500/30 font-semibold text-yellow-900 dark:text-yellow-200 transition-colors cursor-pointer"
                >
                  Switch to Single summary
                </button>
              </div>
            )}

          {alsoSendOther && (
            <div className="pt-2 border-t border-border">
              <div className="space-y-1.5 max-w-md">
                <span className="text-xs font-medium text-muted-foreground block">
                  {issueKind === "individual" ? "Team certificate template" : "Student certificate template"}
                </span>
                {program ? (
                  <SplitSelectButton
                    value={secondaryTemplateId}
                    options={templateSelectOptions}
                    onChange={setSecondaryTemplateId}
                    actionLabel={
                      <>
                        <Plus size={13} />
                        <span>New</span>
                      </>
                    }
                    onAction={() => setStudioModalOpen(true)}
                    placeholder="Select certificate template..."
                    ariaLabel="Secondary certificate template"
                  />
                ) : (
                  <SearchableSelect
                    value={secondaryTemplateId}
                    onChange={setSecondaryTemplateId}
                    searchPlaceholder="Search certificate template..."
                    className="w-full bg-background"
                    options={allTemplates.map((t) => ({ value: t.id, label: t.name }))}
                  />
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold text-foreground">{selectedIds.size} selected</span>
              {view === "teams" && selectedIds.size > 0 && (
                <span className="text-muted-foreground">{selectedTeamMemberCount} students</span>
              )}
              {unrankedSelected && (
                <span className="inline-flex items-center gap-1.5 text-xs text-rose-500">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Unranked teams selected</span>
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={selectedIds.size === 0 || sendMutation.isPending}
              onClick={() => sendMutation.mutate()}
              className="inline-flex items-center gap-2 h-9 px-5 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {sendMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizonal className="w-4 h-4" />}
              <span>
                {deliveryMode === "publish" && !notifyByEmail
                  ? selectedIds.size > 0
                    ? `Publish to ${selectedIds.size}`
                    : "Publish"
                  : selectedIds.size > 0
                    ? `Send to ${selectedIds.size}`
                    : "Send"}
              </span>
            </button>
          </div>
        </div>
      )}

      <CertificateEmailTemplatesModal
        open={emailModalOpen}
        onClose={() => {
          setEmailModalOpen(false)
          refreshTemplatesAndSummary()
        }}
        cohortId={cohortId}
        initialTemplateId={primaryEmailTemplateId}
        onUpdated={refreshTemplatesAndSummary}
      />

      {studioModalOpen && program && (
        <ProgramCertificateStudioModal
          program={program}
          onClose={() => {
            setStudioModalOpen(false)
            refreshTemplatesAndSummary()
          }}
          onUpdated={refreshTemplatesAndSummary}
        />
      )}
    </div>
  )

  if (embedded) return body

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="bg-background border border-border rounded-[10px] w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-primary" />
            <h2 className="text-base font-semibold text-foreground">
              {programName ? `${programName} — ${cohortName}` : cohortName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {body}
      </div>
    </div>,
    document.body,
  )
}
