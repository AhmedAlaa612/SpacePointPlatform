import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, CheckCircle2, Trash2, Wrench } from "lucide-react"
import { applyStockDamageApi, getStockApi, getWarehousesApi } from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import type { StockDamageActionType, StockLevel } from "@/types/inventory"

const ACTION_OPTIONS: { value: StockDamageActionType; label: string }[] = [
  { value: "mark_damaged", label: "Move usable units to damaged quarantine" },
  { value: "repair", label: "Repair from quarantine back to usable" },
  { value: "writeoff_damaged", label: "Write off damaged quarantine units" },
  { value: "writeoff_usable", label: "Write off usable units" },
]

export function StockDamageModal({
  itemId,
  itemName,
  initialWarehouseId,
  initialAction = "mark_damaged",
  onClose,
}: {
  itemId: string
  itemName: string
  initialWarehouseId?: string
  initialAction?: StockDamageActionType
  onClose: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: itemStock = [] } = useQuery<StockLevel[]>({
    queryKey: ["inv-stock", "item", itemId],
    queryFn: () => getStockApi({ item_id: itemId }),
    enabled: !!itemId,
  })

  const [warehouseId, setWarehouseId] = useState(
    initialWarehouseId ?? itemStock[0]?.warehouse_id ?? "",
  )
  const [action, setAction] = useState<StockDamageActionType>(initialAction)
  const [qty, setQty] = useState("1")
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")

  const effectiveWarehouseId =
    warehouseId || initialWarehouseId || itemStock[0]?.warehouse_id || warehouses[0]?.id || ""

  const currentLevel = useMemo(
    () => itemStock.find((s) => s.warehouse_id === effectiveWarehouseId),
    [itemStock, effectiveWarehouseId],
  )
  const usableQty = currentLevel?.qty ?? 0
  const damagedQty = currentLevel?.damaged_qty ?? 0

  const mutation = useMutation({
    mutationFn: () => {
      const parsedQty = Math.trunc(Number(qty))
      if (!Number.isFinite(parsedQty) || parsedQty < 1) {
        throw new Error("Quantity must be at least 1")
      }
      if (!effectiveWarehouseId) {
        throw new Error("Select a warehouse")
      }
      if (!reason.trim()) {
        throw new Error("A reason is required")
      }
      return applyStockDamageApi({
        item_id: itemId,
        warehouse_id: effectiveWarehouseId,
        action,
        qty: parsedQty,
        reason: reason.trim(),
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inv-stock"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      qc.invalidateQueries({ queryKey: ["inv-movements"] })
      toast.success("Stock quarantine updated")
      onClose()
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        (err instanceof Error ? err.message : "Could not update stock")
      setError(msg)
    },
  })

  return (
    <Modal title={`Damage & Write-Off — ${itemName}`} onClose={onClose} maxWidth="sm:max-w-lg max-w-lg">
      <div className="flex flex-col gap-4">
        <Field label="Warehouse">
          <select
            value={effectiveWarehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.location_name ? `${w.location_name} — ${w.name}` : w.name}
              </option>
            ))}
          </select>
        </Field>

        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold bg-green-600/10 text-green-700 dark:text-green-400 border border-green-600/20 tabular-nums">
            <CheckCircle2 size={13} /> Usable: {usableQty}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-semibold bg-rose-600/10 text-rose-700 dark:text-rose-400 border border-rose-600/20 tabular-nums">
            <AlertTriangle size={13} /> Damaged quarantine: {damagedQty}
          </span>
        </div>

        <Field label="Action">
          <select
            value={action}
            onChange={(e) => setAction(e.target.value as StockDamageActionType)}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          >
            {ACTION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Quantity">
            <input
              type="number"
              min={1}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm tabular-nums focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Reason" className="sm:col-span-2">
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Water spill, cracked PCB, replaced resistor..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        {error && (
          <div className="text-xs text-rose-700 dark:text-rose-400 bg-rose-600/10 border border-rose-600/25 rounded-[10px] px-3 py-2 flex items-center gap-2">
            {action.startsWith("writeoff") ? <Trash2 size={14} /> : <Wrench size={14} />}
            <span>{error}</span>
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mutation.mutate()
          }}
          loading={mutation.isPending}
          disabled={!effectiveWarehouseId || !reason.trim()}
          label="Apply Update"
        />
      </div>
    </Modal>
  )
}
