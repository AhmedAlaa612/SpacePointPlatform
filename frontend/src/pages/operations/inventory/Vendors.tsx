import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  History,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  Truck,
  Upload,
  User,
  X,
} from "lucide-react"
import {
  attachVendorItemApi,
  createVendorApi,
  createVendorCategoryApi,
  deleteVendorApi,
  deleteVendorCategoryApi,
  deleteVendorItemApi,
  downloadVendorImportTemplateApi,
  getItemsApi,
  getVendorApi,
  getVendorCategoriesApi,
  getVendorItemPriceLogsApi,
  getVendorsApi,
  importVendorItemsApi,
  updateVendorApi,
  updateVendorCategoryApi,
  updateVendorItemApi,
} from "@/api/inventory"
import { useAuth } from "@/context/AuthContext"
import { useToast } from "@/components/ui/toast"
import { CountrySelect } from "@/components/ui/CountrySelect"
import { LogoAvatar, LogoField } from "@/components/inventory/LogoField"
import { ConfirmDialog, Field, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import type { Vendor, VendorImportResult, VendorItem } from "@/types/inventory"
import { cn, ensureAbsoluteUrl } from "@/lib/utils"

const PAGE_SIZE = 25

function apiErrorMessage(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export default function VendorsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"

  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("")
  const [activeOnly, setActiveOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [selectedVendorId, setSelectedVendorId] = useState<string>("")

  const [vendorModal, setVendorModal] = useState<{ open: boolean; vendor: Vendor | null }>({
    open: false,
    vendor: null,
  })
  const [deletingVendor, setDeletingVendor] = useState<Vendor | null>(null)
  const [itemModal, setItemModal] = useState<{
    open: boolean
    vendorId: string
    vendorItem: VendorItem | null
  }>({ open: false, vendorId: "", vendorItem: null })
  const [historyItem, setHistoryItem] = useState<VendorItem | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  const { data: vendors = [], isLoading } = useQuery({
    queryKey: ["inv-vendors", search, categoryFilter, activeOnly],
    queryFn: () =>
      getVendorsApi({
        q: search.trim() || undefined,
        category: categoryFilter || undefined,
        active_only: activeOnly,
      }),
  })

  const { data: vendorCategoryDefs = [] } = useQuery({
    queryKey: ["inv-vendor-categories"],
    queryFn: () => getVendorCategoriesApi(),
  })

  const categories = useMemo(() => {
    const set = new Set<string>(vendorCategoryDefs.map((c) => c.name))
    for (const v of vendors) {
      if (v.category) set.add(v.category)
    }
    return Array.from(set).sort()
  }, [vendors, vendorCategoryDefs])

  useEffect(() => {
    setPage(1)
  }, [search, categoryFilter, activeOnly])

  const hasNestedModal =
    vendorModal.open ||
    !!deletingVendor ||
    itemModal.open ||
    !!historyItem ||
    importOpen ||
    categoriesOpen

  useEffect(() => {
    if (!selectedVendorId || hasNestedModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedVendorId("")
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [selectedVendorId, hasNestedModal])

  const totalPages = Math.max(1, Math.ceil(vendors.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageVendors = useMemo(
    () => vendors.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [vendors, safePage],
  )

  const { data: vendorDetail, isLoading: loadingDetail } = useQuery({
    queryKey: ["inv-vendor", selectedVendorId],
    queryFn: () => getVendorApi(selectedVendorId),
    enabled: !!selectedVendorId,
  })

  const deleteVendorMut = useMutation({
    mutationFn: (id: string) => deleteVendorApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      setDeletingVendor(null)
      setSelectedVendorId("")
      toast.success("Vendor deleted")
    },
    onError: (e) => toast.error(apiErrorMessage(e, "Could not delete vendor")),
  })

  const removeItemMut = useMutation({
    mutationFn: (vendorItemId: string) => deleteVendorItemApi(vendorItemId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendor", selectedVendorId] })
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      toast.success("Item unlinked from vendor")
    },
    onError: (e) => toast.error(apiErrorMessage(e, "Could not unlink item")),
  })

  return (
    <div className="flex flex-col gap-5">
      {/* Header + Action Buttons */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        {embedded ? (
          <div className="text-sm text-muted-foreground tabular-nums">
            {vendors.length} {vendors.length === 1 ? "vendor" : "vendors"}
          </div>
        ) : (
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Vendors</h1>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setCategoriesOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <Tag size={14} /> Categories
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <FileSpreadsheet size={14} /> Import Excel
          </button>
          <button
            type="button"
            onClick={() => setVendorModal({ open: true, vendor: null })}
            className="inline-flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus size={14} /> Add Vendor
          </button>
        </div>
      </div>

      {/* Kits-style Compact Filter Toolbar */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, city, contact..."
            className="h-9 w-full pl-9 pr-3 border border-border bg-card text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary cursor-pointer"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <button
          type="button"
          role="switch"
          aria-checked={activeOnly}
          onClick={() => setActiveOnly((v) => !v)}
          className="inline-flex items-center gap-2 h-9 px-2 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer select-none"
        >
          <span
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
              activeOnly ? "bg-primary border-primary" : "bg-muted border-border",
            )}
          >
            <span
              className={cn(
                "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
                activeOnly ? "translate-x-4" : "translate-x-0.5",
              )}
            />
          </span>
          <span className={activeOnly ? "text-foreground font-medium" : undefined}>
            Active only
          </span>
        </button>
      </div>

      {isLoading ? (
        <Spinner />
      ) : vendors.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border p-12 text-center flex flex-col items-center gap-2">
          <Truck size={24} className="text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No vendors found</p>
          <p className="text-xs text-muted-foreground">
            Add a vendor manually or import a supplier catalogue spreadsheet.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Kits-style Filterable Vendor List */}
          {pageVendors.map((v) => {
            const selected = v.id === selectedVendorId
            const location = [v.city, v.country].filter(Boolean).join(", ")
            return (
              <div
                key={v.id}
                onClick={() => setSelectedVendorId(v.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelectedVendorId(v.id)
                  }
                }}
                className={cn(
                  "rounded-[10px] border p-4 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                  selected
                    ? "border-primary bg-primary/5"
                    : "border-border bg-card hover:border-primary/60",
                )}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <LogoAvatar url={v.logo_url} name={v.name} size="md" className="mt-0.5" />
                  <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-bold text-foreground">{v.name}</span>
                      {v.is_active ? (
                        <span className="inline-flex px-2 py-0.5 rounded-[10px] text-xs font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/40">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-[10px] text-xs font-semibold bg-transparent text-rose-700 dark:text-rose-400 border-[3px] border-rose-600/40">
                          Inactive
                        </span>
                      )}
                      {v.category && (
                        <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-medium bg-muted text-muted-foreground">
                          {v.category}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-xs text-muted-foreground">
                      {location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} /> {location}
                        </span>
                      )}
                      {v.contact_name && (
                        <span className="inline-flex items-center gap-1 text-foreground">
                          <User size={12} /> {v.contact_name}
                        </span>
                      )}
                      {v.contact_email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail size={12} /> {v.contact_email}
                        </span>
                      )}
                      {v.contact_phone && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Phone size={12} /> {v.contact_phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold bg-transparent text-primary border-[3px] border-primary/40 tabular-nums">
                    {v.item_count} {v.item_count === 1 ? "item" : "items"}
                  </span>
                </div>
              </div>
            )
          })}

          {/* Pagination */}
          {vendors.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, vendors.length)} of {vendors.length} vendors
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

      {/* Right-Side Slide-Over Vendor Detail Drawer */}
      {selectedVendorId &&
        createPortal(
          <div
            className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setSelectedVendorId("")}
          >
            <div
              className="relative w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-5 sm:p-6 flex flex-col gap-5"
              onClick={(e) => e.stopPropagation()}
            >
              {loadingDetail || !vendorDetail ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-muted-foreground">
                      Loading vendor...
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedVendorId("")}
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
                  <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <LogoAvatar url={vendorDetail.logo_url} name={vendorDetail.name} size="lg" />
                      <div className="flex flex-col gap-2 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-xl font-bold text-foreground">{vendorDetail.name}</h2>
                          {vendorDetail.category && (
                            <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-medium bg-muted text-muted-foreground">
                              {vendorDetail.category}
                            </span>
                          )}
                          {!vendorDetail.is_active && (
                            <span className="inline-flex px-2.5 py-0.5 rounded-[10px] text-xs font-semibold bg-transparent text-rose-700 dark:text-rose-400 border-[3px] border-rose-600/40">
                              Inactive
                            </span>
                          )}
                        </div>

                      <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
                        {(vendorDetail.city || vendorDetail.country) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={13} />
                            {[vendorDetail.city, vendorDetail.country].filter(Boolean).join(", ")}
                          </span>
                        )}
                        {vendorDetail.contact_name && (
                          <span className="inline-flex items-center gap-1">
                            <User size={13} /> {vendorDetail.contact_name}
                          </span>
                        )}
                        {vendorDetail.contact_email && (
                          <a
                            href={`mailto:${vendorDetail.contact_email}`}
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <Mail size={13} /> {vendorDetail.contact_email}
                          </a>
                        )}
                        {vendorDetail.contact_phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone size={13} /> {vendorDetail.contact_phone}
                          </span>
                        )}
                        {vendorDetail.contact_whatsapp && (
                          <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
                            <MessageCircle size={13} /> {vendorDetail.contact_whatsapp}
                          </span>
                        )}
                        {vendorDetail.website_url && (
                          <a
                            href={ensureAbsoluteUrl(vendorDetail.website_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <Globe size={13} /> Website <ExternalLink size={11} />
                          </a>
                        )}
                      </div>

                      {vendorDetail.address && (
                        <p className="text-xs text-muted-foreground">{vendorDetail.address}</p>
                      )}
                      {vendorDetail.notes && (
                        <p className="text-xs text-foreground bg-muted/50 px-3 py-2 rounded-[10px]">
                          {vendorDetail.notes}
                        </p>
                      )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedVendorId("")}
                      aria-label="Close drawer"
                      className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Vendor Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setVendorModal({ open: true, vendor: vendorDetail })}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
                    >
                      <Pencil size={13} /> Edit Vendor
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => setDeletingVendor(vendorDetail)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 transition-colors cursor-pointer"
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}
                  </div>

                  {/* Supplied Items */}
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">
                        Supplied Items ({vendorDetail.items.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setItemModal({ open: true, vendorId: vendorDetail.id, vendorItem: null })
                        }
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-primary text-primary-foreground text-xs font-semibold rounded-[10px] hover:opacity-90 cursor-pointer"
                      >
                        <Plus size={14} /> Attach Item
                      </button>
                    </div>

                    <div className="overflow-x-auto border border-border rounded-[10px] bg-card">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2.5 font-semibold">Item</th>
                            <th className="px-3 py-2.5 font-semibold">SKU & Link</th>
                            <th className="px-3 py-2.5 font-semibold text-right">Price (AED)</th>
                            <th className="px-3 py-2.5 font-semibold text-right">Delivery Time</th>
                            <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {vendorDetail.items.map((vi) => (
                            <tr key={vi.id} className="hover:bg-muted/20">
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-foreground">
                                    {vi.item_name}
                                  </span>
                                  {vi.is_preferred && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] text-[11px] font-semibold bg-transparent text-green-700 dark:text-green-400 border-[3px] border-green-600/40">
                                      <Star size={10} /> Preferred
                                    </span>
                                  )}
                                </div>
                                {vi.item_category && (
                                  <div className="text-xs text-muted-foreground capitalize">
                                    {vi.item_category}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-xs">
                                {vi.vendor_sku && (
                                  <div className="font-mono text-foreground">{vi.vendor_sku}</div>
                                )}
                                {vi.product_url ? (
                                  <a
                                    href={ensureAbsoluteUrl(vi.product_url)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-primary hover:underline"
                                  >
                                    Product link <ExternalLink size={11} />
                                  </a>
                                ) : (
                                  !vi.vendor_sku && <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums">
                                <div className="font-bold text-foreground">
                                  {vi.unit_price_aed.toFixed(2)} {vi.currency}
                                </div>
                                {vi.last_price_at && (
                                  <div className="text-[11px] text-muted-foreground">
                                    Updated {new Date(vi.last_price_at).toLocaleDateString()}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right text-xs text-muted-foreground tabular-nums">
                                {vi.lead_time_days != null ? `${vi.lead_time_days}d` : "—"}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setItemModal({
                                        open: true,
                                        vendorId: vendorDetail.id,
                                        vendorItem: vi,
                                      })
                                    }
                                    title="Edit / Update price"
                                    className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-medium hover:bg-muted cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Pencil size={12} /> Price
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setHistoryItem(vi)}
                                    title="Price history"
                                    className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-medium hover:bg-muted cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <History size={12} /> {vi.price_change_count}
                                  </button>
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => removeItemMut.mutate(vi.id)}
                                      disabled={removeItemMut.isPending}
                                      title="Remove item"
                                      className="h-8 px-2 rounded-[10px] text-muted-foreground hover:text-rose-700 dark:hover:text-rose-400 hover:bg-muted cursor-pointer"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                          {vendorDetail.items.length === 0 && (
                            <tr>
                              <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                                No items linked to this vendor yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}

      {vendorModal.open && (
        <VendorFormModal
          vendor={vendorModal.vendor}
          onSaved={(savedId) => {
            setSelectedVendorId(savedId)
            setVendorModal({ open: false, vendor: null })
          }}
          onClose={() => setVendorModal({ open: false, vendor: null })}
        />
      )}

      {deletingVendor && (
        <ConfirmDialog
          title={`Delete ${deletingVendor.name}`}
          description="This removes the vendor and all linked pricing history."
          confirmLabel="Delete Vendor"
          destructive
          pending={deleteVendorMut.isPending}
          onCancel={() => setDeletingVendor(null)}
          onConfirm={() => deleteVendorMut.mutate(deletingVendor.id)}
        />
      )}

      {itemModal.open && (
        <VendorItemModal
          vendorId={itemModal.vendorId}
          vendorItem={itemModal.vendorItem}
          onClose={() => setItemModal({ open: false, vendorId: "", vendorItem: null })}
        />
      )}

      {historyItem && (
        <PriceHistoryModal
          vendorItem={historyItem}
          onClose={() => setHistoryItem(null)}
        />
      )}

      {importOpen && <VendorImportModal onClose={() => setImportOpen(false)} />}
      {categoriesOpen && (
        <VendorCategoriesModal canManage={canManage} onClose={() => setCategoriesOpen(false)} />
      )}
    </div>
  )
}

export function VendorFormModal({
  vendor,
  onSaved,
  onClose,
}: {
  vendor: Vendor | null
  onSaved: (id: string) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const [name, setName] = useState(vendor?.name ?? "")
  const [category, setCategory] = useState(vendor?.category ?? "")
  const [city, setCity] = useState(vendor?.city ?? "")
  const [country, setCountry] = useState(vendor?.country ?? "")
  const [websiteUrl, setWebsiteUrl] = useState(vendor?.website_url ?? "")
  const [logoUrl, setLogoUrl] = useState(vendor?.logo_url ?? "")
  const [contactName, setContactName] = useState(vendor?.contact_name ?? "")
  const [contactEmail, setContactEmail] = useState(vendor?.contact_email ?? "")
  const [contactPhone, setContactPhone] = useState(vendor?.contact_phone ?? "")
  const [contactWhatsapp, setContactWhatsapp] = useState(vendor?.contact_whatsapp ?? "")
  const [address, setAddress] = useState(vendor?.address ?? "")
  const [notes, setNotes] = useState(vendor?.notes ?? "")
  const [isActive, setIsActive] = useState(vendor?.is_active ?? true)
  const [error, setError] = useState("")
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState("")

  const { data: vendorCategoryDefs = [] } = useQuery({
    queryKey: ["inv-vendor-categories"],
    queryFn: () => getVendorCategoriesApi(),
  })

  const categoryOptions = useMemo(() => {
    const names = vendorCategoryDefs.map((c) => c.name)
    if (category && !names.some((n) => n.toLowerCase() === category.toLowerCase())) {
      return [category, ...names]
    }
    return names
  }, [vendorCategoryDefs, category])

  const createCatMut = useMutation({
    mutationFn: (catName: string) => createVendorCategoryApi(catName),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["inv-vendor-categories"] })
      setCategory(created.name)
      setNewCategoryOpen(false)
      setNewCategoryName("")
      toast.success(`Category "${created.name}" created`)
    },
    onError: (e) => setError(apiErrorMessage(e, "Could not create category")),
  })

  const save = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error("Vendor name is required")
      const payload = {
        name: name.trim(),
        category: category.trim() || null,
        city: city.trim() || null,
        country: country.trim() || null,
        website_url: websiteUrl.trim() || null,
        logo_url: logoUrl.trim() || null,
        contact_name: contactName.trim() || null,
        contact_email: contactEmail.trim() || null,
        contact_phone: contactPhone.trim() || null,
        contact_whatsapp: contactWhatsapp.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
        is_active: isActive,
      }
      return vendor
        ? updateVendorApi({ id: vendor.id, ...payload })
        : createVendorApi(payload)
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      qc.invalidateQueries({ queryKey: ["inv-vendor", saved.id] })
      toast.success(vendor ? "Vendor updated" : "Vendor created")
      onSaved(saved.id)
    },
    onError: (e) => setError(apiErrorMessage(e, "Could not save vendor")),
  })

  return (
    <>
    <Modal
      title={vendor ? `Edit ${vendor.name}` : "New Vendor"}
      onClose={onClose}
      maxWidth="sm:max-w-2xl max-w-2xl"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Vendor Name *">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="DigiKey, Besomi Electronics..."
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Category">
          <select
            value={category}
            onChange={(e) => {
              if (e.target.value === "__new__") {
                setNewCategoryOpen(true)
                setNewCategoryName("")
                return
              }
              setCategory(e.target.value)
            }}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          >
            <option value="">Select category...</option>
            <option value="__new__">+ Add new category...</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="City">
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Dubai, Sharjah, Shenzhen..."
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Country">
          <CountrySelect
            value={country}
            onChange={setCountry}
            placeholder="Select country..."
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Contact Name">
          <input
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Contact Email">
          <input
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="Phone">
          <input
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <Field label="WhatsApp">
          <input
            value={contactWhatsapp}
            onChange={(e) => setContactWhatsapp(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
      </div>

      <LogoField label="Vendor Logo" value={logoUrl} onChange={setLogoUrl} />

      <Field label="Website URL">
        <input
          value={websiteUrl}
          onChange={(e) => setWebsiteUrl(e.target.value)}
          placeholder="https://..."
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
        />
      </Field>

      <Field label="Address">
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
        />
      </Field>

      <Field label="Notes">
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm resize-y focus:outline-none focus:border-primary"
        />
      </Field>

      <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
          className="w-4 h-4 accent-primary"
        />
        Active vendor
      </label>

      {error && (
        <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      <ModalActions
        onCancel={onClose}
        onConfirm={() => {
          setError("")
          save.mutate()
        }}
        loading={save.isPending}
        disabled={!name.trim()}
        label={vendor ? "Save Vendor" : "Create Vendor"}
      />
    </Modal>

    {newCategoryOpen && (
      <Modal
        title="New Vendor Category"
        onClose={() => setNewCategoryOpen(false)}
        maxWidth="sm:max-w-md max-w-md"
      >
        <Field label="Category Name *">
          <input
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="Electronics, Mechanical, Packaging..."
            autoFocus
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>
        <ModalActions
          onCancel={() => setNewCategoryOpen(false)}
          onConfirm={() => {
            if (newCategoryName.trim()) createCatMut.mutate(newCategoryName.trim())
          }}
          loading={createCatMut.isPending}
          disabled={!newCategoryName.trim()}
          label="Create Category"
        />
      </Modal>
    )}
    </>
  )
}

function VendorItemModal({
  vendorId,
  vendorItem,
  onClose,
}: {
  vendorId: string
  vendorItem: VendorItem | null
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: items = [] } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
    enabled: !vendorItem,
  })

  const [itemId, setItemId] = useState(vendorItem?.item_id ?? "")
  const [unitPrice, setUnitPrice] = useState(
    vendorItem ? String(vendorItem.unit_price_aed) : "",
  )
  const [productUrl, setProductUrl] = useState(vendorItem?.product_url ?? "")
  const [vendorSku, setVendorSku] = useState(vendorItem?.vendor_sku ?? "")
  const [leadTimeDays, setLeadTimeDays] = useState(
    vendorItem?.lead_time_days != null ? String(vendorItem.lead_time_days) : "",
  )
  const [isPreferred, setIsPreferred] = useState(vendorItem?.is_preferred ?? false)
  const [notes, setNotes] = useState(vendorItem?.notes ?? "")
  const [priceChangeNote, setPriceChangeNote] = useState("")
  const [error, setError] = useState("")

  const priceChanged =
    vendorItem !== null &&
    unitPrice.trim() !== "" &&
    Number.isFinite(Number(unitPrice)) &&
    Math.round(Number(unitPrice) * 100) !== Math.round(vendorItem.unit_price_aed * 100)

  const save = useMutation({
    mutationFn: () => {
      const priceNum = Number(unitPrice)
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        throw new Error("Unit price must be 0 or greater")
      }
      const lead = leadTimeDays.trim() ? Math.trunc(Number(leadTimeDays)) : null
      if (lead !== null && (!Number.isFinite(lead) || lead < 0)) {
        throw new Error("Delivery time days must be a non-negative number")
      }
      if (vendorItem) {
        return updateVendorItemApi({
          vendorItemId: vendorItem.id,
          unit_price_aed: Math.round(priceNum * 100) / 100,
          product_url: productUrl.trim() || null,
          vendor_sku: vendorSku.trim() || null,
          lead_time_days: lead,
          is_preferred: isPreferred,
          notes: notes.trim() || null,
          price_change_note: priceChangeNote.trim() || null,
        })
      }
      if (!itemId) throw new Error("Choose an item")
      return attachVendorItemApi({
        vendorId,
        item_id: itemId,
        unit_price_aed: Math.round(priceNum * 100) / 100,
        product_url: productUrl.trim() || null,
        vendor_sku: vendorSku.trim() || null,
        lead_time_days: lead,
        is_preferred: isPreferred,
        notes: notes.trim() || null,
        price_change_note: priceChangeNote.trim() || null,
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendor", vendorId] })
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      toast.success(vendorItem ? "Vendor item updated" : "Item attached to vendor")
      onClose()
    },
    onError: (e) => setError(apiErrorMessage(e, "Could not save vendor item")),
  })

  return (
    <Modal
      title={vendorItem ? `Update ${vendorItem.item_name}` : "Attach Item to Vendor"}
      onClose={onClose}
      maxWidth="sm:max-w-lg max-w-lg"
    >
      <div className="flex flex-col gap-3">
        {!vendorItem && (
          <Field label="Catalogue Item">
            <select
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="">Choose item...</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.category})
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Unit Price (AED)">
            <input
              type="number"
              min={0}
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm tabular-nums focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Delivery Time (Days)">
            <input
              type="number"
              min={0}
              value={leadTimeDays}
              onChange={(e) => setLeadTimeDays(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm tabular-nums focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        {(priceChanged || !vendorItem) && (
          <Field label={priceChanged ? "Price Change Reason / Note" : "Initial Price Note"}>
            <input
              value={priceChangeNote}
              onChange={(e) => setPriceChangeNote(e.target.value)}
              placeholder="Supplier quote updated, bulk discount..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Vendor SKU">
            <input
              value={vendorSku}
              onChange={(e) => setVendorSku(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Product Link">
            <input
              value={productUrl}
              onChange={(e) => setProductUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <Field label="Notes">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm resize-y focus:outline-none focus:border-primary"
          />
        </Field>

        <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isPreferred}
            onChange={(e) => setIsPreferred(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
          Preferred vendor for this item
        </label>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            save.mutate()
          }}
          loading={save.isPending}
          disabled={(!vendorItem && !itemId) || !unitPrice.trim()}
          label={vendorItem ? "Save Changes" : "Attach Item"}
        />
      </div>
    </Modal>
  )
}

function PriceHistoryModal({
  vendorItem,
  onClose,
}: {
  vendorItem: VendorItem
  onClose: () => void
}) {
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["inv-vendor-item-logs", vendorItem.id],
    queryFn: () => getVendorItemPriceLogsApi(vendorItem.id),
  })

  return (
    <Modal
      title={`Price History — ${vendorItem.item_name} (${vendorItem.vendor_name})`}
      onClose={onClose}
      maxWidth="sm:max-w-3xl max-w-3xl"
    >
      {isLoading ? (
        <Spinner />
      ) : (
        <div className="overflow-x-auto border border-border rounded-[10px] max-h-[55vh] overflow-y-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Date</th>
                <th className="px-3 py-2.5 font-semibold text-right">Old (AED)</th>
                <th className="px-3 py-2.5 font-semibold text-right">New (AED)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Change</th>
                <th className="px-3 py-2.5 font-semibold">Source</th>
                <th className="px-3 py-2.5 font-semibold">By</th>
                <th className="px-3 py-2.5 font-semibold">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((log) => {
                const deltaPct =
                  log.old_price_aed != null && log.old_price_aed > 0
                    ? Math.round(((log.new_price_aed - log.old_price_aed) / log.old_price_aed) * 1000) / 10
                    : null
                return (
                  <tr key={log.id} className="hover:bg-muted/20">
                    <td className="px-3 py-2 text-xs text-muted-foreground tabular-nums">
                      {new Date(log.changed_at).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {log.old_price_aed != null ? log.old_price_aed.toFixed(2) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-foreground">
                      {log.new_price_aed.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {deltaPct !== null ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-0.5 px-2 py-0.5 rounded-[10px] text-xs font-semibold",
                            deltaPct > 0
                              ? "bg-rose-600/10 text-rose-700 dark:text-rose-400"
                              : "bg-green-600/10 text-green-700 dark:text-green-400",
                          )}
                        >
                          {deltaPct > 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                          {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex px-2 py-0.5 rounded-[10px] text-xs bg-muted text-foreground capitalize">
                        {log.source.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-foreground">{log.changed_by_name || "—"}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{log.note || "—"}</td>
                  </tr>
                )
              })}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                    No price log entries recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

function VendorImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<VendorImportResult | null>(null)
  const [error, setError] = useState("")

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) => {
      if (!file) throw new Error("Choose an .xlsx file first")
      return importVendorItemsApi({ file, dryRun })
    },
    onSuccess: (res) => {
      setError("")
      setPreview(res)
      if (!res.dry_run) {
        qc.invalidateQueries({ queryKey: ["inv-vendors"] })
        qc.invalidateQueries({ queryKey: ["inv-vendor"] })
        qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
        toast.success(`Imported vendor catalogue: ${res.created} created, ${res.updated} updated`)
      }
    },
    onError: (e) => setError(apiErrorMessage(e, "Could not process Excel file")),
  })

  const statusTone: Record<string, string> = {
    create: "bg-green-600/10 text-green-700 dark:text-green-400 border-green-600/20",
    update: "bg-primary/10 text-primary border-primary/20",
    skip: "bg-muted text-muted-foreground border-border",
    error: "bg-rose-600/10 text-rose-700 dark:text-rose-400 border-rose-600/20",
  }

  return (
    <Modal
      title="Import Vendor Catalogue & Prices (.xlsx)"
      onClose={onClose}
      maxWidth="sm:max-w-4xl max-w-4xl"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => downloadVendorImportTemplateApi()}
            className="inline-flex items-center gap-2 h-10 px-4 border border-border bg-background text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <Download size={15} /> Download Template
          </button>

          <label className="inline-flex items-center gap-2 h-10 px-4 border border-border bg-background text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors cursor-pointer">
            <FileSpreadsheet size={15} className="text-primary" />
            <span>{file ? file.name : "Choose .xlsx file"}</span>
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                setPreview(null)
                setError("")
              }}
            />
          </label>

          <button
            type="button"
            disabled={!file || runImport.isPending}
            onClick={() => runImport.mutate(true)}
            className="inline-flex items-center gap-2 h-10 px-4 border border-primary text-primary text-sm font-semibold rounded-[10px] hover:bg-primary/10 transition-colors disabled:opacity-40 cursor-pointer"
          >
            Preview Import
          </button>

          <button
            type="button"
            disabled={!file || runImport.isPending}
            onClick={() => runImport.mutate(false)}
            className="inline-flex items-center gap-2 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer"
          >
            <Upload size={15} /> Apply Import
          </button>
        </div>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        {preview && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap text-xs font-semibold">
              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-muted text-foreground">
                {preview.dry_run ? "Dry Run Preview" : "Committed"}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-green-600/20 bg-green-600/10 text-green-700 dark:text-green-400">
                Created: {preview.created}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-primary/20 bg-primary/10 text-primary">
                Updated: {preview.updated}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-muted text-muted-foreground">
                Vendors created: {preview.vendors_created}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-primary/20 bg-primary/10 text-primary">
                Price logs: {preview.price_logs_created}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400">
                Errors: {preview.errors}
              </span>
            </div>

            <div className="overflow-x-auto border border-border rounded-[10px] max-h-[45vh] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/60 border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Row</th>
                    <th className="px-3 py-2.5 font-semibold">Vendor</th>
                    <th className="px-3 py-2.5 font-semibold">Item</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Price (AED)</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.rows.map((r) => (
                    <tr key={r.row_number} className="hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.row_number}</td>
                      <td className="px-3 py-2 font-medium text-foreground">
                        {r.vendor_name || "—"}
                        {r.vendor_created && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded-[10px] text-[10px] font-semibold bg-green-600/10 text-green-700 dark:text-green-400">
                            New
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-foreground">{r.item_name || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {r.unit_price_aed != null ? r.unit_price_aed.toFixed(2) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "inline-flex px-2 py-0.5 rounded-[10px] text-xs font-semibold uppercase border",
                            statusTone[r.status] ?? statusTone.skip,
                          )}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{r.reason || "OK"}</td>
                    </tr>
                  ))}
                  {preview.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                        No data rows found in sheet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

function VendorCategoriesModal({
  canManage,
  onClose,
}: {
  canManage: boolean
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["inv-vendor-categories"],
    queryFn: () => getVendorCategoriesApi(),
  })
  const [newName, setNewName] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState("")
  const [err, setErr] = useState("")

  const createMut = useMutation({
    mutationFn: (name: string) => createVendorCategoryApi(name),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendor-categories"] })
      setNewName("")
      setErr("")
      toast.success("Category added")
    },
    onError: (e) => setErr(apiErrorMessage(e, "Could not add category")),
  })

  const renameMut = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => updateVendorCategoryApi({ id, name }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendor-categories"] })
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      setEditingId(null)
      setErr("")
      toast.success("Category renamed")
    },
    onError: (e) => setErr(apiErrorMessage(e, "Could not rename category")),
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteVendorCategoryApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-vendor-categories"] })
      setErr("")
      toast.success("Category deleted")
    },
    onError: (e) => setErr(apiErrorMessage(e, "Could not delete category")),
  })

  return (
    <Modal title="Vendor Categories" onClose={onClose} maxWidth="sm:max-w-md max-w-md">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New category name..."
            className="flex-1 h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={!newName.trim() || createMut.isPending}
            onClick={() => createMut.mutate(newName.trim())}
            className="h-10 px-4 bg-primary text-primary-foreground rounded-[10px] text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            Add
          </button>
        </div>

        {err && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {err}
          </div>
        )}

        {isLoading ? (
          <div className="py-6 flex justify-center">
            <Spinner />
          </div>
        ) : categories.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">No vendor categories yet.</p>
        ) : (
          <div className="divide-y divide-border border border-border rounded-[10px] max-h-72 overflow-y-auto">
            {categories.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between gap-2 px-3 py-2">
                {editingId === cat.id ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 h-8 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm"
                    />
                    <button
                      type="button"
                      disabled={!editingName.trim() || renameMut.isPending}
                      onClick={() => renameMut.mutate({ id: cat.id, name: editingName.trim() })}
                      className="h-8 px-3 bg-primary text-primary-foreground rounded-[10px] text-xs font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="h-8 px-2.5 border border-border rounded-[10px] text-xs text-muted-foreground hover:bg-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="text-sm font-medium text-foreground">{cat.name}</span>
                    {canManage && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(cat.id)
                            setEditingName(cat.name)
                          }}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={deleteMut.isPending}
                          onClick={() => deleteMut.mutate(cat.id)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] text-rose-700 dark:text-rose-400 hover:bg-rose-600/10 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
