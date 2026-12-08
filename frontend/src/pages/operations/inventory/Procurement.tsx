import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  List,
  MessageSquare,
  PackageCheck,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  Tag,
  Upload,
  User as UserIcon,
  X,
  XCircle,
} from "lucide-react"
import {
  addProcurementNoteApi,
  approveProcurementRequestApi,
  cancelProcurementRequestApi,
  confirmProcurementReceiptFormApi,
  createVendorApi,
  getProcurementRequestApi,
  getProcurementRequestsApi,
  getProcurementSettingsApi,
  getVendorsApi,
  getWarehousesApi,
  rejectProcurementRequestApi,
  requestProcurementClarificationApi,
  updateProcurementLabelsApi,
  updateProcurementProcessingApi,
  updateProcurementSettingsApi,
  uploadProcurementReceiptApi,
} from "@/api/inventory"
import { useAuth } from "@/context/AuthContext"
import { useToast } from "@/components/ui/toast"
import { ConfirmDialog, Field, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import { ProcurementCreateModal } from "@/pages/operations/inventory/ProcurementCreateModal"
import { ProcurementImportModal } from "@/pages/operations/inventory/ProcurementImportModal"
import { ProcurementReceiveModal } from "@/pages/operations/inventory/ProcurementReceiveModal"
import type {
  ProcurementFulfillmentMode,
  ProcurementRequestDetail,
  ProcurementStatus,
} from "@/types/inventory"
import { cn, ensureAbsoluteUrl } from "@/lib/utils"

const STATUS_META: Record<ProcurementStatus, { label: string; badge: string }> = {
  pending_approval: {
    label: "Pending Approval",
    badge: "bg-transparent text-primary border-primary/50",
  },
  clarification_needed: {
    label: "Clarification Needed",
    badge: "bg-transparent text-rose-700 dark:text-rose-400 border-rose-600/50",
  },
  under_processing: {
    label: "Under Processing",
    badge: "bg-transparent text-primary border-primary/50",
  },
  partially_received: {
    label: "Partially Received",
    badge: "bg-transparent text-primary border-primary/50",
  },
  resolved: {
    label: "Resolved",
    badge: "bg-transparent text-green-700 dark:text-green-400 border-green-600/50",
  },
  rejected: {
    label: "Rejected",
    badge: "bg-transparent text-rose-700 dark:text-rose-400 border-rose-600/50",
  },
  cancelled: {
    label: "Cancelled",
    badge: "bg-transparent text-muted-foreground border-border",
  },
}

const PRIORITY_BADGE: Record<string, string> = {
  low: "bg-transparent text-muted-foreground border-border",
  medium: "bg-transparent text-primary border-primary/50",
  high: "bg-transparent text-rose-700 dark:text-rose-400 border-rose-600/50",
}

const PAGE_SIZE = 25

const PROCUREMENT_BOARD_COLUMNS = [
  {
    id: "submitted",
    title: "Submitted",
    statuses: new Set<string>(["pending_approval", "clarification_needed"]),
  },
  {
    id: "processing",
    title: "Under Processing",
    statuses: new Set<string>(["under_processing", "partially_received"]),
  },
  {
    id: "closed",
    title: "Closed",
    statuses: new Set<string>(["resolved", "rejected", "cancelled"]),
  },
] as const

const DEFAULT_PROCUREMENT_LABELS = [
  "Urgent",
  "Par Restock",
  "Awaiting Quote",
  "Receipt Pending",
] as const

function errMsg(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export default function ProcurementPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const searchParams = useSearch({ strict: false }) as {
    id?: string
    new?: string
    warehouse_id?: string
    item_id?: string
    qty?: number | string
    kit_id?: string
  }

  const { user, activeRole } = useAuth()
  const canApprove = activeRole === "coo" || activeRole === "admin"
  const canManage = activeRole !== "storekeeper"

  const [viewMode, setViewMode] = useState<"board" | "list">("board")
  const [warehouseFilter, setWarehouseFilter] = useState("")
  const [modeFilter, setModeFilter] = useState("")
  const [labelFilter, setLabelFilter] = useState("all")
  const [mineOnly, setMineOnly] = useState(false)
  const [searchText, setSearchText] = useState("")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string>(searchParams.id || "")
  const [customLabel, setCustomLabel] = useState("")

  const [createOpen, setCreateOpen] = useState(() => searchParams.new === "1")
  const [importOpen, setImportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editMode, setEditMode] = useState<"edit" | "resubmit" | null>(null)
  const [decisionModal, setDecisionModal] = useState<{
    action: "approve" | "reject" | "clarify"
    req: ProcurementRequestDetail
  } | null>(null)
  const [processingOpen, setProcessingOpen] = useState(false)
  const [receivingOpen, setReceivingOpen] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const [noteInput, setNoteInput] = useState("")

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: requests = [], isLoading } = useQuery({
    queryKey: [
      "inv-procurement",
      "list",
      warehouseFilter,
      modeFilter,
      mineOnly,
      searchText,
    ],
    queryFn: () =>
      getProcurementRequestsApi({
        warehouse_id: warehouseFilter || undefined,
        fulfillment_mode: modeFilter || undefined,
        mine: mineOnly,
        q: searchText.trim() || undefined,
      }),
  })

  // Open prefill modal or deep-linked request drawer if query params arrive after initial mount
  useEffect(() => {
    if (searchParams.new === "1") setCreateOpen(true)
    if (searchParams.id) setSelectedId(searchParams.id)
  }, [searchParams.new, searchParams.id])

  useEffect(() => {
    setPage(1)
  }, [warehouseFilter, modeFilter, labelFilter, mineOnly, searchText, viewMode])

  const allLabels = useMemo(
    () =>
      Array.from(
        new Set(
          requests.flatMap((r) => r.labels ?? []).map((l) => l.trim()).filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [requests],
  )

  const visibleRequests = useMemo(
    () =>
      labelFilter === "all"
        ? requests
        : requests.filter((r) =>
            (r.labels ?? []).some((l) => l.toLowerCase() === labelFilter.toLowerCase()),
          ),
    [requests, labelFilter],
  )

  const closeDrawer = () => {
    setSelectedId("")
    if (searchParams.id) {
      void navigate({ to: "/operations/inventory/procurement", search: {} as never })
    }
  }

  const hasNestedModal =
    createOpen ||
    !!editMode ||
    importOpen ||
    settingsOpen ||
    !!decisionModal ||
    processingOpen ||
    receivingOpen ||
    confirmCancelOpen

  useEffect(() => {
    if (!selectedId || hasNestedModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedId, hasNestedModal, searchParams.id])

  const totalPages = Math.max(1, Math.ceil(visibleRequests.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRequests = useMemo(
    () => visibleRequests.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [visibleRequests, safePage],
  )

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["inv-procurement", "detail", selectedId],
    queryFn: () => getProcurementRequestApi(selectedId),
    enabled: !!selectedId,
  })

  const refreshProcurement = (updatedId?: string) => {
    qc.invalidateQueries({ queryKey: ["inv-procurement"] })
    qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
    if (updatedId) setSelectedId(updatedId)
  }

  const uploadReceiptMut = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) =>
      uploadProcurementReceiptApi({ id, file }),
    onSuccess: (d) => {
      refreshProcurement(d.id)
      toast.success("Receipt uploaded")
    },
    onError: (e) => toast.error(errMsg(e, "Receipt upload failed")),
  })

  const confirmFormMut = useMutation({
    mutationFn: (id: string) => confirmProcurementReceiptFormApi({ id }),
    onSuccess: (d) => {
      refreshProcurement(d.id)
      toast.success("Receipt form submission confirmed")
    },
    onError: (e) => toast.error(errMsg(e, "Could not confirm receipt submission")),
  })

  const addNoteMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      addProcurementNoteApi({ id, body }),
    onSuccess: (d) => {
      setNoteInput("")
      refreshProcurement(d.id)
    },
    onError: (e) => toast.error(errMsg(e, "Could not add note")),
  })

  const cancelMut = useMutation({
    mutationFn: (id: string) => cancelProcurementRequestApi({ id }),
    onSuccess: (d) => {
      setConfirmCancelOpen(false)
      refreshProcurement(d.id)
      toast.success(`${d.request_number} cancelled`)
    },
    onError: (e) => toast.error(errMsg(e, "Could not cancel request")),
  })

  const labelsMut = useMutation({
    mutationFn: ({ id, labels }: { id: string; labels: string[] }) =>
      updateProcurementLabelsApi({ id, labels }),
    onSuccess: (d) => {
      refreshProcurement(d.id)
    },
    onError: (e) => toast.error(errMsg(e, "Could not update labels")),
  })

  const suggestedLabels = useMemo(() => {
    const merged = new Set<string>([...DEFAULT_PROCUREMENT_LABELS, ...allLabels])
    for (const l of detail?.labels ?? []) merged.add(l)
    return Array.from(merged)
  }, [allLabels, detail?.labels])

  const toggleDetailLabel = (lbl: string) => {
    if (!detail) return
    const current = detail.labels ?? []
    const exists = current.some((l) => l.toLowerCase() === lbl.toLowerCase())
    const next = exists
      ? current.filter((l) => l.toLowerCase() !== lbl.toLowerCase())
      : [...current, lbl]
    labelsMut.mutate({ id: detail.id, labels: next })
  }

  const addCustomDetailLabel = () => {
    const clean = customLabel.trim()
    if (!clean || !detail) return
    const current = detail.labels ?? []
    if (!current.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      labelsMut.mutate({ id: detail.id, labels: [...current, clean] })
    }
    setCustomLabel("")
  }

  const canEditSelected =
    !!detail &&
    (detail.status === "pending_approval" || detail.status === "clarification_needed") &&
    (detail.requested_by === user?.id || canManage || canApprove)

  const canCancelSelected =
    !!detail &&
    detail.total_received_qty === 0 &&
    !["resolved", "rejected", "cancelled"].includes(detail.status) &&
    (detail.requested_by === user?.id || canApprove)

  const clearPrefillQuery = () => {
    if (searchParams.new || searchParams.item_id || searchParams.kit_id) {
      void navigate({ to: "/operations/inventory/procurement", search: {} as never })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header & Actions */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-foreground tracking-tight">Procurement</h1>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-3.5 border border-border bg-card text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <Settings size={15} /> Settings
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <FileSpreadsheet size={15} /> Import Excel
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus size={15} /> New Request
          </button>
        </div>
      </div>

      {/* Compact Single-Row Filter Toolbar + Board/List Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative w-full sm:w-56">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search PR #, title, team..."
              className="h-9 w-full pl-8 pr-3 border border-border bg-card text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
            />
          </div>

          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="h-9 px-2.5 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary cursor-pointer"
          >
            <option value="">All warehouses</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.location_name ? `${w.location_name} — ${w.name}` : w.name}
              </option>
            ))}
          </select>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="h-9 px-2.5 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary cursor-pointer"
          >
            <option value="">All modes</option>
            <option value="team">Team Purchase</option>
            <option value="self">Self-Purchase</option>
          </select>

          <div className="relative inline-flex items-center">
            <Tag
              size={12}
              className="absolute left-2.5 text-muted-foreground pointer-events-none"
            />
            <select
              value={labelFilter}
              onChange={(e) => setLabelFilter(e.target.value)}
              aria-label="Filter procurement requests by label"
              className="h-9 pl-7 pr-6 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary cursor-pointer"
            >
              <option value="all">All Labels</option>
              {allLabels.map((lbl) => (
                <option key={lbl} value={lbl}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>

          <label className="inline-flex items-center gap-1.5 h-9 px-2 text-xs font-medium text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
              className="w-3.5 h-3.5 accent-primary"
            />
            Mine
          </label>
        </div>

        <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5 shrink-0">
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

      {/* Main 3-Column Board / List View */}
      {isLoading ? (
        <Spinner />
      ) : viewMode === "board" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {PROCUREMENT_BOARD_COLUMNS.map((col) => {
            const colReqs = visibleRequests.filter((r) => col.statuses.has(r.status))
            return (
              <div
                key={col.id}
                className="rounded-[10px] border border-border bg-card/60 p-3 flex flex-col gap-3 min-h-[320px]"
              >
                <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {col.title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold text-muted-foreground tabular-nums">
                    {colReqs.length}
                  </span>
                </div>

                {colReqs.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                    No requests in {col.title.toLowerCase()}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colReqs.map((r) => {
                      const stMeta = STATUS_META[r.status] ?? STATUS_META.pending_approval
                      const totalDisplay = r.actual_total_aed ?? r.estimated_total_aed
                      const hasChips =
                        (r.labels ?? []).length > 0 ||
                        r.auto_approved ||
                        r.status === "clarification_needed" ||
                        r.status === "partially_received" ||
                        r.status === "rejected" ||
                        r.status === "cancelled"
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setSelectedId(r.id)}
                          className="w-full text-left rounded-[10px] border border-border bg-background hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {r.request_number}
                            </span>
                            <span className="font-bold text-xs text-foreground tabular-nums">
                              AED {totalDisplay.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <div className="text-sm font-semibold text-foreground">{r.title}</div>
                            <div className="text-xs text-muted-foreground flex items-center gap-3 flex-wrap">
                              <span className="inline-flex items-center gap-1">
                                <Building2 size={11} className="text-primary shrink-0" />
                                {r.target_warehouse_name || "General Purchase"}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <UserIcon size={11} className="shrink-0" />
                                {r.requested_by_name || "Staff"}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-xs pt-1 border-t border-border text-muted-foreground">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <PackageCheck size={11} />
                              {r.total_received_qty} / {r.total_qty} units
                            </span>
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-[10px] border-[3px] text-[10px] font-bold capitalize",
                                PRIORITY_BADGE[r.priority] ?? PRIORITY_BADGE.medium,
                              )}
                            >
                              {r.priority}
                            </span>
                          </div>

                          {hasChips && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {r.status === "clarification_needed" && (
                                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-rose-600/60 bg-transparent font-bold text-rose-700 dark:text-rose-400">
                                  Clarification
                                </span>
                              )}
                              {r.status === "partially_received" && (
                                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent font-bold text-primary">
                                  Partial
                                </span>
                              )}
                              {(r.status === "rejected" || r.status === "cancelled") && (
                                <span
                                  className={cn(
                                    "px-2 py-0.5 rounded-[10px] border-[3px] font-bold",
                                    stMeta.badge,
                                  )}
                                >
                                  {stMeta.label}
                                </span>
                              )}
                              {r.auto_approved && (
                                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent font-semibold text-green-700 dark:text-green-400">
                                  Auto-Approved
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
      ) : visibleRequests.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border p-12 text-center flex flex-col items-center gap-2">
          <ShoppingBag size={24} className="text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No procurement requests match</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {pageRequests.map((r) => {
            const stMeta = STATUS_META[r.status] ?? STATUS_META.pending_approval
            const totalDisplay = r.actual_total_aed ?? r.estimated_total_aed
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedId(r.id)}
                className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 flex flex-wrap items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-foreground">
                      {r.request_number}
                    </span>
                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                        stMeta.badge,
                      )}
                    >
                      {stMeta.label}
                    </span>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-[10px] border-[3px] text-[11px] font-bold capitalize",
                        PRIORITY_BADGE[r.priority] ?? PRIORITY_BADGE.medium,
                      )}
                    >
                      {r.priority}
                    </span>
                    {(r.labels ?? []).map((lbl) => (
                      <span
                        key={lbl}
                        className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-[11px] font-bold text-primary"
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                  <div className="font-semibold text-foreground text-sm">{r.title}</div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span>{r.target_warehouse_name || "General Purchase"}</span>
                    <span>{r.requested_by_name || "Staff"}</span>
                    <span className="tabular-nums">
                      {r.total_received_qty} / {r.total_qty} units
                    </span>
                  </div>
                </div>

                <div className="font-bold text-sm text-foreground tabular-nums">
                  AED {totalDisplay.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                </div>
              </button>
            )
          })}

          {visibleRequests.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, visibleRequests.length)} of{" "}
                {visibleRequests.length} requests
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] border border-border bg-card text-foreground font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span className="tabular-nums font-medium text-foreground">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] border border-border bg-card text-foreground font-semibold hover:bg-muted disabled:opacity-40 cursor-pointer"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Right-Side Slide-Over Procurement Detail Drawer */}
      {selectedId &&
        createPortal(
          <div
            className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={closeDrawer}
          >
            <div
              className="relative w-full max-w-3xl h-full bg-background border-l border-border overflow-y-auto p-5 sm:p-6 flex flex-col gap-5"
              onClick={(e) => e.stopPropagation()}
            >
              {loadingDetail || !detail ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-muted-foreground">
                      Loading request...
                    </span>
                    <button
                      type="button"
                      onClick={closeDrawer}
                      aria-label="Close drawer"
                      className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <Spinner />
                </div>
              ) : (
                <>
                  {/* Detail Header */}
                  <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-primary">
                          {detail.request_number}
                        </span>
                        <span
                          className={cn(
                            "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold border-[3px]",
                            STATUS_META[detail.status]?.badge ?? STATUS_META.pending_approval.badge,
                          )}
                        >
                          {STATUS_META[detail.status]?.label ?? detail.status}
                        </span>
                        {detail.auto_approved && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] text-xs font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/50">
                            <CheckCircle2 size={12} /> Par Auto-Approved
                          </span>
                        )}
                        <span
                          className={cn(
                            "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold capitalize border-[3px]",
                            PRIORITY_BADGE[detail.priority] ?? PRIORITY_BADGE.medium,
                          )}
                        >
                          {detail.priority} priority
                        </span>
                      </div>

                      <h2 className="text-xl font-bold text-foreground">{detail.title}</h2>

                      <div className="flex items-center gap-4 flex-wrap text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <UserIcon size={13} /> Requested by {detail.requested_by_name}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Building2 size={13} />{" "}
                          {detail.target_warehouse_name
                            ? `${detail.target_location_name ?? ""} — ${detail.target_warehouse_name}`
                            : detail.delivery_location || "General Purchase"}
                        </span>
                        <span className="inline-flex items-center gap-1 capitalize">
                          <Tag size={13} />{" "}
                          {detail.fulfillment_mode === "self" ? "Self-Purchase" : "Team Purchase"}
                        </span>
                        {detail.needed_by && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Calendar size={13} /> Needed {detail.needed_by}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={closeDrawer}
                      aria-label="Close drawer"
                      className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Total & Request Actions Bar */}
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <div className="text-xs text-muted-foreground uppercase">
                        {detail.actual_total_aed != null ? "Actual Total" : "Estimated Total"}
                      </div>
                      <div className="text-xl font-bold text-foreground tabular-nums">
                        AED{" "}
                        {(detail.actual_total_aed ?? detail.estimated_total_aed).toLocaleString(
                          "en-US",
                          { minimumFractionDigits: 2, maximumFractionDigits: 2 },
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {canEditSelected && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditMode(
                              detail.status === "clarification_needed" ? "resubmit" : "edit",
                            )
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                        >
                          <Pencil size={13} />{" "}
                          {detail.status === "clarification_needed" ? "Edit & Resubmit" : "Edit"}
                        </button>
                      )}
                      {canCancelSelected && (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelOpen(true)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                        >
                          Cancel Request
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4-Step Progress Stepper */}
                  <ProgressStepper detail={detail} />

                  {/* Labels */}
                  <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Labels
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {suggestedLabels.map((lbl) => {
                        const active = (detail.labels ?? []).some(
                          (l) => l.toLowerCase() === lbl.toLowerCase(),
                        )
                        return (
                          <button
                            key={lbl}
                            type="button"
                            disabled={labelsMut.isPending}
                            onClick={() => toggleDetailLabel(lbl)}
                            className={cn(
                              "px-2.5 py-1 rounded-[10px] border-[3px] text-xs font-semibold transition-colors cursor-pointer",
                              active
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-transparent text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {lbl}
                          </button>
                        )
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={customLabel}
                        onChange={(e) => setCustomLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault()
                            addCustomDetailLabel()
                          }
                        }}
                        placeholder="Add custom label..."
                        className="flex-1 h-8 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={!customLabel.trim() || labelsMut.isPending}
                        onClick={addCustomDetailLabel}
                        className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  {/* Approval Controls */}
                  {canApprove &&
                    (detail.status === "pending_approval" ||
                      detail.status === "clarification_needed") && (
                      <div className="rounded-[10px] border border-border bg-card p-4 flex items-center justify-between gap-3 flex-wrap">
                        <div className="text-sm font-semibold text-foreground">
                          Approval Decision
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setDecisionModal({ action: "approve", req: detail })}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400 text-xs font-semibold rounded-[10px] hover:bg-green-600/10 cursor-pointer"
                          >
                            <Check size={14} /> Approve
                          </button>
                          {detail.status === "pending_approval" && (
                            <button
                              type="button"
                              onClick={() => setDecisionModal({ action: "clarify", req: detail })}
                              className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                            >
                              <HelpCircle size={14} /> Request Clarification
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDecisionModal({ action: "reject", req: detail })}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                          >
                            <XCircle size={14} /> Reject
                          </button>
                        </div>
                      </div>
                    )}

                  {/* Clarification Alert Banner */}
                  {detail.status === "clarification_needed" && (
                    <div className="rounded-[10px] border border-rose-600/30 bg-rose-600/10 p-4 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-bold uppercase text-rose-700 dark:text-rose-400">
                          Clarification Requested
                        </span>
                        <p className="text-sm text-foreground">
                          {[...detail.notes]
                            .reverse()
                            .find((n) => n.note_type === "clarification")?.body ||
                            "Update details and resubmit for review."}
                        </p>
                      </div>
                      {canEditSelected && (
                        <button
                          type="button"
                          onClick={() => setEditMode("resubmit")}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/40 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                        >
                          <RotateCcw size={13} /> Edit & Resubmit
                        </button>
                      )}
                    </div>
                  )}

                  {/* Processing, Receipts & Warehouse Receiving Controls */}
                  {(detail.status === "under_processing" ||
                    detail.status === "partially_received") && (
                    <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                      <span className="text-sm font-bold text-foreground">
                        Purchasing & Warehouse Receiving
                      </span>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setProcessingOpen(true)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                        >
                          <Pencil size={13} /> Update Vendors & Actual Prices
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceivingOpen(true)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                        >
                          <PackageCheck size={14} />{" "}
                          {detail.request_type === "inventory"
                            ? "Confirm Warehouse Received"
                            : "Confirm Delivered & Close"}
                        </button>

                        {detail.receipt_form_url && (
                          <a
                            href={ensureAbsoluteUrl(detail.receipt_form_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10"
                          >
                            <ExternalLink size={13} /> Open Receipt Form
                          </a>
                        )}

                        {detail.receipt_form_confirmed_at ? (
                          <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-xs font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/50">
                            <CheckCircle2 size={13} /> Receipt Form Submitted (
                            {new Date(detail.receipt_form_confirmed_at).toLocaleDateString()})
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={confirmFormMut.isPending}
                            onClick={() => confirmFormMut.mutate(detail.id)}
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                          >
                            <Check size={13} /> Confirm Receipt Submitted
                          </button>
                        )}

                        <label className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer">
                          <Upload size={13} />
                          <span>
                            {uploadReceiptMut.isPending ? "Uploading..." : "Upload Receipt File"}
                          </span>
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0]
                              if (f) uploadReceiptMut.mutate({ id: detail.id, file: f })
                              e.target.value = ""
                            }}
                          />
                        </label>

                        {detail.receipt_url && (
                          <a
                            href={ensureAbsoluteUrl(detail.receipt_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] text-xs font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/50 hover:bg-green-600/10"
                          >
                            <FileText size={13} />{" "}
                            {detail.receipt_filename || "View Uploaded Receipt"}
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Resolved receipt download bar if already closed */}
                  {detail.status === "resolved" &&
                    (detail.receipt_url || detail.payment_proof_url) && (
                      <div className="flex items-center gap-2 flex-wrap">
                        {detail.receipt_url && (
                          <a
                            href={ensureAbsoluteUrl(detail.receipt_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-xs font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/40"
                          >
                            <FileText size={13} /> {detail.receipt_filename || "View Receipt"}
                          </a>
                        )}
                        {detail.payment_proof_url && (
                          <a
                            href={ensureAbsoluteUrl(detail.payment_proof_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-xs font-semibold border border-border bg-card text-primary hover:bg-muted"
                          >
                            <ExternalLink size={12} /> Quote / Payment Link
                          </a>
                        )}
                      </div>
                    )}

                  {/* Items Table */}
                  <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">Item</th>
                          <th className="px-3 py-2.5 font-semibold">Vendor & Link</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Received / Qty</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Est. AED</th>
                          <th className="px-3 py-2.5 font-semibold text-right">Actual AED</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {detail.items.map((ln) => (
                          <tr key={ln.id} className="hover:bg-muted/20">
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-foreground">
                                  {ln.item_name}
                                </span>
                                {ln.is_new_item && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] text-[11px] font-semibold bg-transparent text-primary border-[3px] border-primary/40">
                                    New Item
                                  </span>
                                )}
                                {ln.par_eligible && (
                                  <span className="inline-flex px-2 py-0.5 rounded-[10px] text-[11px] font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/40">
                                    Within Par
                                  </span>
                                )}
                              </div>
                              {(ln.specification || ln.proposed_category) && (
                                <div className="text-xs text-muted-foreground mt-0.5">
                                  {ln.specification || ln.proposed_category}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="text-foreground text-xs font-medium">
                                {ln.vendor_name || "Unassigned"}
                              </div>
                              {ln.product_url && (
                                <a
                                  href={ensureAbsoluteUrl(ln.product_url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-0.5"
                                >
                                  Product Link <ExternalLink size={11} />
                                </a>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums">
                              <span
                                className={cn(
                                  "font-semibold",
                                  ln.received_qty >= ln.quantity
                                    ? "text-green-700 dark:text-green-400"
                                    : "text-foreground",
                                )}
                              >
                                {ln.received_qty}
                              </span>{" "}
                              / {ln.quantity}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                              {ln.estimated_unit_price_aed != null
                                ? ln.estimated_unit_price_aed.toFixed(2)
                                : "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-foreground">
                              {ln.actual_unit_price_aed != null
                                ? ln.actual_unit_price_aed.toFixed(2)
                                : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Justification & Alternatives */}
                  {(detail.justification ||
                    detail.options_considered ||
                    detail.auto_approval_reason) && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm border-t border-border pt-4">
                      {detail.justification && (
                        <div>
                          <span className="text-xs font-semibold uppercase text-muted-foreground">
                            Justification
                          </span>
                          <p className="text-foreground mt-1">{detail.justification}</p>
                        </div>
                      )}
                      {detail.options_considered && (
                        <div>
                          <span className="text-xs font-semibold uppercase text-muted-foreground">
                            Options Considered
                          </span>
                          <p className="text-foreground mt-1">{detail.options_considered}</p>
                        </div>
                      )}
                      {detail.auto_approval_reason && (
                        <div className="md:col-span-2">
                          <span className="text-xs font-semibold uppercase text-muted-foreground">
                            Par Check Note
                          </span>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {detail.auto_approval_reason}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Notes & History Timeline */}
                  <div className="flex flex-col gap-3 border-t border-border pt-4">
                    <div className="flex items-center gap-2">
                      <MessageSquare size={15} className="text-primary" />
                      <h3 className="text-sm font-bold text-foreground">Notes & History</h3>
                    </div>

                    <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
                      {detail.notes.map((n) => (
                        <div
                          key={n.id}
                          className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground">
                              {n.author_name || "System"}
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {new Date(n.created_at).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-foreground">{n.body}</p>
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (noteInput.trim()) {
                          addNoteMut.mutate({ id: detail.id, body: noteInput.trim() })
                        }
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Add a note..."
                        className="flex-1 h-9 px-3 border border-border bg-card text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
                      />
                      <button
                        type="submit"
                        disabled={!noteInput.trim() || addNoteMut.isPending}
                        className="h-9 px-4 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        Post Note
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}

      {/* Modals */}
      {createOpen && (
        <ProcurementCreateModal
          initialWarehouseId={searchParams.warehouse_id}
          initialItemId={searchParams.item_id}
          initialQty={
            searchParams.qty != null && !Number.isNaN(Number(searchParams.qty))
              ? Number(searchParams.qty)
              : undefined
          }
          initialKitId={searchParams.kit_id}
          onClose={() => {
            setCreateOpen(false)
            clearPrefillQuery()
          }}
          onSaved={(d) => refreshProcurement(d.id)}
        />
      )}

      {editMode && detail && (
        <ProcurementCreateModal
          request={detail}
          mode={editMode}
          onClose={() => setEditMode(null)}
          onSaved={(d) => refreshProcurement(d.id)}
        />
      )}

      {importOpen && (
        <ProcurementImportModal
          onClose={() => setImportOpen(false)}
          onCreated={(d) => refreshProcurement(d.id)}
        />
      )}

      {settingsOpen && (
        <ProcurementSettingsModal
          canEdit={canApprove}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {decisionModal && (
        <DecisionModal
          action={decisionModal.action}
          request={decisionModal.req}
          onClose={() => setDecisionModal(null)}
          onDone={(d) => refreshProcurement(d.id)}
        />
      )}

      {processingOpen && detail && (
        <ProcessingModal
          request={detail}
          onClose={() => setProcessingOpen(false)}
          onSaved={(d) => refreshProcurement(d.id)}
        />
      )}

      {receivingOpen && detail && (
        <ProcurementReceiveModal
          request={detail}
          onClose={() => setReceivingOpen(false)}
          onReceived={(d) => refreshProcurement(d.id)}
        />
      )}

      {confirmCancelOpen && detail && (
        <ConfirmDialog
          title={`Cancel ${detail.request_number}?`}
          description="Cancelling stops purchasing and closes this request."
          confirmLabel="Cancel Request"
          destructive
          pending={cancelMut.isPending}
          onCancel={() => setConfirmCancelOpen(false)}
          onConfirm={() => cancelMut.mutate(detail.id)}
        />
      )}
    </div>
  )
}

function SummaryCard({
  label,
  count,
  tone,
  active,
  onClick,
}: {
  label: string
  count: number
  tone: "neutral" | "purple" | "green" | "rose"
  active: boolean
  onClick: () => void
}) {
  const toneValue = {
    neutral: "text-foreground",
    purple: "text-primary",
    green: "text-green-700 dark:text-green-400",
    rose: "text-rose-700 dark:text-rose-400",
  }[tone]

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-[10px] border p-3.5 text-left flex flex-col gap-1 transition-colors cursor-pointer",
        active ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-muted/30",
      )}
    >
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className={cn("text-2xl font-bold tabular-nums", toneValue)}>{count}</span>
    </button>
  )
}

function ProgressStepper({ detail }: { detail: ProcurementRequestDetail }) {
  const isRejected = detail.status === "rejected" || detail.status === "cancelled"
  const step1Done = true
  const step2Done =
    detail.auto_approved ||
    ["under_processing", "partially_received", "resolved"].includes(detail.status)
  const step3Done =
    detail.status === "resolved" ||
    detail.purchased_at !== null ||
    detail.has_receipt
  const step4Done = detail.status === "resolved"

  const steps = [
    { label: "Submitted", done: step1Done, active: false, error: false },
    {
      label: detail.auto_approved ? "Auto-Approved" : "Approval",
      done: step2Done,
      active: detail.status === "pending_approval" || detail.status === "clarification_needed",
      error: isRejected,
    },
    {
      label: "Purchase & Receipt",
      done: step3Done,
      active: detail.status === "under_processing",
      error: false,
    },
    {
      label: detail.status === "partially_received" ? "Partially Received" : "Warehouse Closed",
      done: step4Done,
      active: detail.status === "partially_received",
      error: false,
    },
  ]

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {steps.map((s, idx) => (
        <div
          key={s.label}
          className={cn(
            "rounded-[10px] border-[3px] bg-transparent px-3 py-2 flex items-center gap-2 text-xs font-semibold",
            s.error
              ? "border-rose-600/50 text-rose-700 dark:text-rose-400"
              : s.done
                ? "border-green-600/50 text-green-700 dark:text-green-400"
                : s.active
                  ? "border-primary text-primary"
                  : "border-border text-muted-foreground",
          )}
        >
          {s.error ? (
            <XCircle size={14} />
          ) : s.done ? (
            <CheckCircle2 size={14} />
          ) : (
            <Clock size={14} />
          )}
          <span>
            {idx + 1}. {s.label}
          </span>
        </div>
      ))}
    </div>
  )
}

function ProcurementSettingsModal({
  canEdit,
  onClose,
}: {
  canEdit: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const { data } = useQuery({
    queryKey: ["inv-procurement", "settings"],
    queryFn: getProcurementSettingsApi,
  })

  const [formUrl, setFormUrl] = useState("")
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (data && !loaded) {
      setFormUrl(data.receipt_form_url ?? "")
      setLoaded(true)
    }
  }, [data, loaded])

  const saveMut = useMutation({
    mutationFn: () => {
      return updateProcurementSettingsApi({
        auto_approve_cap_aed: null,
        receipt_form_url: formUrl.trim() || null,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-procurement"] })
      toast.success("Procurement settings saved")
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Could not save settings")),
  })

  return (
    <Modal title="Procurement Settings" onClose={onClose} maxWidth="sm:max-w-lg max-w-lg">
      <div className="flex flex-col gap-4">
        <Field label="Receipt Submission URL (Google Form)">
          <input
            type="url"
            disabled={!canEdit}
            value={formUrl}
            onChange={(e) => setFormUrl(e.target.value)}
            placeholder="https://docs.google.com/forms/..."
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm disabled:opacity-60 focus:outline-none focus:border-primary"
          />
        </Field>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        {canEdit ? (
          <ModalActions
            onCancel={onClose}
            onConfirm={() => {
              setError("")
              saveMut.mutate()
            }}
            loading={saveMut.isPending}
            label="Save Settings"
          />
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 border border-border rounded-[10px] text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}

function DecisionModal({
  action,
  request,
  onClose,
  onDone,
}: {
  action: "approve" | "reject" | "clarify"
  request: ProcurementRequestDetail
  onClose: () => void
  onDone: (updated: ProcurementRequestDetail) => void
}) {
  const toast = useToast()
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const mut = useMutation({
    mutationFn: () => {
      if (action === "approve") {
        return approveProcurementRequestApi({ id: request.id, note: note.trim() || null })
      }
      if (!note.trim()) {
        throw new Error("A note is required")
      }
      if (action === "reject") {
        return rejectProcurementRequestApi({ id: request.id, note: note.trim() })
      }
      return requestProcurementClarificationApi({ id: request.id, note: note.trim() })
    },
    onSuccess: (updated) => {
      toast.success(`${updated.request_number} updated`)
      onDone(updated)
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Action failed")),
  })

  const titleMap = {
    approve: `Approve ${request.request_number}`,
    reject: `Reject ${request.request_number}`,
    clarify: `Request Clarification — ${request.request_number}`,
  }

  return (
    <Modal title={titleMap[action]} onClose={onClose} maxWidth="sm:max-w-lg max-w-lg">
      <div className="flex flex-col gap-4">
        <Field label={action === "approve" ? "Approval Note" : "Reason / Question"}>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              action === "clarify"
                ? "What needs clarification before approval?"
                : action === "reject"
                  ? "Why is this request being rejected?"
                  : "Optional guidance for the buyer..."
            }
            className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mut.mutate()
          }}
          loading={mut.isPending}
          disabled={action !== "approve" && !note.trim()}
          label={
            action === "approve"
              ? "Approve Request"
              : action === "reject"
                ? "Confirm Reject"
                : "Send Clarification"
          }
        />
      </div>
    </Modal>
  )
}

function ProcessingModal({
  request,
  onClose,
  onSaved,
}: {
  request: ProcurementRequestDetail
  onClose: () => void
  onSaved: (updated: ProcurementRequestDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: vendors = [] } = useQuery({
    queryKey: ["inv-vendors", "", "", true],
    queryFn: () => getVendorsApi({ active_only: true }),
  })

  const [mode, setMode] = useState<ProcurementFulfillmentMode>(request.fulfillment_mode)
  const [paymentUrl, setPaymentUrl] = useState(request.payment_proof_url ?? "")
  const [markPurchased, setMarkPurchased] = useState(Boolean(request.purchased_at))
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const [quickVendorOpen, setQuickVendorOpen] = useState(false)
  const [newVendorName, setNewVendorName] = useState("")
  const [newVendorCity, setNewVendorCity] = useState("")
  const [newVendorPhone, setNewVendorPhone] = useState("")

  const [lineEdits, setLineEdits] = useState<
    Record<string, { vendor_id: string; actual_unit_price_aed: string; product_url: string }>
  >(() =>
    Object.fromEntries(
      request.items.map((ln) => [
        ln.id,
        {
          vendor_id: ln.vendor_id ?? "",
          actual_unit_price_aed:
            ln.actual_unit_price_aed != null
              ? String(ln.actual_unit_price_aed)
              : ln.estimated_unit_price_aed != null
                ? String(ln.estimated_unit_price_aed)
                : "",
          product_url: ln.product_url ?? "",
        },
      ]),
    ),
  )

  const addVendorMut = useMutation({
    mutationFn: () => {
      if (!newVendorName.trim()) throw new Error("Vendor name is required")
      return createVendorApi({
        name: newVendorName.trim(),
        city: newVendorCity.trim() || null,
        contact_phone: newVendorPhone.trim() || null,
      })
    },
    onSuccess: (v) => {
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      setQuickVendorOpen(false)
      setNewVendorName("")
      setNewVendorCity("")
      setNewVendorPhone("")
      toast.success(`Added vendor ${v.name}`)
    },
    onError: (e) => setError(errMsg(e, "Could not add vendor")),
  })

  const saveMut = useMutation({
    mutationFn: () => {
      const lines = request.items.map((ln) => {
        const edit = lineEdits[ln.id]
        const priceStr = (edit?.actual_unit_price_aed ?? "").trim()
        const priceVal = priceStr !== "" ? Number(priceStr) : null
        if (priceVal !== null && (!Number.isFinite(priceVal) || priceVal < 0)) {
          throw new Error(`Invalid actual price for ${ln.item_name}`)
        }
        return {
          line_id: ln.id,
          vendor_id: edit?.vendor_id || null,
          actual_unit_price_aed: priceVal,
          product_url: edit?.product_url?.trim() || null,
          sync_vendor_price: true,
        }
      })

      return updateProcurementProcessingApi({
        id: request.id,
        fulfillment_mode: mode,
        payment_proof_url: paymentUrl.trim() || null,
        mark_purchased: markPurchased,
        note: note.trim() || null,
        lines,
      })
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      toast.success("Purchasing details & vendor prices updated")
      onSaved(updated)
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Could not update purchasing details")),
  })

  return (
    <Modal
      title={`Update Purchasing — ${request.request_number}`}
      onClose={onClose}
      maxWidth="sm:max-w-4xl max-w-4xl"
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Fulfillment Mode">
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ProcurementFulfillmentMode)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="team">Team Purchase</option>
              <option value="self">Self-Purchase</option>
            </select>
          </Field>

          <Field label="Payment / Invoice Link" className="sm:col-span-2">
            <input
              type="url"
              value={paymentUrl}
              onChange={(e) => setPaymentUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={markPurchased}
              onChange={(e) => setMarkPurchased(e.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            <span>Order placed / purchased</span>
          </label>

          <button
            type="button"
            onClick={() => setQuickVendorOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 h-8 px-3 border border-primary/30 bg-primary/10 text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/15 cursor-pointer"
          >
            <Plus size={13} /> Quick Add Vendor
          </button>
        </div>

        {quickVendorOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 border-t border-b border-border py-3">
            <input
              value={newVendorName}
              onChange={(e) => setNewVendorName(e.target.value)}
              placeholder="New vendor name"
              className="h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-xs"
            />
            <input
              value={newVendorCity}
              onChange={(e) => setNewVendorCity(e.target.value)}
              placeholder="City (e.g. Dubai)"
              className="h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-xs"
            />
            <input
              value={newVendorPhone}
              onChange={(e) => setNewVendorPhone(e.target.value)}
              placeholder="Phone / WhatsApp"
              className="h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-xs"
            />
            <button
              type="button"
              disabled={!newVendorName.trim() || addVendorMut.isPending}
              onClick={() => addVendorMut.mutate()}
              className="h-9 px-3 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              {addVendorMut.isPending ? "Saving..." : "Create Vendor"}
            </button>
          </div>
        )}

        <div className="overflow-x-auto border border-border rounded-[10px]">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">Item</th>
                <th className="px-3 py-2 font-semibold">Vendor</th>
                <th className="px-3 py-2 font-semibold text-right">Actual Unit AED</th>
                <th className="px-3 py-2 font-semibold">Product Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {request.items.map((ln) => {
                const edit = lineEdits[ln.id] ?? {
                  vendor_id: "",
                  actual_unit_price_aed: "",
                  product_url: "",
                }
                return (
                  <tr key={ln.id}>
                    <td className="px-3 py-2 font-medium text-foreground">
                      {ln.item_name} ({ln.quantity})
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={edit.vendor_id}
                        onChange={(e) =>
                          setLineEdits((prev) => ({
                            ...prev,
                            [ln.id]: { ...edit, vendor_id: e.target.value },
                          }))
                        }
                        className="w-48 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
                      >
                        <option value="">Select vendor</option>
                        {vendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={edit.actual_unit_price_aed}
                        onChange={(e) =>
                          setLineEdits((prev) => ({
                            ...prev,
                            [ln.id]: { ...edit, actual_unit_price_aed: e.target.value },
                          }))
                        }
                        className="w-28 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="url"
                        value={edit.product_url}
                        onChange={(e) =>
                          setLineEdits((prev) => ({
                            ...prev,
                            [ln.id]: { ...edit, product_url: e.target.value },
                          }))
                        }
                        placeholder="https://..."
                        className="w-full min-w-[180px] h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-xs"
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <Field label="Update Note">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Price updated due to vendor stock change..."
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            saveMut.mutate()
          }}
          loading={saveMut.isPending}
          label="Save & Sync Prices"
        />
      </div>
    </Modal>
  )
}
