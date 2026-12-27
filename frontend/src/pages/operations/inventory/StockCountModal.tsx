import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, RotateCcw, Users } from "lucide-react"
import type { StockHeld, StockLevel, Warehouse } from "@/types/inventory"
import {
  adjustStockBulkApi,
  getHeldStockApi,
  getItemsApi,
  getStockApi,
  getWarehousesApi,
  setStockExpectedBulkApi,
} from "@/api/inventory"
import { useAuth } from "@/context/AuthContext"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"
import { EditHeldStockModal } from "@/pages/operations/inventory/EditHeldStockModal"
import { ReturnHeldStockModal } from "@/pages/operations/inventory/ReturnHeldStockModal"

/** One item, active warehouse(s), one save.
 *
 *  A blank cell means "not stocked here, don't touch it"; a typed `0` means
 *  "stocked here and currently out" — the two states this exists to keep
 *  apart. Only cells that actually changed are sent.
 *
 *  `itemId` omitted shows an item picker first; passed in skips straight to
 *  the grid. If `warehouseId` is passed, scopes specifically to that warehouse.
 */
export function StockCountModal({
  itemId: fixedItemId,
  itemName: fixedItemName,
  warehouseId,
  onClose,
}: {
  itemId?: string
  itemName?: string
  warehouseId?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canManage = activeRole !== "storekeeper"
  const [itemId, setItemId] = useState(fixedItemId ?? "")
  const [values, setValues] = useState<Record<string, string>>({})
  const [expectedValues, setExpectedValues] = useState<Record<string, string>>({})
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")
  const [editingHolding, setEditingHolding] = useState<StockHeld | null>(null)
  const [returningHolding, setReturningHolding] = useState<StockHeld | null>(null)

  const { data: items } = useQuery({
    queryKey: ["inv-items"],
    queryFn: () => getItemsApi(),
    enabled: !fixedItemId,
  })
  const { data: warehouses } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: stock } = useQuery<StockLevel[]>({
    queryKey: ["inv-stock", "item", itemId],
    queryFn: () => getStockApi({ item_id: itemId }),
    enabled: !!itemId,
  })
  const { data: heldByPeople = [] } = useQuery<StockHeld[]>({
    queryKey: ["inv-stock-held", "item", itemId],
    queryFn: () => getHeldStockApi({ item_id: itemId }),
    enabled: !!itemId,
  })

  const itemList = items ?? []
  const warehouseList = useMemo(() => {
    const list = warehouses ?? []
    if (warehouseId) {
      return list.filter((w) => w.id === warehouseId)
    }
    return list
  }, [warehouses, warehouseId])
  const stockList = stock ?? []

  // Switching items (the standalone picker) starts the grid over
  useEffect(() => {
    setValues({})
    setExpectedValues({})
  }, [itemId])

  const stockByWarehouse = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of stockList) map[s.warehouse_id] = s.qty
    return map
  }, [stockList])

  const expectedByWarehouse = useMemo(() => {
    const map: Record<string, number | null> = {}
    for (const s of stockList) map[s.warehouse_id] = s.expected_amount ?? null
    return map
  }, [stockList])

  // A location with exactly one warehouse shows just the location name and
  // no second picker — the pattern already proven for cohorts/sessions.
  const groups = useMemo(() => {
    const byLocation: Record<string, { name: string; warehouses: Warehouse[] }> = {}
    for (const w of warehouseList) {
      const key = w.location_id
      const entry = byLocation[key] ?? { name: w.location_name ?? "", warehouses: [] }
      entry.warehouses.push(w)
      byLocation[key] = entry
    }
    return Object.values(byLocation)
  }, [warehouseList])

  const itemName = fixedItemName ?? itemList.find((i) => i.id === itemId)?.name

  const changedLevels = useMemo(() => warehouseList.reduce<{ item_id: string; warehouse_id: string; new_qty: number }[]>(
    (acc, w) => {
      const raw = values[w.id]
      if (raw === undefined || raw.trim() === "") return acc
      const newQty = Math.max(0, Math.trunc(Number(raw)) || 0)
      const current = stockByWarehouse[w.id]
      if (current !== undefined && newQty === current) return acc
      acc.push({ item_id: itemId, warehouse_id: w.id, new_qty: newQty })
      return acc
    },
    [],
  ), [warehouseList, values, stockByWarehouse, itemId])

  const changedExpected = useMemo(
    () =>
      canManage
        ? warehouseList.reduce<{ item_id: string; warehouse_id: string; expected_amount: number | null }[]>(
            (acc, w) => {
              const raw = expectedValues[w.id]
              if (raw === undefined) return acc
              const trimmed = raw.trim()
              const nextVal = trimmed === "" ? null : Math.max(0, Math.trunc(Number(trimmed)) || 0)
              const current = expectedByWarehouse[w.id] ?? null
              if (nextVal === current) return acc
              acc.push({ item_id: itemId, warehouse_id: w.id, expected_amount: nextVal })
              return acc
            },
            [],
          )
        : [],
    [canManage, warehouseList, expectedValues, expectedByWarehouse, itemId],
  )

  const mutation = useMutation({
    mutationFn: async () => {
      if (changedLevels.length > 0) {
        await adjustStockBulkApi({ reason: reason.trim() || "Count update", levels: changedLevels })
      }
      if (changedExpected.length > 0) {
        await setStockExpectedBulkApi({ levels: changedExpected })
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-stock"] })
      queryClient.invalidateQueries({ queryKey: ["inv-dashboard"] })
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not record that"),
  })

  const currentWarehouse = useMemo(() => {
    if (!warehouseId || !warehouses) return null
    return warehouses.find((w) => w.id === warehouseId)
  }, [warehouses, warehouseId])

  const modalTitle = currentWarehouse
    ? (itemName ? `Count ${itemName} — ${currentWarehouse.name}` : `Record count — ${currentWarehouse.name}`)
    : (itemName ? `Count ${itemName}` : "Record a count")

  return (
    <Modal title={modalTitle} onClose={onClose} maxWidth="sm:max-w-2xl max-w-2xl">
      <div className="flex flex-col gap-4">
        {!fixedItemId && (
          <Field label="Item">
            <select
              value={itemId} onChange={(e) => setItemId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            >
              <option value="">Choose…</option>
              {itemList.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </Field>
        )}

        {itemId && (
          <div className="rounded-[10px] border border-border divide-y divide-border max-h-80 overflow-y-auto">
            {groups.map((g) => (
              g.warehouses.length === 1 ? (
                <CountRow
                  key={g.warehouses[0].id}
                  label={
                    warehouseId
                      ? `${g.warehouses[0].name}${g.name && g.name !== g.warehouses[0].name ? ` (${g.name})` : ""}`
                      : g.name
                  }
                  current={stockByWarehouse[g.warehouses[0].id]}
                  value={values[g.warehouses[0].id] ?? (stockByWarehouse[g.warehouses[0].id]?.toString() ?? "")}
                  onChange={(v) => setValues((prev) => ({ ...prev, [g.warehouses[0].id]: v }))}
                  showExpected={canManage}
                  expectedValue={
                    expectedValues[g.warehouses[0].id] ??
                    (expectedByWarehouse[g.warehouses[0].id]?.toString() ?? "")
                  }
                  onExpectedChange={(v) =>
                    setExpectedValues((prev) => ({ ...prev, [g.warehouses[0].id]: v }))
                  }
                />
              ) : (
                <div key={g.name} className="px-4 py-2.5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{g.name}</p>
                  <div className="flex flex-col gap-1.5">
                    {g.warehouses.map((w) => (
                      <CountRow
                        key={w.id}
                        label={w.name}
                        current={stockByWarehouse[w.id]}
                        value={values[w.id] ?? (stockByWarehouse[w.id]?.toString() ?? "")}
                        onChange={(v) => setValues((prev) => ({ ...prev, [w.id]: v }))}
                        showExpected={canManage}
                        expectedValue={
                          expectedValues[w.id] ??
                          (expectedByWarehouse[w.id]?.toString() ?? "")
                        }
                        onExpectedChange={(v) =>
                          setExpectedValues((prev) => ({ ...prev, [w.id]: v }))
                        }
                      />
                    ))}
                  </div>
                </div>
              )
            ))}
            {groups.length === 0 && (
              <p className="px-4 py-6 text-sm text-muted-foreground text-center">No active warehouses yet.</p>
            )}
          </div>
        )}

        {itemId && heldByPeople.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              <Users size={13} /> Held by people ({heldByPeople.reduce((s, h) => s + h.qty, 0)})
            </p>
            <div className="rounded-[10px] border border-border divide-y divide-border max-h-48 overflow-y-auto">
              {heldByPeople.map((h) => {
                const isOverdue = !!h.due_back_on && h.due_back_on < new Date().toISOString().slice(0, 10)
                const assignedLabel = h.assigned_at
                  ? new Date(h.assigned_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
                  : null
                return (
                  <div
                    key={`${h.user_id}-${h.item_id}`}
                    onClick={() => setEditingHolding(h)}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/30 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{h.user_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {h.qty} unit{h.qty === 1 ? "" : "s"}
                        {h.last_from_warehouse_name ? ` · from ${h.last_from_warehouse_name}` : ""}
                        {assignedLabel ? ` · assigned ${assignedLabel}` : ""}
                        {h.due_back_on && (
                          <span className={isOverdue ? " text-rose-700 dark:text-rose-400 font-semibold" : ""}>
                            {" "}· due {h.due_back_on}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingHolding(h)
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 border border-border bg-background text-foreground text-xs font-medium rounded-lg hover:bg-muted/60 transition-colors cursor-pointer"
                      >
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setReturningHolding(h)
                        }}
                        className="inline-flex items-center gap-1.5 h-8 px-2.5 border border-border bg-background text-foreground text-xs font-medium rounded-lg hover:bg-muted/60 transition-colors cursor-pointer"
                      >
                        <RotateCcw size={12} /> Return
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <Field label="Reason (for everything changed above)">
          <input
            value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Stocktake, delivery arrived, one was broken…"
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm"
          />
        </Field>

        {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            if (changedLevels.length === 0 && changedExpected.length === 0) {
              setError("Change at least one warehouse's count or expected amount")
              return
            }
            if (changedLevels.length > 0 && !reason.trim()) {
              setError("A reason is required when changing stock counts")
              return
            }
            mutation.mutate()
          }}
          loading={mutation.isPending}
          disabled={!itemId}
          label={changedLevels.length || changedExpected.length ? "Save changes" : "Save"}
        />
      </div>
      {editingHolding && (
        <EditHeldStockModal
          holding={editingHolding}
          onClose={() => setEditingHolding(null)}
        />
      )}
      {returningHolding && (
        <ReturnHeldStockModal
          holding={returningHolding}
          onClose={() => setReturningHolding(null)}
        />
      )}
    </Modal>
  )
}

function CountRow({
  label,
  current,
  value,
  onChange,
  showExpected,
  expectedValue,
  onExpectedChange,
}: {
  label: string
  current?: number
  value: string
  onChange: (v: string) => void
  showExpected: boolean
  expectedValue: string
  onExpectedChange: (v: string) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/20 transition-colors flex-wrap">
      <div className="min-w-0 flex-1">
        <span className="text-sm font-semibold text-foreground block">{label}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="text-xs text-muted-foreground text-right">
          {current === undefined ? "not stocked here" : `was ${current}`}
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] uppercase font-semibold text-muted-foreground">Qty</span>
          <input
            type="number"
            min={0}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="—"
            className="w-20 h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm text-right focus:outline-none focus:border-primary shadow-xs"
          />
        </div>
        {showExpected && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] uppercase font-semibold text-muted-foreground">Par</span>
            <input
              type="number"
              min={0}
              value={expectedValue}
              onChange={(e) => onExpectedChange(e.target.value)}
              placeholder="—"
              className="w-20 h-9 px-2.5 border border-border bg-background text-foreground rounded-[10px] text-sm text-right focus:outline-none focus:border-primary shadow-xs"
            />
          </div>
        )}
      </div>
    </div>
  )
}
