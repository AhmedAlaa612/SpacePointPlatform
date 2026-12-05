import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  FileDown,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react"
import {
  createAudienceGroup,
  createEstimatorProgram,
  deleteAudienceGroup,
  deleteEstimatorProgram,
  downloadEstimatorRequestPdf,
  getEstimatorAnalytics,
  listAudienceGroups,
  listEstimatorPrograms,
  listEstimatorRequests,
  updateAudienceGroup,
  updateCaseStudyMapping,
  updateEstimatorProgram,
  updateEstimatorRequest,
  type AudienceGoal,
  type AudienceGroupCreate,
  type EstimatorProgramCreate,
  type EstimatorRequestItem,
  type WebsiteAudienceGroup,
  type WebsiteEstimatorProgram,
} from "@/api/websiteEstimator"
import { getWebsiteCaseStudies, type WebsiteCaseStudy } from "@/api/websiteCaseStudies"
import { useToast } from "@/components/ui/toast"

type SubTab = "requests" | "analytics" | "audiences" | "programs" | "case-studies"

const REQUEST_STATUSES = [
  { value: "new", label: "New" },
  { value: "proposal_sent", label: "Proposal Sent" },
  { value: "call_booked", label: "Call Booked" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
]

const inputCls =
  "h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"

const selectCls =
  "!w-auto shrink-0 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    new: "bg-muted text-foreground border-border",
    proposal_sent: "bg-primary/15 text-primary border-primary/30",
    call_booked: "bg-primary text-primary-foreground border-primary",
    won: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    lost: "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30",
  }
  const label = REQUEST_STATUSES.find((s) => s.value === status)?.label ?? status
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 text-xs font-semibold rounded-[10px] border ${
        styles[status] || styles.new
      }`}
    >
      {label}
    </span>
  )
}

export function WebsiteEstimatorPanel() {
  const [subTab, setSubTab] = useState<SubTab>("requests")

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <h2 className="text-xl font-bold text-foreground">
          Program Estimator &amp; Requests
        </h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["requests", "Requests"],
              ["analytics", "Analytics"],
              ["audiences", "Audience Groups"],
              ["programs", "Programs & Ladders"],
              ["case-studies", "Case Study Mapping"],
            ] as [SubTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-4 py-2 text-sm font-semibold rounded-[10px] transition ${
                subTab === id
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-card text-foreground hover:opacity-80"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {subTab === "requests" && <RequestsTab />}
      {subTab === "analytics" && <AnalyticsTab />}
      {subTab === "audiences" && <AudienceGroupsTab />}
      {subTab === "programs" && <ProgramsAndLaddersTab />}
      {subTab === "case-studies" && <CaseStudyMappingTab />}
    </div>
  )
}

function SelectionBarChart({
  title,
  items,
}: {
  title: string
  items: { label: string; count: number }[]
}) {
  const maxVal = Math.max(...items.map((i) => i.count), 1)
  return (
    <div className="bg-card border border-border rounded-[10px] p-5 flex flex-col gap-4">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No selections recorded yet.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((item) => {
            const pct = Math.round((item.count / maxVal) * 100)
            return (
              <div key={item.label} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-foreground">{item.label}</span>
                  <span className="font-semibold text-primary">{item.count}</span>
                </div>
                <div className="h-2.5 w-full rounded-[10px] bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-[10px] bg-primary transition-all"
                    style={{ width: `${Math.max(pct, item.count > 0 ? 6 : 0)}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function AnalyticsTab() {
  const [days, setDays] = useState(30)
  const [selectedAudiences, setSelectedAudiences] = useState<string[]>([])

  const audiencesQ = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })

  const analyticsQ = useQuery({
    queryKey: ["estimator-analytics", days, selectedAudiences],
    queryFn: () => getEstimatorAnalytics(days, selectedAudiences),
  })

  const toggleAudience = (slug: string) => {
    setSelectedAudiences((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    )
  }

  const data = analyticsQ.data
  const programItems = (data?.program_breakdown ?? []).map((p) => ({
    label: p.program_name,
    count: p.sessions,
  }))
  const ageItems = (data?.age_group_breakdown ?? []).map((a) => ({
    label: a.label,
    count: a.sessions,
  }))
  const sizeItems = (data?.size_buckets ?? []).map((s) => ({
    label: s.label,
    count: s.sessions,
  }))
  const outcomeItems = (data?.outcome_breakdown ?? []).map((o) => ({
    label: o.label,
    count: o.sessions,
  }))
  const selectionLog = data?.selection_log ?? []

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedAudiences([])}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[10px] transition ${
              selectedAudiences.length === 0
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-foreground hover:opacity-80"
            }`}
          >
            All Audiences
          </button>
          {(audiencesQ.data ?? []).map((a) => {
            const active = selectedAudiences.includes(a.slug)
            return (
              <button
                key={a.slug}
                type="button"
                onClick={() => toggleAudience(a.slug)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[10px] transition ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-foreground hover:opacity-80"
                }`}
              >
                {a.title}
              </button>
            )
          })}
        </div>

        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="!w-36 shrink-0 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
        >
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SelectionBarChart title="Selected Programs" items={programItems} />
        <SelectionBarChart title="Selected Age Groups" items={ageItems} />
        <SelectionBarChart title="Selected Group Sizes" items={sizeItems} />
        <SelectionBarChart title="Session Outcomes" items={outcomeItems} />
      </div>

      <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <h4 className="text-sm font-semibold text-foreground">
            Visitor Selection Log
          </h4>
          <span className="text-xs font-medium text-muted-foreground">
            {selectionLog.length} sessions
          </span>
        </div>
        {analyticsQ.isLoading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            Loading selection log...
          </div>
        ) : selectionLog.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            No visitor selections match the selected audiences.
          </div>
        ) : (
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Audience</th>
                <th className="px-4 py-3">Goal</th>
                <th className="px-4 py-3">Case Study</th>
                <th className="px-4 py-3">Program</th>
                <th className="px-4 py-3">Participants</th>
                <th className="px-4 py-3">Cohorts</th>
                <th className="px-4 py-3">Age Group</th>
                <th className="px-4 py-3">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {selectionLog.map((row) => (
                <tr key={row.session_id} className="hover:bg-primary/5">
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                    {row.last_seen.slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="px-4 py-3 font-medium text-foreground">
                    {row.audience_title || row.audience_slug || "—"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {row.goal_label || "—"}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {row.case_study_title || "—"}
                  </td>
                  <td className="px-4 py-3 font-semibold text-foreground">
                    {row.program_name || row.program_slug || "—"}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {row.participants ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {row.cohorts ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-foreground">
                    {row.age_group || "—"}
                  </td>
                  <td className="px-4 py-3">
                    {row.submitted ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold rounded-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                        {row.request_mode === "call" ? "15-Min Call" : "Proposal"}{" "}
                        {row.reference_code ? row.reference_code : ""}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold rounded-[10px] bg-muted text-muted-foreground border border-border">
                        Explored
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function RequestsTab() {
  const qc = useQueryClient()
  const toast = useToast()

  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [modeFilter, setModeFilter] = useState("")
  const [audienceFilter, setAudienceFilter] = useState("")
  const [selected, setSelected] = useState<EstimatorRequestItem | null>(null)
  const [notesDraft, setNotesDraft] = useState("")

  const audiencesQ = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })

  const requestsQ = useQuery({
    queryKey: ["estimator-requests", statusFilter, modeFilter, audienceFilter, search],
    queryFn: () =>
      listEstimatorRequests({
        status: statusFilter || undefined,
        request_mode: modeFilter || undefined,
        audience_slug: audienceFilter || undefined,
        search: search.trim() || undefined,
      }),
  })

  const updateReq = useMutation({
    mutationFn: ({ id, status, admin_notes }: { id: string; status?: string; admin_notes?: string }) =>
      updateEstimatorRequest(id, { status, admin_notes }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      setSelected(updated)
      toast.success("Request updated")
    },
    onError: () => toast.error("Failed to update request"),
  })

  const requests = requestsQ.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-foreground">
            Submitted Requests
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search organization, name, reference..."
                className="h-9 pl-9 pr-3 w-64 bg-background border border-border rounded-[10px] text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
              />
            </div>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="!w-36 shrink-0 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">All types</option>
              <option value="proposal">Proposal</option>
              <option value="call">15-Min Call</option>
            </select>
            <select
              value={audienceFilter}
              onChange={(e) => setAudienceFilter(e.target.value)}
              className="!w-48 shrink-0 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">All audiences</option>
              {(audiencesQ.data ?? []).map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.title}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="!w-40 shrink-0 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
            >
              <option value="">All statuses</option>
              {REQUEST_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {requestsQ.isLoading ? (
          <div className="bg-card border border-border rounded-[10px] p-8 text-center text-sm text-muted-foreground">
            Loading estimator requests...
          </div>
        ) : requests.length === 0 ? (
          <div className="bg-card border border-border rounded-[10px] p-8 text-center text-sm text-muted-foreground">
            No estimator requests match your filters.
          </div>
        ) : (
          <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Organization / Contact</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Audience &amp; Program</th>
                  <th className="px-4 py-3">Participants</th>
                  <th className="px-4 py-3">Estimate</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-primary/5">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-primary">
                      {r.reference_code || r.id.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">
                        {r.organization_name || r.contact_name || "—"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {r.contact_name ? `${r.contact_name} ` : ""}
                        {r.email}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2.5 py-1 text-xs font-semibold rounded-[10px] border ${
                          r.request_mode === "call"
                            ? "bg-muted text-foreground border-border"
                            : "bg-primary/15 text-primary border-primary/30"
                        }`}
                      >
                        {r.request_mode === "call" ? "15-Min Call" : "Proposal"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">{r.program_name || "—"}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.audience_label || r.audience_slug || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {r.participants ?? "—"} ({r.cohorts ?? 1} cohorts)
                    </td>
                    <td className="px-4 py-3 font-semibold text-foreground">
                      {r.estimated_total_aed
                        ? `AED ${r.estimated_total_aed.toLocaleString()}`
                        : "Custom quote"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(r)
                            setNotesDraft(r.admin_notes || "")
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-[10px] border border-border bg-background text-foreground hover:opacity-80"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadEstimatorRequestPdf(
                              r.id,
                              `${r.reference_code || "estimate"}.pdf`
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-1"
                        >
                          <FileDown size={13} />
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-[10px] max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 flex flex-col gap-5">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="font-mono text-xs font-semibold text-primary">
                  {selected.reference_code || selected.id}
                </p>
                <h4 className="text-lg font-bold text-foreground mt-0.5">
                  {selected.organization_name || selected.contact_name || selected.email}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-2 rounded-[10px] border border-border text-muted-foreground hover:text-foreground"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-xs font-semibold uppercase text-muted-foreground">Contact</span>
                <p className="font-semibold text-foreground">{selected.contact_name || "—"}</p>
                <p className="text-foreground">{selected.email}</p>
                <p className="text-foreground">{selected.phone || "—"}</p>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-muted-foreground">Program</span>
                <p className="font-semibold text-foreground">{selected.program_name || "—"}</p>
                <p className="text-foreground">{selected.audience_label || "—"}</p>
                <p className="text-muted-foreground">{selected.goal_text || "—"}</p>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-muted-foreground">Scope</span>
                <p className="text-foreground">Participants: {selected.participants ?? "—"}</p>
                <p className="text-foreground">Cohorts: {selected.cohorts ?? 1}</p>
                <p className="text-foreground">Age Group: {selected.age_group || "—"}</p>
                <p className="text-foreground">Language: {selected.language || "—"}</p>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-muted-foreground">
                  Delivery &amp; Estimate
                </span>
                <p className="text-foreground">Location: {selected.location_pref || "—"}</p>
                <p className="text-foreground">Start: {selected.preferred_start || "Flexible"}</p>
                <p className="text-foreground">Schedule: {selected.schedule_pref || "—"}</p>
                <p className="font-bold text-primary">
                  {selected.estimated_total_aed
                    ? `AED ${selected.estimated_total_aed.toLocaleString()} (excl. VAT)`
                    : "Custom quote"}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <label className="text-xs font-semibold uppercase text-muted-foreground">
                Pipeline Status
              </label>
              <div className="flex flex-wrap gap-2">
                {REQUEST_STATUSES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() =>
                      updateReq.mutate({
                        id: selected.id,
                        status: s.value,
                        admin_notes: notesDraft,
                      })
                    }
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[10px] ${
                      selected.status === s.value
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-background text-foreground hover:opacity-80"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <label className="text-xs font-semibold uppercase text-muted-foreground mt-2">
                Internal Notes
              </label>
              <textarea
                rows={3}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                className="w-full p-3 bg-background border border-border rounded-[10px] text-sm text-foreground focus:outline-none focus:border-primary"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadEstimatorRequestPdf(
                      selected.id,
                      `${selected.reference_code || "estimate"}.pdf`
                    )
                  }
                  className="px-4 py-2 text-sm font-semibold rounded-[10px] border border-border text-foreground hover:opacity-80 inline-flex items-center gap-2"
                >
                  <FileDown size={15} />
                  Download Letterhead PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateReq.mutate({
                      id: selected.id,
                      status: selected.status,
                      admin_notes: notesDraft,
                    })
                  }
                  disabled={updateReq.isPending}
                  className="px-5 py-2 text-sm font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  Save Notes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function AudienceGroupsTab() {
  const qc = useQueryClient()
  const toast = useToast()

  const audiencesQ = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })
  const programsQ = useQuery({
    queryKey: ["estimator-programs"],
    queryFn: listEstimatorPrograms,
  })

  const [editing, setEditing] = useState<WebsiteAudienceGroup | null>(null)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<AudienceGroupCreate>({
    slug: "",
    title: "",
    subtitle: "",
    default_participants: 30,
    default_age_group: "12–14",
    allowed_age_groups: ["6–11", "12–14", "15–18"],
    goals: [],
    display_order: 10,
    is_active: true,
  })

  const saveCreate = useMutation({
    mutationFn: (payload: AudienceGroupCreate) => createAudienceGroup(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-audiences"] })
      setCreating(false)
      toast.success("Audience group created")
    },
    onError: () => toast.error("Could not create audience group"),
  })

  const saveUpdate = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: AudienceGroupCreate }) =>
      updateAudienceGroup(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-audiences"] })
      setEditing(null)
      toast.success("Audience group updated")
    },
    onError: () => toast.error("Could not update audience group"),
  })

  const removeAud = useMutation({
    mutationFn: (id: string) => deleteAudienceGroup(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-audiences"] })
      toast.success("Audience group deleted")
    },
  })

  const startCreate = () => {
    setEditing(null)
    setCreating(true)
    setDraft({
      slug: "",
      title: "",
      subtitle: "",
      default_participants: 30,
      default_age_group: "12–14",
      allowed_age_groups: ["6–11", "12–14", "15–18"],
      goals: [
        {
          id: `goal-${Date.now().toString(36)}`,
          title: "",
          description: "",
          default_program_slug: programsQ.data?.[0]?.slug || "",
          default_participants: 30,
        },
      ],
      display_order: (audiencesQ.data?.length ?? 0) + 1,
      is_active: true,
    })
  }

  const startEdit = (a: WebsiteAudienceGroup) => {
    setCreating(false)
    setEditing(a)
    setDraft({
      slug: a.slug,
      title: a.title,
      subtitle: a.subtitle,
      default_participants: a.default_participants,
      default_age_group: a.default_age_group,
      allowed_age_groups: a.allowed_age_groups ?? [],
      goals: a.goals ?? [],
      display_order: a.display_order,
      is_active: a.is_active,
    })
  }

  const addGoal = () => {
    setDraft((prev) => ({
      ...prev,
      goals: [
        ...prev.goals,
        {
          id: `goal-${Date.now().toString(36)}-${prev.goals.length + 1}`,
          title: "",
          description: "",
          default_program_slug: programsQ.data?.[0]?.slug || "",
          default_participants: prev.default_participants,
        },
      ],
    }))
  }

  const updateGoal = (idx: number, patch: Partial<AudienceGoal>) => {
    setDraft((prev) => ({
      ...prev,
      goals: prev.goals.map((g, i) => (i === idx ? { ...g, ...patch } : g)),
    }))
  }

  const removeGoal = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      goals: prev.goals.filter((_, i) => i !== idx),
    }))
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-foreground">
          Audience Groups &amp; Onboarding Goals
        </h3>
        <button
          type="button"
          onClick={startCreate}
          className="px-4 py-2 text-sm font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-2"
        >
          <Plus size={15} />
          Add Audience Group
        </button>
      </div>

      {(creating || editing) && (
        <div className="border-y border-border py-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-bold text-foreground">
              {editing ? `Edit ${editing.title}` : "New Audience Group"}
            </h4>
            <button
              type="button"
              onClick={() => {
                setCreating(false)
                setEditing(null)
              }}
              className="p-1.5 rounded-[10px] border border-border text-muted-foreground hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Slug</span>
              <input
                type="text"
                disabled={Boolean(editing)}
                value={draft.slug}
                onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                className={`${inputCls} disabled:opacity-60`}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Title</span>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Default Size</span>
              <input
                type="number"
                value={draft.default_participants}
                onChange={(e) =>
                  setDraft({ ...draft, default_participants: Number(e.target.value) || 30 })
                }
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Default Age</span>
              <select
                value={draft.default_age_group}
                onChange={(e) => setDraft({ ...draft, default_age_group: e.target.value })}
                className={inputCls}
              >
                {["6–11", "12–14", "15–18", "University", "Graduates", "Adults / Employees"].map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-4">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                Allowed Age Groups (multi-select shown to visitors for this audience)
              </span>
              <div className="flex flex-wrap gap-2">
                {["6–11", "12–14", "15–18", "University", "Graduates", "Adults / Employees"].map((ag) => {
                  const selected = (draft.allowed_age_groups || []).includes(ag)
                  return (
                    <button
                      key={ag}
                      type="button"
                      onClick={() => {
                        const cur = draft.allowed_age_groups || []
                        const next = selected ? cur.filter((x) => x !== ag) : [...cur, ag]
                        setDraft({ ...draft, allowed_age_groups: next })
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold transition ${
                        selected
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-card text-foreground hover:opacity-80"
                      }`}
                    >
                      {ag}
                    </button>
                  )
                })}
              </div>
            </div>
            <label className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Subtitle</span>
              <input
                type="text"
                value={draft.subtitle}
                onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="flex items-center gap-2 pt-5">
              <input
                type="checkbox"
                checked={draft.is_active}
                onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <span className="text-sm font-semibold text-foreground">Active on Website</span>
            </label>
          </div>

          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                Step-2 Goals &amp; Program Mapping
              </span>
              <button
                type="button"
                onClick={addGoal}
                className="px-3 py-1.5 text-xs font-semibold rounded-[10px] border border-primary/40 text-primary hover:bg-primary/10 inline-flex items-center gap-1"
              >
                <Plus size={13} />
                Add Goal
              </button>
            </div>
            {draft.goals.map((g, idx) => (
              <div
                key={g.id}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border border-border rounded-[10px] p-3"
              >
                <input
                  type="text"
                  value={g.title}
                  placeholder="Goal title"
                  onChange={(e) => updateGoal(idx, { title: e.target.value })}
                  className="sm:col-span-4 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                />
                <input
                  type="text"
                  value={g.description}
                  placeholder="Description"
                  onChange={(e) => updateGoal(idx, { description: e.target.value })}
                  className="sm:col-span-4 h-9 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                />
                <select
                  value={g.default_program_slug}
                  onChange={(e) => updateGoal(idx, { default_program_slug: e.target.value })}
                  className="sm:col-span-2 h-9 px-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
                >
                  {(programsQ.data ?? []).map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={g.default_participants}
                  onChange={(e) =>
                    updateGoal(idx, { default_participants: Number(e.target.value) || 30 })
                  }
                  className="sm:col-span-1 h-9 px-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
                />
                <button
                  type="button"
                  onClick={() => removeGoal(idx)}
                  className="sm:col-span-1 h-9 flex items-center justify-center rounded-[10px] border border-border text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                editing
                  ? saveUpdate.mutate({ id: editing.id, payload: draft })
                  : saveCreate.mutate(draft)
              }
              disabled={saveCreate.isPending || saveUpdate.isPending}
              className="px-5 py-2 text-sm font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {editing ? "Save Changes" : "Create Group"}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(audiencesQ.data ?? []).map((a) => (
          <div
            key={a.id}
            className="bg-card border border-border rounded-[10px] p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs text-primary">{a.slug}</span>
                  <h4 className="text-base font-bold text-foreground">{a.title}</h4>
                </div>
                <span
                  className={`px-2.5 py-0.5 text-xs font-semibold rounded-[10px] border ${
                    a.is_active
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                      : "bg-muted text-muted-foreground border-border"
                  }`}
                >
                  {a.is_active ? "Active" : "Hidden"}
                </span>
              </div>
              <p className="text-sm text-muted-foreground mt-1">{a.subtitle}</p>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {(a.goals ?? []).map((g) => (
                  <span
                    key={g.id}
                    className="px-2.5 py-1 text-xs font-medium rounded-[10px] bg-primary/15 text-primary border border-primary/25"
                  >
                    {g.title}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
              <span>
                Default: {a.default_participants} participants, Age {a.default_age_group}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(a)}
                  className="px-3 py-1.5 font-semibold rounded-[10px] border border-border text-foreground hover:opacity-80"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => removeAud.mutate(a.id)}
                  className="px-2.5 py-1.5 font-semibold rounded-[10px] border border-border text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ProgramsAndLaddersTab() {
  const qc = useQueryClient()
  const toast = useToast()

  const programsQ = useQuery({
    queryKey: ["estimator-programs"],
    queryFn: listEstimatorPrograms,
  })
  const audiencesQ = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })

  const [editing, setEditing] = useState<WebsiteEstimatorProgram | null>(null)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<EstimatorProgramCreate>({
    slug: "",
    name: "",
    tagline: "",
    duration: "",
    basis: "Per participant",
    pricing_mode: "ladder",
    ladder_key: null,
    cohort_prices: [500, 450, 425, 400, 375, 350, 325, 300],
    base_price: 500,
    min_participants: 15,
    max_participants: 300,
    min_charge: null,
    min_cohorts_for_ladder: null,
    kit_ratio: 5,
    kit_rule: "standard",
    instructor_ratio: 10,
    min_instructors: 2,
    instructor_rule: "standard",
    audience_slugs: ["school", "uni", "org", "family"],
    default_location: "On-site at venue",
    display_order: 10,
    is_active: true,
  })

  const saveCreate = useMutation({
    mutationFn: (payload: EstimatorProgramCreate) => createEstimatorProgram(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-programs"] })
      setCreating(false)
      toast.success("Program created")
    },
    onError: () => toast.error("Could not create program"),
  })

  const saveUpdate = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: EstimatorProgramCreate }) =>
      updateEstimatorProgram(id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-programs"] })
      setEditing(null)
      toast.success("Program updated")
    },
    onError: () => toast.error("Could not update program"),
  })

  const removeProg = useMutation({
    mutationFn: (id: string) => deleteEstimatorProgram(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-programs"] })
      toast.success("Program deleted")
    },
  })

  const startEdit = (p: WebsiteEstimatorProgram) => {
    setCreating(false)
    setEditing(p)
    setDraft({
      slug: p.slug,
      name: p.name,
      tagline: p.tagline,
      duration: p.duration,
      basis: p.basis,
      pricing_mode: p.pricing_mode,
      ladder_key: p.ladder_key,
      cohort_prices: p.cohort_prices ?? [],
      base_price: p.base_price,
      min_participants: p.min_participants,
      max_participants: p.max_participants,
      min_charge: p.min_charge ?? null,
      min_cohorts_for_ladder: p.min_cohorts_for_ladder ?? null,
      kit_ratio: p.kit_ratio,
      kit_rule: p.kit_rule,
      instructor_ratio: p.instructor_ratio,
      min_instructors: p.min_instructors,
      instructor_rule: p.instructor_rule,
      audience_slugs: p.audience_slugs ?? [],
      default_location: p.default_location,
      display_order: p.display_order,
      is_active: p.is_active,
    })
  }

  const startCreate = () => {
    setEditing(null)
    setCreating(true)
    setDraft({
      slug: "",
      name: "",
      tagline: "",
      duration: "",
      basis: "Per participant",
      pricing_mode: "per_head",
      ladder_key: null,
      cohort_prices: [],
      base_price: 500,
      min_participants: 15,
      max_participants: 200,
      min_charge: null,
      min_cohorts_for_ladder: null,
      kit_ratio: 5,
      kit_rule: "standard",
      instructor_ratio: 10,
      min_instructors: 2,
      instructor_rule: "standard",
      audience_slugs: ["school", "uni", "org", "family"],
      default_location: "On-site at venue",
      display_order: (programsQ.data?.length ?? 0) + 1,
      is_active: true,
    })
  }

  const toggleAudience = (slug: string) => {
    setDraft((prev) => ({
      ...prev,
      audience_slugs: prev.audience_slugs.includes(slug)
        ? prev.audience_slugs.filter((s) => s !== slug)
        : [...prev.audience_slugs, slug],
    }))
  }

  const setLadderVal = (idx: number, val: number) => {
    setDraft((prev) => {
      const next = [...(prev.cohort_prices.length ? prev.cohort_prices : [0, 0, 0, 0, 0, 0, 0, 0])]
      next[idx] = val
      return { ...prev, cohort_prices: next }
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-foreground">
          Public List Prices &amp; Cohort Discount Ladders
        </h3>
        <button
          type="button"
          onClick={startCreate}
          className="px-4 py-2 text-sm font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 inline-flex items-center gap-2"
        >
          <Plus size={15} />
          Add Program Format
        </button>
      </div>

      {(creating || editing) && (
        <div className="border-y border-border py-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h4 className="text-base font-bold text-foreground">
              {editing ? `Edit ${editing.name}` : "New Estimator Program"}
            </h4>
            <button
              type="button"
              onClick={() => {
                setCreating(false)
                setEditing(null)
              }}
              className="p-1.5 rounded-[10px] border border-border text-muted-foreground hover:text-foreground"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Slug</span>
              <input
                type="text"
                disabled={Boolean(editing)}
                value={draft.slug}
                onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                className={`${inputCls} disabled:opacity-60`}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Program Name</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Duration</span>
              <input
                type="text"
                value={draft.duration}
                onChange={(e) => setDraft({ ...draft, duration: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Pricing Mode</span>
              <select
                value={draft.pricing_mode}
                onChange={(e) => setDraft({ ...draft, pricing_mode: e.target.value })}
                className={inputCls}
              >
                <option value="ladder">Cohort Ladder (Per Participant)</option>
                <option value="ladder_min_charge">Ladder + Min Charge</option>
                <option value="party_graduated">Party Graduated (10–30 + Multi-Cohort)</option>
                <option value="journey_terms">The Journey (1 / 2 / 3-Year Terms)</option>
                <option value="per_head">Per Participant (Flat)</option>
                <option value="fixed_cohort">Fixed Cohort Fee</option>
                <option value="custom_quote">Custom Quote Only</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Tagline</span>
              <input
                type="text"
                value={draft.tagline}
                onChange={(e) => setDraft({ ...draft, tagline: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                Base List Price (AED)
              </span>
              <input
                type="number"
                value={draft.base_price}
                onChange={(e) => setDraft({ ...draft, base_price: Number(e.target.value) || 0 })}
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Min Charge (AED)</span>
              <input
                type="number"
                value={draft.min_charge ?? ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    min_charge: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className={inputCls}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Min Participants</span>
              <input
                type="number"
                value={draft.min_participants}
                onChange={(e) =>
                  setDraft({ ...draft, min_participants: Number(e.target.value) || 1 })
                }
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Max Participants</span>
              <input
                type="number"
                value={draft.max_participants}
                onChange={(e) =>
                  setDraft({ ...draft, max_participants: Number(e.target.value) || 300 })
                }
                className={inputCls}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                Kit Ratio (1 per N)
              </span>
              <input
                type="number"
                value={draft.kit_ratio}
                onChange={(e) => setDraft({ ...draft, kit_ratio: Number(e.target.value) || 0 })}
                className={inputCls}
              />
            </label>
            <label className="flex items-center gap-2 pt-5">
              <input
                type="checkbox"
                checked={draft.is_active}
                onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <span className="text-sm font-semibold text-foreground">Active on Website</span>
            </label>
          </div>

          {(draft.pricing_mode === "ladder" ||
            draft.pricing_mode === "ladder_min_charge" ||
            draft.pricing_mode === "party_graduated") && (
            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <span className="text-xs font-semibold uppercase text-muted-foreground">
                1–8+ Cohort Price Ladder (AED per participant)
              </span>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <label key={idx} className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-muted-foreground">
                      {idx === 7 ? "8+" : idx + 1} cohorts
                    </span>
                    <input
                      type="number"
                      value={draft.cohort_prices[idx] ?? 0}
                      onChange={(e) => setLadderVal(idx, Number(e.target.value) || 0)}
                      className="h-9 px-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 border-t border-border pt-4">
            <span className="text-xs font-semibold uppercase text-muted-foreground">
              Visible Audience Groups
            </span>
            <div className="flex flex-wrap gap-2">
              {(audiencesQ.data ?? []).map((a) => {
                const active = draft.audience_slugs.includes(a.slug)
                return (
                  <button
                    key={a.slug}
                    type="button"
                    onClick={() => toggleAudience(a.slug)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[10px] ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-background text-foreground hover:opacity-80"
                    }`}
                  >
                    {a.title}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() =>
                editing
                  ? saveUpdate.mutate({ id: editing.id, payload: draft })
                  : saveCreate.mutate(draft)
              }
              disabled={saveCreate.isPending || saveUpdate.isPending}
              className="px-5 py-2 text-sm font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {editing ? "Save Program" : "Create Program"}
            </button>
          </div>
        </div>
      )}

      <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground border-b border-border">
            <tr>
              <th className="px-4 py-3">Program</th>
              <th className="px-4 py-3">Mode</th>
              <th className="px-4 py-3">Base Price</th>
              <th className="px-4 py-3">Participants</th>
              <th className="px-4 py-3">Audiences</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(programsQ.data ?? []).map((p) => (
              <tr key={p.id} className="hover:bg-primary/5">
                <td className="px-4 py-3">
                  <div className="font-semibold text-foreground">{p.name}</div>
                  <div className="text-xs text-muted-foreground">{p.duration}</div>
                </td>
                <td className="px-4 py-3 text-xs font-mono text-primary">{p.pricing_mode}</td>
                <td className="px-4 py-3 font-semibold text-foreground">
                  {p.pricing_mode === "custom_quote"
                    ? "Custom Quote"
                    : `AED ${p.base_price.toLocaleString()}`}
                </td>
                <td className="px-4 py-3 text-foreground">
                  {p.min_participants}–{p.max_participants}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {p.audience_slugs.map((s) => (
                      <span
                        key={s}
                        className="px-2 py-0.5 text-xs font-medium rounded-[10px] bg-primary/15 text-primary"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`px-2 py-0.5 text-xs font-semibold rounded-[10px] border ${
                      p.is_active
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30"
                        : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    {p.is_active ? "Active" : "Hidden"}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-[10px] border border-border text-foreground hover:opacity-80"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeProg.mutate(p.id)}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded-[10px] border border-border text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function CaseStudyMappingTab() {
  const qc = useQueryClient()
  const toast = useToast()

  const caseStudiesQ = useQuery({
    queryKey: ["website-case-studies"],
    queryFn: () => getWebsiteCaseStudies(),
  })
  const audiencesQ = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })
  const programsQ = useQuery({
    queryKey: ["estimator-programs"],
    queryFn: listEstimatorPrograms,
  })

  const [edits, setEdits] = useState<
    Record<
      string,
      { audience_groups: string[]; mapped_program_slug: string; default_participants: number }
    >
  >({})

  const saveMap = useMutation({
    mutationFn: ({
      id,
      audience_groups,
      mapped_program_slug,
      default_participants,
    }: {
      id: string
      audience_groups: string[]
      mapped_program_slug: string | null
      default_participants: number | null
    }) =>
      updateCaseStudyMapping(id, {
        audience_groups,
        mapped_program_slug,
        default_participants,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["website-case-studies"] })
      toast.success("Case study mapping saved")
    },
    onError: () => toast.error("Failed to save case study mapping"),
  })

  const getRowState = (cs: WebsiteCaseStudy) =>
    edits[cs.id] ?? {
      audience_groups: cs.audience_groups ?? [],
      mapped_program_slug: cs.mapped_program_slug ?? "",
      default_participants: cs.default_participants ?? 30,
    }

  const toggleGroup = (cs: WebsiteCaseStudy, slug: string) => {
    const cur = getRowState(cs)
    const nextGroups = cur.audience_groups.includes(slug)
      ? cur.audience_groups.filter((s) => s !== slug)
      : [...cur.audience_groups, slug]
    setEdits((prev) => ({
      ...prev,
      [cs.id]: { ...cur, audience_groups: nextGroups },
    }))
  }

  return (
    <div className="flex flex-col gap-4">
      <h3 className="text-base font-semibold text-foreground">
        Map Case Studies to Estimator Audience Groups
      </h3>

      <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-muted/50 text-xs font-semibold uppercase tracking-wide text-muted-foreground border-b border-border">
            <tr>
              <th className="px-4 py-3">Case Study</th>
              <th className="px-4 py-3">Shown To Audiences</th>
              <th className="px-4 py-3">Mapped Estimator Program</th>
              <th className="px-4 py-3">Preset Size</th>
              <th className="px-4 py-3 text-right">Save</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(caseStudiesQ.data ?? []).map((cs) => {
              const st = getRowState(cs)
              return (
                <tr key={cs.id} className="hover:bg-primary/5">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-foreground">{cs.title}</div>
                    <div className="text-xs text-muted-foreground">{cs.category}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {(audiencesQ.data ?? []).map((a) => {
                        const checked = st.audience_groups.includes(a.slug)
                        return (
                          <button
                            key={a.slug}
                            type="button"
                            onClick={() => toggleGroup(cs, a.slug)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-[10px] ${
                              checked
                                ? "bg-primary text-primary-foreground"
                                : "border border-border bg-background text-foreground hover:opacity-80"
                            }`}
                          >
                            {a.title}
                          </button>
                        )
                      })}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={st.mapped_program_slug}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [cs.id]: { ...st, mapped_program_slug: e.target.value },
                        }))
                      }
                      className={selectCls}
                    >
                      <option value="">None</option>
                      {(programsQ.data ?? []).map((p) => (
                        <option key={p.slug} value={p.slug}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      value={st.default_participants}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [cs.id]: {
                            ...st,
                            default_participants: Number(e.target.value) || 30,
                          },
                        }))
                      }
                      className="h-9 w-24 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        saveMap.mutate({
                          id: cs.id,
                          audience_groups: st.audience_groups,
                          mapped_program_slug: st.mapped_program_slug || null,
                          default_participants: st.default_participants,
                        })
                      }
                      disabled={saveMap.isPending}
                      className="px-4 py-1.5 text-xs font-semibold rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90"
                    >
                      Save
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
