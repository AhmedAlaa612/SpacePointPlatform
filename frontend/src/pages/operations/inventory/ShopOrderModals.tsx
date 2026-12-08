import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import QRCode from "qrcode"
import { Check, Download, Plus, Printer, Search, Trash2, X } from "lucide-react"
import { getLogisticsSettingsApi, getWarehousesApi } from "@/api/inventory"
import {
  createManualShopOrder,
  fulfillShopOrder,
  getShopItems,
  getShopOrderFulfillmentOptions,
} from "@/api/shop"
import { Modal, ModalActions, Spinner } from "@/pages/admin/components/common"
import {
  ClientPickerField,
  type ClientPickerSelection,
} from "@/components/inventory/ClientPickerField"
import { shopErrorDetail } from "@/pages/operations/inventory/ShopProductModal"
import { useToast } from "@/components/ui/toast"
import type { CarePlusTier, ShopDeliveryMethod, ShopOrder } from "@/types/shop"

interface ManualLineDraft {
  shop_item_id: string
  quantity: string
  care_plus_tier: CarePlusTier
}

const DEFAULT_QUICK_LABELS = [
  "In Delivery",
  "Partially Paid",
  "Ready for Pickup",
] as const

export function ManualOrderModal({
  reusableLabels = [],
  initialClient = null,
  onClose,
}: {
  reusableLabels?: string[]
  initialClient?: ClientPickerSelection | null
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: products = [] } = useQuery({
    queryKey: ["shop-items"],
    queryFn: getShopItems,
  })
  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: logistics } = useQuery({
    queryKey: ["inv-logistics", "settings"],
    queryFn: getLogisticsSettingsApi,
  })
  const deliveryOptions = (logistics?.config.delivery_options ?? []).filter((o) => o.is_active)

  const [selectedClient, setSelectedClient] = useState<ClientPickerSelection | null>(initialClient)
  const [customerName, setCustomerName] = useState(initialClient?.name ?? "")
  const [customerEmail, setCustomerEmail] = useState(initialClient?.email ?? "")
  const [customerPhone, setCustomerPhone] = useState(initialClient?.phone ?? "")
  const [orgName, setOrgName] = useState(initialClient?.organization_name ?? "")
  const [clientTrn, setClientTrn] = useState(initialClient?.trn ?? "")

  const handleSelectClient = (client: ClientPickerSelection | null) => {
    setSelectedClient(client)
    if (!client) return
    setCustomerName(client.name)
    if (client.email) setCustomerEmail(client.email)
    if (client.phone) setCustomerPhone(client.phone)
    if (client.organization_name) setOrgName(client.organization_name)
    if (client.trn) setClientTrn(client.trn)
  }
  const [deliveryMethod, setDeliveryMethod] = useState<ShopDeliveryMethod>("")
  const [isRemote, setIsRemote] = useState(false)
  const [pickupWarehouseId, setPickupWarehouseId] = useState("")

  useEffect(() => {
    if (!deliveryMethod && deliveryOptions.length > 0) {
      setDeliveryMethod(deliveryOptions[0].id)
    }
  }, [deliveryMethod, deliveryOptions])

  const selectedDeliveryOpt = deliveryOptions.find((o) => o.id === deliveryMethod)
  const isPickupMethod = selectedDeliveryOpt?.kind === "pickup" || deliveryMethod === "pickup"

  const quickLabelPool = Array.from(
    new Map(
      [...DEFAULT_QUICK_LABELS, ...reusableLabels]
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => [l.toLowerCase(), l]),
    ).values(),
  )

  const [status, setStatus] = useState<"submitted" | "processed" | "delivered">("submitted")
  const [labels, setLabels] = useState<string[]>([])
  const [labelDraft, setLabelDraft] = useState("")
  const [shippingFee, setShippingFee] = useState("")
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<ManualLineDraft[]>([
    { shop_item_id: "", quantity: "1", care_plus_tier: "none" },
  ])

  const addManualLabel = (raw: string) => {
    const clean = raw.trim()
    if (!clean) return
    setLabels((prev) =>
      prev.some((l) => l.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean],
    )
    setLabelDraft("")
  }

  const createMut = useMutation({
    mutationFn: () => {
      if (!customerName.trim()) throw new Error("Customer name is required")
      if (!customerEmail.trim()) throw new Error("Customer email is required")
      const validLines = lines.filter((l) => l.shop_item_id)
      if (validLines.length === 0) throw new Error("Select at least one shop product")

      return createManualShopOrder({
        customer_name: customerName.trim(),
        customer_email: customerEmail.trim(),
        customer_phone: customerPhone.trim() || null,
        contact_id: selectedClient?.contact_id ?? null,
        organization_id: selectedClient?.organization_id ?? null,
        organization_name: orgName.trim() || null,
        client_trn: clientTrn.trim() || null,
        delivery_method: deliveryMethod || null,
        is_remote_area: isRemote,
        pickup_warehouse_id: isPickupMethod && pickupWarehouseId ? pickupWarehouseId : null,
        status,
        labels,
        shipping_fee_aed: shippingFee.trim() !== "" ? Number(shippingFee) : null,
        customer_notes: notes.trim() || null,
        items: validLines.map((l) => ({
          shop_item_id: l.shop_item_id,
          quantity: Math.max(1, Number(l.quantity) || 1),
          care_plus_tier: l.care_plus_tier,
        })),
      })
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      toast.success(`Logged manual order ${created.order_number}`)
      onClose()
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not create manual order")),
  })

  return (
    <Modal title="Log Manual Shop Order" onClose={onClose} maxWidth="sm:max-w-2xl max-w-2xl">
      <ClientPickerField
        label="Link Existing Client or Add New"
        selected={selectedClient}
        onSelect={handleSelectClient}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Customer Name *
          </span>
          <input
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Customer Email *
          </span>
          <input
            type="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Phone / WhatsApp
          </span>
          <input
            type="text"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Organization
          </span>
          <input
            type="text"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Client TRN
          </span>
          <input
            type="text"
            value={clientTrn}
            onChange={(e) => setClientTrn(e.target.value)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Order State *
          </span>
          <select
            value={status}
            onChange={(e) =>
              setStatus(e.target.value as "submitted" | "processed" | "delivered")
            }
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          >
            <option value="submitted">Submitted</option>
            <option value="processed">Under Processing</option>
            <option value="delivered">Closed</option>
          </select>
        </label>
      </div>

      {/* Custom Order Labels */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Order Labels
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {labels.map((lbl) => (
            <span
              key={lbl}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[10px] border-[3px] border-primary text-primary bg-transparent text-xs font-bold"
            >
              {lbl}
              <button
                type="button"
                onClick={() => setLabels((prev) => prev.filter((x) => x !== lbl))}
                className="hover:text-rose-400 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                addManualLabel(labelDraft)
              }
            }}
            placeholder="Type a custom label (reusable across orders)..."
            className="flex-1 h-9 px-3 bg-background border border-border rounded-[10px] text-xs text-foreground"
          />
          <button
            type="button"
            onClick={() => addManualLabel(labelDraft)}
            className="h-9 px-3 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-bold cursor-pointer"
          >
            Add
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {quickLabelPool.filter(
            (q) => !labels.some((l) => l.toLowerCase() === q.toLowerCase()),
          ).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => addManualLabel(q)}
              className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-[11px] font-semibold text-muted-foreground hover:border-primary hover:text-primary cursor-pointer"
            >
              + {q}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Delivery Method
          </span>
          <select
            value={deliveryMethod}
            onChange={(e) => setDeliveryMethod(e.target.value as ShopDeliveryMethod)}
            className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
          >
            {deliveryOptions.length > 0 ? (
              deliveryOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))
            ) : (
              <option value="standard">Standard Delivery</option>
            )}
          </select>
        </label>
        {isPickupMethod ? (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Pickup Warehouse
            </span>
            <select
              value={pickupWarehouseId}
              onChange={(e) => setPickupWarehouseId(e.target.value)}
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
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Shipping Override AED
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              placeholder="Auto-calculated"
              value={shippingFee}
              onChange={(e) => setShippingFee(e.target.value)}
              className="h-10 px-3 bg-background border border-border rounded-[10px] text-sm text-foreground"
            />
          </label>
        )}
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={isRemote}
              onChange={(e) => setIsRemote(e.target.checked)}
              className="rounded border-border"
            />
            Remote UAE Area
          </label>
        </div>
      </div>

      <div className="flex flex-col gap-2 pt-2 border-t border-border">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            Order Lines *
          </span>
          <button
            type="button"
            onClick={() =>
              setLines((prev) => [
                ...prev,
                { shop_item_id: "", quantity: "1", care_plus_tier: "none" },
              ])
            }
            className="h-8 px-2.5 rounded-[10px] text-xs font-semibold border-[3px] border-primary/50 text-primary bg-transparent inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus size={12} /> Add Line
          </button>
        </div>
        {lines.map((ln, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2 items-center">
            <select
              value={ln.shop_item_id}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((row, i) =>
                    i === idx ? { ...row, shop_item_id: e.target.value } : row,
                  ),
                )
              }
              className="col-span-6 h-9 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
            >
              <option value="">Select product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name} ({Number(p.price_aed).toFixed(2)} AED)
                </option>
              ))}
            </select>
            <select
              value={ln.care_plus_tier}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((row, i) =>
                    i === idx
                      ? { ...row, care_plus_tier: e.target.value as CarePlusTier }
                      : row,
                  ),
                )
              }
              className="col-span-3 h-9 px-2 bg-background border border-border rounded-[10px] text-xs text-foreground"
            >
              <option value="none">No Care+</option>
              <option value="standard">Standard Care+</option>
              <option value="institutional">Institutional Care+</option>
            </select>
            <input
              type="number"
              min="1"
              value={ln.quantity}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)),
                )
              }
              className="col-span-2 h-9 px-2 bg-background border border-border rounded-[10px] text-xs text-foreground"
            />
            <button
              type="button"
              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
              className="col-span-1 h-9 px-2 rounded-[10px] border-[3px] border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent flex items-center justify-center cursor-pointer"
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Order Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-sm resize-y"
        />
      </label>

      <ModalActions
        onCancel={onClose}
        onConfirm={() => createMut.mutate()}
        loading={createMut.isPending}
        disabled={false}
        label="Create order"
      />
    </Modal>
  )
}

interface AllocationRowDraft {
  rowKey: string
  source: string // "direct" or warehouse_id
  qty: string
  kitIds: string[]
  kitSearch: string
  manualKitLabels: string
  note: string
}

function makeRowKey(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function FulfillOrderModal({
  order,
  onClose,
  onFulfilled,
}: {
  order: ShopOrder
  onClose: () => void
  onFulfilled?: (updated: ShopOrder) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: options, isLoading } = useQuery({
    queryKey: ["shop-order-fulfillment-options", order.id],
    queryFn: () => getShopOrderFulfillmentOptions(order.id),
  })

  const [drafts, setDrafts] = useState<Record<string, AllocationRowDraft[]>>({})
  const [seeded, setSeeded] = useState(false)
  const [notes, setNotes] = useState("")

  useEffect(() => {
    if (!options || seeded) return
    const next: Record<string, AllocationRowDraft[]> = {}
    for (const ln of options.lines) {
      if (ln.remaining_qty <= 0) {
        next[ln.order_item_id] = []
        continue
      }
      if (ln.product_type === "kit" && ln.is_linked) {
        const bestWh = [...ln.warehouse_kits].sort((a, b) => b.kits.length - a.kits.length)[0]
        if (bestWh && bestWh.kits.length > 0) {
          const autoPick = bestWh.kits.slice(0, ln.remaining_qty).map((k) => k.id)
          next[ln.order_item_id] = [
            {
              rowKey: makeRowKey(),
              source: bestWh.warehouse_id,
              qty: String(autoPick.length),
              kitIds: autoPick,
              kitSearch: "",
              manualKitLabels: "",
              note: "",
            },
          ]
        } else {
          next[ln.order_item_id] = [
            {
              rowKey: makeRowKey(),
              source: "direct",
              qty: String(ln.remaining_qty),
              kitIds: [],
              kitSearch: "",
              manualKitLabels: "",
              note: "",
            },
          ]
        }
      } else if (ln.is_linked && ln.warehouse_stock.length > 0) {
        const bestWh = [...ln.warehouse_stock].sort((a, b) => b.available_qty - a.available_qty)[0]
        if (bestWh && bestWh.available_qty > 0) {
          const take = Math.min(bestWh.available_qty, ln.remaining_qty)
          next[ln.order_item_id] = [
            {
              rowKey: makeRowKey(),
              source: bestWh.warehouse_id,
              qty: String(take),
              kitIds: [],
              kitSearch: "",
              manualKitLabels: "",
              note: "",
            },
          ]
        } else {
          next[ln.order_item_id] = [
            {
              rowKey: makeRowKey(),
              source: "direct",
              qty: String(ln.remaining_qty),
              kitIds: [],
              kitSearch: "",
              manualKitLabels: "",
              note: "",
            },
          ]
        }
      } else {
        next[ln.order_item_id] = [
          {
            rowKey: makeRowKey(),
            source: "direct",
            qty: String(ln.remaining_qty),
            kitIds: [],
            kitSearch: "",
            manualKitLabels: "",
            note: "",
          },
        ]
      }
    }
    setDrafts(next)
    setSeeded(true)
  }, [options, seeded])

  const updateRow = (
    orderItemId: string,
    rowKey: string,
    patch: Partial<AllocationRowDraft>,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [orderItemId]: (prev[orderItemId] ?? []).map((r) =>
        r.rowKey === rowKey ? { ...r, ...patch } : r,
      ),
    }))
  }

  const addSplitRow = (orderItemId: string, remaining: number) => {
    setDrafts((prev) => ({
      ...prev,
      [orderItemId]: [
        ...(prev[orderItemId] ?? []),
        {
          rowKey: makeRowKey(),
          source: "direct",
          qty: String(Math.max(1, remaining)),
          kitIds: [],
          kitSearch: "",
          manualKitLabels: "",
          note: "",
        },
      ],
    }))
  }

  const removeSplitRow = (orderItemId: string, rowKey: string) => {
    setDrafts((prev) => ({
      ...prev,
      [orderItemId]: (prev[orderItemId] ?? []).filter((r) => r.rowKey !== rowKey),
    }))
  }

  const fulfillMut = useMutation({
    mutationFn: () => {
      if (!options) throw new Error("Fulfillment options not loaded")
      const payloadLines: Array<{
        order_item_id: string
        allocations: Array<{
          source_type: "warehouse" | "direct"
          warehouse_id?: string | null
          qty: number
          kit_ids?: string[]
          manual_kit_labels?: string[]
          note?: string | null
        }>
      }> = []

      for (const ln of options.lines) {
        if (ln.remaining_qty <= 0) continue
        const rows = drafts[ln.order_item_id] ?? []
        const allocs: Array<{
          source_type: "warehouse" | "direct"
          warehouse_id?: string | null
          qty: number
          kit_ids?: string[]
          manual_kit_labels?: string[]
          note?: string | null
        }> = []

        let lineSum = 0
        for (const r of rows) {
          const isKitWh = ln.product_type === "kit" && ln.is_linked && r.source !== "direct"
          const qty = isKitWh ? r.kitIds.length : Math.max(0, Math.floor(Number(r.qty) || 0))
          if (qty <= 0) continue

          if (r.source === "direct") {
            const manualLabels = r.manualKitLabels
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
            allocs.push({
              source_type: "direct",
              warehouse_id: null,
              qty,
              kit_ids: [],
              manual_kit_labels: manualLabels,
              note: r.note.trim() || null,
            })
          } else {
            allocs.push({
              source_type: "warehouse",
              warehouse_id: r.source,
              qty,
              kit_ids: isKitWh ? r.kitIds : [],
              manual_kit_labels: [],
              note: r.note.trim() || null,
            })
          }
          lineSum += qty
        }

        if (lineSum > ln.remaining_qty) {
          throw new Error(
            `Allocated ${lineSum} for "${ln.item_name}", but only ${ln.remaining_qty} remaining`,
          )
        }
        if (allocs.length > 0) {
          payloadLines.push({ order_item_id: ln.order_item_id, allocations: allocs })
        }
      }

      if (payloadLines.length === 0) {
        throw new Error("Add at least one warehouse or direct fulfillment quantity to record")
      }

      return fulfillShopOrder(order.id, {
        notes: notes.trim() || null,
        lines: payloadLines,
      })
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["shop-orders"] })
      qc.invalidateQueries({ queryKey: ["shop-items"] })
      qc.invalidateQueries({ queryKey: ["shop-movements"] })
      qc.invalidateQueries({ queryKey: ["inv-kits"] })
      qc.invalidateQueries({ queryKey: ["inv-stock"] })
      qc.invalidateQueries({ queryKey: ["shop-order-fulfillment-options", order.id] })
      toast.success(`Fulfillment recorded for ${updated.order_number}`)
      onFulfilled?.(updated)
      onClose()
    },
    onError: (e) => toast.error(shopErrorDetail(e, "Could not record fulfillment")),
  })

  const totalPendingLines = (options?.lines ?? []).filter((l) => l.remaining_qty > 0)

  return (
    <Modal
      title={`Record Fulfillment — ${order.order_number}`}
      onClose={onClose}
      maxWidth="sm:max-w-3xl max-w-3xl"
    >
      {isLoading || !options ? (
        <div className="py-10 flex justify-center">
          <Spinner />
        </div>
      ) : totalPendingLines.length === 0 ? (
        <div className="rounded-[10px] border border-green-600/40 bg-background p-4 text-xs text-green-700 dark:text-green-400 font-semibold">
          All items on this order are already fully fulfilled.
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Split each item across warehouses (deducts live stock) or choose{" "}
            <span className="font-semibold text-foreground">Direct / External</span> when fulfilled
            outside warehouse stock. You can also record partial fills and finish the rest later.
          </p>

          {options.lines.map((ln) => {
            const rows = drafts[ln.order_item_id] ?? []
            const allocatedNow = rows.reduce((sum, r) => {
              const isKitWh = ln.product_type === "kit" && ln.is_linked && r.source !== "direct"
              return sum + (isKitWh ? r.kitIds.length : Math.max(0, Math.floor(Number(r.qty) || 0)))
            }, 0)
            const stillUnallocated = ln.remaining_qty - allocatedNow
            const allSelectedKitsOnLine = new Set(rows.flatMap((r) => r.kitIds))

            if (ln.remaining_qty <= 0) {
              return (
                <div
                  key={ln.order_item_id}
                  className="rounded-[10px] border border-border bg-background/60 p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-foreground">{ln.item_name}</span>
                  <span className="px-2 py-0.5 rounded-[10px] border-[3px] border-green-600/50 bg-transparent text-green-700 dark:text-green-400 font-bold">
                    {ln.filled_qty} / {ln.quantity} Filled
                  </span>
                </div>
              )
            }

            return (
              <div
                key={ln.order_item_id}
                className="rounded-[10px] border border-border bg-background p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-foreground">{ln.item_name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Ordered: {ln.quantity} | Already filled: {ln.filled_qty} | Remaining:{" "}
                      <span className="font-bold text-foreground">{ln.remaining_qty}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-[10px] border-[3px] bg-transparent text-xs font-bold ${
                        stillUnallocated < 0
                          ? "border-rose-500 text-rose-500"
                          : stillUnallocated === 0
                            ? "border-green-600/60 text-green-700 dark:text-green-400"
                            : "border-primary/60 text-primary"
                      }`}
                    >
                      {stillUnallocated < 0
                        ? `Over by ${Math.abs(stillUnallocated)}`
                        : stillUnallocated === 0
                          ? "Full remaining covered"
                          : `${stillUnallocated} left to assign`}
                    </span>
                    <button
                      type="button"
                      onClick={() => addSplitRow(ln.order_item_id, Math.max(1, stillUnallocated))}
                      className="h-7 px-2.5 rounded-[10px] border-[3px] border-primary/60 bg-transparent text-primary text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={11} /> Add Split
                    </button>
                  </div>
                </div>

                {/* Live stock overview chips — only warehouses holding stock */}
                {(() => {
                  const stockedKits = ln.warehouse_kits.filter((wk) => wk.kits.length > 0)
                  const stockedItems = ln.warehouse_stock.filter((ws) => ws.available_qty > 0)
                  if (ln.is_linked && ln.product_type === "kit" && stockedKits.length > 0) {
                    return (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {stockedKits.map((wk) => (
                          <span
                            key={wk.warehouse_id}
                            className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-muted-foreground"
                          >
                            {wk.warehouse_name}:{" "}
                            <span className="font-bold text-foreground">
                              {wk.kits.length} ready kit{wk.kits.length === 1 ? "" : "s"}
                            </span>
                          </span>
                        ))}
                      </div>
                    )
                  }
                  if (ln.is_linked && ln.product_type !== "kit" && stockedItems.length > 0) {
                    return (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {stockedItems.map((ws) => (
                          <span
                            key={ws.warehouse_id}
                            className="px-2 py-0.5 rounded-[10px] border-[3px] border-border bg-transparent text-muted-foreground"
                          >
                            {ws.warehouse_name}:{" "}
                            <span className="font-bold text-foreground">
                              {ws.available_qty} in stock
                            </span>
                          </span>
                        ))}
                      </div>
                    )
                  }
                  return (
                    <p className="text-[11px] text-muted-foreground">
                      {ln.is_linked
                        ? "No warehouse currently holds available stock for this item — use Direct / External."
                        : "Not linked to an inventory catalog item yet — use Direct / External or link it in Shop Catalog."}
                    </p>
                  )
                })()}

                <div className="space-y-2.5">
                  {rows.map((r) => {
                    const isKitWh =
                      ln.product_type === "kit" && ln.is_linked && r.source !== "direct"
                    const whKits =
                      ln.warehouse_kits.find((wk) => wk.warehouse_id === r.source)?.kits ?? []
                    const filteredKits = whKits.filter(
                      (k) =>
                        !r.kitSearch.trim() ||
                        k.label.toLowerCase().includes(r.kitSearch.trim().toLowerCase()),
                    )
                    const whStockAvail =
                      ln.warehouse_stock.find((ws) => ws.warehouse_id === r.source)
                        ?.available_qty ?? null

                    return (
                      <div
                        key={r.rowKey}
                        className="rounded-[10px] border border-border bg-card p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <label className="sm:col-span-6 flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Source
                            </span>
                            <select
                              value={r.source}
                              onChange={(e) => {
                                const nextSrc = e.target.value
                                updateRow(ln.order_item_id, r.rowKey, {
                                  source: nextSrc,
                                  kitIds: [],
                                  kitSearch: "",
                                })
                              }}
                              className="h-9 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                            >
                              {ln.is_linked &&
                                (ln.product_type === "kit"
                                  ? ln.warehouse_kits
                                      .filter((wk) => wk.kits.length > 0)
                                      .map((wk) => (
                                        <option key={wk.warehouse_id} value={wk.warehouse_id}>
                                          {wk.warehouse_name} ({wk.kits.length} ready kit
                                          {wk.kits.length === 1 ? "" : "s"})
                                        </option>
                                      ))
                                  : ln.warehouse_stock
                                      .filter((ws) => ws.available_qty > 0)
                                      .map((ws) => (
                                        <option key={ws.warehouse_id} value={ws.warehouse_id}>
                                          {ws.warehouse_name} ({ws.available_qty} in stock)
                                        </option>
                                      )))}
                              <option value="direct">
                                Direct / External (no warehouse deduction)
                              </option>
                            </select>
                          </label>

                          {!isKitWh ? (
                            <label className="sm:col-span-2 flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Qty
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={
                                  r.source !== "direct" && whStockAvail !== null
                                    ? Math.min(ln.remaining_qty, whStockAvail)
                                    : ln.remaining_qty
                                }
                                value={r.qty}
                                onChange={(e) =>
                                  updateRow(ln.order_item_id, r.rowKey, { qty: e.target.value })
                                }
                                className="h-9 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                              />
                            </label>
                          ) : (
                            <div className="sm:col-span-2 flex flex-col gap-1">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Kits Picked
                              </span>
                              <div className="h-9 px-2.5 rounded-[10px] border border-border bg-background flex items-center text-xs font-bold text-primary">
                                {r.kitIds.length}
                              </div>
                            </div>
                          )}

                          <label className="sm:col-span-3 flex flex-col gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Note
                            </span>
                            <input
                              type="text"
                              value={r.note}
                              onChange={(e) =>
                                updateRow(ln.order_item_id, r.rowKey, { note: e.target.value })
                              }
                              placeholder={
                                r.source === "direct" ? "e.g. direct supplier" : "Shelf / note"
                              }
                              className="h-9 px-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                            />
                          </label>

                          <div className="sm:col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => removeSplitRow(ln.order_item_id, r.rowKey)}
                              aria-label="Remove split row"
                              className="h-9 w-9 rounded-[10px] border-[3px] border-rose-600/50 text-rose-700 dark:text-rose-400 bg-transparent flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* Kit serial picker when pulling a kit line from a warehouse */}
                        {isKitWh && (
                          <div className="pt-2 border-t border-border space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="relative flex-1 min-w-[160px] max-w-xs">
                                <Search
                                  size={12}
                                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                                />
                                <input
                                  type="text"
                                  value={r.kitSearch}
                                  onChange={(e) =>
                                    updateRow(ln.order_item_id, r.rowKey, {
                                      kitSearch: e.target.value,
                                    })
                                  }
                                  placeholder="Search kit ID / serial..."
                                  className="w-full h-8 pl-7 pr-2.5 bg-background border border-border rounded-[10px] text-xs text-foreground"
                                />
                              </div>
                              {whKits.length > 0 && stillUnallocated > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const availableForRow = whKits
                                      .filter(
                                        (k) =>
                                          r.kitIds.includes(k.id) ||
                                          !allSelectedKitsOnLine.has(k.id),
                                      )
                                      .slice(0, r.kitIds.length + stillUnallocated)
                                      .map((k) => k.id)
                                    updateRow(ln.order_item_id, r.rowKey, {
                                      kitIds: availableForRow,
                                      qty: String(availableForRow.length),
                                    })
                                  }}
                                  className="h-8 px-2.5 rounded-[10px] border-[3px] border-primary/50 bg-transparent text-primary text-[11px] font-bold cursor-pointer"
                                >
                                  Auto-pick remaining
                                </button>
                              )}
                            </div>

                            {filteredKits.length === 0 ? (
                              <p className="text-xs text-muted-foreground">
                                No complete unbooked kits available in this warehouse. Switch
                                warehouse or use Direct / External.
                              </p>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                                {filteredKits.map((k) => {
                                  const pickedHere = r.kitIds.includes(k.id)
                                  const pickedElsewhere =
                                    !pickedHere && allSelectedKitsOnLine.has(k.id)
                                  return (
                                    <button
                                      key={k.id}
                                      type="button"
                                      disabled={pickedElsewhere}
                                      onClick={() => {
                                        const nextIds = pickedHere
                                          ? r.kitIds.filter((id) => id !== k.id)
                                          : [...r.kitIds, k.id]
                                        updateRow(ln.order_item_id, r.rowKey, {
                                          kitIds: nextIds,
                                          qty: String(nextIds.length),
                                        })
                                      }}
                                      className={`px-2.5 py-1 rounded-[10px] text-xs font-mono font-semibold border-[3px] bg-transparent inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                        pickedHere
                                          ? "border-primary text-primary"
                                          : "border-border text-muted-foreground hover:border-foreground/50"
                                      }`}
                                    >
                                      {pickedHere && <Check size={11} />}
                                      {k.label}
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Optional manual kit serials when fulfilling a kit line directly */}
                        {ln.product_type === "kit" && r.source === "direct" && (
                          <label className="flex flex-col gap-1 pt-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                              Kit Serials / IDs (comma separated)
                            </span>
                            <input
                              type="text"
                              value={r.manualKitLabels}
                              onChange={(e) =>
                                updateRow(ln.order_item_id, r.rowKey, {
                                  manualKitLabels: e.target.value,
                                })
                              }
                              placeholder="e.g. SP-MPKIT-0041, SP-MPKIT-0042"
                              className="h-8 px-2.5 bg-background border border-border rounded-[10px] text-xs font-mono text-foreground"
                            />
                          </label>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Fulfillment Summary Note
            </span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Packing or handover remarks"
              className="w-full px-3 py-2 border border-border bg-background text-foreground rounded-[10px] text-xs resize-y"
            />
          </label>
        </div>
      )}

      <ModalActions
        onCancel={onClose}
        onConfirm={() => fulfillMut.mutate()}
        loading={fulfillMut.isPending}
        disabled={isLoading || totalPendingLines.length === 0}
        label="Save Fulfillment"
      />
    </Modal>
  )
}

export function OrderQrModal({
  order,
  onClose,
}: {
  order: ShopOrder
  onClose: () => void
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("")

  useEffect(() => {
    let active = true
    QRCode.toDataURL(order.order_number, {
      width: 320,
      margin: 2,
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [order.order_number])

  const handleDownload = () => {
    if (!qrDataUrl) return
    const a = document.createElement("a")
    a.href = qrDataUrl
    a.download = `${order.order_number}-qr.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  const handlePrint = () => {
    if (!qrDataUrl) return
    const win = window.open("", "_blank", "width=420,height=480")
    if (!win) return
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${order.order_number} QR Label</title>
          <style>
            body { font-family: Arial, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px; margin: 0; color: #000; }
            .card { border: 2px solid #000; border-radius: 10px; padding: 20px 28px; text-align: center; }
            .brand { font-size: 11px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 8px; }
            img { width: 220px; height: 220px; display: block; margin: 0 auto; }
            .code { font-family: monospace; font-size: 20px; font-weight: 700; margin-top: 10px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="brand">SpacePoint Ground Station</div>
            <img src="${qrDataUrl}" alt="${order.order_number}" />
            <div class="code">${order.order_number}</div>
          </div>
          <script>window.onload = function() { window.print(); }</script>
        </body>
      </html>
    `)
    win.document.close()
  }

  return (
    <Modal title={`Order QR — ${order.order_number}`} onClose={onClose} maxWidth="max-w-sm">
      <div className="flex flex-col items-center gap-4 py-2">
        <div className="rounded-[10px] border-[3px] border-border bg-white p-4 flex flex-col items-center gap-2">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for ${order.order_number}`}
              className="w-52 h-52 object-contain"
            />
          ) : (
            <div className="w-52 h-52 flex items-center justify-center">
              <Spinner />
            </div>
          )}
          <div className="font-mono text-base font-bold text-black">{order.order_number}</div>
        </div>

        <div className="flex items-center gap-2.5 w-full">
          <button
            type="button"
            disabled={!qrDataUrl}
            onClick={handleDownload}
            className="flex-1 h-9 px-3 rounded-[10px] border-[3px] border-primary bg-transparent text-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download size={13} /> Download PNG
          </button>
          <button
            type="button"
            disabled={!qrDataUrl}
            onClick={handlePrint}
            className="flex-1 h-9 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Printer size={13} /> Print Label
          </button>
        </div>
      </div>
    </Modal>
  )
}
