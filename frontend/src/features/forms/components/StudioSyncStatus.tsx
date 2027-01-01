import { AlertCircle, Check, Clock, Loader2, RefreshCw } from "lucide-react";
import type { SyncStatus } from "../hooks/useFormAutoSaveSync";

export interface StudioSyncStatusProps {
  status: SyncStatus;
  lastSavedAt: Date | null;
  errorMessage: string | null;
  onRetry: () => void;
  remoteUpdateAvailable: boolean;
  onAcceptRemote: () => void;
}

function formatSavedTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function StudioSyncStatus({
  status,
  lastSavedAt,
  errorMessage,
  onRetry,
  remoteUpdateAvailable,
  onAcceptRemote,
}: StudioSyncStatusProps) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      {remoteUpdateAvailable && (
        <button
          type="button"
          onClick={onAcceptRemote}
          style={{
            borderWidth: "1px",
            borderStyle: "solid",
            borderColor: "hsl(var(--primary))",
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] bg-transparent px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/10"
        >
          <RefreshCw className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>Updated elsewhere</span>
          <span className="text-primary">Reload</span>
        </button>
      )}

      {status === "saving" && (
        <div className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-white/70">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span>Saving...</span>
        </div>
      )}

      {status === "saved" && (
        <div className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-green-400">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span className="tabular-nums">
            {lastSavedAt ? `Saved ${formatSavedTime(lastSavedAt)}` : "Saved"}
          </span>
        </div>
      )}

      {status === "dirty" && (
        <div className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-white/70">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Unsaved</span>
        </div>
      )}

      {status === "error" && (
        <div className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span title={errorMessage ?? "Save failed"}>Save failed</span>
          <button
            type="button"
            onClick={onRetry}
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: "rgba(255,255,255,0.25)",
            }}
            className="inline-flex h-6 shrink-0 items-center rounded-[10px] bg-transparent px-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-white/10"
          >
            Retry
          </button>
        </div>
      )}

      {status === "idle" && lastSavedAt && (
        <div className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-white/70">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>Synced</span>
        </div>
      )}
    </div>
  );
}
