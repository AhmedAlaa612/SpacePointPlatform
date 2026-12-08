import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Clock,
  ExternalLink,
  FileText,
  Mail,
  MapPin,
  MessageSquare,
  Package,
  Paperclip,
  Pencil,
  Phone,
  QrCode,
  RotateCcw,
  Send,
  ShieldCheck,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  User as UserIcon,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/context/AuthContext"
import {
  getWarehousesApi,
  openCommercialDocPdfApi,
  simulateLogisticsApi,
} from "@/api/inventory"
import {
  addShopOrderNote,
  deleteShopOrderAttachment,
  deleteShopOrderNote,
  getShopItems,
  undoShopOrderFulfillment,
  updateShopOrderDispatch,
  updateShopOrderLabels,
  updateShopOrderNote,
  updateShopOrderStatus,
  uploadShopOrderAttachment,
} from "@/api/shop"
import { Modal } from "@/pages/admin/components/common"
import { LogoAvatar } from "@/components/inventory/LogoField"
import { CommercialDocModal } from "@/pages/operations/inventory/CommercialDocModal"
import {
  FulfillOrderModal,
  OrderQrModal,
} from "@/pages/operations/inventory/ShopOrderModals"
import {
  ShopProductModal,
  resolveWebsiteAsset,
  shopErrorDetail,
} from "@/pages/operations/inventory/ShopProductModal"
import { useToast } from "@/components/ui/toast"
import type {
  CommercialDocType,
  DeliveryOptionConfig,
  LogisticsSimulationResult,
  ProviderRateQuote,
} from "@/types/inventory"
import type {
  ShopItem,
  ShopOrder,
  ShopOrderAttachment,
  ShopOrderItemFulfillment,
  ShopOrderNote,
  ShopOrderStatus,
} from "@/types/shop"

const STATUS_BADGE_STYLES: Record<string, string> = {
  submitted: "border-primary/60 text-primary",
  under_review: "border-primary/60 text-primary",
  pending_payment: "border-primary/60 text-primary",
  paid: "border-primary text-primary",
  processed: "border-primary text-primary",
  fulfilled: "border-green-600/60 text-green-700 dark:text-green-400",
  delivered: "border-green-600/60 text-green-700 dark:text-green-400",
  failed: "border-rose-600/60 text-rose-700 dark:text-rose-400",
  cancelled: "border-rose-600/60 text-rose-700 dark:text-rose-400",
  expired: "border-border text-muted-foreground",
}

const DEFAULT_SUGGESTED_LABELS = [
  "In Delivery",
  "Partially Paid",
  "Ready for Pickup",
] as const

const QUICK_FILE_LABELS = [
  "Shipping Label",
  "Payment Proof",
  "Signed PO",
  "Pickup Slip",
] as const

function statusToMainStage(status: string): "submitted" | "processed" | "delivered" {
  if (["submitted", "under_review", "pending_payment"].includes(status)) return "submitted"
  if (["paid", "processed", "fulfilled"].includes(status)) return "processed"
  return "delivered"
}

function mainStageTitle(stage: "submitted" | "processed" | "delivered"): string {
  if (stage === "submitted") return "Submitted"
  if (stage === "processed") return "Under Processing"
  return "Closed"
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function parseShippingAddress(shipping: Record<string, string> | null | undefined): {
  rows: Array<{ label: string; value: string }>
  formatted: string
} {
  const src = shipping || {}
  const street = String(src.street ?? "").trim()
  const city = String(src.city ?? "").trim()
  const emirate = String(src.emirate ?? "").trim()
  const country = String(src.country ?? "").trim()
  const postal = String(src.postal_code ?? "").trim()

  const rows: Array<{ label: string; value: string }> = []
  if (street) rows.push({ label: "Street", value: street })
  if (city) rows.push({ label: "City", value: city })
  if (emirate) rows.push({ label: "Emirate / State", value: emirate })
  if (country) rows.push({ label: "Country", value: country })
  if (postal) rows.push({ label: "Postal Code", value: postal })

  const formattedParts = [
    street,
    city,
    emirate && emirate.toLowerCase() !== city.toLowerCase() ? emirate : "",
    country,
    postal,
  ].filter(Boolean)

  return { rows, formatted: formattedParts.join(", ") }
}

function resolveInitialDispatchMode(
  order: ShopOrder,
  isPickupOption: boolean,
): "provider" | "pickup" | "other" {
  if (
    order.dispatch_mode === "provider" ||
    order.dispatch_mode === "pickup" ||
    order.dispatch_mode === "other"
  ) {
    return order.dispatch_mode
  }
  if (isPickupOption) return "pickup"
  if (order.dispatch_details) return "other"
  return "provider"
}

interface ShopOrderDetailDrawerProps {
  order: ShopOrder
  canManage: boolean
  deliveryOptions: DeliveryOptionConfig[]
  reusableLabels?: string[]
  onClose: () => void
  onOrderUpdated: (order: ShopOrder) => void
}

export function ShopOrderDetailDrawer({
  order,
  canManage,
  deliveryOptions,
  reusableLabels = [],
  onClose,
  onOrderUpdated,
}: ShopOrderDetailDrawerProps) {
  const qc = useQueryClient()
  const toast = useToast()
  const { user, activeRole } = useAuth()

  const { data: shopItems = [] } = useQuery({
    queryKey: ["shop-items"],
    queryFn: getShopItems,
  })
  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses"],
    queryFn: () => getWarehousesApi(),
  })

  const shopItemsById = useMemo(() => {
    const map = new Map<string, ShopItem>()
    for (const item of shopItems) {
      map.set(item.id, item)
    }
    return map
  }, [shopItems])

  const matchedOption = deliveryOptions.find((o) => o.id === order.delivery_method)
  const isPickupOption = matchedOption?.kind === "pickup" || order.delivery_method === "pickup"

  const [dispatchMode, setDispatchMode] = useState<"provider" | "pickup" | "other">(() =>
    resolveInitialDispatchMode(order, isPickupOption),
  )
  const [selectedProviderId, setSelectedProviderId] = useState<string>(
    order.delivery_provider_id ?? "",
  )
  const [selectedProviderName, setSelectedProviderName] = useState<string>(
    order.delivery_provider_name ?? "",
  )
  const [deliveryCostInput, setDeliveryCostInput] = useState<string>(() =>
    order.carrier_cost_aed != null ? String(order.carrier_cost_aed) : "0",
  )
  const [pickupWarehouseId, setPickupWarehouseId] = useState<string>(
    order.pickup_warehouse_id ?? "",
  )
  const [dispatchDetails, setDispatchDetails] = useState<string>(order.dispatch_details ?? "")
  const [trackingNumber, setTrackingNumber] = useState<string>(order.tracking_number ?? "")
  const [dispatchFile, setDispatchFile] = useState<File | null>(null)
  const dispatchFileInputRef = useRef<HTMLInputElement | null>(null)

  const [providerQuotes, setProviderQuotes] = useState<ProviderRateQuote[]>([])
  const [loadingRates, setLoadingRates] = useState(false)

  const [docEditorType, setDocEditorType] = useState<CommercialDocType | null>(null)
  const [viewingProduct, setViewingProduct] = useState<ShopItem | null>(null)
  const [fulfillOpen, setFulfillOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)

  const [labelDraft, setLabelDraft] = useState("")
  const [noteDraft, setNoteDraft] = useState("")
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editingNoteBody, setEditingNoteBody] = useState("")

  const [fileLabelDraft, setFileLabelDraft] = useState("")
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null)
  const orderFileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setDispatchMode(resolveInitialDispatchMode(order, isPickupOption))
    setSelectedProviderId(order.delivery_provider_id ?? "")
    setSelectedProviderName(order.delivery_provider_name ?? "")
    setDeliveryCostInput(order.carrier_cost_aed != null ? String(order.carrier_cost_aed) : "0")
    setPickupWarehouseId(order.pickup_warehouse_id ?? "")
    setDispatchDetails(order.dispatch_details ?? "")
    setTrackingNumber(order.tracking_number ?? "")
    setDispatchFile(null)
    setEditingNoteId(null)
    setEditingNoteBody("")
  }, [
    order.id,
    order.dispatch_mode,
    order.delivery_provider_id,
    order.delivery_provider_name,
    order.carrier_cost_aed,
    order.pickup_warehouse_id,
    order.dispatch_details,
    order.tracking_number,
    isPickupOption,
  ])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !docEditorType && !viewingProduct && !fulfillOpen && !qrOpen) {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose, docEditorType, viewingProduct, fulfillOpen, qrOpen])

  useEffect(() => {
    let cancelled = false
    setLoadingRates(true)
    const simDeliveryOption =
      matchedOption && matchedOption.kind !== "pickup" ? matchedOption.id : "standard"
    simulateLogisticsApi({
      order_subtotal_aed: Number(order.subtotal_aed || order.total_amount_aed || 0),
      weight_kg: Math.max(0.1, Number(order.total_weight_kg || 0.5)),
      delivery_option_id: simDeliveryOption,
      is_remote: Boolean(order.is_remote_area),
    })
      .then((res: LogisticsSimulationResult) => {
        if (!cancelled) setProviderQuotes(res.provider_quotes ?? [])
      })
      .catch(() => {
        if (!cancelled) setProviderQuotes([])
      })
      .finally(() => {
        if (!cancelled) setLoadingRates(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    order.id,
    order.subtotal_aed,
    order.total_amount_aed,
    order.total_weight_kg,
    order.is_remote_area,
    matchedOption,
  ])

  const statusMut = useMutation({
    mutationFn: (status: ShopOrderStatus) => updateShopOrderStatus(order.id, { status }),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      toast.success(
        `${updated.order_number} marked ${mainStageTitle(statusToMainStage(updated.status))}`,
      )
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not update order status")),
  })

  const dispatchMut = useMutation({
    mutationFn: async () => {
      const parsedCost =
        deliveryCostInput.trim() === "" ? 0 : Math.max(0, Number(deliveryCostInput) || 0)
      let updated = await updateShopOrderDispatch(order.id, {
        dispatch_mode: dispatchMode,
        delivery_provider_id: dispatchMode === "provider" ? selectedProviderId || null : null,
        delivery_provider_name: dispatchMode === "provider" ? selectedProviderName || null : null,
        carrier_cost_aed: parsedCost,
        pickup_warehouse_id: dispatchMode === "pickup" ? pickupWarehouseId || null : null,
        dispatch_details: dispatchMode === "other" ? dispatchDetails.trim() || null : null,
        tracking_number: trackingNumber.trim() || null,
      })
      if (dispatchFile) {
        const autoLabel =
          dispatchMode === "pickup"
            ? "Pickup File"
            : dispatchMode === "provider"
              ? "Shipping Label"
              : "Delivery File"
        updated = await uploadShopOrderAttachment(order.id, dispatchFile, autoLabel)
      }
      return updated
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      setDispatchFile(null)
      if (dispatchFileInputRef.current) dispatchFileInputRef.current.value = ""
      toast.success("Delivery & dispatch saved")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not save dispatch")),
  })

  const labelsMut = useMutation({
    mutationFn: (nextLabels: string[]) => updateShopOrderLabels(order.id, nextLabels),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not update labels")),
  })

  const noteMut = useMutation({
    mutationFn: (body: string) => addShopOrderNote(order.id, body),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      setNoteDraft("")
      toast.success("Note added")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not add note")),
  })

  const editNoteMut = useMutation({
    mutationFn: ({ noteId, body }: { noteId: string; body: string }) =>
      updateShopOrderNote(order.id, noteId, body),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      setEditingNoteId(null)
      setEditingNoteBody("")
      toast.success("Note updated")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not update note")),
  })

  const deleteNoteMut = useMutation({
    mutationFn: (noteId: string) => deleteShopOrderNote(order.id, noteId),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      if (editingNoteId) {
        setEditingNoteId(null)
        setEditingNoteBody("")
      }
      toast.success("Note deleted")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not delete note")),
  })

  const undoFulfillMut = useMutation({
    mutationFn: (fulfillmentId: string) => undoShopOrderFulfillment(order.id, fulfillmentId),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      qc.invalidateQueries({ queryKey: ["shop-items"] })
      qc.invalidateQueries({ queryKey: ["shop-movements"] })
      qc.invalidateQueries({ queryKey: ["inv-kits"] })
      qc.invalidateQueries({ queryKey: ["inv-stock"] })
      qc.invalidateQueries({ queryKey: ["shop-order-fulfillment-options", order.id] })
      onOrderUpdated(updated)
      toast.success("Fulfillment undone and stock restored")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not undo fulfillment")),
  })

  const uploadFileMut = useMutation({
    mutationFn: ({ file, label }: { file: File; label: string }) =>
      uploadShopOrderAttachment(order.id, file, label),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      setPendingUploadFile(null)
      setFileLabelDraft("")
      if (orderFileInputRef.current) orderFileInputRef.current.value = ""
      toast.success("File uploaded")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not upload file")),
  })

  const deleteFileMut = useMutation({
    mutationFn: (attachmentId: string) => deleteShopOrderAttachment(order.id, attachmentId),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      onOrderUpdated(updated)
      toast.success("File deleted")
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not delete file")),
  })

  const canModifyNote = (n: ShopOrderNote) =>
    Boolean(
      user && (String(user.id) === String(n.author_user_id || "") || activeRole === "admin"),
    )

  const canUndoFulfillment = (f: ShopOrderItemFulfillment) =>
    Boolean(
      user &&
        (String(user.id) === String(f.fulfilled_by_user_id || "") || canManage),
    )

  const canDeleteFile = (att: ShopOrderAttachment) =>
    Boolean(
      user && (String(user.id) === String(att.uploaded_by_user_id || "") || canManage),
    )

  const currentLabels = order.labels ?? []
  const quickLabelPool = useMemo(() => {
    const map = new Map<string, string>()
    for (const raw of [...DEFAULT_SUGGESTED_LABELS, ...reusableLabels]) {
      const clean = raw.trim()
      if (!clean) continue
      const key = clean.toLowerCase()
      if (!map.has(key)) map.set(key, clean)
    }
    return Array.from(map.values()).filter(
      (s) => !currentLabels.some((l) => l.toLowerCase() === s.toLowerCase()),
    )
  }, [reusableLabels, currentLabels])

  const handleAddLabel = (raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    if (currentLabels.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      setLabelDraft("")
      return
    }
    setLabelDraft("")
    labelsMut.mutate([...currentLabels, clean])
  }

  const handleRemoveLabel = (lbl: string) => {
    labelsMut.mutate(currentLabels.filter((x) => x !== lbl))
  }

  const totalOrderedQty = order.items.reduce((s, ln) => s + Number(ln.quantity || 0), 0)
  const totalFilledQty = order.items.reduce(
    (s, ln) => s + (ln.fulfillments ?? []).reduce((a, f) => a + Number(f.qty || 0), 0),
    0,
  )
  const hasRemainingToFulfill =
    totalFilledQty < totalOrderedQty &&
    !["cancelled", "failed", "expired"].includes(order.status)

  const prefilledDocLines = [
    ...order.items.flatMap((ln) => {
      const optSummary = Object.entries(ln.selected_options || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(" | ")
      const rows = [
        {
          title: ln.item_name,
          description: optSummary || undefined,
          quantity: ln.quantity,
          unit_price_aed: Number(ln.unit_price_aed),
          vat_rate_pct: 5,
        },
      ]
      if (
        ln.care_plus_tier &&
        ln.care_plus_tier !== "none" &&
        Number(ln.care_plus_fee_aed || 0) > 0
      ) {
        rows.push({
          title: `SpacePoint Care+ (${ln.care_plus_tier}) - ${ln.item_name}`,
          description: "12-month accidental damage protection plan",
          quantity: 1,
          unit_price_aed: Number(ln.care_plus_fee_aed),
          vat_rate_pct: 5,
        })
      }
      return rows
    }),
    ...(Number(order.shipping_fee_aed || 0) > 0
      ? [
          {
            title: `Delivery (${matchedOption?.name ?? order.delivery_method ?? "Standard"})`,
            description: order.is_remote_area ? "Includes remote UAE delivery surcharge" : undefined,
            quantity: 1,
            unit_price_aed: Number(order.shipping_fee_aed),
            vat_rate_pct: 5,
          },
        ]
      : []),
  ]

  const statusStyle = STATUS_BADGE_STYLES[order.status] ?? "border-border text-muted-foreground"
  const { rows: addressRows, formatted: formattedAddress } = parseShippingAddress(
    order.shipping_address,
  )
  const pickupWhName = warehouses.find((w) => w.id === order.pickup_warehouse_id)?.name ?? null

  const drawer = (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl h-full bg-background border-l border-border overflow-y-auto p-6 flex flex-col gap-5"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-lg font-bold text-foreground">
                  {order.order_number}
                </span>
                <span
                  className={cn(
                    "px-2.5 py-0.5 rounded-[10px] border-[3px] bg-transparent text-xs font-bold",
                    statusStyle,
                  )}
                >
                  {mainStageTitle(statusToMainStage(order.status))}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <Clock size={12} /> {new Date(order.created_at).toLocaleString()}
                </span>
                <span className="font-bold text-foreground">
                  {order.currency} {Number(order.total_amount_aed).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="h-9 px-3 rounded-[10px] border-[3px] border-primary/70 bg-transparent text-primary hover:border-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <QrCode size={14} /> Order QR
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close order details"
                className="p-2 rounded-[10px] border-[3px] border-border bg-transparent text-foreground hover:border-primary transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* State & Labels */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  State
                </span>
                {canManage ? (
                  <select
                    value={statusToMainStage(order.status)}
                    disabled={statusMut.isPending}
                    onChange={(e) => statusMut.mutate(e.target.value as ShopOrderStatus)}
                    className="h-9 px-3 rounded-[10px] border-[3px] border-primary bg-background text-xs font-bold text-foreground cursor-pointer"
                  >
                    <option value="submitted">Submitted</option>
                    <option value="processed">Under Processing</option>
                    <option value="delivered">Closed</option>
                  </select>
                ) : (
                  <span className="px-3 py-1 rounded-[10px] border-[3px] border-primary bg-transparent text-xs font-bold text-primary">
                    {mainStageTitle(statusToMainStage(order.status))}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hasRemainingToFulfill && (
                  <button
                    type="button"
                    onClick={() => setFulfillOpen(true)}
                    className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
                  >
                    {totalFilledQty > 0 ? "Continue Fulfillment" : "Record Fulfillment"}
                  </button>
                )}
                {!canManage && order.status === "fulfilled" && (
                  <button
                    type="button"
                    disabled={statusMut.isPending}
                    onClick={() => statusMut.mutate("delivered")}
                    className="h-9 px-3.5 rounded-[10px] border-[3px] border-green-600/60 text-green-700 dark:text-green-400 bg-transparent text-xs font-bold cursor-pointer"
                  >
                    Mark Closed
                  </button>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-border space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1 mr-1">
                  <Tag size={12} /> Labels
                </span>
                {currentLabels.length === 0 ? (
                  <span className="text-xs text-muted-foreground">None</span>
                ) : (
                  currentLabels.map((lbl) => (
                    <span
                      key={lbl}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] border-[3px] border-primary bg-transparent text-xs font-bold text-primary"
                    >
                      {lbl}
                      <button
                        type="button"
                        disabled={labelsMut.isPending}
                        onClick={() => handleRemoveLabel(lbl)}
                        aria-label={`Remove ${lbl}`}
                        className="hover:text-rose-400 cursor-pointer"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleAddLabel(labelDraft)
                    }
                  }}
                  placeholder="Add label (reusable across orders)..."
                  className="flex-1 h-8 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                />
                <button
                  type="button"
                  disabled={labelsMut.isPending || !labelDraft.trim()}
                  onClick={() => handleAddLabel(labelDraft)}
                  className="h-8 px-3 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  Add
                </button>
              </div>

              {quickLabelPool.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {quickLabelPool.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={labelsMut.isPending}
                      onClick={() => handleAddLabel(s)}
                      className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-semibold text-muted-foreground hover:border-primary hover:text-primary cursor-pointer"
                    >
                      + {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 1. Client Info & Broken-Down Location */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3 text-xs">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Client Information
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-foreground">
              <div className="flex items-center gap-1.5 font-semibold">
                <UserIcon size={13} className="text-primary shrink-0" />
                <span>{order.customer_name}</span>
              </div>
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <Mail size={13} className="shrink-0" />
                <span>{order.customer_email}</span>
              </div>
              {order.customer_phone && (
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Phone size={13} className="shrink-0" />
                  <span>{order.customer_phone}</span>
                </div>
              )}
              {order.organization_name && (
                <div className="text-foreground">
                  Organization: <span className="font-semibold">{order.organization_name}</span>
                  {order.client_trn ? ` (TRN: ${order.client_trn})` : ""}
                </div>
              )}
              {!order.organization_name && order.client_trn && (
                <div className="text-muted-foreground">
                  TRN: <span className="font-semibold text-foreground">{order.client_trn}</span>
                </div>
              )}
            </div>

            {addressRows.length > 0 && (
              <div className="pt-3 border-t border-border space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                  <MapPin size={12} /> Location
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {addressRows.map((row) => (
                    <div
                      key={row.label}
                      className="rounded-[10px] border border-border bg-background px-3 py-2"
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {row.label}
                      </div>
                      <div className="text-xs font-medium text-foreground mt-0.5">{row.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {order.customer_notes && (
              <div className="pt-3 border-t border-border space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Customer Note
                </div>
                <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                  {order.customer_notes}
                </p>
              </div>
            )}
          </div>

          {/* 2. Order Items & Per-Item Fulfillment Breakdown */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                  <Package size={13} /> Order Items ({order.items.length})
                </span>
                <span
                  className={cn(
                    "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[11px] font-bold",
                    totalFilledQty >= totalOrderedQty && totalOrderedQty > 0
                      ? "border-green-600/60 text-green-700 dark:text-green-400"
                      : totalFilledQty > 0
                        ? "border-primary/60 text-primary"
                        : "border-border text-muted-foreground",
                  )}
                >
                  Filled {totalFilledQty} / {totalOrderedQty}
                </span>
              </div>
              {hasRemainingToFulfill && (
                <button
                  type="button"
                  onClick={() => setFulfillOpen(true)}
                  className="h-7 px-3 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold cursor-pointer"
                >
                  {totalFilledQty > 0 ? "Fill Remaining" : "Fulfill Items"}
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {order.items.map((ln) => {
                const optEntries = Object.entries(ln.selected_options || {})
                const matchedItem = shopItemsById.get(ln.shop_item_id) ?? null
                const thumbUrl = matchedItem?.cover_image_url
                  ? resolveWebsiteAsset(matchedItem.cover_image_url)
                  : ""
                const lineTotal =
                  Number(ln.unit_price_aed) * ln.quantity + Number(ln.care_plus_fee_aed || 0)
                const lineFulfillments = ln.fulfillments ?? []
                const lineFilled = lineFulfillments.reduce((s, f) => s + Number(f.qty || 0), 0)

                return (
                  <div
                    key={ln.id}
                    className="rounded-[10px] border border-border bg-background p-3 space-y-2.5"
                  >
                    <button
                      type="button"
                      disabled={!matchedItem}
                      onClick={() => {
                        if (matchedItem) setViewingProduct(matchedItem)
                      }}
                      className={cn(
                        "w-full text-left flex items-start gap-3",
                        matchedItem ? "cursor-pointer group" : "cursor-default",
                      )}
                    >
                      <div className="w-12 h-12 rounded-[10px] border border-border bg-[#130921] flex items-center justify-center p-1 shrink-0 overflow-hidden">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={ln.item_name}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <Package size={18} className="text-white/40" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="font-semibold text-foreground inline-flex items-center gap-1.5 flex-wrap group-hover:text-primary transition-colors">
                            <span>
                              {ln.quantity} x {ln.item_name}
                            </span>
                            {matchedItem && (
                              <ExternalLink
                                size={11}
                                className="text-muted-foreground group-hover:text-primary shrink-0"
                              />
                            )}
                          </div>
                          <span className="font-mono font-semibold text-foreground shrink-0">
                            AED {lineTotal.toFixed(2)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[11px] font-bold",
                              lineFilled >= ln.quantity
                                ? "border-green-600/60 text-green-700 dark:text-green-400"
                                : lineFilled > 0
                                  ? "border-primary/60 text-primary"
                                  : "border-border text-muted-foreground",
                            )}
                          >
                            {lineFilled} / {ln.quantity} filled
                          </span>
                          {ln.care_plus_tier && ln.care_plus_tier !== "none" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent text-[11px] font-semibold text-green-700 dark:text-green-400 capitalize">
                              <ShieldCheck size={11} />
                              Care+ {ln.care_plus_tier} (+AED{" "}
                              {Number(ln.care_plus_fee_aed || 0).toFixed(2)})
                            </span>
                          )}
                          {ln.is_preorder && (
                            <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] text-muted-foreground">
                              Pre-order
                            </span>
                          )}
                          {optEntries.map(([k, v]) => (
                            <span
                              key={k}
                              className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] text-muted-foreground"
                            >
                              {k}: {String(v)}
                            </span>
                          ))}
                        </div>
                      </div>
                    </button>

                    {/* Recorded per-item fulfillment breakdown */}
                    {lineFulfillments.length > 0 && (
                      <div className="pt-2 border-t border-border space-y-1.5">
                        {lineFulfillments.map((f) => (
                          <div
                            key={f.id}
                            className="rounded-[10px] border border-border bg-card px-2.5 py-2 flex flex-wrap items-start justify-between gap-2 text-[11px]"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-foreground">
                                  {f.qty} x{" "}
                                  {f.source_type === "warehouse"
                                    ? f.warehouse_name || "Warehouse"
                                    : "Direct / External"}
                                </span>
                                {f.kit_labels.map((kl) => (
                                  <span
                                    key={kl}
                                    className="px-1.5 py-0.5 rounded-[8px] border-[2px] border-primary/60 bg-transparent font-mono font-bold text-primary"
                                  >
                                    {kl}
                                  </span>
                                ))}
                              </div>
                              <div className="text-muted-foreground">
                                By <span className="font-semibold text-foreground">{f.fulfilled_by_name}</span>
                                {f.fulfilled_by_role ? ` (${f.fulfilled_by_role})` : ""}
                                {f.fulfilled_at
                                  ? ` on ${new Date(f.fulfilled_at).toLocaleString()}`
                                  : ""}
                                {f.note ? ` — ${f.note}` : ""}
                              </div>
                            </div>

                            {canUndoFulfillment(f) && (
                              <button
                                type="button"
                                disabled={undoFulfillMut.isPending}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Undo this fulfillment (${f.qty} x ${
                                        f.source_type === "warehouse"
                                          ? f.warehouse_name || "Warehouse"
                                          : "Direct"
                                      }) and restore stock?`,
                                    )
                                  ) {
                                    undoFulfillMut.mutate(f.id)
                                  }
                                }}
                                className="px-2 py-1 rounded-[8px] border border-border text-muted-foreground hover:border-rose-500 hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                <RotateCcw size={10} /> Undo
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* 3. Team Notes — all roles can read/post; authors & admins can edit/delete */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
              <MessageSquare size={13} /> Team Notes ({(order.internal_notes ?? []).length})
            </div>

            {(order.internal_notes ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No team notes yet. Storekeepers, Operations, and Admins can log updates here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {(order.internal_notes ?? []).map((n) => {
                  const isEditing = editingNoteId === n.id
                  const editable = canModifyNote(n)
                  return (
                    <div
                      key={n.id}
                      className="rounded-[10px] border border-border bg-background p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-foreground">{n.author_name}</span>
                          <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-primary font-bold capitalize">
                            {n.author_role}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">
                            {new Date(n.created_at).toLocaleString()}
                            {n.updated_at ? " (edited)" : ""}
                          </span>
                          {editable && !isEditing && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(n.id)
                                  setEditingNoteBody(n.body)
                                }}
                                aria-label="Edit note"
                                className="p-1 rounded-[8px] border border-border text-muted-foreground hover:border-primary hover:text-primary cursor-pointer"
                              >
                                <Pencil size={11} />
                              </button>
                              <button
                                type="button"
                                disabled={deleteNoteMut.isPending}
                                onClick={() => {
                                  if (window.confirm("Delete this note?")) {
                                    deleteNoteMut.mutate(n.id)
                                  }
                                }}
                                aria-label="Delete note"
                                className="p-1 rounded-[8px] border border-border text-muted-foreground hover:border-rose-500 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 size={11} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={editingNoteBody}
                            onChange={(e) => setEditingNoteBody(e.target.value)}
                            className="w-full p-2 bg-card border border-primary rounded-[10px] text-xs text-foreground focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(null)
                                setEditingNoteBody("")
                              }}
                              className="h-7 px-3 rounded-[10px] border-[3px] border-border bg-transparent text-xs font-semibold text-foreground cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={editNoteMut.isPending || !editingNoteBody.trim()}
                              onClick={() =>
                                editNoteMut.mutate({
                                  noteId: n.id,
                                  body: editingNoteBody.trim(),
                                })
                              }
                              className="h-7 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold cursor-pointer disabled:opacity-40"
                            >
                              {editNoteMut.isPending ? "Saving..." : "Save"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                          {n.body}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex items-end gap-2 pt-1">
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Write a note for this order (visible to all team roles)..."
                className="flex-1 p-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground focus:outline-none focus:border-primary"
              />
              <button
                type="button"
                disabled={noteMut.isPending || !noteDraft.trim()}
                onClick={() => noteMut.mutate(noteDraft.trim())}
                className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Send size={12} /> {noteMut.isPending ? "Saving..." : "Post"}
              </button>
            </div>
          </div>

          {/* 4. Order Files (Attachments with Label + Uploader) */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
              <Paperclip size={13} /> Order Files ({(order.attachments ?? []).length})
            </div>

            {(order.attachments ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No files uploaded yet. Attach payment proofs, shipping labels, signed POs, or
                handover photos here.
              </p>
            ) : (
              <div className="space-y-2">
                {(order.attachments ?? []).map((att) => (
                  <div
                    key={att.id}
                    className="rounded-[10px] border border-border bg-background p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-[11px] font-bold text-primary">
                          {att.label}
                        </span>
                        <span className="font-semibold text-foreground">{att.filename}</span>
                        <span className="text-[11px] text-muted-foreground">
                          ({formatFileSize(att.size_bytes)})
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Uploaded by{" "}
                        <span className="font-semibold text-foreground">
                          {att.uploaded_by_name}
                        </span>{" "}
                        ({att.uploaded_by_role}) on{" "}
                        {new Date(att.created_at).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {att.url && (
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 rounded-[10px] border-[3px] border-border bg-transparent text-foreground hover:border-primary text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink size={11} /> Open
                        </a>
                      )}
                      {canDeleteFile(att) && (
                        <button
                          type="button"
                          disabled={deleteFileMut.isPending}
                          onClick={() => {
                            if (window.confirm(`Delete "${att.filename}"?`)) {
                              deleteFileMut.mutate(att.id)
                            }
                          }}
                          aria-label={`Delete ${att.filename}`}
                          className="h-8 px-2 rounded-[10px] border-[3px] border-rose-600/50 bg-transparent text-rose-600 dark:text-rose-400 cursor-pointer"
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-border space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_FILE_LABELS.map((ql) => (
                  <button
                    key={ql}
                    type="button"
                    onClick={() => setFileLabelDraft(ql)}
                    className={cn(
                      "px-2 py-0.5 rounded-[10px] border-[3px] bg-transparent text-[11px] font-semibold cursor-pointer",
                      fileLabelDraft === ql
                        ? "border-primary text-primary"
                        : "border-border text-muted-foreground hover:border-primary hover:text-primary",
                    )}
                  >
                    {ql}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={fileLabelDraft}
                onChange={(e) => setFileLabelDraft(e.target.value)}
                placeholder="File label (e.g. Shipping Label, Payment Proof)"
                className="w-full h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
              />
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  ref={orderFileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.csv,.txt"
                  onChange={(e) => setPendingUploadFile(e.target.files?.[0] ?? null)}
                  className="flex-1 min-w-0 text-xs text-muted-foreground file:mr-2 file:py-1.5 file:px-2.5 file:rounded-[10px] file:border-[3px] file:border-border file:bg-transparent file:text-foreground file:text-xs file:font-semibold file:cursor-pointer"
                />
                <button
                  type="button"
                  disabled={uploadFileMut.isPending || !pendingUploadFile}
                  onClick={() => {
                    if (!pendingUploadFile) return
                    uploadFileMut.mutate({
                      file: pendingUploadFile,
                      label: fileLabelDraft.trim() || "Order File",
                    })
                  }}
                  className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <Upload size={12} /> {uploadFileMut.isPending ? "Uploading..." : "Upload"}
                </button>
              </div>
            </div>
          </div>

          {/* 5. Commercial Documents */}
          {canManage && (
            <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Commercial Documents (Review &amp; Print)
              </div>
              <div className="flex flex-wrap gap-2">
                {(["quotation", "invoice", "receipt"] as const).map((dt) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setDocEditorType(dt)}
                    className="h-9 px-3.5 rounded-[10px] border-[3px] border-border text-foreground bg-transparent hover:border-primary text-xs font-bold capitalize inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText size={13} /> {dt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 6. Streamlined 3-Mode Delivery & Dispatch */}
          <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <Truck size={13} /> Delivery &amp; Dispatch
              </span>
              {order.dispatch_mode === "provider" && order.delivery_provider_name && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[10px] border-[3px] border-green-600/60 bg-transparent text-[11px] font-bold text-green-700 dark:text-green-400">
                  <LogoAvatar
                    url={
                      providerQuotes.find((q) => q.provider_id === order.delivery_provider_id)
                        ?.logo_url
                    }
                    name={order.delivery_provider_name}
                    size="xs"
                  />
                  Provider: {order.delivery_provider_name}
                </span>
              )}
              {order.dispatch_mode === "pickup" && pickupWhName && (
                <span className="px-2.5 py-0.5 rounded-[10px] border-[3px] border-green-600/60 bg-transparent text-[11px] font-bold text-green-700 dark:text-green-400">
                  Pickup: {pickupWhName}
                </span>
              )}
              {order.dispatch_mode === "other" && (
                <span className="px-2.5 py-0.5 rounded-[10px] border-[3px] border-green-600/60 bg-transparent text-[11px] font-bold text-green-700 dark:text-green-400">
                  Custom Dispatch
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 flex-wrap text-xs">
              <span className="text-muted-foreground">
                Requested:{" "}
                <span className="font-semibold text-foreground">
                  {matchedOption?.name ?? (order.delivery_method || "Standard")}
                </span>
              </span>
              {order.is_remote_area && (
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-[11px] font-semibold text-primary">
                  Remote Area
                </span>
              )}
              <span className="text-muted-foreground">
                Shipping: AED {Number(order.shipping_fee_aed || 0).toFixed(2)}
              </span>
              <span className="text-muted-foreground">
                Weight: {Number(order.total_weight_kg || 0).toFixed(2)} kg
              </span>
            </div>

            {/* 3 Dispatch Mode Tabs */}
            <div className="flex flex-wrap gap-2 pt-1">
              {(
                [
                  { id: "provider", label: "Shipping Provider", icon: Truck },
                  { id: "pickup", label: "Warehouse Pickup", icon: Store },
                  { id: "other", label: "Other", icon: Package },
                ] as const
              ).map((m) => {
                const Icon = m.icon
                const active = dispatchMode === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setDispatchMode(m.id)
                      if (m.id === "provider") {
                        const matched = providerQuotes.find(
                          (q) => q.provider_id === selectedProviderId,
                        )
                        setDeliveryCostInput(
                          matched ? String(matched.estimated_cost_aed) : "0",
                        )
                      } else {
                        setDeliveryCostInput("0")
                      }
                    }}
                    className={cn(
                      "h-8 px-3 rounded-[10px] border-[3px] bg-transparent text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                      active
                        ? "border-primary text-primary"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon size={12} /> {m.label}
                  </button>
                )
              })}
            </div>

            {/* Mode-Specific Fields */}
            {dispatchMode === "provider" && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Shipping Provider (Estimated Cost)
                </span>
                {loadingRates ? (
                  <div className="h-9 px-3 rounded-[10px] border border-border bg-background flex items-center text-xs text-muted-foreground">
                    Loading provider rates...
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <LogoAvatar
                      url={providerQuotes.find((q) => q.provider_id === selectedProviderId)?.logo_url}
                      name={selectedProviderName || "Provider"}
                      size="sm"
                    />
                    <select
                      value={selectedProviderId}
                      onChange={(e) => {
                        const pid = e.target.value
                        setSelectedProviderId(pid)
                        const q = providerQuotes.find((x) => x.provider_id === pid)
                        if (q) {
                          setSelectedProviderName(q.provider_name)
                          setDeliveryCostInput(String(q.estimated_cost_aed))
                        } else {
                          setSelectedProviderName("")
                          setDeliveryCostInput("0")
                        }
                      }}
                      className="flex-1 min-w-0 h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                    >
                      <option value="">Select shipping provider...</option>
                      {providerQuotes.map((pq) => (
                        <option
                          key={pq.provider_id}
                          value={pq.provider_id}
                          disabled={!pq.eligible}
                        >
                          {pq.provider_name} — Est. AED {pq.estimated_cost_aed.toFixed(2)}
                          {pq.eta_note ? ` (${pq.eta_note})` : ""}
                          {!pq.eligible && pq.ineligible_reason
                            ? ` [Unavailable: ${pq.ineligible_reason}]`
                            : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </label>
            )}

            {dispatchMode === "pickup" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Pickup Warehouse
                  </span>
                  <select
                    value={pickupWarehouseId}
                    onChange={(e) => setPickupWarehouseId(e.target.value)}
                    className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                  >
                    <option value="">Select warehouse for pickup...</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  className="h-9 px-3 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <QrCode size={13} /> Open Order Pickup QR
                </button>
              </div>
            )}

            {dispatchMode === "other" && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Delivery / Handover Details
                </span>
                <input
                  type="text"
                  value={dispatchDetails}
                  onChange={(e) => setDispatchDetails(e.target.value)}
                  placeholder="e.g. Hand-delivered by staff, client courier account, event pickup"
                  className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                />
              </label>
            )}

            {/* Shared Delivery Cost + Tracking Number + Optional File */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Actual Delivery Cost (AED)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={deliveryCostInput}
                  onChange={(e) => setDeliveryCostInput(e.target.value)}
                  placeholder="0"
                  className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {dispatchMode === "pickup" ? "Pickup Code / Reference" : "Tracking Number / AWB"}
                </span>
                <input
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder={
                    dispatchMode === "pickup" ? "Pickup reference or code" : "Courier tracking number"
                  }
                  className="h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Attach Dispatch File
              </span>
              <input
                ref={dispatchFileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.csv,.txt"
                onChange={(e) => setDispatchFile(e.target.files?.[0] ?? null)}
                className="w-full h-9 pt-1 text-xs text-muted-foreground file:mr-2 file:py-1 file:px-2 file:rounded-[8px] file:border-[2px] file:border-border file:bg-transparent file:text-foreground file:text-[11px] file:font-semibold file:cursor-pointer"
              />
            </label>

            {order.fulfillment_notes && (
              <div className="text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Fulfillment Note:</span>{" "}
                {order.fulfillment_notes}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={dispatchMut.isPending}
                onClick={() => dispatchMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {dispatchMut.isPending ? "Saving..." : "Save Dispatch"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {fulfillOpen && (
        <FulfillOrderModal
          order={order}
          onClose={() => setFulfillOpen(false)}
          onFulfilled={(updated) => onOrderUpdated(updated)}
        />
      )}

      {qrOpen && <OrderQrModal order={order} onClose={() => setQrOpen(false)} />}

      {docEditorType && (
        <CommercialDocModal
          initialType={docEditorType}
          shopOrderId={order.id}
          initialContactId={order.contact_id}
          initialOrganizationId={order.organization_id}
          initialClientName={order.customer_name}
          initialClientOrganizationName={order.organization_name}
          initialClientTrn={order.client_trn}
          initialClientEmail={order.customer_email}
          initialClientPhone={order.customer_phone}
          initialClientAddress={formattedAddress || null}
          initialTitle={`Order ${order.order_number}`}
          initialPaymentReference={docEditorType === "receipt" ? order.order_number : null}
          initialNotes={order.customer_notes}
          initialLines={prefilledDocLines}
          onClose={() => setDocEditorType(null)}
          onSaved={async (saved) => {
            setDocEditorType(null)
            await openCommercialDocPdfApi({ id: saved.id, docNumber: saved.doc_number })
          }}
        />
      )}

      {viewingProduct &&
        (canManage ? (
          <ShopProductModal
            key={viewingProduct.id}
            item={viewingProduct}
            onClose={() => setViewingProduct(null)}
          />
        ) : (
          <Modal
            title={viewingProduct.display_name}
            onClose={() => setViewingProduct(null)}
            maxWidth="sm:max-w-lg max-w-lg"
          >
            <div className="space-y-4">
              {viewingProduct.cover_image_url && (
                <div className="h-44 rounded-[10px] bg-[#130921] border border-border flex items-center justify-center p-4">
                  <img
                    src={resolveWebsiteAsset(viewingProduct.cover_image_url)}
                    alt={viewingProduct.display_name}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-foreground">
                  AED {Number(viewingProduct.price_aed).toFixed(2)}
                </span>
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-muted-foreground capitalize">
                  {viewingProduct.product_type}
                </span>
                <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-foreground">
                  Sellable stock: {viewingProduct.total_stock}
                </span>
              </div>
              {viewingProduct.subtitle && (
                <p className="text-xs font-semibold text-foreground">{viewingProduct.subtitle}</p>
              )}
              {viewingProduct.description && (
                <p className="text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
                  {viewingProduct.description}
                </p>
              )}
            </div>
          </Modal>
        ))}
    </>
  )

  if (typeof document === "undefined") return drawer
  return createPortal(drawer, document.body)
}
