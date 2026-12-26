import axios from "axios";
import { api } from "@/api/client";

export type VideoUploadOwnerType =
  | "module_item"
  | "program_item_guideline"
  | "library_resource"
  | "training_video";

export type VideoUploadPhase = "preparing" | "uploading" | "finalizing";

export interface DirectVideoUploadResult {
  video_id: string;
  owner_type: VideoUploadOwnerType;
  owner_id: string;
  item_id: string;
  transcode_status: string;
  dispatch: "queued" | "inline" | "dropped";
}

export interface LibraryVideoMeta {
  title?: string;
  description?: string;
  is_published?: boolean;
}

export interface DirectVideoUploadOptions {
  file: File;
  ownerType: VideoUploadOwnerType;
  ownerId?: string;
  libraryModuleId?: string;
  libraryMeta?: LibraryVideoMeta;
  onProgress?: (pct: number) => void;
  onPhase?: (phase: VideoUploadPhase) => void;
  signal?: AbortSignal;
}

interface InitPart {
  part_number: number;
  url: string;
}

interface InitResponse {
  upload_token: string;
  mode: "single" | "multipart";
  content_type: string;
  part_size: number;
  total_parts: number;
  parts: InitPart[];
  expires_in_seconds: number;
}

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB
const MAX_CONCURRENCY = 3;
const MAX_PART_RETRIES = 3;

function makeCanceledError(): Error & { code: string } {
  const err = new Error("Upload canceled") as Error & { code: string };
  err.name = "AbortError";
  err.code = "ERR_CANCELED";
  return err;
}

export function isDirectUploadCanceled(err: unknown): boolean {
  if (axios.isCancel(err)) return true;
  if (err && typeof err === "object") {
    const e = err as { code?: string; name?: string };
    return e.code === "ERR_CANCELED" || e.name === "AbortError" || e.name === "CanceledError";
  }
  return false;
}

export function getUploadErrorMessage(err: unknown, fallback = "Upload failed"): string {
  if (err && typeof err === "object") {
    const e = err as {
      response?: { status?: number; data?: { detail?: unknown } };
      message?: string;
    };
    const detail = e.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
    if (e.response?.status === 413) return "File exceeds the maximum upload size limit (4GB).";
    if (typeof e.message === "string" && e.message.trim()) return e.message;
  }
  return fallback;
}

class PutChunkError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status: number, retryable: boolean) {
    super(message);
    this.name = "PutChunkError";
    this.status = status;
    this.retryable = retryable;
  }
}

function putChunkWithXhr(
  url: string,
  chunk: Blob,
  opts: {
    contentType?: string;
    onLoaded: (bytesLoaded: number) => void;
    signal?: AbortSignal;
  },
): Promise<{ etag: string | null }> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(makeCanceledError());
      return;
    }

    const xhr = new XMLHttpRequest();

    const onAbort = () => {
      xhr.abort();
      reject(makeCanceledError());
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    const cleanup = () => {
      opts.signal?.removeEventListener("abort", onAbort);
    };

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        opts.onLoaded(Math.min(evt.loaded, chunk.size));
      }
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        opts.onLoaded(chunk.size);
        resolve({ etag: xhr.getResponseHeader("ETag") });
        return;
      }
      const retryable = xhr.status === 403 || xhr.status === 408 || xhr.status === 429 || xhr.status >= 500;
      reject(
        new PutChunkError(
          `Direct storage upload failed (HTTP ${xhr.status}).`,
          xhr.status,
          retryable,
        ),
      );
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new PutChunkError(
          "Network or CORS error uploading to storage. Check your connection and R2 CORS policy.",
          0,
          true,
        ),
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(makeCanceledError());
    };

    xhr.open("PUT", url, true);
    if (opts.contentType) {
      xhr.setRequestHeader("Content-Type", opts.contentType);
    }
    xhr.send(chunk);
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeCanceledError());
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(makeCanceledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function abortSessionBestEffort(uploadToken: string): Promise<void> {
  try {
    await api.post("/videos/uploads/abort", { upload_token: uploadToken });
  } catch {
    // Best effort — R2's 1-day lifecycle rule cleans up any orphaned multipart upload.
  }
}

/**
 * Uploads a video file straight from the browser to Cloudflare R2 using
 * presigned single-shot (<= 16 MB) or parallel multipart (> 16 MB) PUTs.
 *
 * Only tiny JSON init/complete/abort calls pass through portal.spacepoint.ae/api,
 * keeping Cloudflare proxy enabled and avoiding API RAM buffering / 502 crashes.
 */
export async function uploadVideoDirect(
  opts: DirectVideoUploadOptions,
): Promise<DirectVideoUploadResult> {
  const { file, ownerType, ownerId, libraryModuleId, libraryMeta, onProgress, onPhase, signal } = opts;

  if (!file || file.size <= 0) {
    throw new Error("Selected video file is empty.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Video exceeds the 4GB limit.");
  }
  if (signal?.aborted) {
    throw makeCanceledError();
  }

  onPhase?.("preparing");
  onProgress?.(0);

  const { data: session } = await api.post<InitResponse>(
    "/videos/uploads/init",
    {
      owner_type: ownerType,
      owner_id: ownerId ?? null,
      library_module_id: libraryModuleId ?? null,
      filename: file.name || "video.mp4",
      size_bytes: file.size,
      content_type: file.type || null,
    },
    { signal },
  );

  const totalSize = file.size;
  const partLoaded = new Array<number>(session.total_parts).fill(0);
  const completedPartsByNum = new Map<number, string>();

  const reportAggregateProgress = () => {
    if (!onProgress) return;
    let sum = 0;
    for (let i = 0; i < partLoaded.length; i++) sum += partLoaded[i];
    // Cap at 99% while raw bytes upload; 100% is emitted when finalizing.
    const pct = Math.min(99, Math.round((sum / totalSize) * 100));
    onProgress(pct);
  };

  onPhase?.("uploading");

  // Internal controller lets one fatal part failure cancel sibling workers cleanly.
  const internalAbort = new AbortController();
  const forwardAbort = () => internalAbort.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  const uploadSinglePart = async (part: InitPart): Promise<void> => {
    const idx = part.part_number - 1;
    const start = idx * session.part_size;
    const end = Math.min(start + session.part_size, totalSize);
    const blob = session.mode === "single" ? file : file.slice(start, end);
    let currentUrl = part.url;

    for (let attempt = 1; attempt <= MAX_PART_RETRIES; attempt++) {
      try {
        const { etag } = await putChunkWithXhr(currentUrl, blob, {
          contentType: session.mode === "single" ? session.content_type : undefined,
          onLoaded: (loaded) => {
            partLoaded[idx] = loaded;
            reportAggregateProgress();
          },
          signal: internalAbort.signal,
        });

        if (session.mode === "multipart") {
          const cleanEtag = etag?.trim();
          if (!cleanEtag) {
            throw new PutChunkError(
              'R2 upload succeeded but the ETag header was hidden by CORS. Add "ExposeHeaders": ["ETag"] to the spacepoint-videos R2 bucket CORS policy.',
              0,
              false,
            );
          }
          completedPartsByNum.set(part.part_number, cleanEtag);
        }
        return;
      } catch (err) {
        if (isDirectUploadCanceled(err) || internalAbort.signal.aborted) {
          throw makeCanceledError();
        }
        const isLast = attempt >= MAX_PART_RETRIES;
        const retryable = err instanceof PutChunkError ? err.retryable : false;
        if (isLast || !retryable) {
          throw err;
        }
        // Reset only this part's byte counter so overall progress stays steady.
        partLoaded[idx] = 0;
        reportAggregateProgress();

        // If a presigned URL expired mid-upload (HTTP 403), request a fresh one.
        if (err instanceof PutChunkError && err.status === 403) {
          const { data: refreshed } = await api.post<{ parts: InitPart[] }>(
            "/videos/uploads/part-urls",
            { upload_token: session.upload_token, part_numbers: [part.part_number] },
            { signal: internalAbort.signal },
          );
          const fresh = refreshed.parts.find((p) => p.part_number === part.part_number);
          if (fresh) currentUrl = fresh.url;
        }

        await sleep(1000 * Math.pow(2, attempt - 1), internalAbort.signal);
      }
    }
  };

  try {
    let cursor = 0;
    const workerCount = Math.min(MAX_CONCURRENCY, session.parts.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= session.parts.length) return;
        await uploadSinglePart(session.parts[idx]);
      }
    });
    await Promise.all(workers);

    onPhase?.("finalizing");
    onProgress?.(100);

    const completedParts =
      session.mode === "multipart"
        ? Array.from(completedPartsByNum.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([part_number, etag]) => ({ part_number, etag }))
        : null;

    const { data: finished } = await api.post<DirectVideoUploadResult>(
      "/videos/uploads/complete",
      {
        upload_token: session.upload_token,
        parts: completedParts,
        library_meta: libraryMeta ?? null,
      },
      { signal },
    );
    return finished;
  } catch (err) {
    internalAbort.abort();
    void abortSessionBestEffort(session.upload_token);
    throw err;
  } finally {
    signal?.removeEventListener("abort", forwardAbort);
  }
}
