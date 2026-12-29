import { useEffect, useState } from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useSearch } from "@tanstack/react-router"
import { isAxiosError } from "axios"
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpRight, FileText, GitBranch, Pencil, Plus, Save, Search, SlidersHorizontal, Trash2, Upload, Users, X } from "lucide-react"
import {
  listApplicationsPagedApi, getApplicationApi, getApplicationCountsApi, approveApplicationApi, rejectApplicationApi, sendToOnboardingApi,
  getAdminFormConfigApi, updateAdminFormConfigApi, createQuestionApi, updateQuestionApi, reorderQuestionsApi, deleteQuestionApi,
  uploadQuestionTemplateApi, deleteQuestionTemplateApi,
  type ApplyQuestion, type ApplyQuestionType, type FileUploadQuestionConfig, type FormFieldConfig, type QuestionCondition, type SourceRuleState,
} from "@/api/apply"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import { PlatformFootprintSection, ResolvedAnswersSection } from "@/components/apply/ApplicationFootprintPanel"
import { ConditionBuilder } from "@/components/apply/ConditionBuilder"
import { ApplicationLivePreview } from "@/components/apply/ApplicationLivePreview"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { getCountries } from "@/lib/countries"
import { fetchPublicCities } from "@/api/lms"
import { InternshipLetterFields, emptyInternshipApprove, isInternshipApproveComplete } from "@/components/InternshipLetterFields"

const countryName = (code: string) => getCountries().find((c) => c.code === code)?.name ?? code

const ROLE_OPTIONS = [
  { value: "ambassador", label: "Ambassador" },
  { value: "intern", label: "Intern" },
  { value: "teacher", label: "Teacher" },
  { value: "facilitator", label: "Facilitator" },
  { value: "organization", label: "Organization" },
  { value: "bd_partner", label: "BD Partner" },
]

const CONFIGURABLE_ROLE_OPTIONS = [
  { value: "instructor", label: "Instructor" },
  { value: "intern", label: "Intern" },
  { value: "student", label: "Student" },
  { value: "ambassador", label: "Ambassador" },
  { value: "teacher", label: "Teacher" },
  { value: "facilitator", label: "Facilitator" },
  { value: "organization", label: "Organization" },
  { value: "bd_partner", label: "BD Partner" },
]

const QUESTION_TYPE_OPTIONS: Array<{ value: ApplyQuestionType; label: string }> = [
  { value: "text", label: "Short text" },
  { value: "textarea", label: "Long text (Paragraph)" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "url", label: "URL / Link" },
  { value: "radio", label: "Radio (single choice)" },
  { value: "multiple_choice", label: "Multiple choice (checkboxes)" },
]

const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "onboarding", label: "Onboarding" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
]

const FILTER_SELECT_CLASS =
  "h-9 px-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors cursor-pointer"

const STATUS_COLOR: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  approved: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  rejected: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
  onboarding: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
}

const ROLE_COLOR: Record<string, string> = {
  ambassador: "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300",
  intern: "bg-[#653F84] text-white",
  teacher: "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300",
  facilitator: "bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300",
  organization: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  bd_partner: "bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300",
}

type Tab = "applications" | "questions"

export default function AdminApplications() {
  const [tab, setTab] = useState<Tab>("applications")
  const { data: counts } = useQuery({
    queryKey: ["admin-application-counts"],
    queryFn: getApplicationCountsApi,
  })

  const totals = Object.values(counts ?? {}).reduce(
    (acc, roleCounts) => {
      acc.pending += roleCounts.pending ?? 0
      acc.onboarding += roleCounts.onboarding ?? 0
      acc.approved += roleCounts.approved ?? 0
      acc.rejected += roleCounts.rejected ?? 0
      return acc
    },
    { pending: 0, onboarding: 0, approved: 0, rejected: 0 },
  )
  const totalCount = totals.pending + totals.onboarding + totals.approved + totals.rejected

  return (
    <div className="flex flex-col gap-6 sp-wireframe">
      <div className="sp-wireframe-header relative overflow-hidden -mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-10 lg:-mt-10 px-4 sm:px-6 lg:px-10 pt-6 pb-5 bg-[#231134] text-white">
        <img
          src="/space-logo-white.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none select-none absolute bottom-0 right-6 w-48 sm:w-64 opacity-10"
        />

        <div className="relative z-10 flex flex-col gap-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-3">
              <h1 className="text-2xl font-bold tracking-tight text-white">Applications</h1>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-3 py-1 rounded-[10px] bg-transparent border-2 border-solid border-[#D7D2CB] text-white font-medium">
                  Total: {totalCount}
                </span>
                <span className="px-3 py-1 rounded-[10px] bg-transparent border-2 border-solid border-[#D7D2CB] text-white font-medium">
                  Pending: {totals.pending}
                </span>
                <span className="px-3 py-1 rounded-[10px] bg-transparent border-2 border-solid border-[#D7D2CB] text-white font-medium">
                  Onboarding: {totals.onboarding}
                </span>
                <span className="px-3 py-1 rounded-[10px] bg-transparent border-2 border-solid border-emerald-500 text-emerald-300 font-medium">
                  Approved: {totals.approved}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              <Link
                to="/instructors/admin/applicants"
                className="flex items-center justify-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#653F84] border-0 text-sm font-medium text-white hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <Users size={14} /> Instructor Applications <ArrowUpRight size={14} />
              </Link>
              <Link
                to="/bd/partners"
                className="flex items-center justify-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#653F84] border-0 text-sm font-medium text-white hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                BD Onboarding <ArrowUpRight size={14} />
              </Link>
              <Link
                to="/admin/role-requests"
                className="flex items-center justify-center gap-1.5 h-9 px-4 bg-transparent border-2 border-solid border-[#D7D2CB] rounded-[10px] text-sm font-medium text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
              >
                Role Requests <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-1 border-b border-white/15 -mb-5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setTab("applications")}
              className={`h-9 px-3 -mb-px border-b-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${tab === "applications"
                ? "border-[#D7D2CB] text-white"
                : "border-transparent text-white/70 hover:text-white"
                }`}
            >
              Applications
            </button>
            <button
              type="button"
              onClick={() => setTab("questions")}
              className={`h-9 px-3 -mb-px border-b-2 text-sm font-medium transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${tab === "questions"
                ? "border-[#D7D2CB] text-white"
                : "border-transparent text-white/70 hover:text-white"
                }`}
            >
              <SlidersHorizontal size={14} /> Questions
            </button>
          </div>
        </div>
      </div>

      {tab === "applications" && <ApplicationsTab />}
      {tab === "questions" && <QuestionsTab />}
    </div>
  )
}

// ── Applications Tab ──────────────────────────────────────────────────────────

function ApplicationsTab() {
  const { id: searchId } = useSearch({ strict: false }) as { id?: string }
  const [roleFilter, setRoleFilter] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<string>("pending")
  const [searchQuery, setSearchQuery] = useState("")
  const debouncedSearch = useDebouncedValue(searchQuery, 250)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selected, setSelected] = useState<string | null>(searchId ?? null)

  useEffect(() => {
    if (searchId) setSelected(searchId)
  }, [searchId])

  useEffect(() => {
    setPage(1)
  }, [roleFilter, statusFilter, debouncedSearch])

  const { data: appsPage, isLoading, isFetching } = useQuery({
    queryKey: ["admin-applications", roleFilter, statusFilter, debouncedSearch, page, pageSize],
    queryFn: () => listApplicationsPagedApi({
      role: roleFilter !== "all" ? roleFilter : undefined,
      status: statusFilter !== "all" ? statusFilter : undefined,
      q: debouncedSearch.trim() || undefined,
      page,
      page_size: pageSize,
    }),
    placeholderData: keepPreviousData,
  })

  const filteredApps = appsPage?.items ?? []
  const totalApps = appsPage?.total ?? 0
  const totalPages = appsPage?.total_pages ?? 1

  return (
    <div className="flex flex-col gap-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, phone, city, code…"
            className="h-9 w-full pl-8 pr-3 border border-border bg-card text-foreground rounded-xl text-sm focus:outline-none focus:border-primary"
          />
        </div>
        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className={`w-full sm:w-44 ${FILTER_SELECT_CLASS}`}
        >
          <option value="all">All roles</option>
          {ROLE_OPTIONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`w-full sm:w-44 ${FILTER_SELECT_CLASS}`}
        >
          <option value="all">All statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground ml-auto tabular-nums">{totalApps} application(s)</span>
      </div>

      {/* List */}
      {isLoading && !appsPage ? (
        <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : filteredApps.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-sm">No applications found</div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {filteredApps.map((app) => (
            <button
              key={app.id}
              onClick={() => setSelected(app.id)}
              className="w-full flex items-center justify-between p-4 bg-card border border-border rounded-2xl hover:border-muted-foreground/30 transition-colors text-left gap-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-foreground">
                    {app.role === "organization" && (app.organization_details?.organization_name || app.answers?.organization_name)
                      ? `${app.full_name} · ${String(app.organization_details?.organization_name || app.answers.organization_name)}`
                      : app.full_name}
                  </p>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${ROLE_COLOR[app.role] ?? "bg-muted text-foreground"}`}>
                    {app.role}
                  </span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${STATUS_COLOR[app.status]}`}>
                    {app.status}
                  </span>
                  {app.has_cv && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      CV attached
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {app.email}
                  {app.phone ? ` · ${app.phone}` : ""}
                  {app.country ? ` · ${countryName(app.country)}` : ""}
                  {app.city ? ` (${app.city})` : ""}
                </p>
              </div>
              <p className="text-xs text-muted-foreground shrink-0">
                {app.created_at ? new Date(app.created_at).toLocaleDateString() : "—"}
              </p>
            </button>
          ))}
          </div>
          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={totalApps}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="applications"
            isFetching={isFetching}
          />
        </>
      )}

      {selected && (
        <ApplicationDetailDialog id={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  )
}

function ApplicationDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [notes, setNotes] = useState("")
  const [internship, setInternship] = useState(emptyInternshipApprove)

  const { data: app, isLoading } = useQuery({
    queryKey: ["admin-application", id],
    queryFn: () => getApplicationApi(id),
  })

  const { data: workCities = [] } = useQuery({
    queryKey: ["public-cities"],
    queryFn: fetchPublicCities,
    enabled: app?.role === "intern",
  })

  const isIntern = app?.role === "intern"
  const internshipReady = !isIntern || isInternshipApproveComplete(internship)

  const approve = useMutation({
    mutationFn: () => approveApplicationApi(id, notes || undefined, isIntern ? internship : undefined),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-applications"] }); onClose() },
    onError: (err: any) => alert(err?.response?.data?.detail || "Failed to approve application."),
  })
  const reject = useMutation({
    mutationFn: () => rejectApplicationApi(id, notes || undefined),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-applications"] }); onClose() },
  })
  const onboard = useMutation({
    mutationFn: () => sendToOnboardingApi(id, notes || undefined, isIntern ? internship : undefined),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-applications"] }); onClose() },
    onError: (err: any) => alert(err?.response?.data?.detail || "Failed to send to onboarding."),
  })

  const internInfo = app?.intern_details
  const requestedCityName =
    internInfo?.preferred_city_name ||
    workCities.find((c) => c.id === (internInfo?.preferred_city_id ?? app?.answers?.preferred_city_id))?.name ||
    null

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-background w-full max-w-2xl h-screen flex flex-col shadow-2xl border-l border-border">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-foreground">Application Full Review</p>
            {app && (
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full capitalize ${STATUS_COLOR[app.status]}`}>
                {app.status}
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted transition-colors">
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="p-5 flex flex-col gap-4">
            {isLoading ? (
              <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
            ) : !app ? null : (
              <>
                <Card>
                  <CardContent className="p-4 flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-base font-bold text-foreground shrink-0">
                        {app.full_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{app.full_name}</p>
                        <p className="text-sm text-muted-foreground truncate">{app.email}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm pt-2 border-t border-border/50">
                      <Info label="Role" value={app.role} />
                      <Info label="Status" value={app.status} />
                      <Info label="Phone / WhatsApp" value={app.phone || "Not provided"} muted={!app.phone} noCapitalize />
                      <Info label="Date of Birth" value={app.birthdate || "Not provided"} muted={!app.birthdate} noCapitalize />
                      <Info label="Nationality" value={String(app.answers?.nationality || "Not provided")} muted={!app.answers?.nationality} />
                      <Info label="Country" value={app.country ? countryName(app.country) : "Not provided"} muted={!app.country} />
                      <Info label="City" value={app.city || app.city_other || "Not provided"} muted={!app.city && !app.city_other} />
                      <Info label="Invite Code Used" value={app.invite_code || "None"} muted={!app.invite_code} noCapitalize />
                      <Info
                        label="Referred By"
                        value={app.invited_by ? `${app.invited_by.full_name} (${app.invited_by.email})` : "Direct / Organic"}
                        muted={!app.invited_by}
                        noCapitalize
                      />
                      <Info
                        label="Submitted At"
                        value={app.created_at ? new Date(app.created_at).toLocaleString() : "—"}
                        noCapitalize
                      />
                      {app.reviewed_at && (
                        <Info
                          label="Reviewed At"
                          value={new Date(app.reviewed_at).toLocaleString()}
                          noCapitalize
                        />
                      )}
                      {app.reviewed_by_name && (
                        <Info label="Reviewed By" value={app.reviewed_by_name} noCapitalize />
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* CV Status */}
                {app.has_cv && app.cv_signed_url ? (
                  <a href={app.cv_signed_url} target="_blank" rel="noreferrer">
                    <Button variant="outline" className="w-full gap-2">
                      <FileText size={14} /> View / Download Submitted CV
                    </Button>
                  </a>
                ) : (
                  <div className="rounded-xl border border-border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
                    CV / Resume: <span className="font-medium text-foreground">No CV uploaded with this application</span>
                  </div>
                )}

                {/* Always-visible Organization details */}
                {app.role === "organization" && (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Organization Details</p>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <Info
                          label="Organization Name"
                          value={app.organization_details?.organization_name || String(app.answers?.organization_name || "—")}
                          noCapitalize
                        />
                        {Boolean(app.organization_details?.organization_name_arabic || app.answers?.organization_name_arabic) && (
                          <Info
                            label="Arabic Name"
                            value={app.organization_details?.organization_name_arabic || String(app.answers?.organization_name_arabic)}
                            noCapitalize
                          />
                        )}
                        <Info
                          label="Organization Type"
                          value={app.organization_details?.organization_type || String(app.answers?.organization_type || "—")}
                        />
                        <Info
                          label="Approval State"
                          value={app.organization_details?.is_approved === true ? "Approved" : app.organization_details?.is_approved === false ? "Pending Org Approval" : "—"}
                        />
                        {app.organization_details?.website && (
                          <Info label="Website" value={app.organization_details.website} noCapitalize />
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Always-visible Intern details across ALL statuses */}
                {isIntern && (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Submitted Internship Details
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                        <Info label="University" value={internInfo?.university || "Not specified"} muted={!internInfo?.university} noCapitalize />
                        <Info label="Major" value={internInfo?.major || "Not specified"} muted={!internInfo?.major} noCapitalize />
                        <Info label="University ID" value={internInfo?.university_id_number || "Not provided"} muted={!internInfo?.university_id_number} noCapitalize />
                        <Info label="Requested City" value={requestedCityName || "Any / Not specified"} muted={!requestedCityName} noCapitalize />
                        <Info label="Requested Start" value={internInfo?.requested_start_date || "Not specified"} muted={!internInfo?.requested_start_date} noCapitalize />
                        <Info
                          label="Requested Duration"
                          value={internInfo?.requested_duration_weeks != null ? `${internInfo.requested_duration_weeks} weeks` : "Not specified"}
                          muted={internInfo?.requested_duration_weeks == null}
                          noCapitalize
                        />
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Resolved Custom Answers (never raw UUIDs or reserved keys) */}
                <ResolvedAnswersSection answers={app.resolved_answers} />

                {/* Cross-platform footprint */}
                <PlatformFootprintSection footprint={app.platform_footprint} />

                {app.status === "pending" && isIntern && (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Internship Letter Configuration
                      </p>
                      <InternshipLetterFields
                        value={internship}
                        onChange={setInternship}
                        requestedCityId={app.answers?.preferred_city_id as string | undefined}
                        requestedDurationWeeks={app.answers?.requested_duration_weeks as number | undefined}
                        requestedStartDate={app.answers?.requested_start_date as string | undefined}
                        showRefNumberOverride={false}
                        internName={app.full_name}
                        universityIdNumber={app.answers?.university_id_number as string | undefined}
                      />
                    </CardContent>
                  </Card>
                )}

                {app.status === "pending" && (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Review Decision</p>
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Admin notes (optional)"
                        rows={3}
                        className="w-full p-3 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-none resize-none"
                      />
                      <div className="flex gap-2">
                        <Button variant="outline" className="flex-1 h-auto py-2.5 px-4 rounded-[10px] border-2 border-rose-500 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 dark:hover:bg-rose-500/20 hover:text-rose-700 dark:hover:text-rose-300"
                          onClick={() => reject.mutate()} disabled={reject.isPending || approve.isPending || onboard.isPending}>
                          {reject.isPending ? "Rejecting…" : "Reject"}
                        </Button>
                        <Button className="flex-1 h-auto py-2.5 px-4 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => approve.mutate()} disabled={approve.isPending || reject.isPending || onboard.isPending || !internshipReady}>
                          {approve.isPending ? "Approving…" : "Approve"}
                        </Button>
                      </div>
                      {app.role === "intern" && !app.platform_footprint?.existing_user?.roles?.includes("instructor") && (
                        <Button variant="outline" className="w-full h-auto py-2.5 px-4 rounded-[10px] border-2 border-[#653F84] text-[#653F84] dark:text-[#d6c7e1] hover:bg-[#653F84]/10 dark:hover:bg-[#653F84]/20 hover:text-[#53326e] dark:hover:text-white"
                          onClick={() => onboard.mutate()} disabled={approve.isPending || reject.isPending || onboard.isPending || !internshipReady}>
                          {onboard.isPending ? "Sending…" : "Send to Instructor Onboarding"}
                        </Button>
                      )}
                      {app.role === "bd_partner" && (
                        <Button variant="outline" className="w-full h-auto py-2.5 px-4 rounded-[10px] border-2 border-[#653F84] text-[#653F84] dark:text-[#d6c7e1] hover:bg-[#653F84]/10 dark:hover:bg-[#653F84]/20 hover:text-[#53326e] dark:hover:text-white"
                          onClick={() => onboard.mutate()} disabled={approve.isPending || reject.isPending || onboard.isPending}>
                          {onboard.isPending ? "Sending…" : "Send to BD Onboarding"}
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                )}

                {app.status !== "pending" && (
                  <Card>
                    <CardContent className="p-4 flex flex-col gap-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Review Record</p>
                      <p className="text-sm text-foreground">{app.admin_notes || "No admin notes recorded."}</p>
                      {(app.reviewed_by_name || app.reviewed_at) && (
                        <p className="text-xs text-muted-foreground">
                          Actioned {app.reviewed_by_name ? `by ${app.reviewed_by_name} ` : ""}
                          {app.reviewed_at ? `on ${new Date(app.reviewed_at).toLocaleString()}` : ""}
                        </p>
                      )}
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Info({
  label,
  value,
  noCapitalize,
  muted,
}: {
  label: string
  value: string
  noCapitalize?: boolean
  muted?: boolean
}) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-sm font-medium ${muted ? "text-muted-foreground italic" : "text-foreground"} ${noCapitalize ? "" : "capitalize"}`}>
        {value}
      </p>
    </div>
  )
}

// ── Form Fields & Questions Tab ───────────────────────────────────────────────

interface QuestionDraft {
  id?: string
  question_text: string
  question_type: ApplyQuestionType
  options: string[]
  source_rules: Record<string, SourceRuleState>
  config: FileUploadQuestionConfig
  templateFile?: File | null
  condition: QuestionCondition | null
}

interface BlockerItem {
  id: string
  question_text: string
  sources: string[]
  source_labels: string[]
}

interface PendingGuardAction {
  message: string
  blockers: BlockerItem[]
  onForce: () => void
}

const DEFAULT_FILE_CONFIG_FALLBACK: FileUploadQuestionConfig = {
  accepted_extensions: [".pdf", ".jpg", ".jpeg", ".png"],
  max_size_mb: 10,
  template_path: null,
  template_filename: null,
  template_content_type: null,
  template_url: null,
  template_button_label: "Download template",
  upload_button_label: "Upload file",
}

function SourceRuleField({
  label,
  value,
  onChange,
  ariaLabel,
}: {
  label: string
  value: SourceRuleState
  onChange: (next: SourceRuleState) => void
  ariaLabel: string
}) {
  return (
    <label className="flex w-[150px] max-w-full flex-col gap-1">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value as SourceRuleState)}
        className={`h-9 w-full rounded-[10px] px-2.5 text-xs font-semibold focus:outline-none cursor-pointer ${
          value === "required"
            ? "text-rose-600 dark:text-rose-400"
            : value === "hidden"
              ? "text-muted-foreground"
              : "text-foreground"
        }`}
      >
        <option value="required">Required</option>
        <option value="optional">Optional</option>
        <option value="hidden">Hidden</option>
      </select>
    </label>
  )
}

function buildEmptyQuestion(
  sources: Array<{ key: string; label: string }>,
  defaultFileConfig?: FileUploadQuestionConfig,
): QuestionDraft {
  const source_rules: Record<string, SourceRuleState> = {}
  for (const s of sources) source_rules[s.key] = "optional"
  return {
    question_text: "",
    question_type: "text",
    options: [""],
    source_rules,
    config: { ...(defaultFileConfig ?? DEFAULT_FILE_CONFIG_FALLBACK) },
    templateFile: null,
    condition: null,
  }
}

function QuestionsTab() {
  const qc = useQueryClient()
  const [audience, setAudience] = useState("instructor")
  const [modalQ, setModalQ] = useState<QuestionDraft | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [guardAction, setGuardAction] = useState<PendingGuardAction | null>(null)
  const [draftFields, setDraftFields] = useState<FormFieldConfig[]>([])
  const [fieldsDirty, setFieldsDirty] = useState(false)
  const [fieldCondKey, setFieldCondKey] = useState<string | null>(null)

  const { data: formConfig, isLoading } = useQuery({
    queryKey: ["admin-form-config", audience],
    queryFn: () => getAdminFormConfigApi(audience),
  })

  useEffect(() => {
    if (formConfig?.fields) {
      setDraftFields(formConfig.fields)
      setFieldsDirty(false)
    }
  }, [formConfig])

  const questions = formConfig?.questions ?? []
  const availableSources = formConfig?.available_sources ?? [{ key: "public", label: "Public" }]
  const availableQuestionTypes = formConfig?.available_question_types ?? QUESTION_TYPE_OPTIONS.map((t) => ({
    ...t,
    supports_options: t.value === "radio" || t.value === "multiple_choice",
    supports_file: false,
    signup_allowed: true,
  }))
  const builtInConditionSources = formConfig?.condition_built_in_sources ?? []
  const conditionFieldSources = formConfig?.condition_field_sources ?? []
  const fieldOperators = formConfig?.field_operators ?? []
  const operatorsByType = formConfig?.question_operators_by_type ?? {}

  const invalidateForm = () => {
    qc.invalidateQueries({ queryKey: ["admin-form-config", audience] })
    qc.invalidateQueries({ queryKey: ["apply-form-config", audience] })
  }

  const saveFieldConfig = useMutation({
    mutationFn: () =>
      updateAdminFormConfigApi(
        audience,
        draftFields.map((f) => ({
          key: f.key,
          enabled: f.enabled,
          required: f.required,
          source_rules: f.locked ? undefined : f.source_rules,
          condition: f.locked ? undefined : (f.condition ?? null),
        })),
      ),
    onSuccess: () => {
      setFieldsDirty(false)
      invalidateForm()
    },
  })

  const createQ = useMutation({
    mutationFn: async (q: QuestionDraft) => {
      const created = await createQuestionApi({
        audience,
        question_text: q.question_text,
        question_type: q.question_type,
        options: q.options.map((o) => o.trim()).filter(Boolean),
        source_rules: q.source_rules,
        config: q.question_type === "file_upload" ? q.config : undefined,
        condition: q.condition && q.condition.rules.length > 0 ? q.condition : null,
      })
      if (q.question_type === "file_upload" && q.templateFile) {
        return uploadQuestionTemplateApi(created.id, q.templateFile)
      }
      return created
    },
    onSuccess: () => {
      invalidateForm()
      setModalQ(null)
      setModalError(null)
    },
    onError: (err) => {
      if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
        setModalError(err.response.data.detail)
      } else {
        setModalError("Failed to create question.")
      }
    },
  })

  const updateQ = useMutation({
    mutationFn: async ({
      id,
      data,
      force = false,
      templateFile,
    }: {
      id: string
      data: Partial<ApplyQuestion>
      force?: boolean
      templateFile?: File | null
    }) => {
      const updated = await updateQuestionApi(id, data, force)
      if (templateFile) {
        return uploadQuestionTemplateApi(id, templateFile)
      }
      return updated
    },
    onSuccess: () => {
      invalidateForm()
      setModalQ(null)
      setModalError(null)
      setGuardAction(null)
    },
    onError: (err, vars) => {
      if (isAxiosError(err) && err.response?.status === 409 && err.response.data?.detail?.blockers) {
        const detail = err.response.data.detail as { message: string; blockers: BlockerItem[] }
        setGuardAction({
          message: detail.message,
          blockers: detail.blockers,
          onForce: () => updateQ.mutate({ ...vars, force: true }),
        })
        return
      }
      if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
        setModalError(err.response.data.detail)
      }
    },
  })

  const reorderQ = useMutation({
    mutationFn: (orderedIds: string[]) => reorderQuestionsApi(audience, orderedIds),
    onSuccess: invalidateForm,
  })

  const removeQ = useMutation({
    mutationFn: ({ id, force = false }: { id: string; force?: boolean }) => deleteQuestionApi(id, force),
    onSuccess: () => {
      invalidateForm()
      setGuardAction(null)
    },
    onError: (err, vars) => {
      if (isAxiosError(err) && err.response?.status === 409 && err.response.data?.detail?.blockers) {
        const detail = err.response.data.detail as { message: string; blockers: BlockerItem[] }
        setGuardAction({
          message: detail.message,
          blockers: detail.blockers,
          onForce: () => removeQ.mutate({ id: vars.id, force: true }),
        })
      }
    },
  })

  const removeTemplate = useMutation({
    mutationFn: (qid: string) => deleteQuestionTemplateApi(qid),
    onSuccess: (updated) => {
      invalidateForm()
      setModalQ((prev) => (prev && prev.id === updated.id ? { ...prev, config: updated.config ?? prev.config } : prev))
    },
  })

  const setFieldRule = (key: string, sourceKey: string, state: SourceRuleState) => {
    setDraftFields((prev) =>
      prev.map((f) => {
        if (f.key !== key || f.locked) return f
        const rules = { ...(f.source_rules ?? {}), [sourceKey]: state }
        return {
          ...f,
          source_rules: rules,
          enabled: Object.values(rules).some((v) => v !== "hidden"),
          required: Object.values(rules).some((v) => v === "required"),
        }
      }),
    )
    setFieldsDirty(true)
  }

  const setFieldCondition = (key: string, condition: QuestionCondition | null) => {
    setDraftFields((prev) => prev.map((f) => (f.key === key && !f.locked ? { ...f, condition } : f)))
    setFieldsDirty(true)
  }

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= questions.length) return
    const nextIds = questions.map((q) => q.id)
    const [item] = nextIds.splice(idx, 1)
    nextIds.splice(target, 0, item)
    reorderQ.mutate(nextIds)
  }

  const selectedTypeMeta = availableQuestionTypes.find((t) => t.value === modalQ?.question_type)
  const needsOptions = Boolean(selectedTypeMeta?.supports_options)
  const isFileUpload = Boolean(selectedTypeMeta?.supports_file)

  const birthdateField = draftFields.find((f) => f.key === "birthdate" || f.key === "date_of_birth")
  const hasPublicAgeCondition = Boolean(
    modalQ?.source_rules?.public &&
      modalQ.source_rules.public !== "hidden" &&
      modalQ.condition?.rules.some((r) => r.source === "applicant_age"),
  )
  const birthdateDisabledWarning =
    hasPublicAgeCondition && birthdateField && !birthdateField.enabled

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Application Role:</label>
          <select
            aria-label="Select question role"
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            className={`w-52 ${FILTER_SELECT_CLASS}`}
          >
            {CONFIGURABLE_ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {fieldsDirty && (
            <Button
              disabled={saveFieldConfig.isPending}
              onClick={() => saveFieldConfig.mutate()}
              className="h-10 px-5 gap-2 rounded-[10px] bg-green-600 hover:bg-green-700 text-white"
            >
              <Save size={14} /> {saveFieldConfig.isPending ? "Saving…" : "Save Changes"}
            </Button>
          )}
          <Button
            className="h-10 px-5 gap-1.5 shrink-0 rounded-[10px] bg-[#653F84] hover:bg-[#53326e] text-white"
            onClick={() => {
              setModalError(null)
              setModalQ(buildEmptyQuestion(availableSources, formConfig?.default_file_config))
            }}
          >
            <Plus size={14} /> Add Question
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-8"><div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-6 flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-base font-bold text-foreground tabular-nums">
                Questions ({draftFields.length + questions.length})
              </h2>
            </div>

            <div className="flex flex-col gap-2.5">
              {draftFields.map((f, idx) => {
                const fRules = f.source_rules ?? {}
                const fHasCondition = Boolean(f.condition?.rules && f.condition.rules.length > 0)
                return (
                  <div key={f.key} className="flex flex-col rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="w-4 shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-muted-foreground">{idx + 1}</span>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-sm font-medium text-foreground">{f.label}</span>
                          {fHasCondition && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-primary">
                              <GitBranch size={11} />
                              Conditional
                            </span>
                          )}
                        </div>
                      </div>
                      {!f.locked && (
                        <button
                          type="button"
                          title="Edit condition"
                          onClick={() => setFieldCondKey(f.key)}
                          className="p-1.5 rounded-[10px] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                        >
                          <GitBranch size={14} />
                        </button>
                      )}
                    </div>

                    {!f.locked && (
                      <div className="mt-3 border-t border-border/60 pt-3">
                        <div className="flex flex-wrap items-end gap-3">
                          {availableSources.map((src) => (
                            <SourceRuleField
                              key={src.key}
                              label={src.label}
                              ariaLabel={`${f.label} ${src.label}`}
                              value={fRules[src.key] ?? "optional"}
                              onChange={(next) => setFieldRule(f.key, src.key, next)}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              {questions.map((q, i) => {
                const rules = q.source_rules ?? {}
                const hasCondition = Boolean(q.condition?.rules && q.condition.rules.length > 0)
                return (
                  <div key={q.id} className="flex flex-col rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="w-4 shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                          {draftFields.length + i + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">{q.question_text}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="text-[11px] capitalize text-muted-foreground">
                              {q.question_type.replace("_", " ")}
                            </span>
                            {hasCondition && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-primary">
                                <GitBranch size={11} />
                                Conditional
                              </span>
                            )}
                            {q.question_type === "file_upload" && q.config?.template_filename && (
                              <span className="text-[11px] text-muted-foreground">
                                {q.config.template_filename}
                              </span>
                            )}
                            {q.options.length > 0 && (
                              <span className="text-[11px] text-muted-foreground">Options: {q.options.join(", ")}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          title="Move up"
                          disabled={i === 0 || reorderQ.isPending}
                          onClick={() => moveQuestion(i, -1)}
                          className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          disabled={i === questions.length - 1 || reorderQ.isPending}
                          onClick={() => moveQuestion(i, 1)}
                          className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          title="Edit question"
                          onClick={() => {
                            setModalError(null)
                            const nextRules: Record<string, SourceRuleState> = {}
                            for (const s of availableSources) {
                              nextRules[s.key] = rules[s.key] ?? (q.enabled === false ? "hidden" : q.required ? "required" : "optional")
                            }
                            setModalQ({
                              id: q.id,
                              question_text: q.question_text,
                              question_type: q.question_type,
                              options: q.options.length > 0 ? q.options : [""],
                              source_rules: nextRules,
                              config: {
                                ...(formConfig?.default_file_config ?? DEFAULT_FILE_CONFIG_FALLBACK),
                                ...(q.config ?? {}),
                              },
                              templateFile: null,
                              condition: q.condition ?? null,
                            })
                          }}
                          className="p-1.5 rounded-[10px] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          title="Delete question"
                          onClick={() => removeQ.mutate({ id: q.id })}
                          className="p-1.5 rounded-[10px] text-muted-foreground hover:text-rose-600 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 border-t border-border/60 pt-3">
                      <div className="flex flex-wrap items-end gap-3">
                        {availableSources.map((src) => (
                          <SourceRuleField
                            key={src.key}
                            label={src.label}
                            ariaLabel={`${q.question_text} ${src.label}`}
                            value={rules[src.key] ?? "optional"}
                            onChange={(nextState) =>
                              updateQ.mutate({
                                id: q.id,
                                data: { source_rules: { ...rules, [src.key]: nextState } },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="xl:col-span-6 flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-base font-bold text-foreground">Live Preview</h2>
            </div>
            <ApplicationLivePreview
              role={audience}
              fields={draftFields}
              questions={questions}
              availableSources={availableSources}
            />
          </div>
        </div>
      )}

      {modalQ && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setModalQ(null) }}
        >
          <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[10px]">
            <CardContent className="p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-foreground text-sm">{modalQ.id ? "Edit question" : "New question"}</p>
                <button type="button" onClick={() => setModalQ(null)} className="text-muted-foreground hover:text-foreground cursor-pointer">
                  <X size={16} />
                </button>
              </div>

              {modalError && (
                <div className="rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                  {modalError}
                </div>
              )}

              <div className="flex flex-col gap-3">
                <textarea
                  value={modalQ.question_text}
                  onChange={(e) => setModalQ({ ...modalQ, question_text: e.target.value })}
                  placeholder="Question text"
                  rows={2}
                  className="w-full p-3 bg-background border border-border rounded-[10px] text-sm focus:outline-none resize-none"
                />
                <select
                  value={modalQ.question_type}
                  onChange={(e) => setModalQ({ ...modalQ, question_type: e.target.value as ApplyQuestionType })}
                  className="h-9 px-3 bg-background border border-border rounded-[10px] text-sm focus:outline-none"
                >
                  {availableQuestionTypes.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>

                {/* Per-source visibility & requiredness */}
                <div className="flex flex-col gap-2 pt-2 border-t border-border/60">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Show for</span>
                    {availableSources.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        {(["required", "optional", "hidden"] as SourceRuleState[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              const next: Record<string, SourceRuleState> = {}
                              for (const s of availableSources) next[s.key] = st
                              setModalQ({ ...modalQ, source_rules: next })
                            }}
                            className="text-[11px] px-2 py-0.5 rounded-[10px] border border-border hover:bg-muted text-muted-foreground capitalize cursor-pointer"
                          >
                            All {st}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    {availableSources.map((src) => (
                      <div key={src.key} className="flex items-center justify-between gap-2">
                        <span className="text-sm text-foreground">{src.label}</span>
                        <select
                          value={modalQ.source_rules[src.key] ?? "optional"}
                          onChange={(e) =>
                            setModalQ({
                              ...modalQ,
                              source_rules: { ...modalQ.source_rules, [src.key]: e.target.value as SourceRuleState },
                            })
                          }
                          className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs font-semibold focus:outline-none"
                        >
                          <option value="required">Required</option>
                          <option value="optional">Optional</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Options for radio / multiple_choice */}
                {needsOptions && (
                  <div className="flex flex-col gap-2 pt-2 border-t border-border/60">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Options</p>
                    {modalQ.options.map((opt, i) => (
                      <div key={i} className="flex gap-2">
                        <div className="flex-1">
                          <input
                            className="input rounded-[10px]"
                            placeholder={`Option ${i + 1}`}
                            value={opt}
                            onChange={(e) => {
                              const next = [...modalQ.options]
                              next[i] = e.target.value
                              setModalQ({ ...modalQ, options: next })
                            }}
                          />
                        </div>
                        {modalQ.options.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setModalQ({ ...modalQ, options: modalQ.options.filter((_, j) => j !== i) })}
                            className="text-muted-foreground hover:text-rose-600 cursor-pointer"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setModalQ({ ...modalQ, options: [...modalQ.options, ""] })}
                      className="text-xs text-primary hover:underline text-left cursor-pointer"
                    >
                      + Add option
                    </button>
                  </div>
                )}

                {/* File upload configuration */}
                {isFileUpload && (
                  <div className="flex flex-col gap-3 pt-2 border-t border-border/60">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">File upload settings</p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">Template button label</label>
                        <input
                          className="input rounded-[10px]"
                          value={modalQ.config.template_button_label}
                          onChange={(e) =>
                            setModalQ({
                              ...modalQ,
                              config: { ...modalQ.config, template_button_label: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div>
                        <label className="text-xs text-muted-foreground block mb-1">Upload button label</label>
                        <input
                          className="input rounded-[10px]"
                          value={modalQ.config.upload_button_label}
                          onChange={(e) =>
                            setModalQ({
                              ...modalQ,
                              config: { ...modalQ.config, upload_button_label: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs text-muted-foreground">Template document</label>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold hover:bg-muted cursor-pointer">
                          <Upload size={13} />
                          <span>{modalQ.templateFile || modalQ.config.template_filename ? "Replace template" : "Upload template"}</span>
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null
                              setModalQ({ ...modalQ, templateFile: f })
                            }}
                          />
                        </label>
                        {modalQ.templateFile ? (
                          <span className="text-xs text-foreground">{modalQ.templateFile.name}</span>
                        ) : modalQ.config.template_filename ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-foreground">{modalQ.config.template_filename}</span>
                            {modalQ.id && (
                              <button
                                type="button"
                                onClick={() => removeTemplate.mutate(modalQ.id!)}
                                className="text-xs text-rose-600 hover:underline cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">No template</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">Accepted format</span>
                        <select
                          value={
                            modalQ.config.accepted_extensions.length === 1 && modalQ.config.accepted_extensions[0] === ".pdf"
                              ? "pdf"
                              : "any"
                          }
                          onChange={(e) =>
                            setModalQ({
                              ...modalQ,
                              config: { ...modalQ.config, accepted_extensions: e.target.value === "pdf" ? [".pdf"] : [] },
                            })
                          }
                          className="h-8 px-2 bg-background border border-border rounded-[10px] text-xs font-semibold"
                        >
                          <option value="pdf">PDF only</option>
                          <option value="any">All formats</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">Max MB</span>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={modalQ.config.max_size_mb}
                          onChange={(e) =>
                            setModalQ({
                              ...modalQ,
                              config: { ...modalQ.config, max_size_mb: Number(e.target.value) || 10 },
                            })
                          }
                          className="w-16 h-8 px-2 bg-background border border-border rounded-[10px] text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <ConditionBuilder
                  condition={modalQ.condition}
                  onChange={(next) => setModalQ({ ...modalQ, condition: next })}
                  questions={questions.filter((x) => x.id !== modalQ.id)}
                  fieldSources={conditionFieldSources}
                  builtInSources={builtInConditionSources}
                  operatorsByType={operatorsByType}
                  fieldOperators={fieldOperators}
                />
                {birthdateDisabledWarning && (
                  <div className="flex items-center gap-2 rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>Date of birth is currently hidden on the public form — public applicants will be blocked from submitting.</span>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <Button variant="outline" className="flex-1 rounded-[10px]" onClick={() => setModalQ(null)}>Cancel</Button>
                <Button
                  className="flex-1 rounded-[10px] bg-[#653F84] hover:bg-[#53326e] text-white"
                  disabled={!modalQ.question_text.trim() || createQ.isPending || updateQ.isPending}
                  onClick={() => {
                    setModalError(null)
                    if (modalQ.id) {
                      updateQ.mutate({
                        id: modalQ.id,
                        data: {
                          question_text: modalQ.question_text,
                          question_type: modalQ.question_type,
                          options: needsOptions ? modalQ.options.map((o) => o.trim()).filter(Boolean) : [],
                          source_rules: modalQ.source_rules,
                          config: isFileUpload ? modalQ.config : undefined,
                          condition: modalQ.condition && modalQ.condition.rules.length > 0 ? modalQ.condition : null,
                        },
                        templateFile: isFileUpload ? modalQ.templateFile : null,
                      })
                    } else {
                      createQ.mutate(modalQ)
                    }
                  }}
                >
                  {createQ.isPending || updateQ.isPending ? "Saving…" : "Save question"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {fieldCondKey && (() => {
        const target = draftFields.find((f) => f.key === fieldCondKey)
        if (!target) return null
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            onClick={(e) => { if (e.target === e.currentTarget) setFieldCondKey(null) }}
          >
            <Card className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[10px]">
              <CardContent className="p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-foreground text-sm">{target.label}</p>
                  <button type="button" onClick={() => setFieldCondKey(null)} className="text-muted-foreground hover:text-foreground cursor-pointer">
                    <X size={16} />
                  </button>
                </div>
                <ConditionBuilder
                  condition={target.condition ?? null}
                  onChange={(next) => setFieldCondition(target.key, next)}
                  questions={questions}
                  fieldSources={conditionFieldSources.filter((s) => s.key !== target.key)}
                  builtInSources={builtInConditionSources}
                  operatorsByType={operatorsByType}
                  fieldOperators={fieldOperators}
                />
                <Button className="rounded-[10px] bg-[#653F84] hover:bg-[#53326e] text-white" onClick={() => setFieldCondKey(null)}>
                  Done
                </Button>
              </CardContent>
            </Card>
          </div>
        )
      })()}

      {guardAction && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setGuardAction(null) }}
        >
          <Card className="w-full max-w-md rounded-[10px]">
            <CardContent className="p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <AlertTriangle size={18} />
                  <p className="font-semibold text-sm">Dependent Questions Blocked</p>
                </div>
                <button type="button" onClick={() => setGuardAction(null)} className="text-muted-foreground hover:text-foreground cursor-pointer">
                  <X size={16} />
                </button>
              </div>

              <p className="text-sm text-foreground">{guardAction.message}</p>

              <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-background p-3">
                {guardAction.blockers.map((b) => (
                  <div key={b.id} className="flex flex-col gap-1 border-b border-border/50 pb-2 last:border-0 last:pb-0">
                    <span className="text-sm font-medium text-foreground">{b.question_text}</span>
                    {b.source_labels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {b.source_labels.map((lbl) => (
                          <span key={lbl} className="text-[11px] px-2 py-0.5 rounded-[10px] bg-muted text-muted-foreground">
                            {lbl}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <p className="text-xs text-rose-600 dark:text-rose-400">
                Removing these conditions may cause dependent questions to become always shown.
              </p>

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 rounded-[10px]" onClick={() => setGuardAction(null)}>
                  Cancel
                </Button>
                <Button
                  className="flex-1 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white"
                  disabled={updateQ.isPending || removeQ.isPending}
                  onClick={guardAction.onForce}
                >
                  Remove conditions & proceed
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
