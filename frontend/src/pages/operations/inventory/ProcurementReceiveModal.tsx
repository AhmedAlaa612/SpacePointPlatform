import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2 } from "lucide-react"
import {
  getVendorsApi,
  getWarehousesApi,
  receiveProcurementRequestApi,
} from "@/api/inventory"
import { Field, Modal, ModalActions } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import type { ProcurementRequestDetail } from "@/types/inventory"

function extractError(err: unknown, fallback: string): string {
  const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail
  if (typeof detail === "string" && detail) return detail
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export function ProcurementReceiveModal({
  request,
  onClose,
  onReceived,
}: {
  request: ProcurementRequestDetail
  onClose: () => void
  onReceived?: (updated: ProcurementRequestDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })
  const { data: vendors = [] } = useQuery({
    queryKey: ["inv-vendors", "", "", true],
    queryFn: () => getVendorsApi({ active_only: true }),
  })

  const openLines = request.items.filter((ln) => ln.remaining_qty > 0)

  const [targetWarehouseId, setTargetWarehouseId] = useState(
    request.target_warehouse_id || warehouses[0]?.id || "",
  )
  const [qtys, setQtys] = useState<Record<string, string>>(() =>
    Object.fromEntries(openLines.map((ln) => [ln.id, String(ln.remaining_qty)])),
  )
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      openLines.map((ln) => {
        const p = ln.actual_unit_price_aed ?? ln.estimated_unit_price_aed
        return [ln.id, p != null ? String(p) : ""]
      }),
    ),
  )
  const [vendorIds, setVendorIds] = useState<Record<string, string>>(() =>
    Object.fromEntries(openLines.map((ln) => [ln.id, ln.vendor_id || ""])),
  )
  const [note, setNote] = useState("")
  const [markClosedShort, setMarkClosedShort] = useState(false)
  const [error, setError] = useState("")

  const effectiveWhId =
    targetWarehouseId || request.target_warehouse_id || warehouses[0]?.id || ""

  const mutation = useMutation({
    mutationFn: () => {
      if (request.request_type === "inventory" && !effectiveWhId) {
        throw new Error("Select a destination warehouse")
      }
      const lines = openLines
        .map((ln) => {
          const rawQty = Math.trunc(Number(qtys[ln.id] ?? "0"))
          if (!Number.isFinite(rawQty) || rawQty <= 0) return null
          const priceStr = (prices[ln.id] ?? "").trim()
          const priceVal = priceStr !== "" ? Number(priceStr) : undefined
          if (priceVal !== undefined && (!Number.isFinite(priceVal) || priceVal < 0)) {
            throw new Error(`Invalid unit price for ${ln.item_name}`)
          }
          return {
            line_id: ln.id,
            receive_qty: Math.min(ln.remaining_qty, rawQty),
            actual_unit_price_aed: priceVal ?? null,
            vendor_id: vendorIds[ln.id] || null,
          }
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)

      if (lines.length === 0 && !markClosedShort) {
        throw new Error("Enter a quantity to receive or mark closed short")
      }

      return receiveProcurementRequestApi({
        id: request.id,
        target_warehouse_id: request.request_type === "inventory" ? effectiveWhId : null,
        note: note.trim() || null,
        mark_closed_short: markClosedShort,
        lines,
      })
    },
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ["inv-procurement"] })
      qc.invalidateQueries({ queryKey: ["inv-stock"] })
      qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
      qc.invalidateQueries({ queryKey: ["inv-fulfilment"] })
      qc.invalidateQueries({ queryKey: ["inv-vendors"] })
      qc.invalidateQueries({ queryKey: ["inv-items"] })
      toast.success(
        updated.status === "resolved"
          ? `${updated.request_number} received and resolved`
          : `${updated.request_number} partially received`,
      )
      onReceived?.(updated)
      onClose()
    },
    onError: (err) => setError(extractError(err, "Could not confirm delivery")),
  })

  return (
    <Modal
      title={`Confirm Delivery — ${request.request_number}`}
      onClose={onClose}
      maxWidth="sm:max-w-3xl max-w-3xl"
    >
      <div className="flex flex-col gap-4">
        {request.request_type === "inventory" && (
          <Field label="Receiving Warehouse">
            <select
              value={effectiveWhId}
              onChange={(e) => setTargetWarehouseId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.location_name ? `${w.location_name} — ${w.name}` : w.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="overflow-x-auto border border-border rounded-[10px]">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Item</th>
                <th className="px-3 py-2.5 font-semibold text-right">Remaining</th>
                <th className="px-3 py-2.5 font-semibold text-right">Receive Now</th>
                <th className="px-3 py-2.5 font-semibold text-right">Actual AED</th>
                <th className="px-3 py-2.5 font-semibold">Vendor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {openLines.map((ln) => (
                <tr key={ln.id}>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-foreground">{ln.item_name}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      Ordered {ln.quantity}, Received {ln.received_qty}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-foreground">
                    {ln.remaining_qty}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={ln.remaining_qty}
                      value={qtys[ln.id] ?? "0"}
                      onChange={(e) =>
                        setQtys((prev) => ({ ...prev, [ln.id]: e.target.value }))
                      }
                      className="w-20 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums focus:outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="AED"
                      value={prices[ln.id] ?? ""}
                      onChange={(e) =>
                        setPrices((prev) => ({ ...prev, [ln.id]: e.target.value }))
                      }
                      className="w-24 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-sm text-right tabular-nums focus:outline-none focus:border-primary"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      value={vendorIds[ln.id] ?? ""}
                      onChange={(e) =>
                        setVendorIds((prev) => ({ ...prev, [ln.id]: e.target.value }))
                      }
                      className="w-44 h-9 px-2 border border-border bg-background text-foreground rounded-[10px] text-xs focus:outline-none focus:border-primary"
                    >
                      <option value="">Keep current</option>
                      {vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
              {openLines.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                    All quantities on this request have already been received.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Field label="Warehouse Confirmation Note">
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Condition on arrival, missing accessories, shelf placement..."
            className="w-full p-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
          />
        </Field>

        <label className="inline-flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
          <input
            type="checkbox"
            checked={markClosedShort}
            onChange={(e) => setMarkClosedShort(e.target.checked)}
            className="w-4 h-4 accent-primary"
          />
          <CheckCircle2 size={15} className="text-primary" />
          <span>Close request after this delivery (no further shipments expected)</span>
        </label>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        <ModalActions
          onCancel={onClose}
          onConfirm={() => {
            setError("")
            mutation.mutate()
          }}
          loading={mutation.isPending}
          label="Confirm Received"
        />
      </div>
    </Modal>
  )
}
