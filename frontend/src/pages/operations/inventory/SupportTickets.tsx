import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Columns3,
  ExternalLink,
  LifeBuoy,
  List,
  Mail,
  MessageSquare,
  Package,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Tag,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react"
import {
  createSupportTicketApi,
  deleteSupportTicketApi,
  getClientIndividualApi,
  getKitsApi,
  getLogisticsSettingsApi,
  getSupportTicketApi,
  getSupportTicketsApi,
  getWarehousesApi,
  postSupportTicketMessageApi,
  processSupportTicketRmaApi,
  updateSupportTicketApi,
  uploadSupportTicketAttachmentApi,
} from "@/api/inventory"
import { getShopOrder } from "@/api/shop"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { cn, getErrorMessage } from "@/lib/utils"
import { ConfirmDialog, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import {
  ClientPickerField,
  type ClientPickerSelection,
} from "@/components/inventory/ClientPickerField"
import { ShopOrderDetailDrawer } from "@/pages/operations/inventory/ShopOrderDetailDrawer"
import type {
  RmaAction,
  SupportTicket,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from "@/types/inventory"
import type { ShopOrder } from "@/types/shop"

const PAGE_SIZE = 25

const TICKET_BOARD_COLUMNS = [
  {
    id: "submitted",
    title: "Submitted",
    targetStatus: "submitted" as TicketStatus,
    statuses: new Set(["submitted"]),
  },
  {
    id: "processing",
    title: "Under Processing",
    targetStatus: "triaged" as TicketStatus,
    statuses: new Set(["triaged", "waiting_on_client", "rma_in_progress"]),
  },
  {
    id: "closed",
    title: "Closed",
    targetStatus: "closed" as TicketStatus,
    statuses: new Set(["resolved", "closed"]),
  },
] as const

const DEFAULT_TICKET_LABELS = [
  "Waiting on Client",
  "RMA in Progress",
  "Warranty Claim",
  "Care+ Claim",
] as const

const PRIORITY_STYLE: Record<string, string> = {
  low: "border-border text-muted-foreground bg-transparent",
  medium: "border-primary/50 text-primary bg-transparent",
  high: "border-rose-600/60 text-rose-700 dark:text-rose-400 bg-transparent",
  urgent: "border-rose-600 text-rose-700 dark:text-rose-400 bg-transparent",
}

const CATEGORY_LABELS: Record<string, string> = {
  hardware_defect: "Hardware Defect",
  accidental_damage: "Accidental Damage",
  missing_part: "Missing Part",
  setup_help: "Setup Help",
  warranty_claim: "Warranty Claim",
  care_plus_claim: "Care+ Claim",
  other: "Other",
}

function ticketStageId(status: string): "submitted" | "processing" | "closed" {
  if (status === "submitted") return "submitted"
  if (status === "resolved" || status === "closed") return "closed"
  return "processing"
}

function ticketStageTitle(status: string): "Submitted" | "Under Processing" | "Closed" {
  const s = ticketStageId(status)
  if (s === "submitted") return "Submitted"
  if (s === "closed") return "Closed"
  return "Under Processing"
}

function stageBadgeStyle(status: string): string {
  const s = ticketStageId(status)
  if (s === "submitted") return "border-primary/60 text-primary bg-transparent"
  if (s === "closed") return "border-green-600/50 text-green-700 dark:text-green-400 bg-transparent"
  return "border-primary text-primary bg-transparent"
}

export default function SupportTickets() {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"

  const [viewMode, setViewMode] = useState<"board" | "list">("board")
  const [search, setSearch] = useState("")
  const [labelFilter, setLabelFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [rmaOpen, setRmaOpen] = useState(false)
  const [deletingTicket, setDeletingTicket] = useState<SupportTicket | null>(null)
  const [openedOrder, setOpenedOrder] = useState<ShopOrder | null>(null)
  const [loadingOrder, setLoadingOrder] = useState(false)

  const { data: tickets = [], isLoading, isError } = useQuery({
    queryKey: ["inv-tickets", search],
    queryFn: () =>
      getSupportTicketsApi({
        q: search.trim() || undefined,
      }),
  })

  const { data: logistics } = useQuery({
    queryKey: ["inv-logistics", "settings"],
    queryFn: getLogisticsSettingsApi,
  })

  useEffect(() => {
    setPage(1)
  }, [search, labelFilter, viewMode])

  const allLabels = useMemo(
    () =>
      Array.from(
        new Set(
          tickets.flatMap((t) => t.labels ?? []).map((l) => l.trim()).filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [tickets],
  )

  const visibleTickets = useMemo(
    () =>
      labelFilter === "all"
        ? tickets
        : tickets.filter((t) =>
            (t.labels ?? []).some((l) => l.toLowerCase() === labelFilter.toLowerCase()),
          ),
    [tickets, labelFilter],
  )

  const totalPages = Math.max(1, Math.ceil(visibleTickets.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageTickets = useMemo(
    () => visibleTickets.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [visibleTickets, safePage],
  )

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteSupportTicketApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-tickets"] })
      if (deletingTicket && selectedId === deletingTicket.id) setSelectedId(null)
      setDeletingTicket(null)
      toast.success("Support ticket deleted")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not delete ticket")),
  })

  const openLinkedOrder = async (orderId: string) => {
    setLoadingOrder(true)
    try {
      const fullOrder = await getShopOrder(orderId)
      setOpenedOrder(fullOrder)
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not load order details"))
    } finally {
      setLoadingOrder(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-foreground tracking-tight">Support & RMA</h1>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="h-9 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus size={15} /> Log Support Ticket
        </button>
      </div>

      {/* Orders-style Top Toolbar */}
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
              placeholder="Search ticket #, subject, client, order, serial"
              className="w-full h-9 pl-8 pr-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <div className="relative inline-flex items-center">
            <Tag
              size={13}
              className="absolute left-2.5 text-muted-foreground pointer-events-none"
            />
            <select
              value={labelFilter}
              onChange={(e) => setLabelFilter(e.target.value)}
              aria-label="Filter tickets by label"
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

      {/* Main Content */}
      {isLoading ? (
        <Spinner />
      ) : isError ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          Could not load support tickets.
        </p>
      ) : viewMode === "board" ? (
        /* 3-Column Orders-style Pipeline Board */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {TICKET_BOARD_COLUMNS.map((col) => {
            const colTickets = visibleTickets.filter((t) => col.statuses.has(t.status))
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
                    {colTickets.length}
                  </span>
                </div>

                {colTickets.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center py-10 text-xs text-muted-foreground">
                    No tickets in {col.title.toLowerCase()}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {colTickets.map((t) => {
                      const hasChips =
                        (t.labels ?? []).length > 0 || Boolean(t.rma_action)
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedId(t.id)}
                          className="w-full text-left rounded-[10px] border border-border bg-background hover:border-primary p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {t.ticket_number}
                            </span>
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-[10px] border-[3px] text-[11px] font-bold capitalize",
                                PRIORITY_STYLE[t.priority] ?? PRIORITY_STYLE.medium,
                              )}
                            >
                              {t.priority}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <div className="text-sm font-semibold text-foreground">{t.subject}</div>
                            <div className="text-xs text-muted-foreground flex items-center gap-1.5">
                              <UserIcon size={11} className="text-primary shrink-0" />
                              <span>{t.customer_name}</span>
                            </div>
                            {t.organization_name && (
                              <div className="text-xs text-muted-foreground">
                                {t.organization_name}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-border text-muted-foreground flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              {t.order_number_ref && (
                                <span className="inline-flex items-center gap-1 font-mono text-foreground">
                                  <Package size={11} className="text-primary" />
                                  {t.order_number_ref}
                                </span>
                              )}
                              {t.serial_number_ref && (
                                <span className="font-mono text-primary">{t.serial_number_ref}</span>
                              )}
                              {!t.order_number_ref && !t.serial_number_ref && (
                                <span>{CATEGORY_LABELS[t.category] ?? t.category}</span>
                              )}
                            </div>
                            {t.message_count > 0 && (
                              <span className="inline-flex items-center gap-1 text-primary font-semibold tabular-nums">
                                <MessageSquare size={11} /> {t.message_count}
                              </span>
                            )}
                          </div>

                          {hasChips && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {(t.labels ?? []).map((lbl) => (
                                <span
                                  key={lbl}
                                  className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/70 bg-transparent font-bold text-primary"
                                >
                                  {lbl}
                                </span>
                              ))}
                              {t.rma_action && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent font-semibold text-green-700 dark:text-green-400">
                                  <RefreshCw size={10} /> RMA
                                </span>
                              )}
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
      ) : visibleTickets.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border p-12 text-center flex flex-col items-center gap-2">
          <LifeBuoy size={22} className="text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No support tickets found</p>
        </div>
      ) : (
        /* Compact Paginated List View */
        <div className="flex flex-col gap-3">
          {pageTickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedId(t.id)}
              className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 flex flex-wrap items-center justify-between gap-3 transition-colors cursor-pointer"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-sm text-foreground">
                    {t.ticket_number}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                      stageBadgeStyle(t.status),
                    )}
                  >
                    {ticketStageTitle(t.status)}
                  </span>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-[10px] border-[3px] text-[11px] font-bold capitalize",
                      PRIORITY_STYLE[t.priority] ?? PRIORITY_STYLE.medium,
                    )}
                  >
                    {t.priority}
                  </span>
                  {(t.labels ?? []).map((lbl) => (
                    <span
                      key={lbl}
                      className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-[11px] font-bold text-primary"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
                <div className="font-semibold text-foreground text-sm">{t.subject}</div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="text-foreground">{t.customer_name}</span>
                  {t.order_number_ref && (
                    <span className="font-mono">Order {t.order_number_ref}</span>
                  )}
                  {t.serial_number_ref && (
                    <span className="font-mono text-primary">{t.serial_number_ref}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1 text-primary font-semibold">
                  <MessageSquare size={12} /> {t.message_count}
                </span>
                <span>{new Date(t.created_at).toLocaleDateString()}</span>
              </div>
            </button>
          ))}

          {visibleTickets.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, visibleTickets.length)} of {visibleTickets.length}{" "}
                tickets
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

      {/* Right-Side Slide-Over Ticket Detail Drawer */}
      {selectedId && (
        <TicketDetailDrawer
          ticketId={selectedId}
          canManage={canManage}
          reusableLabels={allLabels}
          hasNestedModal={createOpen || rmaOpen || !!deletingTicket || !!openedOrder}
          loadingOrder={loadingOrder}
          onOpenOrder={openLinkedOrder}
          onOpenRma={() => setRmaOpen(true)}
          onDelete={(t) => setDeletingTicket(t)}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* Create Ticket Modal */}
      {createOpen && (
        <CreateTicketModal
          onCreated={(createdId) => {
            setCreateOpen(false)
            setSelectedId(createdId)
          }}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {/* RMA Modal */}
      {rmaOpen && selectedId && (
        <RmaModalWrapper ticketId={selectedId} onClose={() => setRmaOpen(false)} />
      )}

      {/* Linked Order Drawer (opened right from a Ticket!) */}
      {openedOrder && (
        <ShopOrderDetailDrawer
          order={openedOrder}
          canManage={canManage}
          deliveryOptions={logistics?.config.delivery_options ?? []}
          onClose={() => setOpenedOrder(null)}
          onOrderUpdated={(updated) => setOpenedOrder(updated)}
        />
      )}

      {/* Delete Ticket Confirmation */}
      {deletingTicket && (
        <ConfirmDialog
          title={`Delete ${deletingTicket.ticket_number}?`}
          description="This permanently removes the support ticket, messages, and attachments."
          confirmLabel="Delete Ticket"
          destructive
          pending={deleteMut.isPending}
          onCancel={() => setDeletingTicket(null)}
          onConfirm={() => deleteMut.mutate(deletingTicket.id)}
        />
      )}
    </div>
  )
}

function TicketDetailDrawer({
  ticketId,
  canManage,
  reusableLabels,
  hasNestedModal,
  loadingOrder,
  onOpenOrder,
  onOpenRma,
  onDelete,
  onClose,
}: {
  ticketId: string
  canManage: boolean
  reusableLabels: string[]
  hasNestedModal: boolean
  loadingOrder: boolean
  onOpenOrder: (orderId: string) => void
  onOpenRma: () => void
  onDelete: (ticket: SupportTicket) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [replyBody, setReplyBody] = useState("")
  const [internalNote, setInternalNote] = useState(false)
  const [customLabel, setCustomLabel] = useState("")

  const { data: ticket, isLoading } = useQuery({
    queryKey: ["inv-ticket", ticketId],
    queryFn: () => getSupportTicketApi(ticketId),
  })

  useEffect(() => {
    if (hasNestedModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [hasNestedModal, onClose])

  const patchMut = useMutation({
    mutationFn: (payload: {
      status?: TicketStatus
      priority?: TicketPriority
      category?: TicketCategory
      labels?: string[]
    }) => updateSupportTicketApi({ id: ticketId, ...payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-tickets"] })
      qc.invalidateQueries({ queryKey: ["inv-ticket", ticketId] })
      toast.success("Ticket updated")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not update ticket")),
  })

  const msgMut = useMutation({
    mutationFn: () => {
      if (!replyBody.trim()) throw new Error("Message cannot be empty")
      return postSupportTicketMessageApi({
        ticketId,
        body: replyBody.trim(),
        is_internal_note: internalNote,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-tickets"] })
      qc.invalidateQueries({ queryKey: ["inv-ticket", ticketId] })
      setReplyBody("")
      toast.success(internalNote ? "Internal note saved" : "Reply sent")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not send message")),
  })

  const uploadMut = useMutation({
    mutationFn: (file: File) => uploadSupportTicketAttachmentApi({ ticketId, file }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-ticket", ticketId] })
      toast.success("Attachment uploaded")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not upload attachment")),
  })

  const suggestedLabels = useMemo(() => {
    const merged = new Set<string>([...DEFAULT_TICKET_LABELS, ...reusableLabels])
    for (const l of ticket?.labels ?? []) merged.add(l)
    return Array.from(merged)
  }, [reusableLabels, ticket?.labels])

  const toggleLabel = (lbl: string) => {
    if (!ticket) return
    const current = ticket.labels ?? []
    const exists = current.some((l) => l.toLowerCase() === lbl.toLowerCase())
    const next = exists
      ? current.filter((l) => l.toLowerCase() !== lbl.toLowerCase())
      : [...current, lbl]
    patchMut.mutate({ labels: next })
  }

  const addCustomLabel = () => {
    const clean = customLabel.trim()
    if (!clean || !ticket) return
    const current = ticket.labels ?? []
    if (!current.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      patchMut.mutate({ labels: [...current, clean] })
    }
    setCustomLabel("")
  }

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-5 sm:p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading || !ticket ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">
                Loading ticket...
              </span>
              <button
                type="button"
                onClick={onClose}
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
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-sm font-bold text-primary">
                    {ticket.ticket_number}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                      stageBadgeStyle(ticket.status),
                    )}
                  >
                    {ticketStageTitle(ticket.status)}
                  </span>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-[10px] border-[3px] text-[11px] font-bold capitalize",
                      PRIORITY_STYLE[ticket.priority] ?? PRIORITY_STYLE.medium,
                    )}
                  >
                    {ticket.priority}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-foreground">{ticket.subject}</h2>
                <div className="text-xs text-muted-foreground tabular-nums">
                  Opened {new Date(ticket.created_at).toLocaleString()}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onDelete(ticket)}
                    title="Delete ticket"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-rose-600/40 bg-transparent text-rose-700 dark:text-rose-400 hover:bg-rose-600/10 cursor-pointer"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* 1. State, Priority, Category & Labels (Orders-drawer style) */}
            <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Ticket Stage
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {TICKET_BOARD_COLUMNS.map((col) => {
                    const active = col.statuses.has(ticket.status)
                    return (
                      <button
                        key={col.id}
                        type="button"
                        disabled={patchMut.isPending}
                        onClick={() => patchMut.mutate({ status: col.targetStatus })}
                        className={cn(
                          "h-9 px-3 rounded-[10px] text-xs font-semibold border-[3px] transition-colors cursor-pointer",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-transparent text-foreground hover:border-primary/60",
                        )}
                      >
                        {col.title}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Priority
                  </span>
                  <select
                    value={ticket.priority}
                    disabled={patchMut.isPending}
                    onChange={(e) =>
                      patchMut.mutate({ priority: e.target.value as TicketPriority })
                    }
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs font-semibold text-foreground"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold text-muted-foreground uppercase">
                    Category
                  </span>
                  <select
                    value={ticket.category}
                    disabled={patchMut.isPending}
                    onChange={(e) =>
                      patchMut.mutate({ category: e.target.value as TicketCategory })
                    }
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs font-semibold text-foreground"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Labels */}
              <div className="flex flex-col gap-2 pt-2 border-t border-border">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Labels
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedLabels.map((lbl) => {
                    const active = (ticket.labels ?? []).some(
                      (l) => l.toLowerCase() === lbl.toLowerCase(),
                    )
                    return (
                      <button
                        key={lbl}
                        type="button"
                        disabled={patchMut.isPending}
                        onClick={() => toggleLabel(lbl)}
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
                        addCustomLabel()
                      }
                    }}
                    placeholder="Add custom label..."
                    className="flex-1 h-8 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={!customLabel.trim() || patchMut.isPending}
                    onClick={addCustomLabel}
                    className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Client Details */}
            <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Client Details
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="flex items-center gap-2 text-foreground font-semibold">
                  <UserIcon size={13} className="text-primary shrink-0" />
                  <span>{ticket.customer_name}</span>
                </div>
                <a
                  href={`mailto:${ticket.customer_email}`}
                  className="flex items-center gap-2 text-primary hover:underline"
                >
                  <Mail size={13} className="shrink-0" />
                  <span>{ticket.customer_email}</span>
                </a>
                {ticket.customer_phone && (
                  <div className="flex items-center gap-2 text-muted-foreground tabular-nums">
                    <Phone size={13} className="shrink-0" />
                    <span>{ticket.customer_phone}</span>
                  </div>
                )}
                {ticket.organization_name && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Building2 size={13} className="shrink-0" />
                    <span>{ticket.organization_name}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Linked Order Details & Reference */}
            {(ticket.order || ticket.order_number_ref) && (
              <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Package size={15} className="text-primary shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Linked Order
                    </span>
                    <span className="font-mono text-sm font-bold text-foreground">
                      {ticket.order?.order_number ?? ticket.order_number_ref}
                    </span>
                    {ticket.order && (
                      <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-[11px] font-semibold capitalize text-primary">
                        {ticket.order.status.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>

                  {ticket.order && (
                    <button
                      type="button"
                      disabled={loadingOrder}
                      onClick={() => onOpenOrder(ticket.order!.id)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-semibold hover:bg-primary/10 cursor-pointer"
                    >
                      <ExternalLink size={12} />
                      {loadingOrder ? "Loading..." : "Open Full Order"}
                    </button>
                  )}
                </div>

                {ticket.order ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>
                        Placed {new Date(ticket.order.created_at).toLocaleDateString()}
                      </span>
                      <span className="font-bold text-foreground tabular-nums">
                        {ticket.order.currency}{" "}
                        {ticket.order.total_amount_aed.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </div>

                    {ticket.order.items.length > 0 && (
                      <div className="border-t border-border pt-2 flex flex-col gap-1.5">
                        {ticket.order.items.map((ln) => (
                          <div
                            key={ln.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-medium text-foreground">
                                {ln.quantity} x {ln.item_name}
                              </span>
                              {ln.care_plus_tier && ln.care_plus_tier !== "none" && (
                                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/40 bg-transparent text-[10px] font-semibold text-green-700 dark:text-green-400">
                                  Care+ ({ln.care_plus_tier})
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-muted-foreground tabular-nums">
                              AED {(ln.unit_price_aed * ln.quantity).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Order reference recorded manually (no matching shop order record linked).
                  </p>
                )}
              </div>
            )}

            {/* 4. Linked Coverage & RMA */}
            <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Hardware & RMA
                </span>
                <button
                  type="button"
                  onClick={onOpenRma}
                  className="h-8 px-3 rounded-[10px] border-[3px] border-primary text-primary bg-transparent text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary/10 cursor-pointer"
                >
                  <RefreshCw size={12} /> Process RMA
                </button>
              </div>

              {ticket.serial_number_ref && (
                <div className="text-xs text-muted-foreground">
                  Unit / Kit Serial:{" "}
                  <span className="font-mono font-bold text-foreground">
                    {ticket.serial_number_ref}
                  </span>
                </div>
              )}

              {ticket.coverage && (
                <div className="p-3 border border-primary/40 rounded-[10px] bg-background flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ShieldCheck size={15} className="text-primary shrink-0" />
                    <span className="font-mono font-bold text-foreground">
                      {ticket.coverage.coverage_number}
                    </span>
                    <span className="text-foreground capitalize">
                      {ticket.coverage.plan_tier.replace(/_/g, " ")}
                    </span>
                  </div>
                  <span className="font-semibold text-foreground tabular-nums">
                    Incidents: {ticket.coverage.incidents_used} / {ticket.coverage.max_incidents}
                  </span>
                </div>
              )}

              {ticket.rma_action && (
                <div className="p-2.5 border border-green-600/50 rounded-[10px] text-xs text-green-700 dark:text-green-400">
                  RMA processed:{" "}
                  <span className="font-semibold capitalize">
                    {ticket.rma_action.replace(/_/g, " ")}
                  </span>
                </div>
              )}
            </div>

            {/* 5. Conversation Thread */}
            <div className="flex flex-col gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Conversation ({ticket.messages.length})
              </span>
              <div className="flex flex-col gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                {ticket.messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      "p-3 rounded-[10px] border text-xs flex flex-col gap-1",
                      m.is_internal_note
                        ? "border-primary/40 bg-primary/5"
                        : "border-border bg-card",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">
                        {m.author_name}{" "}
                        {m.is_internal_note ? "(Internal Note)" : `(${m.author_type})`}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {new Date(m.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-foreground whitespace-pre-wrap">{m.body}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Attachments */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
              {ticket.attachments.map((att) => (
                <a
                  key={att.id}
                  href={att.url ?? "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs text-foreground inline-flex items-center gap-1 hover:border-primary"
                >
                  <Paperclip size={12} /> {att.filename}
                </a>
              ))}
              <label className="h-8 px-2.5 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-foreground inline-flex items-center gap-1 hover:bg-muted cursor-pointer">
                <Paperclip size={12} /> Upload File
                <input
                  type="file"
                  className="hidden"
                  accept="image/*,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) uploadMut.mutate(f)
                    e.target.value = ""
                  }}
                />
              </label>
            </div>

            {/* Reply Composer */}
            <div className="flex flex-col gap-2 pt-2 border-t border-border">
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                rows={3}
                placeholder={
                  internalNote
                    ? "Write an internal staff note..."
                    : "Write a reply to the customer..."
                }
                className="w-full px-3 py-2 bg-card border border-border rounded-[10px] text-sm text-foreground resize-y"
              />
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={internalNote}
                    onChange={(e) => setInternalNote(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                  Internal staff note only (hidden from public lookup)
                </label>
                <button
                  type="button"
                  disabled={msgMut.isPending || !replyBody.trim()}
                  onClick={() => msgMut.mutate()}
                  className="h-9 px-4 bg-primary text-primary-foreground rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  <Send size={13} /> {internalNote ? "Save Note" : "Send Reply"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

function CreateTicketModal({
  onCreated,
  onClose,
}: {
  onCreated: (id: string) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [selectedClient, setSelectedClient] = useState<ClientPickerSelection | null>(null)
  const [fallbackEmail, setFallbackEmail] = useState("")
  const [selectedOrderId, setSelectedOrderId] = useState<string>("")
  const [orderRef, setOrderRef] = useState("")
  const [serialRef, setSerialRef] = useState("")
  const [category, setCategory] = useState<TicketCategory>("hardware_defect")
  const [priority, setPriority] = useState<TicketPriority>("medium")
  const [subject, setSubject] = useState("")
  const [message, setMessage] = useState("")

  // Fetch picked client's orders so user can link an optional order cleanly
  const { data: clientDetail } = useQuery({
    queryKey: ["inv-client-individual", selectedClient?.contact_id],
    queryFn: () => getClientIndividualApi(selectedClient!.contact_id!),
    enabled: Boolean(selectedClient?.contact_id),
  })

  const handleClientPicked = (picked: ClientPickerSelection | null) => {
    setSelectedClient(picked)
    setSelectedOrderId("")
    setOrderRef("")
    setFallbackEmail(picked?.email || "")
  }

  const handleOrderSelected = (orderId: string) => {
    setSelectedOrderId(orderId)
    const found = clientDetail?.orders.find((o) => o.id === orderId)
    if (found) {
      setOrderRef(found.order_number)
    } else {
      setOrderRef("")
    }
  }

  const resolvedEmail = (selectedClient?.email || fallbackEmail).trim()

  const mut = useMutation({
    mutationFn: () => {
      if (!selectedClient) throw new Error("Select or add a client first")
      if (!resolvedEmail) throw new Error("This client has no email on file — enter an email address")
      if (!subject.trim()) throw new Error("Subject is required")
      if (!message.trim()) throw new Error("Description is required")
      return createSupportTicketApi({
        subject: subject.trim(),
        category,
        priority,
        customer_name: selectedClient.name.trim(),
        customer_email: resolvedEmail,
        customer_phone: selectedClient.phone || null,
        organization_name: selectedClient.organization_name || null,
        contact_id: selectedClient.contact_id ?? null,
        organization_id: selectedClient.organization_id ?? null,
        shop_order_id: selectedOrderId || null,
        order_number_ref: orderRef.trim() || null,
        serial_number_ref: serialRef.trim() || null,
        initial_message: message.trim(),
      })
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["inv-tickets"] })
      toast.success(`Created ${created.ticket_number}`)
      onCreated(created.id)
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not create ticket")),
  })

  return (
    <Modal title="Log Support Ticket" onClose={onClose} maxWidth="sm:max-w-xl max-w-xl">
      <ClientPickerField
        label="Client *"
        selected={selectedClient}
        onSelect={handleClientPicked}
      />

      {selectedClient && !selectedClient.email && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Client Email *
          </span>
          <input
            type="email"
            value={fallbackEmail}
            onChange={(e) => setFallbackEmail(e.target.value)}
            placeholder="name@example.com"
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
      )}

      {/* Optional Order Picker (when client has orders) + Serial Ref */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {clientDetail && clientDetail.orders.length > 0 ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Link Order
            </span>
            <select
              value={selectedOrderId}
              onChange={(e) => handleOrderSelected(e.target.value)}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            >
              <option value="">No order linked</option>
              {clientDetail.orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_number} — AED {o.total_amount_aed.toFixed(2)} ({o.status.replace(/_/g, " ")})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Order # Reference
            </span>
            <input
              type="text"
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              placeholder="SP-ORD-..."
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground"
            />
          </label>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Kit / Unit Serial Reference
          </span>
          <input
            type="text"
            value={serialRef}
            onChange={(e) => setSerialRef(e.target.value)}
            placeholder="SP-SATKIT-..."
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Category *
          </span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as TicketCategory)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          >
            {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Priority *
          </span>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TicketPriority)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </label>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Subject *
        </span>
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Description *
        </span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          className="w-full px-3 py-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
        />
      </label>

      <ModalActions
        onCancel={onClose}
        onConfirm={() => mut.mutate()}
        loading={mut.isPending}
        disabled={false}
        label="Create Ticket"
      />
    </Modal>
  )
}

function RmaModalWrapper({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const { data: ticket } = useQuery({
    queryKey: ["inv-ticket", ticketId],
    queryFn: () => getSupportTicketApi(ticketId),
  })
  if (!ticket) return null
  return (
    <RmaModal
      ticketId={ticket.id}
      ticketNumber={ticket.ticket_number}
      hasCoverage={Boolean(ticket.coverage_id)}
      defaultKitId={ticket.kit_id}
      onClose={onClose}
    />
  )
}

function RmaModal({
  ticketId,
  ticketNumber,
  hasCoverage,
  defaultKitId,
  onClose,
}: {
  ticketId: string
  ticketNumber: string
  hasCoverage: boolean
  defaultKitId: string | null
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses"],
    queryFn: () => getWarehousesApi(),
  })

  const [action, setAction] = useState<RmaAction>("return_damaged")
  const [warehouseId, setWarehouseId] = useState("")
  const [replacementKitId, setReplacementKitId] = useState("")
  const [consumeCarePlus, setConsumeCarePlus] = useState(false)
  const [notes, setNotes] = useState("")

  const { data: workingKits = [] } = useQuery({
    queryKey: ["inv-kits", "working", warehouseId],
    queryFn: () => getKitsApi({ warehouse_id: warehouseId, status: "working" }),
    enabled: action === "kit_swap" && Boolean(warehouseId),
  })

  const mut = useMutation({
    mutationFn: () => {
      if (!warehouseId) throw new Error("Select a warehouse")
      return processSupportTicketRmaApi({
        ticketId,
        rma_action: action,
        warehouse_id: warehouseId,
        kit_id: defaultKitId,
        replacement_kit_id: action === "kit_swap" ? replacementKitId || null : null,
        consume_care_plus_incident: consumeCarePlus,
        notes: notes.trim() || null,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-tickets"] })
      qc.invalidateQueries({ queryKey: ["inv-ticket", ticketId] })
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      qc.invalidateQueries({ queryKey: ["inv-kits"] })
      toast.success(`RMA processed for ${ticketNumber}`)
      onClose()
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not process RMA")),
  })

  return (
    <Modal title={`Process RMA — ${ticketNumber}`} onClose={onClose}>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          RMA Action *
        </span>
        <select
          value={action}
          onChange={(e) => setAction(e.target.value as RmaAction)}
          className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
        >
          <option value="return_damaged">Return Defective Kit as Damaged</option>
          <option value="return_to_stock">Return Working Kit to Shelf</option>
          <option value="kit_swap">Kit Swap (Return Damaged + Dispatch Working Kit)</option>
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Warehouse *
        </span>
        <select
          value={warehouseId}
          onChange={(e) => {
            setWarehouseId(e.target.value)
            setReplacementKitId("")
          }}
          className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
        >
          <option value="">Select warehouse</option>
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>

      {action === "kit_swap" && warehouseId && (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Replacement Working Kit *
          </span>
          <select
            value={replacementKitId}
            onChange={(e) => setReplacementKitId(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground"
          >
            <option value="">Select working kit</option>
            {workingKits
              .filter((k) => !k.holder_name)
              .map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
          </select>
        </label>
      )}

      {hasCoverage && (
        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={consumeCarePlus}
            onChange={(e) => setConsumeCarePlus(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
          Consume 1 SpacePoint Care+ accidental damage incident
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          RMA Ledger Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 bg-background border border-border rounded-[10px] text-sm text-foreground"
        />
      </label>

      <ModalActions
        onCancel={onClose}
        onConfirm={() => mut.mutate()}
        loading={mut.isPending}
        disabled={false}
        label="Complete RMA"
      />
    </Modal>
  )
}
