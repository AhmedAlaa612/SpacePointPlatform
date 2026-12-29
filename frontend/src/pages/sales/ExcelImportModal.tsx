import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload, X } from "lucide-react";
import {
  commitExcelImportApi,
  downloadExcelImportTemplateApi,
  previewExcelImportApi,
  type ExcelImportPreview,
  type SalesAdminOwner,
} from "@/api/sales";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { formatAed, LeadLabelChips, LeadLabelsPicker, SearchableSelect } from "./common";

export function ExcelImportModal({
  owners,
  labelPresets,
  onClose,
}: {
  owners: SalesAdminOwner[];
  labelPresets: string[];
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExcelImportPreview | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [defaultOwnerId, setDefaultOwnerId] = useState("");
  const [defaultLabels, setDefaultLabels] = useState<string[]>([]);

  const applyPreview = (data: ExcelImportPreview) => {
    setPreview(data);
    // Uncheck duplicates by default so admin consciously decides whether to import them.
    const nextSel = new Set<number>();
    data.rows.forEach((r) => {
      if (r.valid && !r.duplicate_warning) {
        nextSel.add(r.row_index);
      }
    });
    setSelectedIndices(nextSel);
  };

  const previewMut = useMutation({
    mutationFn: ({ targetFile, sheet }: { targetFile: File; sheet?: string }) =>
      previewExcelImportApi(targetFile, sheet),
    onSuccess: (data) => applyPreview(data),
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const commitMut = useMutation({
    mutationFn: () => {
      const chosenRows = (preview?.rows ?? [])
        .filter((r) => selectedIndices.has(r.row_index))
        .map((r) => ({
          org_name: r.org_name,
          org_type: r.org_type,
          country: r.country,
          website_url: r.website_url,
          contact_name: r.contact_name,
          contact_email: r.contact_email,
          contact_phone: r.contact_phone,
          estimated_value_aed: r.estimated_value_aed,
          labels: r.labels,
          business_case: r.business_case,
          next_action_at: r.next_action_at,
        }));
      return commitExcelImportApi({
        rows: chosenRows,
        default_owner_user_id: defaultOwnerId || null,
        default_labels: defaultLabels,
      });
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success(`Imported ${res.created_count} internal leads (no email sent)`);
      onClose();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleRow = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleAll = () => {
    if (!preview) return;
    if (selectedIndices.size === preview.rows.length) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(preview.rows.map((r) => r.row_index)));
    }
  };

  const ownerOptions = owners.map((o) => ({
    value: o.id,
    label: o.full_name,
    sublabel: o.email,
  }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl rounded-[10px] border border-border bg-card p-6 flex flex-col gap-5 max-h-[90vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-primary" />
            <h3 className="font-display text-lg font-bold">Import Excel (.xlsx)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border cursor-pointer hover:bg-secondary"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="h-10 px-4 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <Upload size={14} />
                <span>{file ? file.name : "Choose .xlsx workbook"}</span>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setFile(f);
                    previewMut.mutate({ targetFile: f });
                  }}
                />
              </label>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await downloadExcelImportTemplateApi();
                    toast.success("Template downloaded");
                  } catch (err) {
                    toast.error(getErrorMessage(err));
                  }
                }}
                className="h-10 px-3.5 rounded-[10px] border border-border bg-background hover:border-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download size={14} />
                <span>Download Template</span>
              </button>
            </div>

            {preview && file && (
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground font-semibold">Sheet</span>
                  <SearchableSelect
                    value={preview.selected_sheet}
                    onChange={(sheet) => previewMut.mutate({ targetFile: file, sheet })}
                    options={preview.sheet_names.map((s) => ({ value: s, label: s }))}
                    placeholder="Select sheet"
                    searchPlaceholder="Search sheets..."
                    className="w-56"
                  />
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {preview.total_rows} rows
                </span>
                {preview.duplicate_count > 0 && (
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                    {preview.duplicate_count} duplicate matches
                  </span>
                )}
              </div>
            )}
          </div>

          {previewMut.isPending && <Spinner />}

          {preview && !previewMut.isPending && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Default owner
                  </span>
                  <SearchableSelect
                    value={defaultOwnerId}
                    onChange={setDefaultOwnerId}
                    options={ownerOptions}
                    placeholder="Assign to me"
                    searchPlaceholder="Search team members..."
                    allowClear
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Apply labels to imported leads
                  </span>
                  <LeadLabelsPicker
                    value={defaultLabels}
                    presets={labelPresets}
                    onChange={setDefaultLabels}
                  />
                </div>
              </div>

              {preview.rows.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-background p-8 text-center text-sm text-muted-foreground">
                  No lead rows detected on this sheet. Check that the sheet has an Organization or School column.
                </div>
              ) : (
                <div className="rounded-[10px] border border-border bg-background overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-secondary border-b border-border text-[11px] uppercase text-muted-foreground">
                        <th className="px-3 py-2.5 text-left">
                          <input
                            type="checkbox"
                            checked={
                              preview.rows.length > 0 &&
                              selectedIndices.size === preview.rows.length
                            }
                            onChange={toggleAll}
                            className="accent-primary"
                          />
                        </th>
                        <th className="px-3 py-2.5 text-left font-bold">Organization</th>
                        <th className="px-3 py-2.5 text-left font-bold">Segment</th>
                        <th className="px-3 py-2.5 text-left font-bold">Country</th>
                        <th className="px-3 py-2.5 text-left font-bold">Contact</th>
                        <th className="px-3 py-2.5 text-left font-bold">Value</th>
                        <th className="px-3 py-2.5 text-left font-bold">Labels</th>
                        <th className="px-3 py-2.5 text-left font-bold">Duplicate Check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r) => (
                        <tr
                          key={r.row_index}
                          className="border-b border-border last:border-b-0 hover:bg-secondary/40"
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIndices.has(r.row_index)}
                              onChange={() => toggleRow(r.row_index)}
                              className="accent-primary"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-foreground">
                            {r.org_name}
                          </td>
                          <td className="px-3 py-2.5 text-muted-foreground">{r.org_type}</td>
                          <td className="px-3 py-2.5 text-muted-foreground">{r.country}</td>
                          <td className="px-3 py-2.5 text-muted-foreground">
                            {r.contact_name || r.contact_email || "—"}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums">
                            {formatAed(r.estimated_value_aed)}
                          </td>
                          <td className="px-3 py-2.5">
                            <LeadLabelChips labels={r.labels} />
                          </td>
                          <td className="px-3 py-2.5">
                            {r.duplicate_warning ? (
                              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                {r.duplicate_warning}
                              </span>
                            ) : (
                              <span className="text-green-600 dark:text-green-400 font-medium">
                                Ready
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-border shrink-0">
          <span className="text-xs text-muted-foreground">
            Imported leads stay internal (admin-only). Admin notified in-app — no email sent.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-[10px] border border-border bg-background text-xs font-semibold cursor-pointer hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={commitMut.isPending || selectedIndices.size === 0}
              onClick={() => commitMut.mutate()}
              className="h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {commitMut.isPending
                ? "Importing..."
                : `Import ${selectedIndices.size} lead${selectedIndices.size === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
