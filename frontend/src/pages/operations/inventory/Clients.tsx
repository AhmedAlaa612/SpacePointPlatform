import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  GraduationCap,
  LifeBuoy,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  ShoppingCart,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react"
import {
  deleteClientIndividualApi,
  getClientIndividualApi,
  getClientIndividualsApi,
  getLogisticsSettingsApi,
  openCommercialDocPdfApi,
  updateClientIndividualApi,
} from "@/api/inventory"
import { getShopOrder } from "@/api/shop"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { Modal, Spinner } from "@/pages/admin/components/common"
import { ClientFormModal } from "@/components/inventory/ClientFormModal"
import { CommercialDocModal } from "@/pages/operations/inventory/CommercialDocModal"
import { ShopOrderDetailDrawer } from "@/pages/operations/inventory/ShopOrderDetailDrawer"
import { ManualOrderModal } from "@/pages/operations/inventory/ShopOrderModals"
import type {
  ClientIndividual,
  ClientIndividualDetail,
  CommercialDocType,
} from "@/types/inventory"
import type { ShopOrder } from "@/types/shop"
import { cn } from "@/lib/utils"

const PAGE_SIZE = 25

function errMsg(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

function orderMainState(status: string): "Submitted" | "Under Processing" | "Closed" {
  if (["submitted", "under_review", "pending_payment"].includes(status)) return "Submitted"
  if (["paid", "processed", "fulfilled"].includes(status)) return "Under Processing"
  return "Closed"
}

function orderStateChipClass(status: string): string {
  const state = orderMainState(status)
  if (state === "Closed") return "border-green-600/60 text-green-700 dark:text-green-400"
  if (state === "Under Processing") return "border-primary text-primary"
  return "border-primary/50 text-primary"
}

export default function ClientsPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const isAdmin = activeRole === "admin"

  const [search, setSearch] = useState("")
  const [stageFilter, setStageFilter] = useState<"all" | "client" | "lead">("all")
  const [page, setPage] = useState(1)
  const [selectedClientId, setSelectedClientId] = useState("")
  const [deleteModalClient, setDeleteModalClient] = useState<ClientIndividualDetail | null>(null)
  const [clientModal, setClientModal] = useState<{ open: boolean; client: ClientIndividual | null }>({
    open: false,
    client: null,
  })
  const [manualOrderOpen, setManualOrderOpen] = useState(false)
  const [activeOrder, setActiveOrder] = useState<ShopOrder | null>(null)
  const [openingOrderId, setOpeningOrderId] = useState<string | null>(null)
  const [docModal, setDocModal] = useState<{
    type: CommercialDocType
    contactId?: string | null
    organizationId?: string | null
    clientName?: string | null
    clientOrgName?: string | null
    clientTrn?: string | null
    clientEmail?: string | null
    clientPhone?: string | null
    clientAddress?: string | null
  } | null>(null)

  const { data: clients = [], isLoading: loadingClients } = useQuery({
    queryKey: ["inv-client-individuals", search, stageFilter],
    queryFn: () =>
      getClientIndividualsApi({
        q: search.trim() || undefined,
        clients_only: true,
        stage: stageFilter === "all" ? undefined : stageFilter,
      }),
  })

  const { data: logistics } = useQuery({
    queryKey: ["inv-logistics", "settings"],
    queryFn: getLogisticsSettingsApi,
  })

  useEffect(() => {
    setPage(1)
  }, [search, stageFilter])

  const totalPages = Math.max(1, Math.ceil(clients.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedClients = clients.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["inv-client-individual", selectedClientId],
    queryFn: () => getClientIndividualApi(selectedClientId),
    enabled: Boolean(selectedClientId),
  })

  const hasNestedModal = Boolean(
    clientModal.open || manualOrderOpen || activeOrder || docModal || deleteModalClient,
  )

  useEffect(() => {
    if (!selectedClientId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hasNestedModal) {
        setSelectedClientId("")
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedClientId, hasNestedModal])

  const deleteMut = useMutation({
    mutationFn: ({
      id,
      mode,
      deleteRecords,
    }: {
      id: string
      mode: "hard" | "hide"
      deleteRecords: boolean
    }) => deleteClientIndividualApi(id, { mode, delete_records: deleteRecords }),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      qc.invalidateQueries({ queryKey: ["estimator-requests"] })
      setDeleteModalClient(null)
      setSelectedClientId("")
      toast.success(
        vars.mode === "hide"
          ? "Client hidden"
          : deleteModalClient?.has_other_portal_roles
            ? "Client profile removed"
            : "Client deleted",
      )
    },
    onError: (e) => toast.error(errMsg(e, "Could not delete client")),
  })

  const stageMut = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: "lead" | "client" }) =>
      updateClientIndividualApi({ id, client_stage: stage }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
      qc.invalidateQueries({ queryKey: ["inv-client-individual", updated.id] })
      toast.success(updated.is_lead ? "Marked as Lead" : "Marked as Client")
    },
    onError: (e) => toast.error(errMsg(e, "Could not update status")),
  })

  const handleOpenOrder = async (orderId: string) => {
    setOpeningOrderId(orderId)
    try {
      const fullOrder = await getShopOrder(orderId)
      setActiveOrder(fullOrder)
    } catch (e) {
      toast.error(errMsg(e, "Could not open order details"))
    } finally {
      setOpeningOrderId(null)
    }
  }

  const drawerContent = selectedClientId ? (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={() => setSelectedClientId("")}
    >
      <div
        className="w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-bold text-foreground">
                {detail?.full_name || "Client Profile"}
              </h2>
              {detail && (
                <button
                  type="button"
                  disabled={stageMut.isPending}
                  onClick={() =>
                    stageMut.mutate({
                      id: detail.id,
                      stage: detail.is_lead ? "client" : "lead",
                    })
                  }
                  title={detail.is_lead ? "Click to mark as Client" : "Click to mark as Lead"}
                  className={cn(
                    "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-bold border-[3px] bg-transparent cursor-pointer",
                    detail.is_lead
                      ? "border-primary/60 text-primary hover:bg-primary/10"
                      : "border-green-600/60 text-green-700 dark:text-green-400 hover:bg-green-600/10",
                  )}
                >
                  {detail.is_lead ? "Lead" : "Client"}
                </button>
              )}
              {detail?.organization_name && (
                <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold border-[3px] border-primary/50 bg-transparent text-primary">
                  {detail.organization_name}
                </span>
              )}
            </div>
            {detail && (
              <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                {detail.email && (
                  <span className="inline-flex items-center gap-1">
                    <Mail size={12} /> {detail.email}
                  </span>
                )}
                {detail.primary_phone_e164 && (
                  <span className="inline-flex items-center gap-1">
                    <Phone size={12} /> {detail.primary_phone_e164}
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSelectedClientId("")}
            aria-label="Close client profile"
            className="p-2 rounded-[10px] border-[3px] border-border bg-transparent text-foreground hover:border-primary transition-colors cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {loadingDetail || !detail ? (
          <div className="py-12 flex justify-center">
            <Spinner />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {/* Extra contact details & notes */}
            {(detail.whatsapp_e164 ||
              detail.city ||
              detail.country ||
              detail.trn ||
              detail.billing_address ||
              detail.notes) && (
              <div className="rounded-[10px] border border-border bg-card p-4 space-y-2.5 text-xs">
                <div className="flex items-center gap-4 flex-wrap text-muted-foreground">
                  {detail.whatsapp_e164 && (
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle size={13} /> {detail.whatsapp_e164}
                    </span>
                  )}
                  {(detail.city || detail.country) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={13} />{" "}
                      {[detail.city, detail.country].filter(Boolean).join(", ")}
                    </span>
                  )}
                  {detail.trn && <span className="font-mono">TRN: {detail.trn}</span>}
                </div>

                {detail.billing_address && (
                  <div className="text-muted-foreground">
                    <span className="font-semibold text-foreground">Billing Address:</span>{" "}
                    {detail.billing_address}
                  </div>
                )}

                {detail.notes && (
                  <div className="rounded-[10px] border border-border bg-background p-3 text-foreground whitespace-pre-wrap leading-relaxed">
                    <span className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wider block mb-1">
                      Notes
                    </span>
                    {detail.notes}
                  </div>
                )}
              </div>
            )}

            {/* Action Row */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setClientModal({ open: true, client: detail })}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                >
                  <Pencil size={13} /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setManualOrderOpen(true)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-primary text-primary-foreground text-xs font-bold rounded-[10px] hover:opacity-90 cursor-pointer"
                >
                  <Plus size={13} /> New Order
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDocModal({
                      type: "quotation",
                      contactId: detail.id,
                      organizationId: detail.organization_id,
                      clientName: detail.full_name,
                      clientOrgName: detail.organization_name,
                      clientTrn: detail.trn,
                      clientEmail: detail.email,
                      clientPhone: detail.primary_phone_e164,
                      clientAddress: detail.billing_address,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                >
                  <Plus size={13} /> Quote
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDocModal({
                      type: "invoice",
                      contactId: detail.id,
                      organizationId: detail.organization_id,
                      clientName: detail.full_name,
                      clientOrgName: detail.organization_name,
                      clientTrn: detail.trn,
                      clientEmail: detail.email,
                      clientPhone: detail.primary_phone_e164,
                      clientAddress: detail.billing_address,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                >
                  <Plus size={13} /> Invoice
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDocModal({
                      type: "receipt",
                      contactId: detail.id,
                      organizationId: detail.organization_id,
                      clientName: detail.full_name,
                      clientOrgName: detail.organization_name,
                      clientTrn: detail.trn,
                      clientEmail: detail.email,
                      clientPhone: detail.primary_phone_e164,
                      clientAddress: detail.billing_address,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400 text-xs font-semibold rounded-[10px] hover:bg-green-600/10 cursor-pointer"
                >
                  <Plus size={13} /> Receipt
                </button>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => setDeleteModalClient(detail)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer disabled:opacity-40"
                >
                  <Trash2 size={13} /> Delete
                </button>
              )}
            </div>

            {/* Summary Metrics */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[10px] border border-border bg-card p-3">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                  Orders
                </div>
                <div className="text-lg font-bold text-foreground mt-0.5 tabular-nums">
                  {detail.total_orders}
                </div>
              </div>
              <div className="rounded-[10px] border border-border bg-card p-3">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                  Invoiced
                </div>
                <div className="text-lg font-bold text-foreground mt-0.5 tabular-nums">
                  AED {detail.total_invoiced_aed.toFixed(2)}
                </div>
              </div>
              <div className="rounded-[10px] border border-border bg-card p-3">
                <div className="text-[11px] font-semibold uppercase text-muted-foreground">
                  Paid
                </div>
                <div className="text-lg font-bold text-green-700 dark:text-green-400 mt-0.5 tabular-nums">
                  AED {detail.total_paid_aed.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Clickable Orders */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Orders ({detail.orders.length})
              </span>
              {detail.orders.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">No orders yet.</p>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Order</th>
                        <th className="px-3 py-2 font-semibold">State &amp; Labels</th>
                        <th className="px-3 py-2 font-semibold text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.orders.map((o) => (
                        <tr
                          key={o.id}
                          onClick={() => void handleOpenOrder(o.id)}
                          className="hover:bg-muted/40 cursor-pointer transition-colors"
                        >
                          <td className="px-3 py-2.5 font-mono text-xs font-bold text-primary">
                            <span className="inline-flex items-center gap-1.5">
                              <ShoppingCart size={12} />
                              {openingOrderId === o.id ? "Opening..." : o.order_number}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[11px] font-bold",
                                  orderStateChipClass(o.status),
                                )}
                              >
                                {orderMainState(o.status)}
                              </span>
                              {(o.labels ?? []).map((lbl) => (
                                <span
                                  key={lbl}
                                  className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-[11px] font-bold text-primary"
                                >
                                  {lbl}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-xs font-semibold text-foreground">
                            {o.currency} {o.total_amount_aed.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Commercial Documents */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Quotes, Tax Invoices &amp; Receipts ({detail.documents.length})
              </span>
              {detail.documents.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">No commercial documents yet.</p>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Document</th>
                        <th className="px-3 py-2 font-semibold">Type</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Total AED</th>
                        <th className="px-3 py-2 font-semibold text-right">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.documents.map((d) => (
                        <tr key={d.id}>
                          <td className="px-3 py-2">
                            <div className="font-mono text-xs font-bold text-primary">
                              {d.doc_number}
                            </div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              {d.issue_date}
                            </div>
                          </td>
                          <td className="px-3 py-2 capitalize text-xs font-semibold text-foreground">
                            {d.doc_type}
                          </td>
                          <td className="px-3 py-2 capitalize text-xs font-semibold text-foreground">
                            {d.status}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-xs font-semibold text-foreground">
                            {d.total_aed.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void openCommercialDocPdfApi({
                                  id: d.id,
                                  docNumber: d.doc_number,
                                  download: false,
                                })
                              }
                              className="inline-flex items-center gap-1 h-8 px-2.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                            >
                              <FileText size={12} /> PDF
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Hardware Coverage */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <ShieldCheck size={13} /> Hardware Coverage ({(detail.coverages ?? []).length})
              </span>
              {(detail.coverages ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">No hardware coverage records yet.</p>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Coverage / Serial</th>
                        <th className="px-3 py-2 font-semibold">Product</th>
                        <th className="px-3 py-2 font-semibold">Plan</th>
                        <th className="px-3 py-2 font-semibold text-right">Claims</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(detail.coverages ?? []).map((cov) => (
                        <tr key={cov.id}>
                          <td className="px-3 py-2">
                            <div className="font-mono text-xs font-bold text-primary">
                              {cov.coverage_number}
                            </div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {cov.serial_number}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs font-medium text-foreground">
                            {cov.product_name}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[11px] font-bold capitalize",
                                cov.status === "active"
                                  ? "border-green-600/60 text-green-700 dark:text-green-400"
                                  : "border-border text-muted-foreground",
                              )}
                            >
                              {cov.plan_tier.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-xs font-semibold tabular-nums text-foreground">
                            {cov.incidents_used} / {cov.max_incidents}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Program Requests */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <GraduationCap size={13} /> Program Requests ({(detail.program_requests ?? []).length})
              </span>
              {(detail.program_requests ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">No program requests yet.</p>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Reference</th>
                        <th className="px-3 py-2 font-semibold">Program</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Estimate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(detail.program_requests ?? []).map((pr) => (
                        <tr key={pr.id}>
                          <td className="px-3 py-2 font-mono text-xs font-bold text-primary">
                            {pr.reference_code || pr.id.slice(0, 8)}
                          </td>
                          <td className="px-3 py-2 text-xs">
                            <div className="font-semibold text-foreground">
                              {pr.program_name || "Custom Program"}
                            </div>
                            {pr.participants != null && (
                              <div className="text-muted-foreground tabular-nums">
                                {pr.participants} pax ({pr.cohorts ?? 1} cohort
                                {(pr.cohorts ?? 1) === 1 ? "" : "s"})
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold capitalize text-foreground">
                              {pr.status.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-xs font-bold text-foreground tabular-nums">
                            {pr.estimated_total_aed
                              ? `AED ${pr.estimated_total_aed.toLocaleString()}`
                              : "Custom"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Support Tickets */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <LifeBuoy size={13} /> Support Tickets ({(detail.tickets ?? []).length})
              </span>
              {(detail.tickets ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">No support tickets yet.</p>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Ticket</th>
                        <th className="px-3 py-2 font-semibold">Subject</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(detail.tickets ?? []).map((tkt) => (
                        <tr key={tkt.id}>
                          <td className="px-3 py-2 font-mono text-xs font-bold text-primary">
                            {tkt.ticket_number}
                          </td>
                          <td className="px-3 py-2 text-xs font-medium text-foreground">
                            {tkt.subject}
                          </td>
                          <td className="px-3 py-2">
                            <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-bold capitalize text-foreground">
                              {tkt.status.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right text-xs text-muted-foreground tabular-nums">
                            {tkt.created_at ? new Date(tkt.created_at).toLocaleDateString() : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  ) : null

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Clients</h1>
          <span className="px-2.5 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-bold text-muted-foreground tabular-nums">
            {clients.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setClientModal({ open: true, client: null })}
          className="inline-flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
        >
          <Plus size={15} /> Add Client
        </button>
      </div>

      {/* Search & Stage Filter Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap flex-1">
          <div className="relative w-full sm:w-80">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client name, email, phone, TRN..."
              className="w-full h-10 pl-9 pr-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5">
            {(
              [
                ["all", "All"],
                ["client", "Clients"],
                ["lead", "Leads"],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStageFilter(val)}
                className={cn(
                  "h-9 px-3 rounded-[8px] text-xs font-semibold cursor-pointer",
                  stageFilter === val
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Full-Width Paginated Clients Table (Desktop) + Compact Cards (Mobile) */}
      {loadingClients ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : clients.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-10 text-center">
          <UserIcon size={32} className="mx-auto text-muted-foreground mb-2" />
          <p className="text-sm font-medium text-foreground">No clients found</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-[10px] border border-border bg-card">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Client</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Location / TRN</th>
                  <th className="px-4 py-3 font-semibold text-right">Orders</th>
                  <th className="px-4 py-3 font-semibold text-right">Programs</th>
                  <th className="px-4 py-3 font-semibold text-right">Docs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedClients.map((c) => {
                  const active = c.id === selectedClientId
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedClientId(c.id)}
                      className={cn(
                        "cursor-pointer transition-colors",
                        active ? "bg-primary/10" : "hover:bg-muted/40",
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-foreground">{c.full_name}</span>
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[10px] font-bold",
                              c.is_lead
                                ? "border-primary/60 text-primary"
                                : "border-green-600/50 text-green-700 dark:text-green-400",
                            )}
                          >
                            {c.is_lead ? "Lead" : "Client"}
                          </span>
                        </div>
                        {c.organization_name && (
                          <div className="text-xs text-primary mt-0.5">{c.organization_name}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground space-y-0.5">
                        {c.email && <div>{c.email}</div>}
                        {c.primary_phone_e164 && <div>{c.primary_phone_e164}</div>}
                        {!c.email && !c.primary_phone_e164 && <div>—</div>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground space-y-0.5">
                        {(c.city || c.country) && (
                          <div>{[c.city, c.country].filter(Boolean).join(", ")}</div>
                        )}
                        {c.trn && <div className="font-mono">TRN: {c.trn}</div>}
                        {!c.city && !c.country && !c.trn && <div>—</div>}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-foreground">
                        {c.order_count}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-foreground">
                        {c.program_request_count ?? 0}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-foreground">
                        {c.document_count}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact List */}
          <div className="flex flex-col gap-2.5 md:hidden">
            {pagedClients.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedClientId(c.id)}
                className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 flex flex-col gap-1.5 cursor-pointer transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-foreground">{c.full_name}</span>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[10px] font-bold",
                          c.is_lead
                            ? "border-primary/60 text-primary"
                            : "border-green-600/50 text-green-700 dark:text-green-400",
                        )}
                      >
                        {c.is_lead ? "Lead" : "Client"}
                      </span>
                    </div>
                    {c.organization_name && (
                      <div className="text-xs text-primary mt-0.5">{c.organization_name}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums shrink-0">
                    <span>{c.order_count} orders</span>
                    {(c.program_request_count ?? 0) > 0 && (
                      <span>{c.program_request_count} prog</span>
                    )}
                    <span>{c.document_count} docs</span>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                  {c.email && <span>{c.email}</span>}
                  {c.primary_phone_e164 && <span>{c.primary_phone_e164}</span>}
                  {c.trn && <span className="font-mono">TRN: {c.trn}</span>}
                </div>
              </button>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, clients.length)} of {clients.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 rounded-[10px] border-[3px] border-border bg-transparent text-foreground font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <ChevronLeft size={13} /> Prev
                </button>
                <span className="font-semibold text-foreground tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-3 rounded-[10px] border-[3px] border-border bg-transparent text-foreground font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  Next <ChevronRight size={13} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {drawerContent &&
        (typeof document === "undefined"
          ? drawerContent
          : createPortal(drawerContent, document.body))}

      {clientModal.open && (
        <ClientFormModal
          client={clientModal.client}
          onClose={() => setClientModal({ open: false, client: null })}
          onSaved={(savedId) => setSelectedClientId(savedId)}
        />
      )}

      {manualOrderOpen && detail && (
        <ManualOrderModal
          initialClient={{
            kind: "individual",
            id: detail.id,
            contact_id: detail.id,
            organization_id: detail.organization_id,
            name: detail.full_name,
            email: detail.email,
            phone: detail.primary_phone_e164,
            organization_name: detail.organization_name,
            trn: detail.trn,
          }}
          onClose={() => {
            setManualOrderOpen(false)
            qc.invalidateQueries({ queryKey: ["inv-client-individual", detail.id] })
            qc.invalidateQueries({ queryKey: ["inv-client-individuals"] })
          }}
        />
      )}

      {activeOrder && (
        <ShopOrderDetailDrawer
          order={activeOrder}
          canManage={canManage}
          deliveryOptions={logistics?.config.delivery_options ?? []}
          onClose={() => setActiveOrder(null)}
          onOrderUpdated={(updated) => {
            setActiveOrder(updated)
            if (detail) {
              qc.invalidateQueries({ queryKey: ["inv-client-individual", detail.id] })
            }
          }}
        />
      )}

      {docModal && (
        <CommercialDocModal
          initialType={docModal.type}
          initialContactId={docModal.contactId}
          initialOrganizationId={docModal.organizationId}
          initialClientName={docModal.clientName}
          initialClientOrganizationName={docModal.clientOrgName}
          initialClientTrn={docModal.clientTrn}
          initialClientEmail={docModal.clientEmail}
          initialClientPhone={docModal.clientPhone}
          initialClientAddress={docModal.clientAddress}
          onClose={() => setDocModal(null)}
        />
      )}

      {deleteModalClient && (
        <DeleteClientModal
          client={deleteModalClient}
          pending={deleteMut.isPending}
          onClose={() => setDeleteModalClient(null)}
          onConfirm={(mode, deleteRecords) =>
            deleteMut.mutate({ id: deleteModalClient.id, mode, deleteRecords })
          }
        />
      )}
    </div>
  )
}

function DeleteClientModal({
  client,
  pending,
  onClose,
  onConfirm,
}: {
  client: ClientIndividualDetail
  pending: boolean
  onClose: () => void
  onConfirm: (mode: "hard" | "hide", deleteRecords: boolean) => void
}) {
  const hasOtherRoles = Boolean(client.has_other_portal_roles)
  const otherRoles = client.other_portal_roles ?? []
  const orderCount = client.orders?.length ?? client.order_count ?? 0
  const docCount = client.documents?.length ?? client.document_count ?? 0
  const prCount = client.program_requests?.length ?? client.program_request_count ?? 0
  const covCount = client.coverages?.length ?? 0
  const ticketCount = client.tickets?.length ?? 0
  const hasLinkedRecords = orderCount + docCount + prCount + covCount + ticketCount > 0

  const [mode, setMode] = useState<"hard" | "hide">("hard")
  const [deleteRecords, setDeleteRecords] = useState(false)

  const recordSummaryParts: string[] = []
  if (orderCount > 0) recordSummaryParts.push(`${orderCount} order${orderCount === 1 ? "" : "s"}`)
  if (docCount > 0) recordSummaryParts.push(`${docCount} doc${docCount === 1 ? "" : "s"}`)
  if (prCount > 0) recordSummaryParts.push(`${prCount} program request${prCount === 1 ? "" : "s"}`)
  if (covCount > 0) recordSummaryParts.push(`${covCount} coverage${covCount === 1 ? "" : "s"}`)
  if (ticketCount > 0) recordSummaryParts.push(`${ticketCount} ticket${ticketCount === 1 ? "" : "s"}`)

  return (
    <Modal
      title={hasOtherRoles ? "Remove Client Profile" : "Delete Client"}
      onClose={onClose}
      maxWidth="sm:max-w-lg max-w-lg"
    >
      <div className="flex flex-col gap-4">
        <div className="text-sm text-foreground">
          <span className="font-bold">{client.full_name}</span>
          {client.email && (
            <span className="text-xs text-muted-foreground block mt-0.5">{client.email}</span>
          )}
        </div>

        {hasOtherRoles ? (
          <div className="rounded-[10px] border border-primary/40 bg-card p-3.5 space-y-2 text-xs">
            <p className="text-foreground font-semibold">
              This person holds other portal roles and will not be deleted from the portal:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {otherRoles.map((r) => (
                <span
                  key={r}
                  className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-[11px] font-bold capitalize text-primary"
                >
                  {r.replace(/_/g, " ")}
                </span>
              ))}
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Only their client profile will be removed from Sales. Their account, registrations,
              and other roles remain untouched.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setMode("hard")}
              className={cn(
                "w-full text-left rounded-[10px] border-[3px] bg-transparent p-3.5 transition-colors cursor-pointer",
                mode === "hard"
                  ? "border-rose-600 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <div className="text-sm font-bold text-foreground">Delete Completely</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Permanently remove this client record from the database.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode("hide")
                setDeleteRecords(false)
              }}
              className={cn(
                "w-full text-left rounded-[10px] border-[3px] bg-transparent p-3.5 transition-colors cursor-pointer",
                mode === "hide"
                  ? "border-primary text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <div className="text-sm font-bold text-foreground">Hide Client (Mark Deleted)</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Hide from Clients and pickers while keeping all orders, invoices, and history safe.
              </p>
            </button>
          </div>
        )}

        {hasLinkedRecords && (hasOtherRoles || mode === "hard") && (
          <label className="flex items-start gap-2.5 rounded-[10px] border border-rose-600/40 bg-rose-600/5 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={deleteRecords}
              onChange={(e) => setDeleteRecords(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-rose-600 shrink-0"
            />
            <span className="text-foreground leading-relaxed">
              <strong className="block text-rose-700 dark:text-rose-400">
                Also permanently delete linked orders &amp; documents
              </strong>
              Includes {recordSummaryParts.join(", ")}. Leave unchecked to keep orders and invoices
              archived in the system.
            </span>
          </label>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="h-9 px-4 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => onConfirm(hasOtherRoles ? "hard" : mode, deleteRecords)}
            className={cn(
              "h-9 px-4 rounded-[10px] text-xs font-bold cursor-pointer disabled:opacity-50",
              !hasOtherRoles && mode === "hide"
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "bg-rose-600 text-white hover:bg-rose-700",
            )}
          >
            {pending
              ? "Working..."
              : hasOtherRoles
                ? "Remove Client Profile"
                : mode === "hide"
                  ? "Hide Client"
                  : deleteRecords
                    ? "Delete Client & Records"
                    : "Delete Completely"}
          </button>
        </div>
      </div>
    </Modal>
  )
}
