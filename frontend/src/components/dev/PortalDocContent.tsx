import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileText, Video } from "lucide-react";
import { MarkdownContent } from "@/components/lms/MarkdownContent";
import { InlineMediaPreview } from "@/components/dev/InlineMediaPreview";
import {
  downloadPortalDocsMediaApi,
  fetchPortalDocsMediaBlobUrlApi,
} from "@/api/portalDocs";
import type { PortalDocsMedia } from "@/types/portalDocs";
import {
  formatBytes,
  isImageMime,
  isPdfMime,
  isPreviewableMime,
  isVideoMime,
} from "@/components/dev/ticketUtils";

const EMBED_LINE_RE = /^!\[([^\]]*)\]\((media|pending):([^)]+)\)\s*$/;

type ContentSegment =
  | { kind: "markdown"; text: string }
  | { kind: "embed"; alt: string; source: "media" | "pending"; ref: string };

/**
 * Returns the IDs / filenames embedded inline inside the Markdown body so
 * callers avoid rendering duplicates in the automatic top/bottom media lists.
 */
export function extractEmbeddedMediaRefs(contentMd: string): {
  mediaIds: Set<string>;
  pendingNames: Set<string>;
} {
  const mediaIds = new Set<string>();
  const pendingNames = new Set<string>();
  let inFence = false;
  for (const line of (contentMd || "").replace(/\r\n/g, "\n").split("\n")) {
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(EMBED_LINE_RE);
    if (!match) continue;
    if (match[2] === "media") mediaIds.add(match[3].trim());
    else pendingNames.add(match[3].trim());
  }
  return { mediaIds, pendingNames };
}

function parseSegments(contentMd: string): ContentSegment[] {
  const lines = (contentMd || "").replace(/\r\n/g, "\n").split("\n");
  const segments: ContentSegment[] = [];
  let mdBuffer: string[] = [];
  let inFence = false;

  const flushMd = () => {
    const joined = mdBuffer.join("\n");
    if (joined.trim()) {
      segments.push({ kind: "markdown", text: joined });
    }
    mdBuffer = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inFence = !inFence;
      mdBuffer.push(line);
      continue;
    }
    if (!inFence) {
      const match = line.match(EMBED_LINE_RE);
      if (match) {
        flushMd();
        segments.push({
          kind: "embed",
          alt: match[1].trim(),
          source: match[2] as "media" | "pending",
          ref: match[3].trim(),
        });
        continue;
      }
    }
    mdBuffer.push(line);
  }
  flushMd();
  return segments;
}

function SavedMediaEmbed({ media, alt }: { media: PortalDocsMedia; alt: string }) {
  const previewable = isPreviewableMime(media.content_type);
  const loadBlobUrl = useCallback(
    () => fetchPortalDocsMediaBlobUrlApi(media.article_id, media.id),
    [media.article_id, media.id],
  );
  const showCaption = Boolean(alt && alt !== media.file_name);

  if (!previewable) {
    return (
      <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-background p-3">
        <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-foreground">
          <FileText size={14} className="shrink-0 text-affair dark:text-primary" />
          <span className="break-words">{media.file_name}</span>
          <span className="tabular-nums text-muted-foreground">
            {formatBytes(media.size_bytes)}
          </span>
        </span>
        <button
          type="button"
          onClick={() =>
            void downloadPortalDocsMediaApi(media.article_id, media.id, media.file_name)
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-xs font-medium text-foreground hover:border-primary"
        >
          <Download size={13} /> Download
        </button>
      </div>
    );
  }

  return (
    <figure className="my-4 flex flex-col gap-2">
      <InlineMediaPreview
        fileName={media.file_name}
        contentType={media.content_type}
        loadBlobUrl={loadBlobUrl}
      />
      {showCaption && (
        <figcaption className="text-xs text-muted-foreground">{alt}</figcaption>
      )}
    </figure>
  );
}

export function PendingFilePreview({ file, alt }: { file: File; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const ctype = file.type || "";
  const previewable = isImageMime(ctype) || isVideoMime(ctype) || isPdfMime(ctype);

  useEffect(() => {
    if (!previewable) return;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file, previewable]);

  const showCaption = Boolean(alt && alt !== file.name);

  if (!previewable || !url) {
    return (
      <div className="my-3 flex items-center justify-between gap-2 rounded-[10px] border border-border bg-background p-3 text-xs">
        <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-foreground">
          {isVideoMime(ctype) ? (
            <Video size={14} className="shrink-0 text-affair dark:text-primary" />
          ) : (
            <FileText size={14} className="shrink-0 text-affair dark:text-primary" />
          )}
          <span className="break-words">{file.name}</span>
        </span>
        <span className="tabular-nums text-muted-foreground">{formatBytes(file.size)}</span>
      </div>
    );
  }

  return (
    <figure className="my-4 flex flex-col gap-2">
      {isVideoMime(ctype) && (
        <video
          src={url}
          controls
          preload="metadata"
          className="max-h-[420px] w-full rounded-[10px] border border-border bg-black"
        >
          {file.name}
        </video>
      )}
      {isImageMime(ctype) && (
        <img
          src={url}
          alt={alt || file.name}
          className="max-h-[420px] w-auto max-w-full rounded-[10px] border border-border object-contain"
        />
      )}
      {isPdfMime(ctype) && (
        <object
          data={url}
          type="application/pdf"
          className="h-[420px] w-full rounded-[10px] border border-border"
        >
          <span className="text-xs text-muted-foreground">{file.name}</span>
        </object>
      )}
      {showCaption && (
        <figcaption className="text-xs text-muted-foreground">{alt}</figcaption>
      )}
    </figure>
  );
}

/**
 * Renders Documentation Markdown interspersed with inline embedded media
 * (`![alt](media:<id>)` and unsaved `![alt](pending:<file_name>)`).
 */
export function PortalDocContent({
  content,
  media = [],
  pendingFiles = [],
}: {
  content: string;
  media?: PortalDocsMedia[];
  pendingFiles?: File[];
}) {
  const segments = useMemo(() => parseSegments(content), [content]);
  const mediaById = useMemo(() => {
    const map = new Map<string, PortalDocsMedia>();
    for (const m of media) map.set(m.id, m);
    return map;
  }, [media]);
  const pendingByName = useMemo(() => {
    const map = new Map<string, File>();
    for (const f of pendingFiles) map.set(f.name, f);
    return map;
  }, [pendingFiles]);

  if (!content.trim()) return null;

  return (
    <div className="flex flex-col gap-1">
      {segments.map((seg, idx) => {
        if (seg.kind === "markdown") {
          return <MarkdownContent key={`md-${idx}`} content={seg.text} />;
        }
        if (seg.source === "media") {
          const item = mediaById.get(seg.ref);
          if (!item) return null;
          return <SavedMediaEmbed key={`m-${idx}-${seg.ref}`} media={item} alt={seg.alt} />;
        }
        const file = pendingByName.get(seg.ref);
        if (!file) return null;
        return <PendingFilePreview key={`p-${idx}-${seg.ref}`} file={file} alt={seg.alt} />;
      })}
    </div>
  );
}
