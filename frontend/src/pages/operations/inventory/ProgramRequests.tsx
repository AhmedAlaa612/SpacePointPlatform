import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Building2,
  Calendar,
  Clock,
  Columns3,
  Download,
  FileDown,
  FileText,
  GraduationCap,
  List,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Tag,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from "lucide-react"
import {
  createEstimatorRequest,
  deleteEstimatorRequest,
  downloadEstimatorRequestPdf,
  listAudienceGroups,
  listEstimatorPrograms,
  listEstimatorRequests,
  listEstimatorRequestsPaged,
  updateEstimatorRequest,
  type EstimatorRequestItem,
} from "@/api/websiteEstimator"
import {
  getClientIndividualApi,
  getCommercialDocsApi,
  openCommercialDocPdfApi,
  updateClientIndividualApi,
} from "@/api/inventory"
import { sendWebsiteLeadToPoolApi } from "@/api/sales"
import { PaginationBar } from "@/components/ui/PaginationBar"
import { useToast } from "@/components/ui/toast"
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { DEFAULT_PAGE_SIZE } from "@/types/pagination"
import {
  ClientPickerField,
  type ClientPickerSelection,
} from "@/components/inventory/ClientPickerField"
import { CommercialDocModal } from "@/pages/operations/inventory/CommercialDocModal"
import {
  ConfirmDialog,
  Field,
  Modal,
  ModalActions,
  Spinner,
} from "@/pages/admin/components/common"
import type { CommercialDocType } from "@/types/inventory"
import { cn, getErrorMessage } from "@/lib/utils"

const BOARD_COLUMNS = [
  {
    id: "submitted",
    title: "Submitted",
    targetStatus: "new",
    statuses: new Set(["new"]),
  },
  {
    id: "processing",
    title: "Under Processing",
    targetStatus: "proposal_sent",
    statuses: new Set(["proposal_sent", "call_booked"]),
  },
  {
    id: "closed",
    title: "Closed",
    targetStatus: "closed",
    statuses: new Set(["closed", "won", "lost"]),
  },
] as const

const STAGE_OPTIONS = [
  { value: "new", label: "Submitted", matches: new Set(["new"]) },
  {
    value: "proposal_sent",
    label: "Under Processing",
    matches: new Set(["proposal_sent", "call_booked"]),
  },
  {
    value: "closed",
    label: "Closed",
    matches: new Set(["closed", "won", "lost"]),
  },
] as const

const DEFAULT_LABELS = [
  "Planning",
  "Not Interested",
  "Follow-up",
] as const

const AGE_GROUP_OPTIONS = [
  "6–11",
  "12–14",
  "15–18",
  "University",
  "Graduates",
  "Adults / Employees",
] as const

const LANGUAGE_OPTIONS = ["Bilingual", "English", "Arabic"] as const

const LOCATION_OPTIONS = [
  "On-site at venue",
  "SpacePoint Facility (Sharjah)",
  "Live Online",
  "Hybrid",
] as const

const SCHEDULE_OPTIONS = [
  "Flexible / To Be Confirmed",
  "Weekdays (School / Work hours)",
  "After-school / Evening",
  "Weekend Intensive",
  "School Break / Holiday Camp",
] as const

function statusLabel(status: string): string {
  return STAGE_OPTIONS.find((s) => s.matches.has(status))?.label ?? "Submitted"
}

function statusChipStyle(status: string): string {
  if (status === "closed" || status === "won" || status === "lost") {
    return "border-green-600/60 text-green-700 dark:text-green-400 bg-transparent"
  }
  if (status === "proposal_sent" || status === "call_booked") {
    return "border-primary text-primary bg-transparent"
  }
  return "border-primary/50 text-primary bg-transparent"
}

function buildProgramLineDescription(req: EstimatorRequestItem): string {
  const parts: string[] = []
  if (req.audience_label) parts.push(`Audience: ${req.audience_label}`)
  if (req.participants) {
    parts.push(`Participants: ${req.participants} (${req.cohorts ?? 1} cohort${(req.cohorts ?? 1) === 1 ? "" : "s"})`)
  }
  if (req.age_group) parts.push(`Age group: ${req.age_group}`)
  if (req.language) parts.push(`Language: ${req.language}`)
  if (req.location_pref) parts.push(`Location: ${req.location_pref}`)
  if (req.schedule_pref) parts.push(`Schedule: ${req.schedule_pref}`)
  if (req.preferred_start) parts.push(`Preferred start: ${req.preferred_start}`)
  if (req.kits_needed) parts.push(`Kits: ${req.kits_needed}`)
  if (req.instructors_label) parts.push(`Instructors: ${req.instructors_label}`)
  if (req.goal_text) parts.push(`Goal: ${req.goal_text}`)
  return parts.join("\n")
}

export default function ProgramRequestsPage() {
  const qc = useQueryClient()
  const toast = useToast()

  const [viewMode, setViewMode] = useState<"board" | "list">("board")
  const [search, setSearch] = useState("")
  const debouncedSearch = useDebouncedValue(search, 250)
  const [modeFilter, setModeFilter] = useState("")
  const [labelFilter, setLabelFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [deletingReq, setDeletingReq] = useState<EstimatorRequestItem | null>(null)

  const {
    data: boardRequests = [],
    isLoading: loadingBoard,
    isError: errorBoard,
  } = useQuery({
    queryKey: ["estimator-requests", "board", modeFilter, debouncedSearch],
    queryFn: () =>
      listEstimatorRequests({
        request_mode: modeFilter || undefined,
        search: debouncedSearch.trim() || undefined,
      }),
    enabled: viewMode === "board",
  })

  const {
    data: pagedData,
    isLoading: loadingPaged,
    isFetching: fetchingPaged,
    isError: errorPaged,
  } = useQuery({
    queryKey: ["estimator-requests", "list", modeFilter, debouncedSearch, labelFilter, page, pageSize],
    queryFn: () =>
      listEstimatorRequestsPaged({
        request_mode: modeFilter || undefined,
        search: debouncedSearch.trim() || undefined,
        label: labelFilter === "all" ? undefined : labelFilter,
        page,
        page_size: pageSize,
      }),
    enabled: viewMode === "list",
    placeholderData: keepPreviousData,
  })

  const isLoading = viewMode === "board" ? loadingBoard : loadingPaged && !pagedData
  const isError = viewMode === "board" ? errorBoard : errorPaged
  const requests = viewMode === "board" ? boardRequests : (pagedData?.items ?? [])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch, modeFilter, labelFilter, viewMode])

  const allLabels = useMemo(
    () =>
      Array.from(
        new Set([
          ...DEFAULT_LABELS,
          ...requests.flatMap((r) => r.labels ?? []).map((l) => l.trim()).filter(Boolean),
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [requests],
  )

  const visibleRequests = useMemo(
    () =>
      labelFilter === "all"
        ? boardRequests
        : boardRequests.filter((r) =>
            (r.labels ?? []).some((l) => l.toLowerCase() === labelFilter.toLowerCase()),
          ),
    [boardRequests, labelFilter],
  )

  const pageRequests = pagedData?.items ?? []
  const totalRequests = pagedData?.total ?? 0
  const totalPages = pagedData?.total_pages ?? 1

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedId) ?? null,
    [requests, selectedId],
  )

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEstimatorRequest(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      if (deletingReq && selectedId === deletingReq.id) setSelectedId(null)
      setDeletingReq(null)
      toast.success("Program request deleted")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not delete program request")),
  })

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-foreground tracking-tight">Program Requests</h1>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="h-9 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={15} /> Log Program Request
        </button>
      </div>

      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, organization, contact, program"
              className="w-full h-9 pl-8 pr-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            aria-label="Filter by request type"
            className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
          >
            <option value="">All types</option>
            <option value="proposal">Proposal</option>
            <option value="call">15-Min Call</option>
          </select>

          <div className="relative inline-flex items-center">
            <Tag
              size={13}
              className="absolute left-2.5 text-muted-foreground pointer-events-none"
            />
            <select
              value={labelFilter}
              onChange={(e) => setLabelFilter(e.target.value)}
              aria-label="Filter by label"
              className="h-9 pl-7 pr-7 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
            >
              <option value="all">All Labels</option>
              {allLabels.map((lbl) => (
                <option key={lbl} value={lbl}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("board")}
            className={cn(
              "h-8 px-2.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer",
              viewMode === "board"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Columns3 size={13} /> Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={cn(
              "h-8 px-2.5 rounded-[8px] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer",
              viewMode === "list"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <List size={13} /> List
          </button>
        </div>
      </div>

      {/* Board or List */}
      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : isError ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          Could not load program requests.
        </p>
      ) : viewMode === "board" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {BOARD_COLUMNS.map((col) => {
            const colItems = visibleRequests.filter((r) => col.statuses.has(r.status))
            return (
              <div
                key={col.id}
                className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
              >
                <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {col.title}
                  </h2>
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold text-muted-foreground tabular-nums">
                    {colItems.length}
                  </span>
                </div>

                {colItems.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                    No requests in {col.title.toLowerCase()}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colItems.map((r) => {
                      const docCount = r.document_count ?? 0
                      const hasChips =
                        (r.labels ?? []).length > 0 || r.request_mode === "call"
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setSelectedId(r.id)}
                          className="w-full text-left rounded-[10px] border border-border bg-background hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-primary">
                              {r.reference_code || r.id.slice(0, 8)}
                            </span>
                            <span className="text-xs font-bold text-foreground tabular-nums">
                              {r.estimated_total_aed
                                ? `AED ${r.estimated_total_aed.toLocaleString()}`
                                : "Custom quote"}
                            </span>
                          </div>

                          <div className="space-y-0.5">
                            <div className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                              <GraduationCap size={13} className="text-primary shrink-0" />
                              <span>{r.program_name || "Custom Training Program"}</span>
                            </div>
                            <div className="text-xs text-foreground flex items-center gap-1.5">
                              <Building2 size={11} className="text-muted-foreground shrink-0" />
                              <span>{r.organization_name || r.contact_name || r.email}</span>
                            </div>
                            {r.organization_name && r.contact_name && (
                              <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                                <UserIcon size={11} className="shrink-0" />
                                <span>{r.contact_name}</span>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-border text-muted-foreground">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Users size={11} />
                              {r.participants ? `${r.participants} pax` : "Scope TBD"}
                              {r.cohorts ? ` (${r.cohorts}c)` : ""}
                            </span>
                            <div className="flex items-center gap-2">
                              {docCount > 0 && (
                                <span className="inline-flex items-center gap-1 text-primary font-semibold tabular-nums">
                                  <FileText size={11} /> {docCount}
                                </span>
                              )}
                              <span className="tabular-nums">
                                {new Date(r.created_at).toLocaleDateString()}
                              </span>
                            </div>
                          </div>

                          {hasChips && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {r.request_mode === "call" && (
                                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent font-semibold text-foreground">
                                  15-Min Call
                                </span>
                              )}
                              {(r.labels ?? []).map((lbl) => (
                                <span
                                  key={lbl}
                                  className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent font-bold text-primary"
                                >
                                  {lbl}
                                </span>
                              ))}
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {pageRequests.map((r) => {
            const docCount = r.document_count ?? 0
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 flex flex-wrap items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-primary">
                      {r.reference_code || r.id.slice(0, 8)}
                    </span>
                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                        statusChipStyle(r.status),
                      )}
                    >
                      {statusLabel(r.status)}
                    </span>
                    <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-muted-foreground">
                      {r.request_mode === "call" ? "15-Min Call" : "Proposal"}
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      {r.program_name || "Custom Training Program"}
                    </span>
                    {(r.labels ?? []).map((lbl) => (
                      <span
                        key={lbl}
                        className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent text-xs font-bold text-primary"
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                    <span className="text-foreground font-medium">
                      {r.organization_name || r.contact_name || r.email}
                    </span>
                    {r.participants && (
                      <span className="tabular-nums">
                        {r.participants} participants ({r.cohorts ?? 1} cohort
                        {(r.cohorts ?? 1) === 1 ? "" : "s"})
                      </span>
                    )}
                    {docCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-primary font-semibold tabular-nums">
                        <FileText size={12} /> {docCount} doc{docCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <span className="text-muted-foreground inline-flex items-center gap-1 tabular-nums">
                    <Clock size={12} /> {new Date(r.created_at).toLocaleDateString()}
                  </span>
                  <span className="font-bold text-sm text-foreground tabular-nums">
                    {r.estimated_total_aed
                      ? `AED ${r.estimated_total_aed.toLocaleString()}`
                      : "Custom quote"}
                  </span>
                </div>
              </button>
            )
          })}

          {pageRequests.length === 0 && (
            <div className="rounded-[10px] border border-dashed border-border p-10 text-center">
              <GraduationCap size={20} className="mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">No program requests match this filter.</p>
            </div>
          )}

          <PaginationBar
            page={page}
            pageSize={pageSize}
            total={totalRequests}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="requests"
            isFetching={fetchingPaged}
          />
        </div>
      )}

      {/* Detail Drawer */}
      {selectedRequest && (
        <ProgramRequestDrawer
          request={selectedRequest}
          reusableLabels={allLabels}
          onClose={() => setSelectedId(null)}
          onRequestDelete={() => setDeletingReq(selectedRequest)}
        />
      )}

      {/* Manual Log Modal */}
      {createOpen && (
        <LogProgramRequestModal
          reusableLabels={allLabels}
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            setCreateOpen(false)
            setSelectedId(created.id)
          }}
        />
      )}

      {/* Delete Confirm */}
      {deletingReq && (
        <ConfirmDialog
          title="Delete program request?"
          description={`Permanently delete ${deletingReq.reference_code || deletingReq.id}? Linked quotations and invoices will stay in Invoices & Quotes.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          pending={deleteMut.isPending}
          onCancel={() => setDeletingReq(null)}
          onConfirm={() => deleteMut.mutate(deletingReq.id)}
        />
      )}
    </div>
  )
}

/* ── Slide-Over Detail Drawer ──────────────────────────────────────────────── */

function ProgramRequestDrawer({
  request,
  reusableLabels,
  onClose,
  onRequestDelete,
}: {
  request: EstimatorRequestItem
  reusableLabels: string[]
  onClose: () => void
  onRequestDelete: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [notesDraft, setNotesDraft] = useState(request.admin_notes ?? "")
  const [labelDraft, setLabelDraft] = useState("")
  const [editingScope, setEditingScope] = useState(false)
  const [scopeProgram, setScopeProgram] = useState(request.program_name ?? "")
  const [scopeParticipants, setScopeParticipants] = useState(
    request.participants != null ? String(request.participants) : "",
  )
  const [scopeCohorts, setScopeCohorts] = useState(String(request.cohorts ?? 1))
  const [scopeEstimate, setScopeEstimate] = useState(
    request.estimated_total_aed != null ? String(request.estimated_total_aed) : "",
  )
  const [scopeLocation, setScopeLocation] = useState(request.location_pref ?? "")
  const [scopeSchedule, setScopeSchedule] = useState(request.schedule_pref ?? "")
  const [scopeStart, setScopeStart] = useState(request.preferred_start ?? "")
  const [docModalType, setDocModalType] = useState<CommercialDocType | null>(null)

  useEffect(() => {
    setNotesDraft(request.admin_notes ?? "")
    setScopeProgram(request.program_name ?? "")
    setScopeParticipants(request.participants != null ? String(request.participants) : "")
    setScopeCohorts(String(request.cohorts ?? 1))
    setScopeEstimate(request.estimated_total_aed != null ? String(request.estimated_total_aed) : "")
    setScopeLocation(request.location_pref ?? "")
    setScopeSchedule(request.schedule_pref ?? "")
    setScopeStart(request.preferred_start ?? "")
    setEditingScope(false)
  }, [request.id, request.updated_at])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !docModalType) onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [docModalType, onClose])

  const { data: linkedContact } = useQuery({
    queryKey: ["inv-client-individual", request.contact_id],
    queryFn: () => getClientIndividualApi(request.contact_id!),
    enabled: Boolean(request.contact_id),
  })

  const { data: linkedDocs = [], isLoading: loadingDocs } = useQuery({
    queryKey: ["inv-commercial-docs", "lead", request.id],
    queryFn: () => getCommercialDocsApi({ website_lead_id: request.id }),
  })

  const updateMut = useMutation({
    mutationFn: (payload: Parameters<typeof updateEstimatorRequest>[1]) =>
      updateEstimatorRequest(request.id, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      if (request.contact_id) {
        qc.invalidateQueries({ queryKey: ["inv-client-individual", request.contact_id] })
      }
      toast.success("Program request updated")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not update program request")),
  })

  const promoteClientMut = useMutation({
    mutationFn: () =>
      updateClientIndividualApi({
        id: request.contact_id!,
        client_stage: "client",
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-client-individual", request.contact_id] })
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      toast.success("Promoted lead to client")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not update client status")),
  })

  const sendToBdPoolMut = useMutation({
    mutationFn: () => sendWebsiteLeadToPoolApi(request.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["sales"] })
      toast.success("Sent to Business Development Pool")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not send to BD Pool")),
  })

  const currentLabels = request.labels ?? []
  const quickLabelPool = useMemo(
    () =>
      Array.from(
        new Map(
          [...DEFAULT_LABELS, ...reusableLabels]
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => [l.toLowerCase(), l]),
        ).values(),
      ),
    [reusableLabels],
  )

  const addLabel = (raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    if (currentLabels.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      setLabelDraft("")
      return
    }
    updateMut.mutate({ labels: [...currentLabels, clean] })
    setLabelDraft("")
  }

  const removeLabel = (lbl: string) => {
    updateMut.mutate({
      labels: currentLabels.filter((l) => l.toLowerCase() !== lbl.toLowerCase()),
    })
  }

  const handleSaveScope = () => {
    updateMut.mutate(
      {
        program_name: scopeProgram.trim() || undefined,
        participants: scopeParticipants.trim() ? Number(scopeParticipants) : undefined,
        cohorts: scopeCohorts.trim() ? Number(scopeCohorts) : undefined,
        estimated_total_aed: scopeEstimate.trim() ? Number(scopeEstimate) : undefined,
        location_pref: scopeLocation.trim() || undefined,
        schedule_pref: scopeSchedule.trim() || undefined,
        preferred_start: scopeStart.trim() || undefined,
      },
      { onSuccess: () => setEditingScope(false) },
    )
  }

  const prefilledDocLine = {
    title: request.program_name || "Training Program",
    description: buildProgramLineDescription(request) || null,
    quantity: 1,
    unit_price_aed: request.estimated_total_aed ?? 0,
    discount_aed: 0,
    vat_rate_pct: 5,
  }

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs font-bold text-primary">
                {request.reference_code || request.id.slice(0, 8)}
              </span>
              <span
                className={cn(
                  "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                  statusChipStyle(request.status),
                )}
              >
                {statusLabel(request.status)}
              </span>
              <span className="px-2.5 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-muted-foreground">
                {request.request_mode === "call" ? "15-Min Call" : "Proposal"}
              </span>
            </div>
            <h2 className="text-xl font-bold text-foreground">
              {request.program_name || "Custom Training Program"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {request.organization_name || request.contact_name || request.email}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={sendToBdPoolMut.isPending}
              onClick={() => sendToBdPoolMut.mutate()}
              className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold hover:bg-secondary cursor-pointer disabled:opacity-50"
            >
              Send to BD Pool
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Pipeline Status & Labels */}
        <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Pipeline Stage
            </span>
            <div className="flex flex-wrap gap-1.5">
              {STAGE_OPTIONS.map((opt) => {
                const active = opt.matches.has(request.status)
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={updateMut.isPending}
                    onClick={() => updateMut.mutate({ status: opt.value })}
                    className={cn(
                      "h-8 px-3 rounded-[10px] text-xs font-semibold cursor-pointer",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "border-[3px] border-border bg-transparent text-foreground hover:bg-muted",
                    )}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-3 border-t border-border">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Labels
            </span>
            <div className="flex flex-wrap gap-1.5">
              {currentLabels.map((lbl) => (
                <span
                  key={lbl}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent text-xs font-bold text-primary"
                >
                  {lbl}
                  <button
                    type="button"
                    onClick={() => removeLabel(lbl)}
                    aria-label={`Remove ${lbl}`}
                    className="hover:opacity-70 cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              {currentLabels.length === 0 && (
                <span className="text-xs text-muted-foreground">No labels yet</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickLabelPool
                .filter((l) => !currentLabels.some((c) => c.toLowerCase() === l.toLowerCase()))
                .slice(0, 8)
                .map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => addLabel(lbl)}
                    className="px-2 py-0.5 rounded-[10px] border border-border bg-background text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-primary cursor-pointer"
                  >
                    + {lbl}
                  </button>
                ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                addLabel(labelDraft)
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                placeholder="Add custom label"
                className="flex-1 h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <button
                type="submit"
                disabled={!labelDraft.trim() || updateMut.isPending}
                className="h-8 px-3 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>
        </div>

        {/* Linked Client Details */}
        <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Client &amp; Contact
            </span>
            {linkedContact && (
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "px-2.5 py-0.5 rounded-[10px] border-[3px] bg-transparent text-xs font-bold",
                    linkedContact.is_lead
                      ? "border-primary/60 text-primary"
                      : "border-green-600/60 text-green-700 dark:text-green-400",
                  )}
                >
                  {linkedContact.is_lead ? "Lead" : "Client"}
                </span>
                {linkedContact.is_lead && (
                  <button
                    type="button"
                    disabled={promoteClientMut.isPending}
                    onClick={() => promoteClientMut.mutate()}
                    className="h-7 px-2.5 rounded-[10px] border-[3px] border-green-600/60 bg-transparent text-green-700 dark:text-green-400 text-[11px] font-bold hover:bg-green-600/10 cursor-pointer"
                  >
                    Mark as Client
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            <div className="flex items-center gap-2 text-foreground font-medium">
              <UserIcon size={14} className="text-primary shrink-0" />
              <span>{linkedContact?.full_name || request.contact_name || "—"}</span>
            </div>
            {(linkedContact?.organization_name || request.organization_name) && (
              <div className="flex items-center gap-2 text-foreground">
                <Building2 size={14} className="text-primary shrink-0" />
                <span>{linkedContact?.organization_name || request.organization_name}</span>
              </div>
            )}
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <Mail size={13} className="shrink-0" />
              <span>{linkedContact?.email || request.email || "—"}</span>
            </div>
            {(linkedContact?.primary_phone_e164 || request.phone) && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <Phone size={13} className="shrink-0" />
                <span>{linkedContact?.primary_phone_e164 || request.phone}</span>
              </div>
            )}
          </div>
        </div>

        {/* Program Scope & Delivery */}
        <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Program Scope &amp; Estimate
            </span>
            <button
              type="button"
              onClick={() => setEditingScope((v) => !v)}
              className="h-7 px-2.5 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-foreground inline-flex items-center gap-1 hover:bg-muted cursor-pointer"
            >
              <Pencil size={11} /> {editingScope ? "Cancel" : "Edit Scope"}
            </button>
          </div>

          {editingScope ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Program Name">
                  <input
                    value={scopeProgram}
                    onChange={(e) => setScopeProgram(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
                  />
                </Field>
                <Field label="Estimated Total (AED)">
                  <input
                    type="number"
                    min={0}
                    value={scopeEstimate}
                    onChange={(e) => setScopeEstimate(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
                  />
                </Field>
                <Field label="Participants">
                  <input
                    type="number"
                    min={1}
                    value={scopeParticipants}
                    onChange={(e) => setScopeParticipants(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
                  />
                </Field>
                <Field label="Cohorts">
                  <input
                    type="number"
                    min={1}
                    value={scopeCohorts}
                    onChange={(e) => setScopeCohorts(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
                  />
                </Field>
                <Field label="Location">
                  <input
                    value={scopeLocation}
                    onChange={(e) => setScopeLocation(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
                  />
                </Field>
                <Field label="Schedule">
                  <input
                    value={scopeSchedule}
                    onChange={(e) => setScopeSchedule(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
                  />
                </Field>
                <Field label="Preferred Start">
                  <input
                    value={scopeStart}
                    onChange={(e) => setScopeStart(e.target.value)}
                    className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
                  />
                </Field>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={updateMut.isPending}
                  onClick={handleSaveScope}
                  className="h-8 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Save Scope
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-xs text-muted-foreground block">Audience</span>
                <span className="font-medium text-foreground">
                  {request.audience_label || request.audience_slug || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Estimated Total (excl. VAT)</span>
                <span className="font-bold text-primary tabular-nums">
                  {request.estimated_total_aed
                    ? `AED ${request.estimated_total_aed.toLocaleString()}`
                    : "Custom quote"}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Participants &amp; Cohorts</span>
                <span className="font-medium text-foreground tabular-nums">
                  {request.participants ?? "—"} participants ({request.cohorts ?? 1} cohort
                  {(request.cohorts ?? 1) === 1 ? "" : "s"})
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">Age Group &amp; Language</span>
                <span className="font-medium text-foreground">
                  {[request.age_group, request.language].filter(Boolean).join(", ") || "—"}
                </span>
              </div>
              <div className="flex items-start gap-1.5">
                <MapPin size={13} className="text-primary mt-0.5 shrink-0" />
                <div>
                  <span className="text-xs text-muted-foreground block">Location</span>
                  <span className="font-medium text-foreground">{request.location_pref || "—"}</span>
                </div>
              </div>
              <div className="flex items-start gap-1.5">
                <Calendar size={13} className="text-primary mt-0.5 shrink-0" />
                <div>
                  <span className="text-xs text-muted-foreground block">Preferred Start &amp; Schedule</span>
                  <span className="font-medium text-foreground">
                    {[request.preferred_start || "Flexible", request.schedule_pref]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </div>
              </div>
              {(request.kits_needed || request.instructors_label) && (
                <div className="sm:col-span-2 pt-2 border-t border-border flex flex-wrap gap-4 text-xs text-muted-foreground">
                  {request.kits_needed != null && (
                    <span className="tabular-nums">Kits needed: {request.kits_needed}</span>
                  )}
                  {request.instructors_label && (
                    <span>Instructors: {request.instructors_label}</span>
                  )}
                </div>
              )}
              {request.goal_text && (
                <div className="sm:col-span-2 pt-2 border-t border-border">
                  <span className="text-xs text-muted-foreground block">Goal</span>
                  <p className="text-xs text-foreground mt-0.5">{request.goal_text}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Quotations, Tax Invoices & Payment Receipts */}
        <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
              <FileText size={13} className="text-primary" /> Quotations, Invoices &amp; Receipts (
              {linkedDocs.length})
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setDocModalType("quotation")}
                className="h-7 px-2.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-[11px] font-bold inline-flex items-center gap-1 hover:bg-primary/10 cursor-pointer"
              >
                <Plus size={11} /> Quotation
              </button>
              <button
                type="button"
                onClick={() => setDocModalType("invoice")}
                className="h-7 px-2.5 rounded-[10px] border-[3px] border-border bg-transparent text-foreground text-[11px] font-bold inline-flex items-center gap-1 hover:bg-muted cursor-pointer"
              >
                <Plus size={11} /> Tax Invoice
              </button>
              <button
                type="button"
                onClick={() => setDocModalType("receipt")}
                className="h-7 px-2.5 rounded-[10px] border-[3px] border-green-600/60 bg-transparent text-green-700 dark:text-green-400 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-green-600/10 cursor-pointer"
              >
                <Plus size={11} /> Receipt
              </button>
            </div>
          </div>

          {loadingDocs ? (
            <Spinner />
          ) : linkedDocs.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No quotations or invoices created for this request yet. Issuing one automatically marks
              the lead as a Client.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {linkedDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="rounded-[10px] border border-border bg-background px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {doc.doc_number}
                    </span>
                    <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-[11px] font-semibold text-primary capitalize">
                      {doc.doc_type}
                    </span>
                    <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-semibold text-muted-foreground capitalize">
                      {doc.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-foreground tabular-nums">
                      AED {Number(doc.total_aed).toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openCommercialDocPdfApi({ id: doc.id, docNumber: doc.doc_number })}
                      className="h-7 px-2.5 rounded-[10px] border-[3px] border-border bg-transparent text-foreground text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-muted cursor-pointer"
                    >
                      <Download size={11} /> PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Internal Notes */}
        <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Internal Notes
          </span>
          <textarea
            rows={3}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Proposal details, call notes, follow-up actions"
            className="w-full p-3 rounded-[10px] border border-border bg-background text-sm text-foreground focus:outline-none focus:border-primary"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadEstimatorRequestPdf(
                    request.id,
                    `${request.reference_code || "estimate"}.pdf`,
                  )
                }
                className="h-8 px-3 rounded-[10px] border-[3px] border-border bg-transparent text-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-muted cursor-pointer"
              >
                <FileDown size={13} /> Estimate Sheet PDF
              </button>
              <button
                type="button"
                onClick={onRequestDelete}
                className="h-8 px-3 rounded-[10px] border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1 hover:bg-rose-600/10 cursor-pointer"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
            <button
              type="button"
              disabled={updateMut.isPending}
              onClick={() => updateMut.mutate({ admin_notes: notesDraft })}
              className="h-8 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
            >
              Save Notes
            </button>
          </div>
        </div>
      </div>

      {/* Shared Commercial Document Modal */}
      {docModalType && (
        <CommercialDocModal
          initialType={docModalType}
          initialContactId={request.contact_id ?? null}
          initialOrganizationId={linkedContact?.organization_id ?? null}
          initialClientName={linkedContact?.full_name || request.contact_name || request.organization_name || ""}
          initialClientOrganizationName={
            linkedContact?.organization_name || request.organization_name || null
          }
          initialClientTrn={linkedContact?.trn ?? null}
          initialClientEmail={linkedContact?.email || request.email || null}
          initialClientPhone={linkedContact?.primary_phone_e164 || request.phone || null}
          initialClientAddress={linkedContact?.billing_address ?? null}
          initialTitle={`Training Program — ${request.program_name || "Custom Program"}`}
          initialNotes={
            request.reference_code
              ? `Prepared for Program Request ${request.reference_code}`
              : undefined
          }
          initialLines={[prefilledDocLine]}
          websiteLeadId={request.id}
          onClose={() => setDocModalType(null)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "lead", request.id] })
            qc.invalidateQueries({ queryKey: ["estimator-requests"] })
            if (request.contact_id) {
              qc.invalidateQueries({ queryKey: ["inv-client-individual", request.contact_id] })
            }
          }}
        />
      )}
    </div>,
    document.body,
  )
}

/* ── Log Program Request Modal ─────────────────────────────────────────────── */

function LogProgramRequestModal({
  reusableLabels,
  onClose,
  onCreated,
}: {
  reusableLabels: string[]
  onClose: () => void
  onCreated: (created: EstimatorRequestItem) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: programs = [] } = useQuery({
    queryKey: ["estimator-programs"],
    queryFn: listEstimatorPrograms,
  })
  const { data: audiences = [] } = useQuery({
    queryKey: ["estimator-audiences"],
    queryFn: listAudienceGroups,
  })

  const [selectedClient, setSelectedClient] = useState<ClientPickerSelection | null>(null)
  const [requestMode, setRequestMode] = useState<"proposal" | "call">("proposal")
  const [programSlug, setProgramSlug] = useState("")
  const [customProgramName, setCustomProgramName] = useState("")
  const [audienceSlug, setAudienceSlug] = useState("")
  const [participants, setParticipants] = useState("30")
  const [cohorts, setCohorts] = useState("1")
  const [ageGroup, setAgeGroup] = useState<string>("12–14")
  const [language, setLanguage] = useState<string>("Bilingual")
  const [locationPref, setLocationPref] = useState<string>("On-site at venue")
  const [schedulePref, setSchedulePref] = useState<string>("Flexible / To Be Confirmed")
  const [preferredStart, setPreferredStart] = useState("")
  const [estimatedTotal, setEstimatedTotal] = useState("")
  const [labels, setLabels] = useState<string[]>([])
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")

  const selectedProgram = programs.find((p) => p.slug === programSlug)
  const selectedAudience = audiences.find((a) => a.slug === audienceSlug)

  const createMut = useMutation({
    mutationFn: () => {
      if (!selectedClient) throw new Error("Select a client or lead first")
      const progName =
        selectedProgram?.name || customProgramName.trim() || "Custom Training Program"
      return createEstimatorRequest({
        contact_id: selectedClient.contact_id,
        contact_name: selectedClient.name,
        email: selectedClient.email,
        phone: selectedClient.phone,
        organization_name: selectedClient.organization_name,
        request_mode: requestMode,
        program_slug: selectedProgram?.slug ?? null,
        program_name: progName,
        audience_slug: selectedAudience?.slug ?? null,
        audience_label: selectedAudience?.title ?? null,
        participants: participants.trim() ? Number(participants) : null,
        cohorts: cohorts.trim() ? Number(cohorts) : 1,
        age_group: ageGroup || null,
        language: language || null,
        location_pref: locationPref || null,
        schedule_pref: schedulePref || null,
        preferred_start: preferredStart.trim() || null,
        estimated_total_aed: estimatedTotal.trim() ? Number(estimatedTotal) : null,
        labels,
        admin_notes: notes.trim() || null,
      })
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      if (created.contact_id) {
        qc.invalidateQueries({ queryKey: ["inv-client-individual", created.contact_id] })
      }
      toast.success(`Logged ${created.reference_code || "program request"}`)
      onCreated(created)
    },
    onError: (e) => setError(getErrorMessage(e, "Could not log program request")),
  })

  const toggleLabel = (lbl: string) => {
    setLabels((prev) =>
      prev.includes(lbl) ? prev.filter((x) => x !== lbl) : [...prev, lbl],
    )
  }

  const labelChoices = Array.from(new Set([...DEFAULT_LABELS, ...reusableLabels]))

  return (
    <Modal title="Log Program Request" onClose={onClose} maxWidth="sm:max-w-2xl max-w-2xl">
      <div className="flex flex-col gap-4">
        <ClientPickerField
          label="Client / Lead *"
          selected={selectedClient}
          onSelect={setSelectedClient}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Request Type">
            <select
              value={requestMode}
              onChange={(e) => setRequestMode(e.target.value as "proposal" | "call")}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              <option value="proposal">Proposal</option>
              <option value="call">15-Min Call</option>
            </select>
          </Field>

          <Field label="Audience">
            <select
              value={audienceSlug}
              onChange={(e) => setAudienceSlug(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              <option value="">Select audience</option>
              {audiences.map((a) => (
                <option key={a.slug} value={a.slug}>
                  {a.title}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Training Program">
            <select
              value={programSlug}
              onChange={(e) => setProgramSlug(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              <option value="">Custom program</option>
              {programs.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>

          {!programSlug && (
            <Field label="Custom Program Name">
              <input
                value={customProgramName}
                onChange={(e) => setCustomProgramName(e.target.value)}
                placeholder="Training program title"
                className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
              />
            </Field>
          )}

          <Field label="Participants">
            <input
              type="number"
              min={1}
              value={participants}
              onChange={(e) => setParticipants(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
            />
          </Field>

          <Field label="Cohorts">
            <input
              type="number"
              min={1}
              value={cohorts}
              onChange={(e) => setCohorts(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
            />
          </Field>

          <Field label="Age Group">
            <select
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              {AGE_GROUP_OPTIONS.map((ag) => (
                <option key={ag} value={ag}>
                  {ag}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Language">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Location">
            <select
              value={locationPref}
              onChange={(e) => setLocationPref(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              {LOCATION_OPTIONS.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Schedule">
            <select
              value={schedulePref}
              onChange={(e) => setSchedulePref(e.target.value)}
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            >
              {SCHEDULE_OPTIONS.map((sch) => (
                <option key={sch} value={sch}>
                  {sch}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Preferred Start">
            <input
              value={preferredStart}
              onChange={(e) => setPreferredStart(e.target.value)}
              placeholder="e.g. Q2 2026 or Flexible"
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground"
            />
          </Field>

          <Field label="Estimated Total (AED)">
            <input
              type="number"
              min={0}
              value={estimatedTotal}
              onChange={(e) => setEstimatedTotal(e.target.value)}
              placeholder="Leave blank for custom quote"
              className="w-full h-10 px-3 rounded-[10px] border border-border bg-background text-sm text-foreground tabular-nums"
            />
          </Field>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Labels
          </span>
          <div className="flex flex-wrap gap-1.5">
            {labelChoices.map((lbl) => {
              const active = labels.includes(lbl)
              return (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => toggleLabel(lbl)}
                  className={cn(
                    "px-2.5 py-1 rounded-[10px] text-xs font-semibold cursor-pointer",
                    active
                      ? "border-[3px] border-primary bg-transparent text-primary"
                      : "border border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {lbl}
                </button>
              )
            })}
          </div>
        </div>

        <Field label="Internal Notes">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Context, goals, or special requirements"
            className="w-full px-3 py-2 rounded-[10px] border border-border bg-background text-sm text-foreground"
          />
        </Field>

        {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            createMut.mutate()
          }}
          loading={createMut.isPending}
          disabled={!selectedClient}
          label="Log Request"
        />
      </div>
    </Modal>
  )
}
