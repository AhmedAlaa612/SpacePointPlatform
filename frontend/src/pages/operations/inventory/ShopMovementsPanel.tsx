import { useQuery } from "@tanstack/react-query"
import { ArrowRightLeft } from "lucide-react"
import { getShopMovements } from "@/api/shop"
import { Spinner } from "@/components/ui/primitives"

export function ShopMovementsPanel() {
  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ["shop-movements"],
    queryFn: () => getShopMovements(150),
  })

  if (isLoading) return <Spinner />
  if (isError) {
    return (
      <p className="text-sm text-rose-700 dark:text-rose-400">
        Could not load shop movement logs.
      </p>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-[10px] border border-dashed border-border p-10 text-center">
        <ArrowRightLeft size={20} className="mx-auto mb-2 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">No sold stock or kit movements recorded yet.</p>
      </div>
    )
  }

  return (
    <div className="bg-card border border-border rounded-[10px] overflow-x-auto">
      <table className="w-full text-sm text-left border-collapse">
        <thead>
          <tr className="border-b border-border text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            <th className="py-3 px-4">Date</th>
            <th className="py-3 px-4">Item or Kit</th>
            <th className="py-3 px-4">Qty</th>
            <th className="py-3 px-4">Warehouse</th>
            <th className="py-3 px-4">Order Note</th>
            <th className="py-3 px-4">Recorded By</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((m) => (
            <tr key={m.id} className="hover:bg-muted/30">
              <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                {new Date(m.created_at).toLocaleString()}
              </td>
              <td className="py-3 px-4 font-medium text-foreground">
                {m.kit_label ? (
                  <span className="font-mono">{m.kit_label} (Kit)</span>
                ) : (
                  m.item_name ?? "Item"
                )}
              </td>
              <td className="py-3 px-4 tabular-nums text-foreground">
                {m.qty ?? 1}
              </td>
              <td className="py-3 px-4 text-muted-foreground">
                {m.from_warehouse_name ?? "—"}
              </td>
              <td className="py-3 px-4 text-muted-foreground">{m.note ?? "—"}</td>
              <td className="py-3 px-4 text-muted-foreground">{m.created_by_name ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
