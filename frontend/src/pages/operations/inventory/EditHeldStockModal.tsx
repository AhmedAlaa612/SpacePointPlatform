import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Calendar, Warehouse as WarehouseIcon } from "lucide-react"
import type { StockHeld } from "@/types/inventory"
import { adjustHeldStockApi, getWarehousesApi } from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"

function formatAssignedDate(iso: string | null): string {
  if (!iso) return "Unknown"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

export function EditHeldStockModal({
  holding,
  onClose,
}: {
  holding: StockHeld
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [newQty, setNewQty] = useState(holding.qty)
  const [dueBack, setDueBack] = useState(holding.due_back_on ?? "")
  const [warehouseId, setWarehouseId] = useState(holding.last_from_warehouse_id ?? "")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })

  const delta = newQty - holding.qty
  const qtyChanged = delta !== 0
  const dueChanged = (dueBack || null) !== (holding.due_back_on || null)
  const hasChanges = qtyChanged || dueChanged

  const mutation = useMutation({
    mutationFn: () =>
      adjustHeldStockApi({
        user_id: holding.user_id,
        item_id: holding.item_id,
        new_qty: newQty,
        warehouse_id: qtyChanged ? warehouseId : null,
        due_back_on: dueBack || null,
        update_due_back: true,
        note: note.trim() || null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-stock"] })
      queryClient.invalidateQueries({ queryKey: ["inv-stock-held"] })
      queryClient.invalidateQueries({ queryKey: ["inv-overdue"] })
      queryClient.invalidateQueries({ queryKey: ["inv-movements"] })
      queryClient.invalidateQueries({ queryKey: ["inv-dashboard"] })
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not update assignment"),
  })

  return (
    <Modal title="Manage assigned stock" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-[10px] border border-border bg-muted/30 px-3.5 py-3 text-sm flex flex-col gap-1">
          <p className="font-semibold text-foreground">{holding.item_name}</p>
          <p className="text-xs text-muted-foreground">
            Assigned to <span className="font-medium text-foreground">{holding.user_name}</span>
          </p>
          <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground pt-0.5">
            <span className="inline-flex items-center gap-1">
              <Calendar size={12} /> Assigned {formatAssignedDate(holding.assigned_at)}
            </span>
            {holding.last_from_warehouse_name && (
              <span className="inline-flex items-center gap-1">
                <WarehouseIcon size={12} /> From {holding.last_from_warehouse_name}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Quantity held">
            <input
              type="number"
              min={0}
              value={newQty}
              onChange={(e) => setNewQty(Math.max(0, Math.trunc(Number(e.target.value) || 0)))}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm tabular-nums"
            />
            {qtyChanged && (
              <p className="text-xs text-muted-foreground mt-1">
                {newQty === 0
                  ? `Will return all ${holding.qty} unit${holding.qty === 1 ? "" : "s"} to warehouse`
                  : delta < 0
                    ? `Will return ${-delta} unit${-delta === 1 ? "" : "s"} to warehouse`
                    : `Will assign ${delta} more unit${delta === 1 ? "" : "s"} from warehouse`}
              </p>
            )}
          </Field>

          <Field label="Due back (optional)">
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dueBack}
                disabled={newQty === 0}
                onChange={(e) => setDueBack(e.target.value)}
                className="flex-1 min-w-0 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm disabled:opacity-50"
              />
              {dueBack && newQty > 0 && (
                <button
                  type="button"
                  onClick={() => setDueBack("")}
                  className="h-10 px-2.5 border border-border bg-background text-muted-foreground hover:text-foreground text-xs font-medium rounded-xl hover:bg-muted/60 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </Field>
        </div>

        {qtyChanged && (
          <Field label={delta < 0 ? "Return to warehouse" : "Take extra from warehouse"}>
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            >
              <option value="">Choose a warehouse…</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.location_name ? `${w.location_name} · ${w.name}` : w.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        {qtyChanged && (
          <Field label="Note (optional)">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why the quantity changed…"
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            />
          </Field>
        )}

        {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mutation.mutate()
          }}
          loading={mutation.isPending}
          disabled={!hasChanges || (qtyChanged && !warehouseId)}
          label="Save changes"
        />
      </div>
    </Modal>
  )
}
