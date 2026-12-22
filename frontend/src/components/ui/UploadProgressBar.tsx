import axios from "axios";
import { X } from "lucide-react";

export function isUploadCanceled(err: unknown): boolean {
  if (axios.isCancel(err)) return true;
  if (err && typeof err === "object") {
    const e = err as { code?: string; name?: string };
    return e.code === "ERR_CANCELED" || e.name === "AbortError" || e.name === "CanceledError";
  }
  return false;
}

export function UploadProgressBar({
  label,
  percent,
  onCancel,
}: {
  label: string;
  percent: number;
  onCancel: () => void;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div className="p-2.5 rounded-[10px] border border-border bg-secondary/40 space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground break-all">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono tabular-nums text-muted-foreground">{clamped}%</span>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-[10px] text-rose-500 hover:bg-rose-500/10"
            title="Cancel upload"
            aria-label="Cancel upload"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="w-full h-1.5 rounded-[10px] bg-secondary overflow-hidden">
        <div
          className="h-full rounded-[10px] bg-primary transition-[width] duration-150"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
