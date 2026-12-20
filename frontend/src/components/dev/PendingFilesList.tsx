import { useEffect, useMemo } from "react";
import { FileText, Film, Paperclip, X } from "lucide-react";
import { formatBytes } from "@/components/dev/ticketUtils";

/** Displays staged/pending files before upload or comment submit, with live
 * square thumbnails for images (revoking object URLs cleanly on cleanup). */
export function PendingFilesList({
  files,
  onRemove,
  disabled = false,
}: {
  files: File[];
  onRemove: (index: number) => void;
  disabled?: boolean;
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
        return (
          <li
            key={`${file.name}-${file.lastModified}-${file.size}-${idx}`}
            className="flex items-center gap-2.5 rounded-[10px] border border-border bg-background px-2.5 py-2 text-xs"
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
              <p className="tabular-nums text-[11px] text-muted-foreground">
                {formatBytes(file.size)}
              </p>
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
