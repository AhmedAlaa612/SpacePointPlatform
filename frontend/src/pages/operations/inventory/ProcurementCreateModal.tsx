import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  X,
} from "lucide-react"
import {
  checkProcurementEligibilityApi,
  createProcurementRequestApi,
  downloadProcurementTemplateApi,
  getFulfilmentQueueApi,
  getItemCategoriesApi,
  getItemsApi,
  getItemVendorsApi,
  getVendorsApi,
  getWarehousesApi,
  parseProcurementXlsxApi,
  resubmitProcurementRequestApi,
  updateProcurementRequestApi,
} from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import { VendorFormModal } from "@/pages/operations/inventory/Vendors"
import { ItemModal } from "@/pages/operations/inventory/Catalog"
import type {
  ProcurementEligibilityResult,
  ProcurementFulfillmentMode,
  ProcurementLineInput,
  ProcurementPriority,
  ProcurementRequestDetail,
  ProcurementRequestType,
} from "@/types/inventory"
import { cn } from "@/lib/utils"

interface DraftLine {
  key: string
  item_id: string
  is_new_item: boolean
  item_name: string
  proposed_category: string
  specification: string
  quantity: string
  estimated_unit_price_aed: string
  vendor_id: string
  product_url: string
}

function makeEmptyLine(): DraftLine {
  return {
    key: Math.random().toString(36).slice(2),
    item_id: "",
    is_new_item: false,
    item_name: "",
    proposed_category: "other",
    specification: "",
    quantity: "1",
    estimated_unit_price_aed: "",
    vendor_id: "",
    product_url: "",
  }
}

function extractError(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export function ProcurementCreateModal({
  request,
  mode = "create",
  initialWarehouseId,
  initialItemId,
  initialQty,
  initialKitId,
  onClose,
  onSaved,
}: {
  request?: ProcurementRequestDetail | null
  mode?: "create" | "edit" | "resubmit"
  initialWarehouseId?: string
  initialItemId?: string
  initialQty?: number
  initialKitId?: string
  onClose: () => void
  onSaved?: (detail: ProcurementRequestDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: items = [] } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
  })
  const { data: vendors = [] } = useQuery({
    queryKey: ["inv-vendors", "", "", true],
    queryFn: () => getVendorsApi({ active_only: true }),
  })
  const { data: categories = [] } = useQuery({
    queryKey: ["inv-categories"],
    queryFn: () => getItemCategoriesApi(),
  })
  const { data: fulfilmentQueue = [] } = useQuery({
    queryKey: ["inv-fulfilment", ""],
    queryFn: () => getFulfilmentQueueApi(),
    enabled: !!initialKitId && mode === "create",
  })

  const [title, setTitle] = useState(request?.title ?? "")
  const requestType: ProcurementRequestType = request?.request_type ?? "inventory"
  const [targetWarehouseId, setTargetWarehouseId] = useState(
    request?.target_warehouse_id ?? initialWarehouseId ?? "",
  )
  const [priority, setPriority] = useState<ProcurementPriority>(request?.priority ?? "medium")
  const [neededBy, setNeededBy] = useState(request?.needed_by ?? "")
  const [deliveryLocation, setDeliveryLocation] = useState(request?.delivery_location ?? "")
  const [fulfillmentMode, setFulfillmentMode] = useState<ProcurementFulfillmentMode>(
    request?.fulfillment_mode ?? "team",
  )
  const [paymentProofUrl, setPaymentProofUrl] = useState(request?.payment_proof_url ?? "")
  const [justification, setJustification] = useState(request?.justification ?? "")
  const [optionsConsidered, setOptionsConsidered] = useState(request?.options_considered ?? "")
  const [resubmitNote, setResubmitNote] = useState("")
  const [error, setError] = useState("")
  const [vendorModalLineKey, setVendorModalLineKey] = useState<string | null>(null)
  const [itemModalLineKey, setItemModalLineKey] = useState<string | null>(null)

  const [lines, setLines] = useState<DraftLine[]>(() => {
    if (request && request.items.length > 0) {
      return request.items.map((ln) => ({
        key: ln.id,
        item_id: ln.item_id ?? "",
        is_new_item: ln.is_new_item,
        item_name: ln.item_name,
        proposed_category: ln.proposed_category ?? "other",
        specification: ln.specification ?? "",
        quantity: String(ln.quantity),
        estimated_unit_price_aed:
          ln.estimated_unit_price_aed != null ? String(ln.estimated_unit_price_aed) : "",
        vendor_id: ln.vendor_id ?? "",
        product_url: ln.product_url ?? "",
      }))
    }
    return [makeEmptyLine()]
  })

  const [prefillDone, setPrefillDone] = useState(mode !== "create")

  // Prefill single item shortcut (from Dashboard below-expected)
  useEffect(() => {
    if (prefillDone || !initialItemId || items.length === 0) return
    const found = items.find((i) => i.id === initialItemId)
    if (!found) return
    const qtyStr = String(initialQty && initialQty > 0 ? initialQty : 1)
    setTitle(`Restock ${found.name}`)
    setJustification("Below expected warehouse par level")
    setLines([
      {
        ...makeEmptyLine(),
        item_id: found.id,
        item_name: found.name,
        proposed_category: found.category,
        quantity: qtyStr,
      },
    ])
    setPrefillDone(true)
    void getItemVendorsApi(found.id).then((vlist) => {
      const pref = vlist.find((v) => v.is_preferred) ?? vlist[0]
      if (!pref) return
      setLines((prev) =>
        prev.map((ln) =>
          ln.item_id === found.id
            ? {
                ...ln,
                vendor_id: pref.vendor_id,
                estimated_unit_price_aed: String(pref.unit_price_aed),
                product_url: pref.product_url ?? "",
              }
            : ln,
        ),
      )
    })
  }, [initialItemId, initialQty, items, prefillDone])

  // Prefill kit shortages shortcut (from Fulfilment page)
  useEffect(() => {
    if (prefillDone || !initialKitId || fulfilmentQueue.length === 0) return
    const kit = fulfilmentQueue.find((k) => k.kit_id === initialKitId)
    if (!kit) return
    const missing = kit.shortages.filter((s) => s.short_by > s.available)
    const targetList = missing.length > 0 ? missing : kit.shortages
    setTitle(`Parts for ${kit.label}`)
    setTargetWarehouseId(kit.warehouse_id)
    setJustification(`Replenish missing kit parts for ${kit.label} (${kit.template_name})`)
    setLines(
      targetList.map((s) => ({
        ...makeEmptyLine(),
        item_id: s.item_id,
        item_name: s.item_name,
        quantity: String(Math.max(1, s.short_by - s.available)),
      })),
    )
    setPrefillDone(true)
  }, [initialKitId, fulfilmentQueue, prefillDone])

  // Default first warehouse for inventory requests
  useEffect(() => {
    if (requestType === "inventory" && !targetWarehouseId && warehouses.length > 0 && mode === "create") {
      setTargetWarehouseId(warehouses[0].id)
    }
  }, [requestType, targetWarehouseId, warehouses, mode])

  const payloadLines: ProcurementLineInput[] = useMemo(() => {
    const out: ProcurementLineInput[] = []
    for (const ln of lines) {
      const q = Math.trunc(Number(ln.quantity))
      const name = ln.item_name.trim()
      if (!name || !Number.isFinite(q) || q < 1) continue
      const priceStr = ln.estimated_unit_price_aed.trim()
      const price = priceStr !== "" && Number.isFinite(Number(priceStr)) ? Number(priceStr) : null
      out.push({
        item_id: ln.is_new_item || !ln.item_id ? null : ln.item_id,
        is_new_item: ln.is_new_item || !ln.item_id,
        item_name: name,
        proposed_category: ln.proposed_category || "other",
        specification: ln.specification.trim() || null,
        quantity: q,
        estimated_unit_price_aed: price,
        vendor_id: ln.vendor_id || null,
        product_url: ln.product_url.trim() || null,
      })
    }
    return out
  }, [lines])

  const estimatedTotal = useMemo(() => {
    return payloadLines.reduce((sum, ln) => {
      return sum + (ln.estimated_unit_price_aed ?? 0) * ln.quantity
    }, 0)
  }, [payloadLines])

  const [eligibility, setEligibility] = useState<ProcurementEligibilityResult | null>(null)
  useEffect(() => {
    if (payloadLines.length === 0) {
      setEligibility(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void checkProcurementEligibilityApi({
        request_type: requestType,
        target_warehouse_id: requestType === "inventory" ? targetWarehouseId || null : null,
        lines: payloadLines,
        exclude_request_id: request?.id ?? null,
      })
        .then((res) => {
          if (!cancelled) setEligibility(res)
        })
        .catch(() => {
          if (!cancelled) setEligibility(null)
        })
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [requestType, targetWarehouseId, payloadLines, request?.id])

  const handleSelectItem = async (lineKey: string, itemId: string) => {
    if (itemId === "__new__") {
      setItemModalLineKey(lineKey)
      return
    }
    const catItem = items.find((i) => i.id === itemId)
    setLines((prev) =>
      prev.map((ln) =>
        ln.key === lineKey
          ? {
              ...ln,
              item_id: itemId,
              is_new_item: false,
              item_name: catItem?.name ?? "",
              proposed_category: catItem?.category ?? "other",
            }
          : ln,
      ),
    )
    if (!itemId) return
    try {
      const vlist = await getItemVendorsApi(itemId)
      const pref = vlist.find((v) => v.is_preferred) ?? vlist[0]
      if (!pref) return
      setLines((prev) =>
        prev.map((ln) =>
          ln.key === lineKey && ln.item_id === itemId
            ? {
                ...ln,
                vendor_id: pref.vendor_id,
                estimated_unit_price_aed: String(pref.unit_price_aed),
                product_url: pref.product_url ?? ln.product_url,
              }
            : ln,
        ),
      )
    } catch {
      // Ignore lookup failures
    }
  }

  const parseExcelMut = useMutation({
    mutationFn: (file: File) => parseProcurementXlsxApi(file),
    onSuccess: (res) => {
      const imported: DraftLine[] = res.rows
        .filter((r) => r.status !== "error" && r.quantity)
        .map((r) => ({
          key: Math.random().toString(36).slice(2),
          item_id: r.item_id ?? "",
          is_new_item: r.is_new_item,
          item_name: r.item_name,
          proposed_category: r.proposed_category ?? "other",
          specification: r.specification ?? "",
          quantity: String(r.quantity ?? 1),
          estimated_unit_price_aed:
            r.estimated_unit_price_aed != null ? String(r.estimated_unit_price_aed) : "",
          vendor_id: r.vendor_id ?? "",
          product_url: r.product_url ?? "",
        }))
      if (imported.length === 0) {
        setError("No valid line items found in spreadsheet")
        return
      }
      setLines(imported)
      toast.success(
        `Loaded ${imported.length} line(s) (${res.new_item_count} proposed new)`,
      )
    },
    onError: (err) => setError(extractError(err, "Could not read Excel sheet")),
  })

  const saveMut = useMutation({
    mutationFn: () => {
      if (title.trim().length < 2) throw new Error("Request title is required")
      if (requestType === "inventory" && !targetWarehouseId) {
        throw new Error("Select a target warehouse for inventory requests")
      }
      if (payloadLines.length === 0) {
        throw new Error("Add at least one valid line item")
      }
      const body = {
        title: title.trim(),
        request_type: requestType,
        category: request?.category ?? null,
        department: request?.department ?? null,
        priority,
        target_warehouse_id: requestType === "inventory" ? targetWarehouseId : null,
        delivery_location: deliveryLocation.trim() || null,
        needed_by: neededBy || null,
        justification: justification.trim() || null,
        options_considered: optionsConsidered.trim() || null,
        fulfillment_mode: fulfillmentMode,
        payment_proof_url: paymentProofUrl.trim() || null,
        lines: payloadLines,
      }
      if (mode === "edit" && request) {
        return updateProcurementRequestApi({ id: request.id, ...body })
      }
      if (mode === "resubmit" && request) {
        return resubmitProcurementRequestApi({
          id: request.id,
          note: resubmitNote.trim() || null,
          ...body,
        })
      }
      return createProcurementRequestApi(body)
    },
    onSuccess: (detail) => {
      qc.invalidateQueries({ queryKey: ["inv-procurement"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      toast.success(
        detail.auto_approved
          ? `${detail.request_number} auto-approved (within par level)`
          : mode === "resubmit"
            ? `${detail.request_number} resubmitted`
            : `${detail.request_number} submitted`,
      )
      onSaved?.(detail)
      onClose()
    },
    onError: (err) => setError(extractError(err, "Could not save request")),
  })

  const modalTitle =
    mode === "edit" && request
      ? `Edit ${request.request_number}`
      : mode === "resubmit" && request
        ? `Update & Resubmit ${request.request_number}`
        : "New Procurement Request"

  return (
    <>
    <Modal title={modalTitle} onClose={onClose} maxWidth="sm:max-w-5xl max-w-5xl">
      <div className="flex flex-col gap-5">
        {/* Top utility bar: Excel shopping-list prefill & live eligibility pill */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => downloadProcurementTemplateApi()}
              className="inline-flex items-center gap-1.5 h-9 px-3 border border-border bg-background text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer"
            >
              <Download size={14} /> Excel Template
            </button>
            <label className="inline-flex items-center gap-1.5 h-9 px-3 border border-border bg-background text-foreground text-xs font-semibold rounded-[10px] hover:bg-muted cursor-pointer">
              <FileSpreadsheet size={14} className="text-primary" />
              <span>{parseExcelMut.isPending ? "Reading..." : "Load Lines from .xlsx"}</span>
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) parseExcelMut.mutate(f)
                  e.target.value = ""
                }}
              />
            </label>
          </div>

          {eligibility && (
            <div
              className={cn(
                "inline-flex items-center px-3 py-1.5 rounded-[10px] text-xs font-semibold border",
                eligibility.eligible
                  ? "bg-green-600/10 text-green-700 dark:text-green-400 border-green-600/25"
                  : "bg-primary/10 text-primary border-primary/25",
              )}
            >
              <span>
                {eligibility.eligible
                  ? "Auto-Approved (Within Par)"
                  : "Approval Required"}
              </span>
            </div>
          )}
        </div>

        {/* Basic info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Request Title *" className="sm:col-span-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. 10 ESD Gloves & IMU Sensors for SatKit Batch"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>

          <Field label={requestType === "inventory" ? "Target Warehouse *" : "Target Warehouse"}>
            <select
              value={requestType === "inventory" ? targetWarehouseId : ""}
              onChange={(e) => setTargetWarehouseId(e.target.value)}
              disabled={requestType !== "inventory"}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary disabled:opacity-50"
            >
              <option value="">{requestType === "inventory" ? "Select warehouse" : "Not applicable"}</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.location_name ? `${w.location_name} — ${w.name}` : w.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Priority">
            <div className="grid grid-cols-3 gap-1.5 h-10">
              {(["low", "medium", "high"] as ProcurementPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={cn(
                    "h-10 rounded-[10px] border text-xs font-semibold capitalize cursor-pointer transition-colors",
                    priority === p
                      ? p === "high"
                        ? "border-rose-600/40 bg-rose-600/10 text-rose-700 dark:text-rose-400"
                        : p === "medium"
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-foreground bg-muted text-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Deadline Needed">
            <input
              type="date"
              value={neededBy}
              onChange={(e) => setNeededBy(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        {/* Item Lines Table */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Item Details
            </span>
            <span className="text-sm font-bold text-primary tabular-nums">
              Estimated Total: AED {estimatedTotal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="overflow-x-auto border border-border rounded-[10px]">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-semibold">Item *</th>
                  <th className="px-3 py-2 font-semibold">Spec / Model</th>
                  <th className="px-3 py-2 font-semibold text-right">Qty *</th>
                  <th className="px-3 py-2 font-semibold text-right">Est. AED</th>
                  <th className="px-3 py-2 font-semibold">Vendor</th>
                  <th className="px-3 py-2 font-semibold">Link</th>
                  <th className="px-3 py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((ln) => (
                  <tr key={ln.key} className="align-top">
                    <td className="px-3 py-2 min-w-[230px]">
                      {ln.is_new_item ? (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-1">
                            <input
                              value={ln.item_name}
                              onChange={(e) =>
                                setLines((prev) =>
                                  prev.map((row) =>
                                    row.key === ln.key ? { ...row, item_name: e.target.value } : row,
                                  ),
                                )
                              }
                              placeholder="New item name..."
                              className="w-full h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
                            />
                            <button
                              type="button"
                              title="Select from catalogue instead"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((row) =>
                                    row.key === ln.key
                                      ? { ...row, is_new_item: false, item_id: "", item_name: "" }
                                      : row,
                                  ),
                                )
                              }
                              className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border border-border text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                            >
                              <X size={14} />
                            </button>
                          </div>
                          <select
                            value={ln.proposed_category}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((row) =>
                                  row.key === ln.key
                                    ? { ...row, proposed_category: e.target.value }
                                    : row,
                                ),
                              )
                            }
                            className="w-full h-8 px-2 border border-border bg-background text-muted-foreground rounded-[10px] text-xs"
                          >
                            {categories.length > 0 ? (
                              categories.map((c) => (
                                <option key={c.id} value={c.name}>
                                  Category: {c.name}
                                </option>
                              ))
                            ) : (
                              <>
                                <option value="sensor">Category: sensor</option>
                                <option value="board">Category: board</option>
                                <option value="tool">Category: tool</option>
                                <option value="mechanical">Category: mechanical</option>
                                <option value="merch">Category: merch</option>
                                <option value="other">Category: other</option>
                              </>
                            )}
                          </select>
                        </div>
                      ) : (
                        <select
                          value={ln.item_id}
                          onChange={(e) => void handleSelectItem(ln.key, e.target.value)}
                          className="w-full h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
                        >
                          <option value="">Select catalogue item...</option>
                          <option value="__new__">+ Add new item...</option>
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} ({it.category})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>

                    <td className="px-3 py-2 min-w-[140px]">
                      <input
                        value={ln.specification}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row) =>
                              row.key === ln.key ? { ...row, specification: e.target.value } : row,
                            ),
                          )
                        }
                        placeholder="Size / model"
                        className="w-full h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
                      />
                    </td>

                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={1}
                        value={ln.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row) =>
                              row.key === ln.key ? { ...row, quantity: e.target.value } : row,
                            ),
                          )
                        }
                        className="w-20 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums focus:outline-none focus:border-primary"
                      />
                    </td>

                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={ln.estimated_unit_price_aed}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row) =>
                              row.key === ln.key
                                ? { ...row, estimated_unit_price_aed: e.target.value }
                                : row,
                            ),
                          )
                        }
                        className="w-24 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums focus:outline-none focus:border-primary"
                      />
                    </td>

                    <td className="px-3 py-2 min-w-[160px]">
                      <select
                        value={ln.vendor_id}
                        onChange={(e) => {
                          if (e.target.value === "__new__") {
                            setVendorModalLineKey(ln.key)
                            return
                          }
                          setLines((prev) =>
                            prev.map((row) =>
                              row.key === ln.key ? { ...row, vendor_id: e.target.value } : row,
                            ),
                          )
                        }}
                        className="w-full h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
                      >
                        <option value="">Select vendor...</option>
                        <option value="__new__">+ Add new vendor...</option>
                        {vendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="px-3 py-2 min-w-[160px]">
                      <input
                        type="url"
                        value={ln.product_url}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row) =>
                              row.key === ln.key ? { ...row, product_url: e.target.value } : row,
                            ),
                          )
                        }
                        placeholder="https://..."
                        className="w-full h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
                      />
                    </td>

                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() =>
                          setLines((prev) => prev.filter((row) => row.key !== ln.key))
                        }
                        className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] border border-border text-rose-700 dark:text-rose-400 hover:bg-rose-600/10 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, makeEmptyLine()])}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 border border-primary/30 bg-primary/10 text-primary text-xs font-semibold rounded-[10px] hover:bg-primary/15 cursor-pointer"
            >
              <Plus size={14} /> Add Another Item
            </button>
          </div>
        </div>

        {/* Fulfillment mode & payment link */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Who Purchases?">
            <div className="grid grid-cols-2 gap-2 h-10">
              <button
                type="button"
                onClick={() => setFulfillmentMode("team")}
                className={cn(
                  "h-10 rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors",
                  fulfillmentMode === "team"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                Team to Purchase
              </button>
              <button
                type="button"
                onClick={() => setFulfillmentMode("self")}
                className={cn(
                  "h-10 rounded-[10px] border text-xs font-semibold cursor-pointer transition-colors",
                  fulfillmentMode === "self"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                Self-Purchase
              </button>
            </div>
          </Field>

          <Field label="Quote / Payment Link">
            <input
              value={paymentProofUrl}
              onChange={(e) => setPaymentProofUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>

          <Field label="Delivery Address / Location">
            <input
              value={deliveryLocation}
              onChange={(e) => setDeliveryLocation(e.target.value)}
              placeholder="SpacePoint Sharjah / Abu Dhabi..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        {/* Justification & comments */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Purpose & Justification">
            <textarea
              rows={2}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Why this order is needed and which workshop or warehouse it supports..."
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Comments">
            <textarea
              rows={2}
              value={optionsConsidered}
              onChange={(e) => setOptionsConsidered(e.target.value)}
              className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        {mode === "resubmit" && (
          <Field label="Clarification Response">
            <input
              value={resubmitNote}
              onChange={(e) => setResubmitNote(e.target.value)}
              placeholder="Explain what was updated..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        )}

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
          label={
            mode === "edit"
              ? "Save Changes"
              : mode === "resubmit"
                ? "Resubmit for Review"
                : "Submit Request"
          }
        />
      </div>
    </Modal>

    {vendorModalLineKey && (
      <VendorFormModal
        vendor={null}
        onClose={() => setVendorModalLineKey(null)}
        onSaved={(vendorId) => {
          const targetKey = vendorModalLineKey
          setLines((prev) =>
            prev.map((row) => (row.key === targetKey ? { ...row, vendor_id: vendorId } : row)),
          )
          setVendorModalLineKey(null)
        }}
      />
    )}

    {itemModalLineKey && (
      <ItemModal
        onClose={() => setItemModalLineKey(null)}
        onCreated={(created) => {
          const targetKey = itemModalLineKey
          setLines((prev) =>
            prev.map((row) =>
              row.key === targetKey
                ? {
                    ...row,
                    item_id: created.id,
                    is_new_item: false,
                    item_name: created.name,
                    proposed_category: created.category,
                  }
                : row,
            ),
          )
          setItemModalLineKey(null)
        }}
      />
    )}
    </>
  )
}
