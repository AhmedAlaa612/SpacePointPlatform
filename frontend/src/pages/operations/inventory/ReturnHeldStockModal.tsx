import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { StockHeld } from "@/types/inventory"
import { getWarehousesApi, returnHeldStockApi } from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"

export function ReturnHeldStockModal({
  holding,
  onClose,
}: {
  holding: StockHeld
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [qty, setQty] = useState(holding.qty)
  const [toWarehouseId, setToWarehouseId] = useState(holding.last_from_warehouse_id ?? "")
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })

  const mutation = useMutation({
    mutationFn: () =>
      returnHeldStockApi({
        item_id: holding.item_id,
        from_user_id: holding.user_id,
        to_warehouse_id: toWarehouseId,
        qty,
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
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not record return"),
  })

  return (
    <Modal title="Return stock to warehouse" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="rounded-[10px] border border-border bg-muted/30 px-3.5 py-2.5 text-sm">
          <p className="font-semibold text-foreground">{holding.item_name}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Held by <span className="font-medium text-foreground">{holding.user_name}</span> · {holding.qty} unit{holding.qty === 1 ? "" : "s"} out
            {holding.due_back_on ? ` · due ${holding.due_back_on}` : ""}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Quantity">
            <input
              type="number"
              min={1}
              max={holding.qty}
              value={qty}
              onChange={(e) => {
                const n = Math.trunc(Number(e.target.value) || 1)
                setQty(Math.min(holding.qty, Math.max(1, n)))
              }}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm tabular-nums"
            />
          </Field>
          <Field label="Return to warehouse" className="sm:col-span-2">
            <select
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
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
        </div>

        <Field label="Note (optional)">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Condition, who handed it back…"
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
          />
        </Field>

        {error && <p className="text-xs text-rose-700 dark:text-rose-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mutation.mutate()
          }}
          loading={mutation.isPending}
          disabled={!toWarehouseId || qty < 1 || qty > holding.qty}
          label="Record return"
        />
      </div>
    </Modal>
  )
}
