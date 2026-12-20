import type { ClipboardEvent, DragEvent } from "react";
import axios from "axios";

/** Returns true when an Axios/fetch upload error was caused by user abort. */
export function isUploadAborted(err: unknown): boolean {
  if (axios.isCancel(err)) return true;
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; code?: string };
  return (
    e.name === "CanceledError" ||
    e.name === "AbortError" ||
    e.code === "ERR_CANCELED"
  );
}

function timestampTag(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function extFromMime(mime: string): string {
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  if (mime.includes("gif")) return "gif";
  if (mime.includes("pdf")) return "pdf";
  if (mime.includes("mp4")) return "mp4";
  if (mime.includes("webm")) return "webm";
  return "bin";
}

/** Extracts pasted images or files from a React ClipboardEvent, renaming
 * generic/unnamed clipboard blobs so multiple pasted screenshots stay distinct. */
export function extractClipboardFiles(e: ClipboardEvent): File[] {
  const items = e.clipboardData?.items;
  const out: File[] = [];
  const tag = timestampTag();

  if (items && items.length > 0) {
    let idx = 0;
    for (const item of Array.from(items)) {
      if (item.kind !== "file") continue;
      const raw = item.getAsFile();
      if (!raw) continue;
      const generic =
        !raw.name ||
        raw.name === "image.png" ||
        raw.name === "blob" ||
        raw.name === "image.jpg" ||
        raw.name === "image.jpeg";
      if (generic) {
        idx += 1;
        const suffix = idx > 1 ? `-${idx}` : "";
        const ext = extFromMime(raw.type || "");
        out.push(
          new File([raw], `pasted-${tag}${suffix}.${ext}`, {
            type: raw.type || "application/octet-stream",
            lastModified: Date.now(),
          }),
        );
      } else {
        out.push(raw);
      }
    }
  }

  if (out.length === 0 && e.clipboardData?.files?.length) {
    return Array.from(e.clipboardData.files);
  }
  return out;
}

/** Extracts dropped files from a React DragEvent. */
export function extractDroppedFiles(e: DragEvent): File[] {
  return Array.from(e.dataTransfer?.files ?? []);
}

/** Trims and normalizes a user-entered link URL. Auto-prefixes https:// when
 * no scheme is present and strictly allows only http:// and https:// URLs. */
export function normalizeClientUrl(raw: string): string | null {
  let trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.includes("://")) {
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/.exec(trimmed);
    if (schemeMatch && !/^\d+(\/|$)/.test(schemeMatch[2])) {
      return null;
    }
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Returns a readable hostname (without leading www.) for link display fallback. */
export function formatLinkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
