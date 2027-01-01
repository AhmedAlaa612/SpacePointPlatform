import { useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2, Trash2, Upload } from "lucide-react";
import SignatureCanvas from "react-signature-canvas";
import { resolveText } from "../../engine/bilingual";
import type { UploadedFileRef } from "../../schema/types";
import type { BlockRenderProps } from "./types";

function formatFileSize(bytes?: number): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function FileUploadBlock({
  block,
  value,
  onChange,
  lang,
  error,
  readOnly,
  onUploadFile,
}: BlockRenderProps) {
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const templateUrl =
    typeof block.config?.template_url === "string"
      ? block.config.template_url.trim()
      : "";
  const rawMaxMb = Number(block.config?.max_size_mb);
  const maxSizeMb = Number.isFinite(rawMaxMb) && rawMaxMb > 0 ? rawMaxMb : 10;
  const allowedExtensions = Array.isArray(block.config?.allowed_extensions)
    ? block.config.allowed_extensions
        .map((ext) => String(ext).trim().toLowerCase().replace(/^\./, ""))
        .filter(Boolean)
    : [];
  const acceptAttr =
    allowedExtensions.length > 0
      ? allowedExtensions.map((ext) => `.${ext}`).join(",")
      : undefined;

  const fileRef =
    value && typeof value === "object" ? (value as Partial<UploadedFileRef>) : null;
  const hasFile = Boolean(fileRef?.name);

  const processFile = async (file: File) => {
    if (readOnly || uploading) return;
    setLocalError(null);

    if (allowedExtensions.length > 0) {
      const ext = file.name.split(".").pop()?.toLowerCase() || "";
      if (!allowedExtensions.includes(ext)) {
        setLocalError(
          lang === "ar"
            ? `نوع الملف غير مدعوم. الأنواع المسموح بها: ${allowedExtensions.map((e) => e.toUpperCase()).join(", ")}`
            : `Unsupported file type. Allowed: ${allowedExtensions.map((e) => e.toUpperCase()).join(", ")}`
        );
        return;
      }
    }

    if (file.size > maxSizeMb * 1024 * 1024) {
      setLocalError(
        lang === "ar"
          ? `يتجاوز حجم الملف الحد الأقصى (${maxSizeMb} MB).`
          : `File exceeds maximum size (${maxSizeMb} MB).`
      );
      return;
    }

    if (onUploadFile) {
      setUploading(true);
      try {
        const uploaded = await onUploadFile(file);
        onChange(uploaded);
      } catch {
        setLocalError(
          lang === "ar"
            ? "تعذر رفع الملف. حاول مرة أخرى."
            : "Failed to upload file. Please try again."
        );
      } finally {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    } else {
      onChange({ name: file.name, url: "", path: file.name, size: file.size });
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleClear = () => {
    if (readOnly) return;
    setLocalError(null);
    onChange(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const activeError = Boolean(error || localError);
  const formattedSize = formatFileSize(fileRef?.size);

  return (
    <div className="space-y-2.5">
      {templateUrl && (
        <div className="flex justify-start">
          <a
            href={templateUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              borderColor: "var(--sp-form-border)",
              backgroundColor: "var(--sp-form-surface)",
              color: "var(--sp-form-text)",
              borderWidth: "1px",
              borderStyle: "solid",
            }}
            className="inline-flex h-9 items-center gap-2 px-3.5 text-xs font-medium transition-opacity hover:opacity-80"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{lang === "ar" ? "تحميل النموذج" : "Download template"}</span>
          </a>
        </div>
      )}

      {hasFile ? (
        <div
          style={{
            borderRadius: "var(--sp-form-radius, 10px)",
            borderColor: activeError ? "#E11D48" : "var(--sp-form-border)",
            backgroundColor: "var(--sp-form-surface)",
            color: "var(--sp-form-text)",
            borderWidth: "1px",
            borderStyle: "solid",
          }}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <FileText
              className="h-4 w-4 shrink-0"
              style={{ color: "var(--sp-form-accent)" }}
            />
            <div className="min-w-0 space-y-0.5">
              {readOnly && fileRef?.url ? (
                <a
                  href={fileRef.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-words text-sm font-medium underline-offset-2 hover:underline"
                >
                  {fileRef.name}
                </a>
              ) : (
                <div className="break-words text-sm font-medium">{fileRef?.name}</div>
              )}
              {formattedSize && (
                <div
                  style={{ color: "var(--sp-form-muted)" }}
                  className="text-xs tabular-nums"
                >
                  {formattedSize}
                </div>
              )}
            </div>
          </div>

          {!readOnly && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={lang === "ar" ? "إزالة الملف" : "Remove file"}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-muted)",
                borderWidth: "1px",
                borderStyle: "solid",
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-opacity hover:opacity-80"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{lang === "ar" ? "إزالة" : "Clear"}</span>
            </button>
          )}
        </div>
      ) : (
        <label
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!readOnly && !uploading) setIsDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!readOnly && !uploading) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) void processFile(dropped);
          }}
          style={{
            borderRadius: "var(--sp-form-radius, 10px)",
            borderColor: isDragging
              ? "var(--sp-form-accent)"
              : activeError
                ? "#E11D48"
                : "var(--sp-form-border)",
            backgroundColor: "var(--sp-form-surface)",
            color: "var(--sp-form-text)",
            borderWidth: "1px",
            borderStyle: "dashed",
          }}
          className={
            readOnly || uploading
              ? "flex cursor-not-allowed flex-col items-center justify-center gap-2 px-4 py-7 text-center opacity-70"
              : "flex cursor-pointer flex-col items-center justify-center gap-2 px-4 py-7 text-center transition-colors"
          }
        >
          {uploading ? (
            <Loader2
              className="h-5 w-5 animate-spin"
              style={{ color: "var(--sp-form-accent)" }}
            />
          ) : (
            <Upload
              className="h-5 w-5"
              style={{
                color: isDragging ? "var(--sp-form-accent)" : "var(--sp-form-muted)",
              }}
            />
          )}

          <span className="text-sm font-medium">
            {uploading
              ? lang === "ar"
                ? "جارٍ رفع الملف..."
                : "Uploading file..."
              : lang === "ar"
                ? "اسحب الملف إلى هنا أو اضغط للاختيار"
                : "Drag and drop a file here, or click to browse"}
          </span>

          <div
            style={{ color: "var(--sp-form-muted)" }}
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs tabular-nums"
          >
            {allowedExtensions.length > 0 && (
              <span>
                {allowedExtensions.map((ext) => ext.toUpperCase()).join(", ")}
              </span>
            )}
            <span>
              {lang === "ar"
                ? `الحد الأقصى ${maxSizeMb} MB`
                : `Max ${maxSizeMb} MB`}
            </span>
          </div>

          <input
            ref={inputRef}
            type="file"
            accept={acceptAttr}
            disabled={readOnly || uploading}
            className="hidden"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              if (selected) void processFile(selected);
            }}
          />
        </label>
      )}

      {localError && (
        <p className="text-xs font-medium" style={{ color: "#E11D48" }}>
          {localError}
        </p>
      )}
    </div>
  );
}

export function SignatureBlock({
  value,
  onChange,
  lang,
  error,
  readOnly,
}: BlockRenderProps) {
  const sigRef = useRef<SignatureCanvas | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(560);
  const [hasDrawn, setHasDrawn] = useState(false);

  const savedUrl = typeof value === "string" ? value.trim() : "";
  const showSavedPreview = Boolean(savedUrl) && !hasDrawn;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(240, Math.floor(el.clientWidth));
      setCanvasWidth((prev) => (Math.abs(prev - next) > 2 ? next : prev));
    };

    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const handleClear = () => {
    if (readOnly) return;
    sigRef.current?.clear();
    setHasDrawn(false);
    onChange("");
  };

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        style={{
          borderRadius: "var(--sp-form-radius, 10px)",
          borderColor: error ? "#E11D48" : "var(--sp-form-border)",
          borderWidth: "1px",
          borderStyle: "solid",
          backgroundColor: "#FFFFFF",
        }}
        className="relative h-40 w-full overflow-hidden"
      >
        <div
          aria-hidden="true"
          style={{ borderBottomWidth: "1px", borderBottomStyle: "dashed", borderColor: "#D1D5DB" }}
          className="pointer-events-none absolute inset-x-6 bottom-8"
        />

        {showSavedPreview ? (
          <img
            src={savedUrl}
            alt={lang === "ar" ? "التوقيع المحفوظ" : "Saved signature"}
            className="h-full w-full object-contain p-3"
          />
        ) : (
          <SignatureCanvas
            ref={sigRef}
            penColor="#140D21"
            canvasProps={{
              width: canvasWidth,
              height: 160,
              className: readOnly
                ? "pointer-events-none h-full w-full"
                : "h-full w-full cursor-crosshair touch-none",
            }}
            onEnd={() => {
              if (!readOnly && sigRef.current && !sigRef.current.isEmpty()) {
                setHasDrawn(true);
                onChange(sigRef.current.toDataURL("image/png"));
              }
            }}
          />
        )}
      </div>

      {!readOnly && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={handleClear}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              borderColor: "var(--sp-form-border)",
              color: "var(--sp-form-muted)",
              borderWidth: "1px",
              borderStyle: "solid",
            }}
            className="inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium transition-opacity hover:opacity-80"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{lang === "ar" ? "مسح التوقيع" : "Clear"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function DividerBlock({ block, lang }: BlockRenderProps) {
  const rawLabel = resolveText(block.label, lang).trim();
  const showLabel =
    rawLabel.length > 0 &&
    rawLabel.toLowerCase() !== "divider" &&
    rawLabel !== "فاصل";

  if (!showLabel) {
    return (
      <hr
        style={{
          borderTopWidth: "1px",
          borderTopStyle: "solid",
          borderColor: "var(--sp-form-border)",
        }}
        className="my-2 w-full border-0"
      />
    );
  }

  return (
    <div className="my-2 flex w-full items-center gap-4">
      <div
        style={{
          borderTopWidth: "1px",
          borderTopStyle: "solid",
          borderColor: "var(--sp-form-border)",
        }}
        className="h-0 flex-1"
      />
      <span
        style={{ color: "var(--sp-form-muted)" }}
        className="shrink-0 text-xs font-medium"
      >
        {rawLabel}
      </span>
      <div
        style={{
          borderTopWidth: "1px",
          borderTopStyle: "solid",
          borderColor: "var(--sp-form-border)",
        }}
        className="h-0 flex-1"
      />
    </div>
  );
}
