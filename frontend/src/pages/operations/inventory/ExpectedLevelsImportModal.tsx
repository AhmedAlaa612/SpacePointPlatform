import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Download, FileSpreadsheet, Upload } from "lucide-react"
import { downloadExpectedTemplateApi, importExpectedLevelsApi } from "@/api/inventory"
import { Modal } from "@/pages/admin/components/common"
import { useToast } from "@/components/ui/toast"
import type { ExpectedImportResult } from "@/types/inventory"
import { cn } from "@/lib/utils"

const STATUS_STYLE: Record<string, string> = {
  create: "bg-green-600/10 text-green-700 dark:text-green-400 border-green-600/20",
  update: "bg-primary/10 text-primary border-primary/20",
  skip: "bg-muted text-muted-foreground border-border",
  error: "bg-rose-600/10 text-rose-700 dark:text-rose-400 border-rose-600/20",
}

export function ExpectedLevelsImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ExpectedImportResult | null>(null)
  const [error, setError] = useState("")

  const runImport = useMutation({
    mutationFn: (dryRun: boolean) => {
      if (!file) throw new Error("Choose an .xlsx file first")
      return importExpectedLevelsApi({ file, dryRun })
    },
    onSuccess: (res) => {
      setError("")
      setPreview(res)
      if (!res.dry_run) {
        qc.invalidateQueries({ queryKey: ["inv-stock"] })
        qc.invalidateQueries({ queryKey: ["inv-dashboard"] })
        toast.success(`Imported par levels: ${res.created} created, ${res.updated} updated`)
      }
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        (err instanceof Error ? err.message : "Could not process file")
      setError(msg)
    },
  })

  return (
    <Modal title="Import Expected Par Levels (.xlsx)" onClose={onClose} maxWidth="sm:max-w-4xl max-w-4xl">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => downloadExpectedTemplateApi()}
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
            Preview Changes
          </button>

          <button
            type="button"
            disabled={!file || runImport.isPending}
            onClick={() => runImport.mutate(false)}
            className="inline-flex items-center gap-2 h-10 px-4 bg-primary text-primary-foreground text-sm font-semibold rounded-[10px] hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer"
          >
            <Upload size={15} /> Apply Import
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
              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-muted text-foreground">
                {preview.dry_run ? "Dry Run Preview" : "Committed"}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-green-600/20 bg-green-600/10 text-green-700 dark:text-green-400">
                Created: {preview.created}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-primary/20 bg-primary/10 text-primary">
                Updated: {preview.updated}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-border bg-muted text-muted-foreground">
                Skipped: {preview.skipped}
              </span>
              <span className="px-2.5 py-1 rounded-[10px] border border-rose-600/20 bg-rose-600/10 text-rose-700 dark:text-rose-400">
                Errors: {preview.errors}
              </span>
            </div>

            <div className="overflow-x-auto border border-border rounded-[10px] max-h-[45vh] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/60 border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Row</th>
                    <th className="px-3 py-2.5 font-semibold">Item</th>
                    <th className="px-3 py-2.5 font-semibold">Warehouse</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Expected</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.rows.map((r) => (
                    <tr key={r.row_number} className="hover:bg-muted/20">
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{r.row_number}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{r.item_name || "—"}</td>
                      <td className="px-3 py-2 text-foreground">{r.warehouse_name || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-foreground">
                        {r.expected_amount ?? "—"}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "inline-flex px-2 py-0.5 rounded-[10px] text-xs font-semibold uppercase border",
                            STATUS_STYLE[r.status] ?? STATUS_STYLE.skip,
                          )}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{r.reason || "OK"}</td>
                    </tr>
                  ))}
                  {preview.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">
                        No data rows found in sheet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
