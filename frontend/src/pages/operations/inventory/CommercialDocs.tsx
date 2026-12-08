import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRightLeft,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
  X,
} from "lucide-react"
import {
  convertCommercialDocApi,
  deleteCommercialDocApi,
  deleteCommercialSignatureApi,
  deleteCommercialStampApi,
  getCommercialDocApi,
  getCommercialDocsApi,
  getCommercialSettingsApi,
  openCommercialDocPdfApi,
  updateCommercialDocApi,
  updateCommercialSettingsApi,
  uploadCommercialSignatureApi,
  uploadCommercialStampApi,
} from "@/api/inventory"
import { useToast } from "@/components/ui/toast"
import { ConfirmDialog, Field, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import { CommercialDocModal } from "@/pages/operations/inventory/CommercialDocModal"
import type {
  CommercialDocStatus,
  CommercialDocType,
  CommercialDocument,
  CommercialSettings,
} from "@/types/inventory"
import { cn, ensureAbsoluteUrl } from "@/lib/utils"

const DOC_TYPE_META: Record<CommercialDocType, { label: string; border: string }> = {
  quotation: { label: "Quotation", border: "border-primary/50 text-primary" },
  invoice: { label: "Tax Invoice", border: "border-border text-foreground" },
  receipt: { label: "Payment Receipt", border: "border-green-600/50 text-green-700 dark:text-green-400" },
}

const DOC_STATUS_META: Record<CommercialDocStatus, { label: string; border: string }> = {
  draft: { label: "Draft", border: "border-border text-muted-foreground" },
  issued: { label: "Issued", border: "border-primary/50 text-primary" },
  accepted: { label: "Accepted", border: "border-green-600/50 text-green-700 dark:text-green-400" },
  paid: { label: "Paid", border: "border-green-600/50 text-green-700 dark:text-green-400" },
  void: { label: "Void", border: "border-rose-600/50 text-rose-700 dark:text-rose-400" },
}

const PAGE_SIZE = 25

function errMsg(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export default function CommercialDocsPage() {
  const qc = useQueryClient()
  const toast = useToast()

  const [docTypeFilter, setDocTypeFilter] = useState<string>("")
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState("")

  const [createType, setCreateType] = useState<CommercialDocType | null>(null)
  const [editing, setEditing] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [deletingDoc, setDeletingDoc] = useState<CommercialDocument | null>(null)
  const [convertTarget, setConvertTarget] = useState<{
    doc: CommercialDocument
    target: "invoice" | "receipt"
  } | null>(null)

  const { data: docs = [], isLoading } = useQuery({
    queryKey: ["inv-commercial-docs", docTypeFilter, statusFilter, search],
    queryFn: () =>
      getCommercialDocsApi({
        doc_type: docTypeFilter || undefined,
        status: statusFilter || undefined,
        q: search.trim() || undefined,
      }),
  })

  useEffect(() => {
    setPage(1)
  }, [docTypeFilter, statusFilter, search])

  const totalPages = Math.max(1, Math.ceil(docs.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedDocs = docs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["inv-commercial-doc", selectedId],
    queryFn: () => getCommercialDocApi(selectedId),
    enabled: !!selectedId,
  })

  const hasNestedModal = Boolean(
    createType || editing || settingsOpen || convertTarget || deletingDoc,
  )

  useEffect(() => {
    if (!selectedId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !hasNestedModal) {
        setSelectedId("")
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedId, hasNestedModal])

  const statusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: CommercialDocStatus }) =>
      updateCommercialDocApi({ id, status }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      qc.invalidateQueries({ queryKey: ["inv-commercial-doc", updated.id] })
      toast.success(`${updated.doc_number} marked ${updated.status}`)
    },
    onError: (e) => toast.error(errMsg(e, "Could not update status")),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteCommercialDocApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      setDeletingDoc(null)
      setSelectedId("")
      toast.success("Document deleted")
    },
    onError: (e) => toast.error(errMsg(e, "Could not delete document")),
  })

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold text-foreground tracking-tight">Invoices &amp; Quotes</h1>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
          >
            <Settings size={15} /> Branding &amp; Bank
          </button>
          <button
            type="button"
            onClick={() => setCreateType("quotation")}
            className="inline-flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
          >
            <Plus size={15} /> Quotation
          </button>
          <button
            type="button"
            onClick={() => setCreateType("invoice")}
            className="inline-flex items-center gap-1.5 h-10 px-4 border border-border bg-card text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
          >
            <Plus size={15} /> Tax Invoice
          </button>
          <button
            type="button"
            onClick={() => setCreateType("receipt")}
            className="inline-flex items-center gap-1.5 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
          >
            <Plus size={15} /> Receipt
          </button>
        </div>
      </div>

      {/* Filter Bar — always outside conditional empty states */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative w-full sm:w-72">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search doc number, client..."
            className="w-full h-10 pl-9 pr-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: "", label: "All Types" },
            { id: "quotation", label: "Quotations" },
            { id: "invoice", label: "Tax Invoices" },
            { id: "receipt", label: "Receipts" },
          ].map((t) => (
            <button
              key={t.id || "all"}
              type="button"
              onClick={() => setDocTypeFilter(t.id)}
              className={cn(
                "h-9 px-3 rounded-[10px] text-xs font-semibold border cursor-pointer",
                docTypeFilter === t.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-foreground border-border hover:bg-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
        >
          <option value="">All statuses</option>
          <option value="draft">Draft</option>
          <option value="issued">Issued</option>
          <option value="accepted">Accepted</option>
          <option value="paid">Paid</option>
          <option value="void">Void</option>
        </select>
      </div>

      {/* Full-Width Paginated Table (Desktop) + Compact Cards (Mobile) */}
      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : docs.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card p-10 text-center">
          <FileText size={32} className="mx-auto text-muted-foreground mb-2" />
          <p className="text-sm font-medium text-foreground">No commercial documents found</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto rounded-[10px] border border-border bg-card">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Document</th>
                  <th className="px-4 py-3 font-semibold">Client</th>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Total</th>
                  <th className="px-4 py-3 font-semibold text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedDocs.map((d) => {
                  const typeMeta = DOC_TYPE_META[d.doc_type] ?? DOC_TYPE_META.invoice
                  const stMeta = DOC_STATUS_META[d.status] ?? DOC_STATUS_META.draft
                  const active = d.id === selectedId
                  return (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedId(d.id)}
                      className={cn(
                        "cursor-pointer transition-colors",
                        active ? "bg-primary/10" : "hover:bg-muted/40",
                      )}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold text-primary">
                            {d.doc_number}
                          </span>
                          <span
                            className={cn(
                              "inline-flex px-2 py-0.5 rounded-[10px] text-[11px] font-semibold border-[3px] bg-transparent",
                              typeMeta.border,
                            )}
                          >
                            {typeMeta.label}
                          </span>
                        </div>
                        {d.title && (
                          <div className="text-xs text-muted-foreground mt-0.5">{d.title}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-foreground">
                          {d.client_organization_name || d.client_name}
                        </div>
                        {d.client_organization_name &&
                          d.client_name &&
                          d.client_name !== d.client_organization_name && (
                            <div className="text-xs text-muted-foreground">{d.client_name}</div>
                          )}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                        {d.issue_date}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "inline-flex px-2 py-0.5 rounded-[10px] text-[11px] font-semibold border-[3px] bg-transparent",
                            stMeta.border,
                          )}
                        >
                          {stMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-foreground tabular-nums">
                        AED {d.total_aed.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void openCommercialDocPdfApi({
                              id: d.id,
                              docNumber: d.doc_number,
                              download: false,
                            })
                          }}
                          className="inline-flex items-center gap-1 h-8 px-2.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                        >
                          <FileText size={12} /> PDF
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Compact List */}
          <div className="flex flex-col gap-2.5 md:hidden">
            {pagedDocs.map((d) => {
              const typeMeta = DOC_TYPE_META[d.doc_type] ?? DOC_TYPE_META.invoice
              const stMeta = DOC_STATUS_META[d.status] ?? DOC_STATUS_META.draft
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className="w-full text-left rounded-[10px] border border-border bg-card hover:border-primary p-4 cursor-pointer transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-primary">
                        {d.doc_number}
                      </span>
                      <span
                        className={cn(
                          "inline-flex px-2 py-0.5 rounded-[10px] text-[11px] font-semibold border-[3px] bg-transparent",
                          typeMeta.border,
                        )}
                      >
                        {typeMeta.label}
                      </span>
                    </div>
                    <span className="text-sm font-bold text-foreground tabular-nums shrink-0">
                      AED {d.total_aed.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="font-semibold text-sm text-foreground mt-2">
                    {d.client_organization_name || d.client_name}
                  </div>
                  {d.title && (
                    <div className="text-xs text-muted-foreground mt-0.5">{d.title}</div>
                  )}

                  <div className="flex items-center justify-between gap-2 mt-2.5">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {d.issue_date}
                    </span>
                    <span
                      className={cn(
                        "inline-flex px-2 py-0.5 rounded-[10px] text-[11px] font-semibold border-[3px] bg-transparent",
                        stMeta.border,
                      )}
                    >
                      {stMeta.label}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, docs.length)} of {docs.length}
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

      {/* Slide-Over Document Detail Drawer */}
      {selectedId &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setSelectedId("")}
          >
            <div
              className="w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-6 flex flex-col gap-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                <div className="flex flex-col gap-2">
                  {detail ? (
                    <>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-base font-bold text-primary">
                          {detail.doc_number}
                        </span>
                        <span
                          className={cn(
                            "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold border-[3px] bg-transparent",
                            (DOC_TYPE_META[detail.doc_type] ?? DOC_TYPE_META.invoice).border,
                          )}
                        >
                          {(DOC_TYPE_META[detail.doc_type] ?? DOC_TYPE_META.invoice).label}
                        </span>
                        <span
                          className={cn(
                            "inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold border-[3px] bg-transparent",
                            (DOC_STATUS_META[detail.status] ?? DOC_STATUS_META.draft).border,
                          )}
                        >
                          {(DOC_STATUS_META[detail.status] ?? DOC_STATUS_META.draft).label}
                        </span>
                      </div>
                      <h2 className="text-xl font-bold text-foreground">
                        {detail.client_organization_name || detail.client_name}
                      </h2>
                      {detail.title && (
                        <div className="text-sm font-medium text-muted-foreground">
                          {detail.title}
                        </div>
                      )}
                    </>
                  ) : (
                    <h2 className="text-lg font-bold text-foreground">Document Details</h2>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedId("")}
                  aria-label="Close document details"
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
                  <div className="flex items-start justify-between gap-4 flex-wrap rounded-[10px] border border-border bg-card p-4">
                    <div className="flex items-center gap-4 flex-wrap text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Calendar size={13} /> Issued {detail.issue_date}
                      </span>
                      {detail.due_or_valid_date && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Calendar size={13} />
                          {detail.doc_type === "quotation"
                            ? "Valid Until"
                            : detail.doc_type === "receipt"
                              ? "Payment Date"
                              : "Due"}{" "}
                          {detail.due_or_valid_date}
                        </span>
                      )}
                      {detail.client_trn && (
                        <span className="font-mono">TRN: {detail.client_trn}</span>
                      )}
                      {detail.client_email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail size={13} /> {detail.client_email}
                        </span>
                      )}
                      {detail.client_phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone size={13} /> {detail.client_phone}
                        </span>
                      )}
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] text-muted-foreground uppercase font-semibold">
                        Grand Total
                      </div>
                      <div className="text-xl font-bold text-foreground tabular-nums">
                        {detail.currency}{" "}
                        {detail.total_aed.toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Actions Row */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        void openCommercialDocPdfApi({
                          id: detail.id,
                          docNumber: detail.doc_number,
                          download: false,
                        })
                      }
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                    >
                      <FileText size={13} /> View PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void openCommercialDocPdfApi({
                          id: detail.id,
                          docNumber: detail.doc_number,
                          download: true,
                        })
                      }
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                    >
                      <Download size={13} /> Download PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                    >
                      <Pencil size={13} /> Edit
                    </button>

                    {detail.doc_type === "quotation" && detail.status !== "void" && (
                      <button
                        type="button"
                        onClick={() => setConvertTarget({ doc: detail, target: "invoice" })}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer"
                      >
                        <ArrowRightLeft size={13} /> Convert to Invoice
                      </button>
                    )}

                    {detail.doc_type === "invoice" && detail.status !== "void" && (
                      <button
                        type="button"
                        onClick={() => setConvertTarget({ doc: detail, target: "receipt" })}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400 text-xs font-semibold rounded-[10px] hover:bg-green-600/10 cursor-pointer"
                      >
                        <ArrowRightLeft size={13} /> Issue Receipt
                      </button>
                    )}

                    {detail.status === "draft" && (
                      <button
                        type="button"
                        disabled={statusMut.isPending}
                        onClick={() => statusMut.mutate({ id: detail.id, status: "issued" })}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                      >
                        Mark Issued
                      </button>
                    )}

                    {detail.doc_type === "invoice" &&
                      (detail.status === "draft" || detail.status === "issued") && (
                        <button
                          type="button"
                          disabled={statusMut.isPending}
                          onClick={() => statusMut.mutate({ id: detail.id, status: "paid" })}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400 text-xs font-semibold rounded-[10px] hover:bg-green-600/10 cursor-pointer"
                        >
                          Mark Paid
                        </button>
                      )}

                    {detail.status !== "void" && (
                      <button
                        type="button"
                        disabled={statusMut.isPending}
                        onClick={() => statusMut.mutate({ id: detail.id, status: "void" })}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                      >
                        Void
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setDeletingDoc(detail)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  </div>

                  {/* Line Items Table */}
                  <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Item</th>
                          <th className="px-3 py-2 font-semibold text-right">Qty</th>
                          <th className="px-3 py-2 font-semibold text-right">Rate</th>
                          <th className="px-3 py-2 font-semibold text-right">VAT</th>
                          <th className="px-3 py-2 font-semibold text-right">Total AED</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {detail.lines.map((ln) => (
                          <tr key={ln.id}>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-foreground text-xs">{ln.title}</div>
                              {ln.description && (
                                <div className="text-[11px] text-muted-foreground mt-0.5">
                                  {ln.description}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-xs text-foreground">
                              {ln.quantity}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-xs text-foreground">
                              {ln.unit_price_aed.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-xs text-muted-foreground">
                              {ln.vat_rate_pct}% ({ln.line_vat_aed.toFixed(2)})
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-xs font-semibold text-foreground">
                              {ln.line_total_aed.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end">
                    <div className="w-full sm:w-64 flex flex-col gap-1.5 text-sm tabular-nums">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Sub Total</span>
                        <span>
                          {detail.currency} {detail.subtotal_aed.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between text-muted-foreground">
                        <span>VAT</span>
                        <span>
                          {detail.currency} {detail.vat_amount_aed.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between font-bold text-foreground border-t border-border pt-1.5">
                        <span>Grand Total</span>
                        <span>
                          {detail.currency} {detail.total_aed.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}

      {createType && (
        <CommercialDocModal
          initialType={createType}
          onClose={() => setCreateType(null)}
          onSaved={(saved) => setSelectedId(saved.id)}
        />
      )}

      {editing && detail && (
        <CommercialDocModal
          doc={detail}
          onClose={() => setEditing(false)}
          onSaved={(saved) => setSelectedId(saved.id)}
        />
      )}

      {settingsOpen && <CommercialSettingsModal onClose={() => setSettingsOpen(false)} />}

      {convertTarget && (
        <ConvertDocModal
          doc={convertTarget.doc}
          targetType={convertTarget.target}
          onClose={() => setConvertTarget(null)}
          onConverted={(saved) => setSelectedId(saved.id)}
        />
      )}

      {deletingDoc && (
        <ConfirmDialog
          title={`Delete ${deletingDoc.doc_number}?`}
          description="This permanently removes this commercial document."
          confirmLabel="Delete Document"
          destructive
          pending={deleteMut.isPending}
          onCancel={() => setDeletingDoc(null)}
          onConfirm={() => deleteMut.mutate(deletingDoc.id)}
        />
      )}
    </div>
  )
}

function ConvertDocModal({
  doc,
  targetType,
  onClose,
  onConverted,
}: {
  doc: CommercialDocument
  targetType: "invoice" | "receipt"
  onClose: () => void
  onConverted: (saved: CommercialDocument) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [paymentMethod, setPaymentMethod] = useState(doc.payment_method ?? "Bank Transfer")
  const [paymentRef, setPaymentRef] = useState(doc.payment_reference ?? "")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState("")

  const mut = useMutation({
    mutationFn: () =>
      convertCommercialDocApi({
        id: doc.id,
        target_type: targetType,
        payment_method: paymentMethod.trim() || null,
        payment_reference: paymentRef.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      qc.invalidateQueries({ queryKey: ["inv-commercial-doc", doc.id] })
      toast.success(`Created ${saved.doc_number}`)
      onConverted(saved)
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Conversion failed")),
  })

  return (
    <Modal
      title={
        targetType === "invoice"
          ? `Convert ${doc.doc_number} to Tax Invoice`
          : `Issue Payment Receipt for ${doc.doc_number}`
      }
      onClose={onClose}
      maxWidth="sm:max-w-lg max-w-lg"
    >
      <div className="flex flex-col gap-3">
        <Field label="Payment Method">
          <input
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Payment Reference">
          <input
            value={paymentRef}
            onChange={(e) => setPaymentRef(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Notes">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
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
          label={targetType === "invoice" ? "Create Tax Invoice" : "Issue Receipt"}
        />
      </div>
    </Modal>
  )
}

function CommercialSettingsModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { data } = useQuery({
    queryKey: ["inv-commercial-docs", "settings"],
    queryFn: getCommercialSettingsApi,
  })

  const [form, setForm] = useState<CommercialSettings | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    if (data && !form) {
      setForm(data)
    }
  }, [data, form])

  const saveMut = useMutation({
    mutationFn: () => {
      if (!form) throw new Error("Settings not loaded")
      return updateCommercialSettingsApi(form)
    },
    onSuccess: (saved) => {
      setForm(saved)
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "settings"] })
      toast.success("Commercial PDF branding saved")
      onClose()
    },
    onError: (e) => setError(errMsg(e, "Could not save settings")),
  })

  const stampUploadMut = useMutation({
    mutationFn: (f: File) => uploadCommercialStampApi(f),
    onSuccess: (saved) => {
      setForm(saved)
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "settings"] })
      toast.success("Company stamp uploaded")
    },
    onError: (e) => setError(errMsg(e, "Stamp upload failed")),
  })

  const stampDeleteMut = useMutation({
    mutationFn: deleteCommercialStampApi,
    onSuccess: (saved) => {
      setForm(saved)
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "settings"] })
      toast.success("Company stamp removed")
    },
  })

  const sigUploadMut = useMutation({
    mutationFn: (f: File) => uploadCommercialSignatureApi(f),
    onSuccess: (saved) => {
      setForm(saved)
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "settings"] })
      toast.success("Signatory signature uploaded")
    },
    onError: (e) => setError(errMsg(e, "Signature upload failed")),
  })

  const sigDeleteMut = useMutation({
    mutationFn: deleteCommercialSignatureApi,
    onSuccess: (saved) => {
      setForm(saved)
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs", "settings"] })
      toast.success("Signatory signature removed")
    },
  })

  return (
    <Modal title="Commercial PDF Branding & Bank" onClose={onClose} maxWidth="sm:max-w-4xl max-w-4xl">
      {!form ? (
        <div className="py-10 flex justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Branding Assets: Stamp + Signature */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-[10px] border border-border p-4 flex flex-col gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Company Stamp
              </span>
              {form.stamp_url ? (
                <img
                  src={ensureAbsoluteUrl(form.stamp_url)}
                  alt="Company stamp"
                  className="h-24 w-24 object-contain rounded-[10px] border border-border bg-white p-1"
                />
              ) : (
                <div className="h-24 w-24 rounded-[10px] border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground">
                  No stamp
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer">
                  <Upload size={13} />
                  <span>{stampUploadMut.isPending ? "Uploading..." : "Upload Stamp"}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) stampUploadMut.mutate(f)
                      e.target.value = ""
                    }}
                  />
                </label>
                {form.stamp_url && (
                  <button
                    type="button"
                    onClick={() => stampDeleteMut.mutate()}
                    className="inline-flex items-center gap-1 h-9 px-3 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-[10px] border border-border p-4 flex flex-col gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Authorized Signature
              </span>
              {form.signature_url ? (
                <img
                  src={ensureAbsoluteUrl(form.signature_url)}
                  alt="Authorized signature"
                  className="h-24 max-w-full object-contain rounded-[10px] border border-border bg-white p-2"
                />
              ) : (
                <div className="h-24 w-full rounded-[10px] border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground">
                  No signature
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-primary/50 bg-transparent text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/10 cursor-pointer">
                  <Upload size={13} />
                  <span>{sigUploadMut.isPending ? "Uploading..." : "Upload Signature"}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) sigUploadMut.mutate(f)
                      e.target.value = ""
                    }}
                  />
                </label>
                {form.signature_url && (
                  <button
                    type="button"
                    onClick={() => sigDeleteMut.mutate()}
                    className="inline-flex items-center gap-1 h-9 px-3 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Company Name *">
              <input
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="TRN *">
              <input
                value={form.trn}
                onChange={(e) => setForm({ ...form, trn: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono"
              />
            </Field>
            <Field label="Email *">
              <input
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Signatory Name *">
              <input
                value={form.signatory_name}
                onChange={(e) => setForm({ ...form, signatory_name: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Signatory Title *">
              <input
                value={form.signatory_title}
                onChange={(e) => setForm({ ...form, signatory_title: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Issuer Address *">
              <input
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Bank Name">
              <input
                value={form.bank_name}
                onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Account Holder">
              <input
                value={form.bank_account_holder}
                onChange={(e) => setForm({ ...form, bank_account_holder: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="IBAN">
              <input
                value={form.bank_iban}
                onChange={(e) => setForm({ ...form, bank_iban: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono"
              />
            </Field>
            <Field label="Account Number">
              <input
                value={form.bank_account_number}
                onChange={(e) => setForm({ ...form, bank_account_number: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono"
              />
            </Field>
            <Field label="BIC / SWIFT">
              <input
                value={form.bank_swift}
                onChange={(e) => setForm({ ...form, bank_swift: e.target.value })}
                className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm font-mono"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Default Quotation Payment Terms">
              <textarea
                rows={2}
                value={form.default_quotation_payment_terms}
                onChange={(e) =>
                  setForm({ ...form, default_quotation_payment_terms: e.target.value })
                }
                className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Default Invoice Payment Terms">
              <textarea
                rows={2}
                value={form.default_invoice_payment_terms}
                onChange={(e) =>
                  setForm({ ...form, default_invoice_payment_terms: e.target.value })
                }
                className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Default Quotation Terms & Conditions">
              <textarea
                rows={2}
                value={form.default_quotation_terms}
                onChange={(e) => setForm({ ...form, default_quotation_terms: e.target.value })}
                className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
            <Field label="Default Invoice Terms & Conditions">
              <textarea
                rows={2}
                value={form.default_invoice_terms}
                onChange={(e) => setForm({ ...form, default_invoice_terms: e.target.value })}
                className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
              />
            </Field>
          </div>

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
            label="Save Settings"
          />
        </div>
      )}
    </Modal>
  )
}
