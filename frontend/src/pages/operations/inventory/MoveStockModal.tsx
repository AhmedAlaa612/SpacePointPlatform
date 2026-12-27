import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import { getHoldersApi, getItemsApi, getWarehousesApi, moveStockApi } from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"

type Mode = "transfer" | "receive"
type TransferTarget = "warehouse" | "person"

interface Line {
  id: string
  itemId: string
  qty: number
}

function newLine(): Line {
  return { id: crypto.randomUUID(), itemId: "", qty: 1 }
}

/** The two things `move()` could always do but the UI never asked for:
 *  moving stock warehouse-to-warehouse, and receiving a delivery with the
 *  honest `receive` reason instead of faking it through a stocktake
 *  `adjust`. Each line is still its own `Movement` — this just loops
 *  `moveStockApi` once per line rather than adding a bulk endpoint move()
 *  doesn't have. */
export function MoveStockModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<Mode>("transfer")
  const [transferTarget, setTransferTarget] = useState<TransferTarget>("warehouse")
  const [fromWarehouseId, setFromWarehouseId] = useState("")
  const [toWarehouseId, setToWarehouseId] = useState("")
  const [toUserId, setToUserId] = useState("")
  const [dueBack, setDueBack] = useState("")
  const [lines, setLines] = useState<Line[]>([newLine()])
  const [note, setNote] = useState("")
  const [error, setError] = useState("")

  const { data: items = [] } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const { data: warehouses = [] } = useQuery({ queryKey: ["inv-warehouses-all"], queryFn: () => getWarehousesApi() })
  const { data: holders = [] } = useQuery({
    queryKey: ["inv-holders"],
    queryFn: getHoldersApi,
    enabled: mode === "transfer" && transferTarget === "person",
  })

  const validLines = lines.filter((l) => l.itemId && l.qty > 0)
  const destinationsChosen = mode === "transfer"
    ? transferTarget === "warehouse"
      ? !!fromWarehouseId && !!toWarehouseId && fromWarehouseId !== toWarehouseId
      : !!fromWarehouseId && !!toUserId
    : !!toWarehouseId

  const mutation = useMutation({
    mutationFn: async () => {
      for (const line of validLines) {
        if (mode === "receive") {
          await moveStockApi({
            item_id: line.itemId,
            qty: line.qty,
            reason: "receive",
            to_warehouse_id: toWarehouseId,
            note: note.trim() || null,
          })
        } else if (transferTarget === "warehouse") {
          await moveStockApi({
            item_id: line.itemId,
            qty: line.qty,
            reason: "transfer",
            from_warehouse_id: fromWarehouseId,
            to_warehouse_id: toWarehouseId,
            note: note.trim() || null,
          })
        } else {
          await moveStockApi({
            item_id: line.itemId,
            qty: line.qty,
            reason: "issue",
            from_warehouse_id: fromWarehouseId,
            to_user_id: toUserId,
            ...(dueBack ? { due_back_on: dueBack } : {}),
            note: note.trim() || null,
          })
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-stock"] })
      queryClient.invalidateQueries({ queryKey: ["inv-stock-held"] })
      queryClient.invalidateQueries({ queryKey: ["inv-overdue"] })
      queryClient.invalidateQueries({ queryKey: ["inv-movements"] })
      onClose()
    },
    onError: (e: any) => setError(e?.response?.data?.detail ?? "Could not move that"),
  })

  const confirmLabel =
    mode === "receive"
      ? "Receive it"
      : transferTarget === "person"
        ? "Assign it"
        : "Transfer it"

  return (
    <Modal title={mode === "transfer" ? "Transfer stock" : "Receive a delivery"} onClose={onClose} maxWidth="sm:max-w-2xl max-w-2xl">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1.5 p-1 bg-muted rounded-xl w-fit">
            {(["transfer", "receive"] as Mode[]).map((m) => (
              <button
                key={m} type="button"
                onClick={() => { setMode(m); setError("") }}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                  mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m === "transfer" ? "Transfer stock" : "Receive a delivery"}
              </button>
            ))}
          </div>

          {mode === "transfer" && (
            <div className="flex gap-1 p-1 bg-muted rounded-xl w-fit">
              {(["warehouse", "person"] as TransferTarget[]).map((t) => (
                <button
                  key={t} type="button"
                  onClick={() => { setTransferTarget(t); setError("") }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-medium transition-colors ${
                    transferTarget === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t === "warehouse" ? "To warehouse" : "To person"}
                </button>
              ))}
            </div>
          )}
        </div>

        {mode === "transfer" ? (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="From">
                <select
                  value={fromWarehouseId} onChange={(e) => setFromWarehouseId(e.target.value)}
                  className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
                >
                  <option value="">Choose…</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.location_name ? `${w.location_name} · ${w.name}` : w.name}</option>)}
                </select>
              </Field>
              {transferTarget === "warehouse" ? (
                <Field label="To warehouse">
                  <select
                    value={toWarehouseId} onChange={(e) => setToWarehouseId(e.target.value)}
                    className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
                  >
                    <option value="">Choose…</option>
                    {warehouses.filter((w) => w.id !== fromWarehouseId).map((w) => (
                      <option key={w.id} value={w.id}>{w.location_name ? `${w.location_name} · ${w.name}` : w.name}</option>
                    ))}
                  </select>
                </Field>
              ) : (
                <Field label="To person">
                  <select
                    value={toUserId} onChange={(e) => setToUserId(e.target.value)}
                    className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
                  >
                    <option value="">Choose a person…</option>
                    {holders.map((h) => (
                      <option key={h.id} value={h.id}>{h.full_name}</option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            {transferTarget === "person" && (
              <Field label="Due back (optional)">
                <input
                  type="date"
                  value={dueBack}
                  onChange={(e) => setDueBack(e.target.value)}
                  className="w-full sm:w-56 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
                />
              </Field>
            )}
          </div>
        ) : (
          <Field label="Arriving at">
            <select
              value={toWarehouseId} onChange={(e) => setToWarehouseId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
            >
              <option value="">Choose a warehouse…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.location_name ? `${w.location_name} · ${w.name}` : w.name}</option>)}
            </select>
            <p className="text-xs text-muted-foreground mt-1">
              Receiving straight into a kit instead? Use "Count this kit" on the kit's own page.
            </p>
          </Field>
        )}

        <div className="flex flex-col gap-2">
          <label className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Item & Quantity</label>
          {lines.map((line, i) => (
            <div key={line.id} className="flex items-center gap-2">
              <select
                value={line.itemId}
                onChange={(e) => setLines((ls) => ls.map((l) => l.id === line.id ? { ...l, itemId: e.target.value } : l))}
                className="flex-1 shrink min-w-0 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
              >
                <option value="">Choose an item…</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
              <input
                type="number" min={1} value={line.qty}
                onChange={(e) => setLines((ls) => ls.map((l) => l.id === line.id ? { ...l, qty: Math.max(1, Number(e.target.value) || 1) } : l))}
                className="w-24 shrink-0 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm text-right tabular-nums"
              />
              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}
                  className="p-2 text-muted-foreground hover:text-red-600 dark:hover:text-red-400 shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => setLines((ls) => [...ls, newLine()])}
            className="flex items-center gap-1.5 h-8 px-2 text-xs font-medium text-primary hover:underline w-fit"
          >
            <Plus size={12} /> Add another item
          </button>
        </div>

        <Field label="Note (optional)">
          <input
            value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={mode === "receive" ? "Supplier, PO number…" : transferTarget === "person" ? "Why it's being assigned" : "Why it's moving"}
            className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm"
          />
        </Field>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => { setError(""); mutation.mutate() }}
          loading={mutation.isPending}
          disabled={validLines.length === 0 || !destinationsChosen}
          label={confirmLabel}
        />
      </div>
    </Modal>
  )
}
