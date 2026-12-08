import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react"
import {
  createCoverageApi,
  createCoverageRenewalQuoteApi,
  deleteCoverageApi,
  getCoverageApi,
  getCoverageTiersApi,
  getCoveragesApi,
  getKitsApi,
  getTemplatesApi,
  openCommercialDocPdfApi,
  recordCoverageIncidentApi,
  renewCoverageApi,
  updateCoverageApi,
} from "@/api/inventory"
import { getShopItems } from "@/api/shop"
import { useToast } from "@/components/ui/toast"
import { useAuth } from "@/context/AuthContext"
import { cn, getErrorMessage } from "@/lib/utils"
import { ConfirmDialog, Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import {
  ClientPickerField,
  type ClientPickerSelection,
} from "@/components/inventory/ClientPickerField"
import { CoverageTiersModal } from "@/pages/operations/inventory/CoverageTiersModal"
import { BulkCreateModal } from "@/pages/operations/inventory/Kits"
import { ShopProductModal } from "@/pages/operations/inventory/ShopProductModal"
import type {
  CoverageIncidentType,
  CoverageStatus,
  CoverageTierConfig,
  HardwareCoverage,
  HardwareCoverageDetail,
} from "@/types/inventory"

const PAGE_SIZE = 25

const STATUS_STYLE: Record<string, string> = {
  active: "border-green-600/50 text-green-700 dark:text-green-400 bg-transparent",
  expired: "border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent",
  void: "border-border text-muted-foreground bg-transparent",
}

function tierDisplayName(tiers: CoverageTierConfig[], tierId: string): string {
  const found = tiers.find((t) => t.id === tierId)
  if (found) return found.name
  if (tierId === "warranty_only") return "Standard Warranty"
  if (tierId === "care_plus") return "SpacePoint Care+"
  if (tierId === "institutional_maintenance") return "Institutional Maintenance"
  if (tierId === "institutional_care_plus") return "SpacePoint Institutional Care+"
  return tierId.replace(/_/g, " ")
}

function tierBadgeClass(tierId: string): string {
  if (tierId === "warranty_only") return "border-border text-muted-foreground bg-transparent"
  if (tierId === "institutional_care_plus") return "border-primary text-primary bg-transparent"
  return "border-primary/60 text-primary bg-transparent"
}

function resolveTierPricingForProduct(
  tiers: CoverageTierConfig[],
  tierId: string,
  productName: string,
): { annualPrice: number; serviceFee: number; maxIncidents: number; durationMonths: number; annualInspection: boolean } {
  const tier = tiers.find((t) => t.id === tierId)
  if (!tier) {
    return {
      annualPrice: tierId === "warranty_only" ? 0 : 1500,
      serviceFee: tierId === "warranty_only" ? 0 : 150,
      maxIncidents: tierId === "warranty_only" ? 0 : 2,
      durationMonths: 12,
      annualInspection: tierId === "institutional_care_plus",
    }
  }
  let annualPrice = tier.default_annual_price_aed ?? 0
  let serviceFee = tier.default_service_fee_aed ?? 0
  const cleanProd = productName.trim().toLowerCase()
  if (cleanProd && tier.product_prices?.length) {
    const match = tier.product_prices.find((pp) => {
      const k = pp.product_name.trim().toLowerCase()
      return k && (k === cleanProd || cleanProd.includes(k) || k.includes(cleanProd))
    })
    if (match) {
      if (match.annual_price_aed != null) annualPrice = match.annual_price_aed
      if (match.service_fee_aed != null) serviceFee = match.service_fee_aed
    }
  }
  return {
    annualPrice,
    serviceFee,
    maxIncidents: tier.max_incidents,
    durationMonths: tier.duration_months || 12,
    annualInspection: tier.annual_inspection_included,
  }
}

function addMonthsIso(startIso: string, months: number): string {
  const parts = startIso.split("-").map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ""
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
  d.setUTCMonth(d.getUTCMonth() + months)
  return d.toISOString().slice(0, 10)
}

export default function Coverage() {
  const qc = useQueryClient()
  const toast = useToast()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"

  const [tierFilter, setTierFilter] = useState<string>("")
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [expiringOnly, setExpiringOnly] = useState(false)
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [formModal, setFormModal] = useState<{
    open: boolean
    editing: HardwareCoverage | null
  }>({ open: false, editing: null })
  const [deletingCov, setDeletingCov] = useState<HardwareCoverage | null>(null)
  const [tiersModalOpen, setTiersModalOpen] = useState(false)

  const { data: tiersConfig } = useQuery({
    queryKey: ["inv-coverage-tiers"],
    queryFn: getCoverageTiersApi,
  })
  const tiers = tiersConfig?.tiers ?? []

  const { data: coverages = [], isLoading, isError } = useQuery({
    queryKey: ["inv-coverages", tierFilter, statusFilter, expiringOnly],
    queryFn: () =>
      getCoveragesApi({
        plan_tier: tierFilter || undefined,
        status: statusFilter || undefined,
        expiring_days: expiringOnly ? 30 : undefined,
      }),
  })

  useEffect(() => {
    setPage(1)
  }, [tierFilter, statusFilter, expiringOnly, search])

  const term = search.trim().toLowerCase()
  const visible = useMemo(
    () =>
      coverages.filter((c) => {
        if (!term) return true
        return (
          c.coverage_number.toLowerCase().includes(term) ||
          c.serial_number.toLowerCase().includes(term) ||
          c.product_name.toLowerCase().includes(term) ||
          (c.contact_name ?? "").toLowerCase().includes(term) ||
          (c.organization_name ?? "").toLowerCase().includes(term) ||
          (c.order_number ?? "").toLowerCase().includes(term)
        )
      }),
    [coverages, term],
  )

  const stats = useMemo(() => {
    const todayMs = Date.now()
    const in30d = todayMs + 30 * 86400 * 1000
    let activeCount = 0
    let carePlusCount = 0
    let expiringCount = 0
    let totalIncidents = 0
    for (const c of coverages) {
      if (c.status === "active") activeCount++
      if (c.plan_tier !== "warranty_only") carePlusCount++
      const expStr = c.care_plus_expires_at ?? c.warranty_expires_at
      const expMs = expStr ? new Date(expStr).getTime() : 0
      if (c.status === "active" && expMs >= todayMs && expMs <= in30d) expiringCount++
      totalIncidents += c.incidents_used
    }
    return { activeCount, carePlusCount, expiringCount, totalIncidents }
  }, [coverages])

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteCoverageApi(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      if (deletingCov && selectedId === deletingCov.id) setSelectedId(null)
      setDeletingCov(null)
      toast.success("Coverage record deleted")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not delete coverage record")),
  })

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(
    () => visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [visible, safePage],
  )

  const hasNestedModal = formModal.open || !!deletingCov || tiersModalOpen

  return (
    <div className="flex flex-col gap-6">
      {/* Kits-style Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-foreground tracking-tight">Coverage & Care+</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mt-1 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0" />
              {stats.activeCount} active
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
              {stats.carePlusCount} Care+ / paid plans
            </span>
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
              {stats.expiringCount} expiring within 30d
            </span>
            <span className="inline-flex items-center gap-1.5">
              {stats.totalIncidents} incident{stats.totalIncidents === 1 ? "" : "s"} used
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setTiersModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings size={14} /> Tiers & Pricing
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setFormModal({ open: true, editing: null })}
              className="inline-flex items-center gap-1.5 h-9 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus size={14} /> Register Coverage
            </button>
          )}
        </div>
      </div>

      {/* Kits-style Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Coverage #, serial, product, client..."
            className="h-9 pl-9 pr-3 border border-border bg-card text-foreground rounded-[10px] text-sm w-64 focus:outline-none focus:border-primary transition-colors"
          />
        </div>

        <select
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          className="h-9 px-3 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-sm cursor-pointer focus:outline-none focus:border-primary"
        >
          <option value="">All tiers</option>
          {tiers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 px-3 w-auto max-w-fit border border-border bg-card text-foreground rounded-[10px] text-sm cursor-pointer focus:outline-none focus:border-primary"
        >
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="void">Void</option>
        </select>

        <button
          type="button"
          role="switch"
          aria-checked={expiringOnly}
          onClick={() => setExpiringOnly((v) => !v)}
          className="inline-flex items-center gap-2 h-9 px-2.5 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer select-none"
        >
          <span
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
              expiringOnly ? "bg-primary border-primary" : "bg-muted border-border",
            )}
          >
            <span
              className={cn(
                "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform",
                expiringOnly ? "translate-x-4" : "translate-x-0.5",
              )}
            />
          </span>
          <span className={expiringOnly ? "text-foreground font-medium" : undefined}>
            Expiring within 30d
          </span>
        </button>
      </div>

      {/* Kits-style Single Filterable List */}
      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Spinner />
        </div>
      ) : isError ? (
        <p className="text-sm text-rose-700 dark:text-rose-400">
          Could not load hardware coverages.
        </p>
      ) : visible.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-border p-12 text-center flex flex-col items-center gap-2">
          <ShieldCheck size={24} className="text-muted-foreground" />
          <p className="text-sm font-semibold text-foreground">No hardware coverages found</p>
          <p className="text-xs text-muted-foreground">
            Fulfill an eligible order or register a kit/unit manually to track its protection plan.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {pageRows.map((c) => {
            const expiry = c.care_plus_expires_at ?? c.warranty_expires_at
            return (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    setSelectedId(c.id)
                  }
                }}
                className={cn(
                  "p-4 rounded-[10px] border bg-card hover:border-primary/60 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                  selectedId === c.id ? "border-primary bg-primary/5" : "border-border",
                )}
              >
                <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-foreground">
                      {c.coverage_number}
                    </span>
                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold capitalize",
                        STATUS_STYLE[c.status] ?? STATUS_STYLE.void,
                      )}
                    >
                      {c.status}
                    </span>
                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                        tierBadgeClass(c.plan_tier),
                      )}
                    >
                      {tierDisplayName(tiers, c.plan_tier)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-semibold text-foreground">{c.product_name}</span>
                    <span className="font-mono text-xs text-primary font-semibold">
                      {c.serial_number}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {c.contact_name && (
                      <span className="inline-flex items-center gap-1 text-foreground">
                        <UserIcon size={12} /> {c.contact_name}
                        {c.organization_name ? ` (${c.organization_name})` : ""}
                      </span>
                    )}
                    {c.order_number && (
                      <span className="font-mono">Order {c.order_number}</span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar size={12} /> Expires {expiry}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 sm:justify-end shrink-0">
                  <div className="text-left sm:text-right text-xs">
                    {c.max_incidents > 0 ? (
                      <>
                        <div className="font-semibold text-foreground tabular-nums">
                          {c.incidents_used} / {c.max_incidents} incidents
                        </div>
                        <div className="text-muted-foreground tabular-nums">
                          Fee: AED {c.service_fee_aed.toFixed(0)}
                        </div>
                      </>
                    ) : (
                      <div className="text-muted-foreground">Warranty / Maintenance</div>
                    )}
                  </div>

                  {canManage && (
                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setFormModal({ open: true, editing: c })}
                        title="Edit coverage"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCov(c)}
                        title="Delete coverage"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border bg-background text-muted-foreground hover:text-rose-700 dark:hover:text-rose-400 hover:bg-muted cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {visible.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, visible.length)} of {visible.length} records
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

      {/* Right-Side Slide-Over Coverage Detail Drawer */}
      {selectedId && (
        <CoverageDetailDrawer
          coverageId={selectedId}
          tiers={tiers}
          canManage={canManage}
          hasNestedModal={hasNestedModal}
          onEdit={(cov) => setFormModal({ open: true, editing: cov })}
          onDelete={(cov) => setDeletingCov(cov)}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* Register / Edit Coverage Modal */}
      {formModal.open && (
        <CoverageFormModal
          editing={formModal.editing}
          tiers={tiers}
          onClose={() => setFormModal({ open: false, editing: null })}
        />
      )}

      {/* Tiers & Pricing Manager */}
      {tiersModalOpen && (
        <CoverageTiersModal
          initialTiers={tiers}
          canManage={canManage}
          onClose={() => setTiersModalOpen(false)}
        />
      )}

      {/* Delete Confirmation */}
      {deletingCov && (
        <ConfirmDialog
          title={`Delete ${deletingCov.coverage_number}?`}
          description={`This permanently removes coverage for ${deletingCov.product_name} (${deletingCov.serial_number}) and its incident log.`}
          confirmLabel="Delete Coverage"
          destructive
          pending={deleteMut.isPending}
          onCancel={() => setDeletingCov(null)}
          onConfirm={() => deleteMut.mutate(deletingCov.id)}
        />
      )}
    </div>
  )
}

function CoverageFormModal({
  editing,
  tiers,
  onClose,
}: {
  editing: HardwareCoverage | null
  tiers: CoverageTierConfig[]
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const todayIso = new Date().toISOString().slice(0, 10)
  const initialTier = editing?.plan_tier || tiers[1]?.id || "care_plus"

  const [sourceMode, setSourceMode] = useState<"kit" | "product">(() =>
    editing ? (editing.kit_id ? "kit" : "product") : "kit",
  )
  const [selectedTemplateId, setSelectedTemplateId] = useState("")
  const [selectedKitId, setSelectedKitId] = useState<string>(editing?.kit_id ?? "")
  const [selectedShopProductId, setSelectedShopProductId] = useState<string>("")
  const [createKitOpen, setCreateKitOpen] = useState(false)
  const [createProductOpen, setCreateProductOpen] = useState(false)

  const { data: templates = [] } = useQuery({
    queryKey: ["inv-templates"],
    queryFn: getTemplatesApi,
  })
  const { data: kits = [] } = useQuery({
    queryKey: ["inv-kits", "coverage-picker", selectedTemplateId],
    queryFn: () => getKitsApi({ template_id: selectedTemplateId || undefined }),
    enabled: sourceMode === "kit",
  })
  const { data: shopProducts = [] } = useQuery({
    queryKey: ["shop-items"],
    queryFn: getShopItems,
    enabled: sourceMode === "product",
  })

  const [selectedClient, setSelectedClient] = useState<ClientPickerSelection | null>(() =>
    editing?.contact_id
      ? {
          kind: "individual",
          contact_id: editing.contact_id,
          organization_id: editing.organization_id,
          name: editing.contact_name ?? "",
          email: editing.contact_email ?? null,
          phone: null,
          organization_name: editing.organization_name ?? null,
          trn: null,
        }
      : null,
  )
  const [serial, setSerial] = useState(editing?.serial_number ?? "")
  const [productName, setProductName] = useState(editing?.product_name ?? "")
  const [planTier, setPlanTier] = useState<string>(initialTier)
  const [status, setStatus] = useState<CoverageStatus>(
    (editing?.status as CoverageStatus) ?? "active",
  )
  const [startDate, setStartDate] = useState(editing?.purchase_date ?? todayIso)
  const [warrantyEnd, setWarrantyEnd] = useState(
    () => editing?.warranty_expires_at ?? addMonthsIso(todayIso, 12),
  )
  const [carePlusEnd, setCarePlusEnd] = useState(
    () =>
      editing?.care_plus_expires_at ??
      (initialTier !== "warranty_only" ? addMonthsIso(todayIso, 12) : ""),
  )
  const [maxIncidents, setMaxIncidents] = useState<string>(() =>
    editing
      ? String(editing.max_incidents)
      : String(resolveTierPricingForProduct(tiers, initialTier, "").maxIncidents),
  )
  const [incidentsUsed, setIncidentsUsed] = useState<string>(() =>
    editing ? String(editing.incidents_used) : "0",
  )
  const [serviceFee, setServiceFee] = useState<string>(() =>
    editing
      ? String(editing.service_fee_aed)
      : String(resolveTierPricingForProduct(tiers, initialTier, "").serviceFee),
  )
  const [annualInspection, setAnnualInspection] = useState<boolean>(() =>
    editing
      ? editing.annual_inspection_included
      : resolveTierPricingForProduct(tiers, initialTier, "").annualInspection,
  )
  const [notes, setNotes] = useState(editing?.notes ?? "")
  const [endDateEdited, setEndDateEdited] = useState(Boolean(editing))

  const applyTierDefaults = (nextTier: string, nextProduct: string) => {
    const resolved = resolveTierPricingForProduct(tiers, nextTier, nextProduct)
    setMaxIncidents(String(resolved.maxIncidents))
    setServiceFee(String(resolved.serviceFee))
    setAnnualInspection(resolved.annualInspection)
    if (!endDateEdited && startDate) {
      const nextEnd = addMonthsIso(startDate, resolved.durationMonths)
      setWarrantyEnd(nextEnd)
      setCarePlusEnd(nextTier !== "warranty_only" ? nextEnd : "")
    }
  }

  const handleSelectKit = (kitId: string) => {
    setSelectedKitId(kitId)
    const kit = kits.find((k) => k.id === kitId)
    if (!kit) return
    const tmpl = templates.find((t) => t.id === kit.template_id)
    const nextName = tmpl?.name || kit.template_code || kit.label
    setSerial(kit.label)
    setProductName(nextName)
    if (!editing) applyTierDefaults(planTier, nextName)
  }

  const handleSelectProduct = (prodId: string) => {
    setSelectedShopProductId(prodId)
    const prod = shopProducts.find((p) => p.id === prodId)
    if (!prod) return
    setProductName(prod.display_name)
    if (!serial.trim()) {
      const slugCode = prod.slug.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 8) || "UNIT"
      setSerial(`SP-${slugCode}-${Date.now().toString().slice(-4)}`)
    }
    if (!editing) applyTierDefaults(planTier, prod.display_name)
  }

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart)
    if (!endDateEdited && nextStart) {
      const resolved = resolveTierPricingForProduct(tiers, planTier, productName)
      const nextEnd = addMonthsIso(nextStart, resolved.durationMonths)
      setWarrantyEnd(nextEnd)
      setCarePlusEnd(planTier !== "warranty_only" ? nextEnd : "")
    }
  }

  const mut = useMutation({
    mutationFn: () => {
      if (!serial.trim()) throw new Error("Serial number is required")
      if (!productName.trim()) throw new Error("Product name is required")
      const maxIncVal = Math.max(0, Number(maxIncidents) || 0)
      const feeVal = Math.max(0, Number(serviceFee) || 0)
      if (editing) {
        return updateCoverageApi({
          id: editing.id,
          serial_number: serial.trim(),
          product_name: productName.trim(),
          plan_tier: planTier,
          status,
          contact_id: selectedClient?.contact_id ?? null,
          organization_id: selectedClient?.organization_id ?? null,
          purchase_date: startDate || null,
          warranty_expires_at: warrantyEnd || null,
          care_plus_expires_at:
            planTier !== "warranty_only" ? carePlusEnd || warrantyEnd || null : null,
          max_incidents: maxIncVal,
          incidents_used: Math.max(0, Number(incidentsUsed) || 0),
          service_fee_aed: feeVal,
          annual_inspection_included: annualInspection,
          notes: notes.trim() || null,
        })
      }
      return createCoverageApi({
        kit_id: sourceMode === "kit" && selectedKitId ? selectedKitId : null,
        serial_number: serial.trim(),
        product_name: productName.trim(),
        plan_tier: planTier,
        contact_id: selectedClient?.contact_id ?? null,
        organization_id: selectedClient?.organization_id ?? null,
        purchase_date: startDate || null,
        warranty_expires_at: warrantyEnd || null,
        care_plus_expires_at:
          planTier !== "warranty_only" ? carePlusEnd || warrantyEnd || null : null,
        max_incidents: maxIncVal,
        service_fee_aed: feeVal,
        annual_inspection_included: annualInspection,
        notes: notes.trim() || null,
      })
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      qc.invalidateQueries({ queryKey: ["inv-coverage", saved.id] })
      qc.invalidateQueries({ queryKey: ["inv-kits"] })
      toast.success(
        editing ? `Updated ${saved.coverage_number}` : `Registered ${saved.coverage_number}`,
      )
      onClose()
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not save coverage")),
  })

  return (
    <>
      <Modal
        title={editing ? `Edit ${editing.coverage_number}` : "Register Hardware Coverage"}
        onClose={onClose}
        maxWidth="sm:max-w-xl max-w-xl"
      >
        <ClientPickerField
          label="Client / Owner"
          selected={selectedClient}
          onSelect={setSelectedClient}
        />

        {/* Source Type Switch: Tracked Kit vs Product */}
        {!editing && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSourceMode("kit")
                  setSelectedShopProductId("")
                }}
                className={cn(
                  "h-9 px-3 rounded-[10px] border-[3px] text-xs font-semibold cursor-pointer transition-colors",
                  sourceMode === "kit"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Tracked Kit
              </button>
              <button
                type="button"
                onClick={() => {
                  setSourceMode("product")
                  setSelectedKitId("")
                }}
                className={cn(
                  "h-9 px-3 rounded-[10px] border-[3px] text-xs font-semibold cursor-pointer transition-colors",
                  sourceMode === "product"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                Product / Unit
              </button>
            </div>

            {sourceMode === "kit" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Kit Type
                  </span>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => {
                      setSelectedTemplateId(e.target.value)
                      setSelectedKitId("")
                    }}
                    className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                  >
                    <option value="">All kit types</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Existing Kit *
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreateKitOpen(true)}
                      className="h-6 px-2 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-[11px] font-bold inline-flex items-center gap-1 hover:bg-primary/10 cursor-pointer"
                    >
                      <Plus size={11} /> Kit
                    </button>
                  </div>
                  <select
                    value={selectedKitId}
                    onChange={(e) => handleSelectKit(e.target.value)}
                    className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground"
                  >
                    <option value="">Select kit...</option>
                    {kits.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.label} ({k.status})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Product
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreateProductOpen(true)}
                    className="h-6 px-2 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-[11px] font-bold inline-flex items-center gap-1 hover:bg-primary/10 cursor-pointer"
                  >
                    <Plus size={11} /> Product
                  </button>
                </div>
                <select
                  value={selectedShopProductId}
                  onChange={(e) => handleSelectProduct(e.target.value)}
                  className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
                >
                  <option value="">Select product (or enter name below)...</option>
                  {shopProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name} — AED {Number(p.price_aed).toFixed(0)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Kit / Unit Serial Number *
            </span>
            <input
              type="text"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              placeholder="SP-SATKIT-0001"
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm font-mono text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Product Name *
            </span>
            <input
              type="text"
              value={productName}
              onChange={(e) => {
                setProductName(e.target.value)
                if (!editing) applyTierDefaults(planTier, e.target.value)
              }}
              placeholder="SatKit, MPKit..."
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Coverage Tier *
            </span>
            <select
              value={planTier}
              onChange={(e) => {
                setPlanTier(e.target.value)
                applyTierDefaults(e.target.value, productName)
              }}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            >
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {!tiers.some((t) => t.id === planTier) && (
                <option value={planTier}>{planTier}</option>
              )}
            </select>
          </label>

          {editing && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Status
              </span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CoverageStatus)}
                className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
              >
                <option value="active">Active</option>
                <option value="expired">Expired</option>
                <option value="void">Void</option>
              </select>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Start Date *
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Warranty Expiry *
            </span>
            <input
              type="date"
              value={warrantyEnd}
              onChange={(e) => {
                setWarrantyEnd(e.target.value)
                setEndDateEdited(true)
              }}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Plan / Care+ Expiry
            </span>
            <input
              type="date"
              value={carePlusEnd}
              onChange={(e) => {
                setCarePlusEnd(e.target.value)
                setEndDateEdited(true)
              }}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Max Incidents
            </span>
            <input
              type="number"
              min={0}
              value={maxIncidents}
              onChange={(e) => setMaxIncidents(e.target.value)}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
            />
          </label>
          {editing && (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Incidents Used
              </span>
              <input
                type="number"
                min={0}
                value={incidentsUsed}
                onChange={(e) => setIncidentsUsed(e.target.value)}
                className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
              />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Service Fee (AED)
            </span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={serviceFee}
              onChange={(e) => setServiceFee(e.target.value)}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm tabular-nums text-foreground"
            />
          </label>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={annualInspection}
            onChange={(e) => setAnnualInspection(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
          Annual remote preventive inspection included
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Notes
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
          label={editing ? "Save Changes" : "Register Coverage"}
        />
      </Modal>

      {createKitOpen && (
        <BulkCreateModal
          initialTemplateId={selectedTemplateId}
          onCreated={(createdKits) => {
            if (createdKits.length > 0) {
              const first = createdKits[0]
              setSelectedTemplateId(first.template_id)
              setSelectedKitId(first.id)
              setSerial(first.label)
              const tmpl = templates.find((t) => t.id === first.template_id)
              const nextName = tmpl?.name || first.template_code || first.label
              setProductName(nextName)
              applyTierDefaults(planTier, nextName)
            }
          }}
          onClose={() => setCreateKitOpen(false)}
        />
      )}

      {createProductOpen && (
        <ShopProductModal
          item={null}
          onClose={() => {
            setCreateProductOpen(false)
            qc.invalidateQueries({ queryKey: ["shop-items"] })
          }}
        />
      )}
    </>
  )
}

function CoverageDetailDrawer({
  coverageId,
  tiers,
  canManage,
  hasNestedModal,
  onEdit,
  onDelete,
  onClose,
}: {
  coverageId: string
  tiers: CoverageTierConfig[]
  canManage: boolean
  hasNestedModal: boolean
  onEdit: (cov: HardwareCoverageDetail) => void
  onDelete: (cov: HardwareCoverageDetail) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: detail, isLoading } = useQuery({
    queryKey: ["inv-coverage", coverageId],
    queryFn: () => getCoverageApi(coverageId),
  })

  const paidTiers = useMemo(() => {
    const paid = tiers.filter((t) => t.is_paid_addon && t.is_active)
    return paid.length > 0 ? paid : tiers
  }, [tiers])

  const [renewTier, setRenewTier] = useState<string>("care_plus")
  const [renewPrice, setRenewPrice] = useState<string>("1500")
  const [incType, setIncType] = useState<CoverageIncidentType>("accidental_damage")
  const [incSummary, setIncSummary] = useState("")
  const [notesDraft, setNotesDraft] = useState("")

  useEffect(() => {
    if (!detail) return
    setNotesDraft(detail.notes ?? "")
    const defaultTier =
      detail.plan_tier !== "warranty_only"
        ? detail.plan_tier
        : paidTiers[0]?.id ?? "care_plus"
    setRenewTier(defaultTier)
    const pricing = resolveTierPricingForProduct(tiers, defaultTier, detail.product_name)
    setRenewPrice(String(pricing.annualPrice || 1500))
  }, [detail?.id, detail?.plan_tier, detail?.product_name, detail?.notes, tiers, paidTiers])

  const saveNotesMut = useMutation({
    mutationFn: () =>
      updateCoverageApi({
        id: coverageId,
        notes: notesDraft.trim() || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-coverage", coverageId] })
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      toast.success("Notes saved")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not save notes")),
  })

  useEffect(() => {
    if (hasNestedModal) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [hasNestedModal, onClose])

  const incidentMut = useMutation({
    mutationFn: () => {
      if (!incSummary.trim()) throw new Error("Incident summary is required")
      return recordCoverageIncidentApi({
        coverageId,
        incident_type: incType,
        counts_toward_allowance: incType === "accidental_damage",
        summary: incSummary.trim(),
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-coverage", coverageId] })
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      setIncSummary("")
      toast.success("Coverage incident logged")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not log coverage incident")),
  })

  const renewQuoteMut = useMutation({
    mutationFn: () =>
      createCoverageRenewalQuoteApi({
        coverageId,
        plan_tier: renewTier,
        renewal_price_aed: Math.max(0, Number(renewPrice) || 0),
      }),
    onSuccess: async (doc) => {
      qc.invalidateQueries({ queryKey: ["inv-commercial-docs"] })
      toast.success(`Created renewal quotation ${doc.doc_number}`)
      await openCommercialDocPdfApi({ id: doc.id, docNumber: doc.doc_number })
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not create renewal quote")),
  })

  const renewMut = useMutation({
    mutationFn: () =>
      renewCoverageApi({
        coverageId,
        plan_tier: renewTier,
        months: 12,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-coverage", coverageId] })
      qc.invalidateQueries({ queryKey: ["inv-coverages"] })
      toast.success("Coverage renewed for 12 months")
    },
    onError: (e) => toast.error(getErrorMessage(e, "Could not renew coverage")),
  })

  const currentTierObj = detail ? tiers.find((t) => t.id === detail.plan_tier) : null

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-5 sm:p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading || !detail ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">
                Loading coverage...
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
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-sm font-bold text-primary">
                    {detail.coverage_number}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold capitalize",
                      STATUS_STYLE[detail.status] ?? STATUS_STYLE.void,
                    )}
                  >
                    {detail.status}
                  </span>
                  <span
                    className={cn(
                      "px-2.5 py-0.5 rounded-[10px] border-[3px] text-xs font-semibold",
                      tierBadgeClass(detail.plan_tier),
                    )}
                  >
                    {tierDisplayName(tiers, detail.plan_tier)}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-foreground">{detail.product_name}</h2>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-mono text-foreground font-semibold">
                    Serial: {detail.serial_number}
                  </span>
                  {detail.contact_name && (
                    <span>
                      Client: <strong className="text-foreground">{detail.contact_name}</strong>
                    </span>
                  )}
                  {detail.order_number && (
                    <span className="font-mono">Order: {detail.order_number}</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Edit / Delete Bar */}
            {canManage && (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => onEdit(detail)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-border bg-transparent text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
                >
                  <Pencil size={13} /> Edit Coverage
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(detail)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 border-[3px] border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold rounded-[10px] hover:bg-rose-600/10 cursor-pointer"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
            )}

            {/* Key Dates & Allowance Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 border border-border rounded-[10px] bg-card">
                <span className="text-muted-foreground block">Start Date</span>
                <span className="font-mono font-semibold text-foreground">
                  {detail.purchase_date}
                </span>
              </div>
              <div className="p-3 border border-border rounded-[10px] bg-card">
                <span className="text-muted-foreground block">30-Day Check By</span>
                <span className="font-mono font-semibold text-foreground">
                  {detail.verification_deadline}
                </span>
              </div>
              <div className="p-3 border border-border rounded-[10px] bg-card">
                <span className="text-muted-foreground block">Expires</span>
                <span className="font-mono font-semibold text-foreground">
                  {detail.care_plus_expires_at ?? detail.warranty_expires_at}
                </span>
              </div>
              <div className="p-3 border border-border rounded-[10px] bg-card">
                <span className="text-muted-foreground block">Incidents Used</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {detail.incidents_used} / {detail.max_incidents}
                </span>
                <span className="block text-[11px] text-muted-foreground tabular-nums">
                  Fee: AED {detail.service_fee_aed.toFixed(0)}
                </span>
              </div>
            </div>

            {/* Notes Section (always accessible inside Coverage drawer) */}
            <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Notes
              </span>
              {canManage ? (
                <>
                  <textarea
                    rows={3}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Add inspection findings, handover notes, or client remarks..."
                    className="w-full px-3 py-2 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={saveNotesMut.isPending || notesDraft === (detail.notes ?? "")}
                      onClick={() => saveNotesMut.mutate()}
                      className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
                    >
                      {saveNotesMut.isPending ? "Saving..." : "Save Notes"}
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-xs text-foreground">
                  {detail.notes || "No notes recorded."}
                </p>
              )}
            </div>

            {currentTierObj && currentTierObj.benefits.length > 0 && (
              <div className="rounded-[10px] border border-border bg-card p-3.5 flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase text-muted-foreground">
                  {currentTierObj.name} Coverage Terms
                </span>
                <ul className="list-disc pl-4 space-y-1 text-xs text-foreground">
                  {currentTierObj.benefits.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Renewal Actions */}
            {canManage && (
              <div className="rounded-[10px] border border-border bg-card p-4 flex flex-col gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Renew or Quote Extension
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={renewTier}
                    onChange={(e) => {
                      const next = e.target.value
                      setRenewTier(next)
                      const pricing = resolveTierPricingForProduct(
                        tiers,
                        next,
                        detail.product_name,
                      )
                      setRenewPrice(String(pricing.annualPrice || 0))
                    }}
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                  >
                    {paidTiers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={renewPrice}
                    onChange={(e) => setRenewPrice(e.target.value)}
                    placeholder="Renewal price (AED)"
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs tabular-nums text-foreground"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={renewQuoteMut.isPending}
                    onClick={() => renewQuoteMut.mutate()}
                    className="h-9 px-3.5 rounded-[10px] border-[3px] border-primary/50 text-primary bg-transparent text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-primary/10 cursor-pointer"
                  >
                    <FileText size={13} /> Create Renewal Quote PDF
                  </button>
                  <button
                    type="button"
                    disabled={renewMut.isPending}
                    onClick={() => renewMut.mutate()}
                    className="h-9 px-3.5 rounded-[10px] border-[3px] border-green-600/50 text-green-700 dark:text-green-400 bg-transparent text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-green-600/10 cursor-pointer"
                  >
                    <RefreshCw size={13} /> Renew +12 Months
                  </button>
                </div>
              </div>
            )}

            {/* Log Incident */}
            {canManage && (
              <div className="flex flex-col gap-2 pt-3 border-t border-border">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Log Coverage Incident or Inspection
                </span>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={incType}
                    onChange={(e) => setIncType(e.target.value as CoverageIncidentType)}
                    className="h-9 px-2.5 bg-card border border-border rounded-[10px] text-xs text-foreground"
                  >
                    <option value="accidental_damage">
                      Accidental Damage (Uses Care+ Allowance)
                    </option>
                    <option value="warranty_defect">Warranty Defect (0 Allowance Used)</option>
                    <option value="verification_30d">30-Day Inspection Check</option>
                    <option value="annual_inspection">Annual Institutional Inspection</option>
                  </select>
                  <input
                    type="text"
                    value={incSummary}
                    onChange={(e) => setIncSummary(e.target.value)}
                    placeholder="Summary of claim or inspection *"
                    className="h-9 flex-1 min-w-[180px] px-3 bg-card border border-border rounded-[10px] text-xs text-foreground"
                  />
                  <button
                    type="button"
                    disabled={incidentMut.isPending}
                    onClick={() => incidentMut.mutate()}
                    className="h-9 px-3.5 bg-primary text-primary-foreground rounded-[10px] text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    Log Incident
                  </button>
                </div>
              </div>
            )}

            {/* Incident History */}
            <div className="flex flex-col gap-2 pt-3 border-t border-border">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Incident History ({detail.incidents.length})
              </span>
              {detail.incidents.length === 0 ? (
                <p className="text-xs text-muted-foreground">No incidents recorded yet.</p>
              ) : (
                detail.incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="p-3 border border-border bg-card rounded-[10px] flex flex-col gap-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground capitalize">
                        {inc.incident_type.replace(/_/g, " ")}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {new Date(inc.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-foreground">{inc.summary}</p>
                    {inc.counts_toward_allowance && (
                      <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                        <AlertTriangle size={12} /> Counted against Care+ balance (Service fee: AED{" "}
                        {inc.service_fee_aed.toFixed(2)})
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
