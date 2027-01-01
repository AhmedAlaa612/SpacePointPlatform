import { useRef, useState } from "react";
import { FileText, Film, Image as ImageIcon, Link2, Loader2, Trash2, Upload } from "lucide-react";
import { uploadFormAssetApi } from "../../api/formsApi";

export interface AssetUploadDropzoneProps {
  formId: string;
  value?: string | null;
  onChange: (url: string | null) => void;
  accept?: string;
  kind?: "image" | "video" | "pdf";
  label?: string;
  compact?: boolean;
  focalPoint?: { x: number; y: number };
  onFocalPointChange?: (x: number, y: number) => void;
  brightness?: number;
}

/**
 * Reusable drag-and-drop upload zone + paste-URL fallback wired to
 * `POST /forms/{id}/assets`. Supports interactive click-to-set focal point
 * for cover banners and Focused-mode per-question imagery.
 */
export function AssetUploadDropzone({
  formId,
  value,
  onChange,
  accept = "image/*",
  kind = "image",
  label,
  compact = false,
  focalPoint,
  onFocalPointChange,
  brightness,
}: AssetUploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const Icon = kind === "video" ? Film : kind === "pdf" ? FileText : ImageIcon;
  const hasValue = Boolean(value && value.trim());

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const uploaded = await uploadFormAssetApi(formId, file);
      onChange(uploaded.url);
      setShowUrlInput(false);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleFocalClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!onFocalPointChange) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)));
    onFocalPointChange(x, y);
  };

  const applyUrl = () => {
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      onChange(null);
      setShowUrlInput(false);
      return;
    }
    if (!/^(https?:\/\/|\/)/i.test(trimmed)) {
      setError("Enter a valid http(s) or relative URL");
      return;
    }
    setError(null);
    onChange(trimmed);
    setShowUrlInput(false);
    setUrlDraft("");
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-semibold text-muted-foreground">{label}</label>
          <button
            type="button"
            onClick={() => {
              setShowUrlInput((prev) => !prev);
              setUrlDraft(value ?? "");
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
          >
            <Link2 className="h-3 w-3" />
            <span>{showUrlInput ? "Upload" : "URL"}</span>
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {showUrlInput ? (
        <div className="flex items-center gap-1.5">
          <input
            type="url"
            value={urlDraft}
            onChange={(e) => {
              setUrlDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyUrl();
              }
            }}
            placeholder="https://"
            className="h-9 min-w-0 flex-1 rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={applyUrl}
            className="h-9 shrink-0 rounded-[10px] bg-affair px-3 text-xs font-semibold text-white hover:opacity-90"
          >
            Set
          </button>
        </div>
      ) : hasValue ? (
        <div className="space-y-1.5">
          {kind === "image" ? (
            <div
              onClick={handleFocalClick}
              title={onFocalPointChange ? "Click to set focal point" : undefined}
              className={`relative overflow-hidden rounded-[10px] border border-border bg-secondary/40 ${
                compact ? "h-20" : "h-32"
              } ${onFocalPointChange ? "cursor-crosshair" : ""}`}
            >
              <img
                src={value!}
                alt=""
                style={{
                  objectPosition: focalPoint ? `${focalPoint.x}% ${focalPoint.y}%` : undefined,
                  filter: typeof brightness === "number" ? `brightness(${brightness}%)` : undefined,
                }}
                className="h-full w-full object-cover"
              />
              {onFocalPointChange && focalPoint && (
                <span
                  aria-hidden="true"
                  style={{ left: `${focalPoint.x}%`, top: `${focalPoint.y}%` }}
                  className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/80"
                />
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-[10px] border border-border bg-transparent px-3 py-2 text-xs text-foreground">
              <Icon className="h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 break-all font-mono text-[11px]">
                {value}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1.5 rounded-[10px] border border-border px-2.5 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              <span>{uploading ? "Uploading..." : "Replace"}</span>
            </button>
            <div className="flex items-center gap-2">
              {focalPoint && onFocalPointChange && (
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {focalPoint.x}% {focalPoint.y}%
                </span>
              )}
              <button
                type="button"
                aria-label="Remove asset"
                onClick={() => onChange(null)}
                className="inline-flex h-7 items-center gap-1 rounded-[10px] border border-border px-2 text-[11px] font-medium text-rose-500 transition-colors hover:border-rose-500"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => !uploading && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !uploading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed text-center transition-colors ${
            compact ? "px-3 py-3" : "px-4 py-5"
          } ${
            dragging
              ? "border-primary bg-primary/5 text-primary"
              : "border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
          }`}
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
          ) : (
            <Icon className="h-4 w-4" />
          )}
          <span className="text-xs font-medium">
            {uploading ? "Uploading..." : compact ? "Upload" : "Drop file or click to upload"}
          </span>
        </div>
      )}

      {!label && !showUrlInput && !hasValue && (
        <button
          type="button"
          onClick={() => {
            setShowUrlInput(true);
            setUrlDraft(value ?? "");
          }}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-primary"
        >
          <Link2 className="h-3 w-3" />
          <span>Paste URL</span>
        </button>
      )}

      {error && <p className="text-[11px] font-medium text-rose-500">{error}</p>}
    </div>
  );
}
