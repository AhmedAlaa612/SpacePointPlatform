import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { FileText, Trash2 } from "lucide-react"
import type { Item, StockHeld, StockLevel } from "@/types/inventory"
import { deleteItemApi, getHeldStockApi, getItemsApi, getStockApi } from "@/api/inventory"
import { ConfirmDialog, Modal } from "@/pages/admin/components/common"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PdfViewer } from "@/components/documents/PdfViewer"
import { StockCountModal } from "@/pages/operations/inventory/StockCountModal"
import { useAuth } from "@/context/AuthContext"

/** "T-Shirt" opened as one card — every size, and where each one actually
 *  is. Each row is still a fully separate item underneath (its own stock
 *  rows, its own custody); this is purely a browsing/count surface over the
 *  `variant_group` items share. "Edit counts" reuses `StockCountModal`
 *  unchanged, scoped to that one variant. */
export function VariantsModal({
  groupName,
  warehouseId,
  onClose,
}: {
  groupName: string
  warehouseId?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const { activeRole } = useAuth()
  const canDelete = activeRole === "admin"
  const [editing, setEditing] = useState<Item | null>(null)
  const [deletingItem, setDeletingItem] = useState<Item | null>(null)
  const [deleteError, setDeleteError] = useState("")
  const [viewingPdf, setViewingPdf] = useState<{ url: string; title: string } | null>(null)

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteItemApi(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inv-items"] })
      setDeletingItem(null)
      setDeleteError("")
    },
    onError: (e: any) => setDeleteError(e?.response?.data?.detail ?? "Could not delete variant"),
  })

  const { data: items = [] } = useQuery({ queryKey: ["inv-items"], queryFn: () => getItemsApi() })
  const { data: stock = [] } = useQuery<StockLevel[]>({ queryKey: ["inv-stock", "all"], queryFn: () => getStockApi() })
  const { data: held = [] } = useQuery<StockHeld[]>({ queryKey: ["inv-stock-held", "all"], queryFn: () => getHeldStockApi() })

  const heldQtyByItem = useMemo(() => {
    const map = new Map<string, number>()
    for (const h of held) map.set(h.item_id, (map.get(h.item_id) ?? 0) + h.qty)
    return map
  }, [held])

  const variants = useMemo(() => items
    .filter((i) => i.variant_group === groupName)
    .sort((a, b) => (a.variant_label ?? a.name).localeCompare(b.variant_label ?? b.name)),
  [items, groupName])

  const breakdownFor = (itemId: string) => {
    const rows = stock.filter((s) => s.item_id === itemId && (!warehouseId || s.warehouse_id === warehouseId))
    const byLocation = new Map<string, { name: string; qty: number }>()
    for (const r of rows) {
      const label = warehouseId ? r.warehouse_name : r.location_name
      const entry = byLocation.get(label) ?? { name: label, qty: 0 }
      entry.qty += r.qty
      byLocation.set(label, entry)
    }
    return {
      total: rows.reduce((sum, r) => sum + r.qty, 0),
      breakdown: Array.from(byLocation.values()).sort((a, b) => b.qty - a.qty),
    }
  }

  return (
    <Modal title={groupName} onClose={onClose} maxWidth="sm:max-w-2xl max-w-2xl">
      <div className="flex flex-col gap-2">
        {variants.map((v) => {
          const { total, breakdown } = breakdownFor(v.id)
          const heldQty = heldQtyByItem.get(v.id) ?? 0
          return (
            <div
              key={v.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{v.variant_label || v.name}</p>
                <p className="text-xs text-muted-foreground truncate">
                  {breakdown.length > 0
                    ? breakdown.map((b) => `${b.name} ${b.qty}`).join(" · ")
                    : "Not stocked here"}
                  {heldQty > 0 && (
                    <span className="text-amber-700 dark:text-amber-400 font-medium">
                      {" "}· {heldQty} with people
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-lg font-bold text-foreground tabular-nums mr-1">{total}</span>
                {v.datasheet_url && (
                  <button
                    type="button"
                    onClick={() => setViewingPdf({ url: v.datasheet_url!, title: `${v.variant_label || v.name} Datasheet` })}
                    title="View datasheet"
                    className="flex items-center justify-center gap-1.5 h-8 px-2.5 border border-primary/25 bg-primary/5 text-primary text-xs font-medium rounded-lg hover:bg-primary/10 transition-colors cursor-pointer"
                  >
                    <FileText size={12} />
                    <span>Datasheet</span>
                  </button>
                )}
                <button
                  onClick={() => setEditing(v)}
                  className="h-8 px-3 border border-border bg-background text-foreground text-xs font-medium rounded-lg hover:bg-muted/60 transition-colors"
                >
                  Edit counts
                </button>
                {canDelete && (
                  <button
                    onClick={() => {
                      setDeleteError("")
                      setDeletingItem(v)
                    }}
                    title="Delete variant component"
                    className="flex items-center justify-center h-8 w-8 border border-border bg-background text-muted-foreground hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {variants.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-6">No variants found for this group.</p>
        )}
      </div>

      {editing && (
        <StockCountModal
          itemId={editing.id}
          itemName={editing.name}
          warehouseId={warehouseId}
          onClose={() => setEditing(null)}
        />
      )}

      {deletingItem && (
        <ConfirmDialog
          title="Delete variant component?"
          description={`Are you sure you want to delete "${deletingItem.variant_label || deletingItem.name}"? This will permanently delete this component along with its stock counts and all movement history.`}
          confirmLabel="Delete"
          cancelLabel="Cancel"
          destructive
          pending={deleteMutation.isPending}
          error={deleteError}
          onCancel={() => {
            setDeletingItem(null)
            setDeleteError("")
          }}
          onConfirm={() => deleteMutation.mutate(deletingItem.id)}
        />
      )}

      {/* PDF Datasheet Reader Modal */}
      <Dialog open={!!viewingPdf} onOpenChange={(open) => !open && setViewingPdf(null)}>
        <DialogContent className="sm:max-w-[95vw] max-w-[95vw] w-[95vw] h-[92vh] max-h-[92vh] flex flex-col p-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-primary" />
              <span>{viewingPdf?.title ?? "Datasheet"}</span>
            </DialogTitle>
          </DialogHeader>
          {viewingPdf && <PdfViewer url={viewingPdf.url} className="flex flex-col gap-3 flex-1 min-h-0" />}
        </DialogContent>
      </Dialog>
    </Modal>
  )
}
