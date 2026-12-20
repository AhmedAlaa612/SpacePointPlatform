import { useEffect, useMemo } from "react";
import { FileText, Film, Loader2, Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/components/dev/ticketUtils";

export interface ActiveUploadItem {
  id: string;
  name: string;
  size: number;
  percent: number;
  status: "uploading" | "saving" | "error";
}

/** Displays staged/pending files before upload or comment submit, with live
 * square thumbnails for images (revoking object URLs cleanly on cleanup) and
 * optional per-file upload progress bars while submitting. */
export function PendingFilesList({
  files,
  onRemove,
  disabled = false,
  progressByIndex,
}: {
  files: File[];
  onRemove: (index: number) => void;
  disabled?: boolean;
  progressByIndex?: Record<number, number>;
}) {
  const previews = useMemo(() => {
    return files.map((file) =>
      file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    );
  }, [files]);

  useEffect(() => {
    return () => {
      for (const url of previews) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, [previews]);

  if (files.length === 0) return null;

  return (
    <ul className="flex flex-col gap-1.5">
      {files.map((file, idx) => {
        const previewUrl = previews[idx];
        const isVideo = file.type.startsWith("video/");
        const isPdf = file.type === "application/pdf";
        const pct = progressByIndex?.[idx];
        const hasProgress = typeof pct === "number";
        return (
          <li
            key={`${file.name}-${file.lastModified}-${file.size}-${idx}`}
            className={cn(
              "flex items-center gap-2.5 rounded-[10px] border bg-background px-2.5 py-2 text-xs transition-colors",
              hasProgress ? "border-primary/40" : "border-border",
            )}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={file.name}
                className="h-10 w-10 shrink-0 rounded-[8px] border border-border object-cover"
              />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border border-border text-muted-foreground">
                {isVideo ? (
                  <Film size={16} />
                ) : isPdf ? (
                  <FileText size={16} />
                ) : (
                  <Paperclip size={16} />
                )}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="break-all font-medium leading-snug text-foreground">
                {file.name}
              </p>
              <div className="flex items-center justify-between gap-2 tabular-nums text-[11px]">
                <span className="text-muted-foreground">{formatBytes(file.size)}</span>
                {hasProgress && (
                  <span className="inline-flex items-center gap-1 font-semibold text-primary">
                    <Loader2 size={11} className="animate-spin" />
                    {pct >= 100 ? "Saving..." : `${pct}%`}
                  </span>
                )}
              </div>
              {hasProgress && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Remove ${file.name}`}
              onClick={() => onRemove(idx)}
              className="shrink-0 rounded-[10px] p-1 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-rose-500 disabled:opacity-40"
            >
              <X size={14} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Displays active immediate file uploads with live percentage and progress bar
 * before the completed attachment row appears in the list. */
export function UploadingFilesList({ items }: { items: ActiveUploadItem[] }) {
  if (items.length === 0) return null;

  return (
    <ul className="flex flex-col gap-1.5" aria-live="polite">
      {items.map((item) => {
        const isError = item.status === "error";
        const label = isError
          ? "Failed"
          : item.status === "saving" || item.percent >= 100
            ? "Saving..."
            : `${item.percent}%`;
        return (
          <li
            key={item.id}
            className={cn(
              "flex flex-col gap-1.5 rounded-[10px] border bg-background px-3 py-2.5 text-xs",
              isError ? "border-rose-500/50" : "border-primary/40",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                {!isError && (
                  <Loader2 size={13} className="shrink-0 animate-spin text-primary" />
                )}
                <span className="break-all">{item.name}</span>
              </span>
              <span
                className={cn(
                  "shrink-0 font-semibold tabular-nums",
                  isError ? "text-rose-600 dark:text-rose-400" : "text-primary",
                )}
              >
                {label}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-150",
                    isError ? "bg-rose-500" : "bg-primary",
                  )}
                  style={{
                    width: `${isError ? 100 : Math.max(4, Math.min(100, item.percent))}%`,
                  }}
                />
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                {formatBytes(item.size)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
