import { useCallback, useState } from "react";
import { Download, Eye, EyeOff, Trash2 } from "lucide-react";
import { fetchDevAttachmentBlobUrlApi } from "@/api/devTickets";
import type { DevAttachment } from "@/types/devTickets";
import {
  formatBytes,
  formatTicketDateTime,
  isPreviewableMime,
} from "@/components/dev/ticketUtils";
import { AttachmentLabelControl } from "@/components/dev/AttachmentLabelControl";
import { InlineMediaPreview } from "@/components/dev/InlineMediaPreview";

export function TicketAttachmentItem({
  attachment,
  onDownload,
  onRemove,
  removePending = false,
  onLabelSave,
  labelPending = false,
  defaultExpanded = false,
}: {
  attachment: DevAttachment;
  onDownload: (attachment: DevAttachment) => void;
  onRemove?: (attachment: DevAttachment) => void;
  removePending?: boolean;
  onLabelSave?: (attachment: DevAttachment, label: string | null) => void;
  labelPending?: boolean;
  defaultExpanded?: boolean;
}) {
  const previewable = isPreviewableMime(attachment.content_type);
  const [showPreview, setShowPreview] = useState(defaultExpanded && previewable);

  const loadBlobUrl = useCallback(
    () => fetchDevAttachmentBlobUrlApi(attachment.ticket_id, attachment.id),
    [attachment.ticket_id, attachment.id],
  );

  return (
    <div className="flex flex-col gap-2 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words text-xs font-semibold text-foreground">
            {attachment.file_name}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums text-muted-foreground">
            <span>{formatBytes(attachment.size_bytes)}</span>
            {attachment.uploaded_by_name && <span>{attachment.uploaded_by_name}</span>}
            <span>{formatTicketDateTime(attachment.created_at)}</span>
          </span>
          {(attachment.label || onLabelSave) && (
            <AttachmentLabelControl
              value={attachment.label}
              editable={!!onLabelSave}
              disabled={labelPending}
              onSave={(label) => onLabelSave?.(attachment, label)}
            />
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {previewable && (
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary"
            >
              {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
              {showPreview ? "Hide" : "Preview"}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDownload(attachment)}
            aria-label={`Download ${attachment.file_name}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:border-primary"
          >
            <Download size={13} />
            Download
          </button>
          {onRemove && (
            <button
              type="button"
              disabled={removePending}
              onClick={() => onRemove(attachment)}
              aria-label={`Remove ${attachment.file_name}`}
              className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-rose-500/60 px-2 text-xs font-medium text-rose-600 hover:bg-rose-500/10 disabled:opacity-50 dark:text-rose-400"
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
      {previewable && showPreview && (
        <InlineMediaPreview
          fileName={attachment.file_name}
          contentType={attachment.content_type}
          loadBlobUrl={loadBlobUrl}
        />
      )}
    </div>
  );
}
