import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Spinner } from "@/components/ui/primitives";
import { isImageMime, isPdfMime, isVideoMime } from "@/components/dev/ticketUtils";

/**
 * Renders authenticated inline preview for images, videos, and PDFs using a
 * fetched object URL, revoking it automatically on unmount.
 */
export function InlineMediaPreview({
  fileName,
  contentType,
  loadBlobUrl,
}: {
  fileName: string;
  contentType: string;
  loadBlobUrl: () => Promise<string>;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let created: string | null = null;
    setUrl(null);
    setError(null);

    loadBlobUrl()
      .then((blobUrl) => {
        if (!active) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        created = blobUrl;
        setUrl(blobUrl);
      })
      .catch(() => {
        if (active) setError("Could not load preview.");
      });

    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [loadBlobUrl]);

  if (error) {
    return (
      <p className="rounded-[10px] border border-rose-500/40 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
        {error}
      </p>
    );
  }

  if (!url) {
    return (
      <div className="flex items-center justify-center rounded-[10px] border border-border py-8">
        <Spinner size="sm" />
      </div>
    );
  }

  if (isVideoMime(contentType)) {
    return (
      <video
        src={url}
        controls
        preload="metadata"
        className="max-h-[420px] w-full rounded-[10px] border border-border bg-black"
      >
        {fileName}
      </video>
    );
  }

  if (isImageMime(contentType)) {
    return (
      <img
        src={url}
        alt={fileName}
        className="max-h-[420px] w-auto max-w-full rounded-[10px] border border-border object-contain"
      />
    );
  }

  if (isPdfMime(contentType)) {
    return (
      <div className="flex flex-col gap-2">
        <object
          data={url}
          type="application/pdf"
          className="h-[420px] w-full rounded-[10px] border border-border"
        >
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-medium text-foreground hover:border-primary"
          >
            <ExternalLink size={13} /> Open {fileName}
          </a>
        </object>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-affair hover:underline dark:text-primary"
        >
          <ExternalLink size={13} /> Open PDF in new tab
        </a>
      </div>
    );
  }

  return null;
}
