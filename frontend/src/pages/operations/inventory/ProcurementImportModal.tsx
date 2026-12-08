import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, FileSpreadsheet, Upload } from "lucide-react"
import {
  downloadProcurementTemplateApi,
  getWarehousesApi,
  importProcurementXlsxApi,
} from "@/api/inventory"
import { Field, Modal } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import type {
  ProcurementFulfillmentMode,
  ProcurementImportResult,
  ProcurementPriority,
  ProcurementRequestDetail,
} from "@/types/inventory"
import { cn } from "@/lib/utils"

const ROW_STYLE: Record<string, string> = {
  matched_item: "bg-green-600/10 text-green-700 dark:text-green-400 border-green-600/20",
  new_item: "bg-primary/10 text-primary border-primary/20",
  error: "bg-rose-600/10 text-rose-700 dark:text-rose-400 border-rose-600/20",
}

export function ProcurementImportModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated?: (req: ProcurementRequestDetail) => void
}) {
  const qc = useQueryClient()
  const toast = useToast()

  const { data: warehouses = [] } = useQuery({
    queryKey: ["inv-warehouses-all"],
    queryFn: () => getWarehousesApi(),
  })

  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState("Bulk Procurement Order")
  const [warehouseId, setWarehouseId] = useState("")
  const [fulfillmentMode, setFulfillmentMode] = useState<ProcurementFulfillmentMode>("team")
  const [priority, setPriority] = useState<ProcurementPriority>("medium")
  const [justification, setJustification] = useState("")
  const [preview, setPreview] = useState<ProcurementImportResult | null>(null)
  const [error, setError] = useState("")

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) => {
      if (!file) throw new Error("Choose an .xlsx file first")
      return importProcurementXlsxApi({
        file,
        title: title.trim() || "Excel Procurement Import",
        target_warehouse_id: warehouseId || null,
        fulfillment_mode: fulfillmentMode,
        priority,
        justification: justification.trim() || null,
        dryRun,
      })
    },
    onSuccess: (res) => {
      setError("")
      setPreview(res)
      if (!res.dry_run && res.created_request) {
        qc.invalidateQueries({ queryKey: ["inv-procurement"] })
        qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
        toast.success(`Created ${res.created_request.request_number}`)
        onCreated?.(res.created_request)
        onClose()
      }
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        (err instanceof Error ? err.message : "Could not process spreadsheet")
      setError(msg)
    },
  })

  return (
    <Modal
      title="Import Shopping List (.xlsx)"
      onClose={onClose}
      maxWidth="sm:max-w-4xl max-w-4xl"
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Request Title" className="sm:col-span-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
          <Field label="Target Warehouse (optional)">
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="">General Purchase (No warehouse)</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.location_name ? `${w.location_name} — ${w.name}` : w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Purchase Mode">
            <select
              value={fulfillmentMode}
              onChange={(e) => setFulfillmentMode(e.target.value as ProcurementFulfillmentMode)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="team">Team Purchase</option>
              <option value="self">Self-Purchase</option>
            </select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Priority">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ProcurementPriority)}
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </Field>
          <Field label="Justification" className="sm:col-span-2">
            <input
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Purpose or workshop batch..."
              className="w-full h-10 px-3 border border-border bg-background text-foreground rounded-[10px] text-sm focus:outline-none focus:border-primary"
            />
          </Field>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => downloadProcurementTemplateApi()}
            className="inline-flex items-center gap-2 h-10 px-4 border border-border bg-background text-foreground text-sm font-semibold rounded-[10px] hover:bg-muted transition-colors cursor-pointer"
          >
            <Download size={15} /> Download Template
          </button>

          <label className="inline-flex items-center gap-2 h-10 px-4 border border-border bg-background text-foreground text-sm font-medium rounded-[10px] hover:bg-muted transition-colors cursor-pointer">
            <FileSpreadsheet size={15} className="text-primary" />
            <span>{file ? file.name : "Choose .xlsx file"}</span>
            <input
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                setPreview(null)
                setError("")
              }}
            />
          </label>

          <button
            type="button"
            disabled={!file || runImport.isPending}
            onClick={() => runImport.mutate(true)}
            className="inline-flex items-center gap-2 h-10 px-4 border border-primary text-primary text-sm font-semibold rounded-[10px] hover:bg-primary/10 transition-colors disabled:opacity-40 cursor-pointer"
          >
            Preview Items
          </button>

          <button
            type="button"
            disabled={!file || runImport.isPending}
            onClick={() => runImport.mutate(false)}
            className="inline-flex items-center gap-2 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer"
          >
            <Upload size={15} /> Create Procurement Request
          </button>
        </div>

        {error && (
          <div className="rounded-[10px] border border-rose-600/25 bg-rose-600/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
            {error}
          </div>
        )}

        {preview && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 flex-wrap text-xs font-semibold">
              <span className="px-2.5 py-1 rounded-[10px] border border-green-600/20 bg-green-600/10 text-green-700 dark:text-green-400">
                Catalogue Matches: {preview.matched_count}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-primary/20 bg-primary/10 text-primary">
                Proposed New Items: {preview.new_item_count}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400">
                Errors: {preview.errors}
              </span>
            </div>

            <div className="overflow-x-auto border border-border rounded-[10px] max-h-[40vh] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/60 border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Row</th>
                    <th className="px-3 py-2 font-semibold">Item</th>
                    <th className="px-3 py-2 font-semibold text-right">Qty</th>
                    <th className="px-3 py-2 font-semibold text-right">Est. AED</th>
                    <th className="px-3 py-2 font-semibold">Vendor</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.rows.map((r) => (
                    <tr key={r.row_number} className="hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.row_number}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{r.item_name || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.quantity ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {r.estimated_unit_price_aed != null ? r.estimated_unit_price_aed.toFixed(2) : "—"}
                      </td>
                      <td className="px-3 py-2 text-foreground">{r.vendor_name || "—"}</td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "inline-flex px-2 py-0.5 rounded-[10px] text-xs font-semibold uppercase border",
                            ROW_STYLE[r.status] ?? ROW_STYLE.matched_item,
                          )}
                        >
                          {r.status === "matched_item"
                            ? "Catalogue"
                            : r.status === "new_item"
                              ? "New Item"
                              : "Error"}
                        </span>
                        {r.reason && (
                          <div className="text-xs text-muted-foreground mt-0.5">{r.reason}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
