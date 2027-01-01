import { useEffect, useState } from "react";
import {
  Check,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Maximize2,
  X,
} from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import {
  OTHER_OPTION_ID,
  encodeOtherValue,
  getOtherText,
  isOtherValue,
} from "../../engine/otherOption";
import type { BlockOption, LocalizedText } from "../../schema/types";
import { FormPdfCanvasViewer } from "./FormPdfCanvasViewer";
import type { BlockRenderProps } from "./types";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function getOptionCapacity(
  opt: BlockOption,
  optionUsage?: Record<string, number>
): { remaining: number; isFull: boolean } | null {
  if (
    typeof opt.max_capacity !== "number" ||
    !Number.isFinite(opt.max_capacity) ||
    opt.max_capacity < 1
  ) {
    return null;
  }
  const used = optionUsage?.[opt.id] ?? 0;
  const remaining = Math.max(0, opt.max_capacity - used);
  return { remaining, isFull: remaining === 0 };
}

function toEmbedVideoUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host.includes("youtube.com")) {
      const v = u.searchParams.get("v");
      if (v) return `https://www.youtube.com/embed/${v}`;
      const segments = u.pathname.split("/").filter(Boolean);
      const markerIdx = segments.findIndex((s) =>
        ["embed", "shorts", "live"].includes(s)
      );
      if (markerIdx >= 0 && segments[markerIdx + 1]) {
        return `https://www.youtube.com/embed/${segments[markerIdx + 1]}`;
      }
      return null;
    }
    if (host.includes("youtu.be")) {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host.includes("vimeo.com")) {
      const id = u.pathname
        .split("/")
        .filter((s) => Boolean(s) && /^\d+$/.test(s))
        .pop();
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function getAspectClass(aspectRatio: string): string {
  switch (aspectRatio) {
    case "16:9":
      return "aspect-video";
    case "4:3":
      return "aspect-[4/3]";
    case "21:9":
      return "aspect-[21/9]";
    default:
      return "";
  }
}

export function ImageBlock({ block, lang }: BlockRenderProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const url = typeof block.config?.url === "string" ? block.config.url.trim() : "";
  const aspectRatio =
    typeof block.config?.aspect_ratio === "string" ? block.config.aspect_ratio : "auto";
  const objectFit = block.config?.object_fit === "contain" ? "contain" : "cover";
  const alt =
    resolveText(block.config?.alt as LocalizedText | undefined, lang) ||
    resolveText(block.label, lang);
  const caption = resolveText(block.config?.caption as LocalizedText | undefined, lang);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen]);

  if (!url) {
    return (
      <div
        style={{
          borderColor: "var(--sp-form-border)",
          color: "var(--sp-form-muted)",
          borderRadius: "var(--sp-form-radius, 10px)",
          borderWidth: "1px",
          borderStyle: "dashed",
        }}
        className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center text-xs font-medium"
      >
        <ImageIcon className="h-5 w-5 opacity-70" />
        <span>
          {lang === "ar"
            ? "أضف صورة من الإعدادات"
            : "Add an image in the inspector"}
        </span>
      </div>
    );
  }

  const aspectClass = getAspectClass(aspectRatio);
  const isAuto = !aspectClass;

  return (
    <>
      <figure className="space-y-2.5">
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label={lang === "ar" ? "تكبير الصورة" : "Zoom image"}
          style={{
            borderRadius: "var(--sp-form-radius, 10px)",
            borderColor: "var(--sp-form-border)",
            backgroundColor: "var(--sp-form-surface)",
            borderWidth: "1px",
            borderStyle: "solid",
          }}
          className={`group relative block w-full overflow-hidden p-0 text-start transition-colors hover:border-[var(--sp-form-accent)] ${aspectClass}`}
        >
          <img
            src={url}
            alt={alt}
            className={`w-full ${
              isAuto
                ? objectFit === "contain"
                  ? "max-h-[34rem] object-contain"
                  : "max-h-[34rem] object-cover"
                : objectFit === "contain"
                  ? "h-full object-contain"
                  : "h-full object-cover"
            }`}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 end-3 inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </span>
        </button>

        {caption ? (
          <figcaption
            style={{ color: "var(--sp-form-muted)" }}
            className="text-start text-xs leading-relaxed"
          >
            {caption}
          </figcaption>
        ) : null}
      </figure>

      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt || (lang === "ar" ? "معاينة الصورة" : "Image preview")}
          dir={lang === "ar" ? "rtl" : "ltr"}
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3 bg-black/90 p-4 sm:p-8"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label={lang === "ar" ? "إغلاق" : "Close"}
            style={{ borderWidth: "1px", borderStyle: "solid" }}
            className="fixed end-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-[10px] border-white/25 bg-black/75 text-white transition-colors hover:border-white"
          >
            <X className="h-4 w-4" />
          </button>

          <img
            src={url}
            alt={alt}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82vh] max-w-[92vw] rounded-[10px] object-contain"
          />

          {caption ? (
            <p
              onClick={(e) => e.stopPropagation()}
              className="max-w-2xl text-center text-xs leading-relaxed text-white/80"
            >
              {caption}
            </p>
          ) : null}
        </div>
      )}
    </>
  );
}

export function VideoBlock({ block, lang }: BlockRenderProps) {
  const url = typeof block.config?.url === "string" ? block.config.url.trim() : "";
  const caption = resolveText(block.config?.caption as LocalizedText | undefined, lang);
  const title = resolveText(block.label, lang) || (lang === "ar" ? "فيديو" : "Video");

  if (!url) {
    return (
      <div
        style={{
          borderColor: "var(--sp-form-border)",
          color: "var(--sp-form-muted)",
          borderRadius: "var(--sp-form-radius, 10px)",
          borderWidth: "1px",
          borderStyle: "dashed",
        }}
        className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center text-xs font-medium"
      >
        <Film className="h-5 w-5 opacity-70" />
        <span>
          {lang === "ar"
            ? "أضف رابط الفيديو من الإعدادات"
            : "Add a video URL in the inspector"}
        </span>
      </div>
    );
  }

  const embedUrl = toEmbedVideoUrl(url);

  return (
    <figure className="space-y-2.5">
      <div
        style={{
          borderRadius: "var(--sp-form-radius, 10px)",
          borderColor: "var(--sp-form-border)",
          borderWidth: "1px",
          borderStyle: "solid",
        }}
        className="aspect-video w-full overflow-hidden bg-black"
      >
        {embedUrl ? (
          <iframe
            src={embedUrl}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : (
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            className="h-full w-full bg-black object-contain"
          />
        )}
      </div>

      {caption ? (
        <figcaption
          style={{ color: "var(--sp-form-muted)" }}
          className="text-start text-xs leading-relaxed"
        >
          {caption}
        </figcaption>
      ) : null}
    </figure>
  );
}

export function PdfBlock({ block, lang }: BlockRenderProps) {
  const [pageCount, setPageCount] = useState(0);
  const url = typeof block.config?.url === "string" ? block.config.url.trim() : "";
  const title =
    resolveText(block.config?.title as LocalizedText | undefined, lang) ||
    resolveText(block.label, lang) ||
    (lang === "ar" ? "مستند PDF" : "PDF Document");
  const embedPreview = block.config?.embed_preview !== false;
  const allowDownload = Boolean(block.config?.allow_download);

  if (!url) {
    return (
      <div
        style={{
          borderColor: "var(--sp-form-border)",
          color: "var(--sp-form-muted)",
          borderRadius: "var(--sp-form-radius, 10px)",
          borderWidth: "1px",
          borderStyle: "dashed",
        }}
        className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center text-xs font-medium"
      >
        <FileText className="h-5 w-5 opacity-70" />
        <span>
          {lang === "ar"
            ? "أضف رابط ملف PDF من الإعدادات"
            : "Add a PDF URL in the inspector"}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        borderRadius: "var(--sp-form-radius, 10px)",
        borderColor: "var(--sp-form-border)",
        backgroundColor: "var(--sp-form-surface)",
        borderWidth: "1px",
        borderStyle: "solid",
      }}
      className="overflow-hidden"
    >
      <div
        style={{
          borderColor: "var(--sp-form-border)",
          borderBottomWidth: embedPreview ? "1px" : "0px",
          borderBottomStyle: "solid",
        }}
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div
          style={{ color: "var(--sp-form-text)" }}
          className="flex min-w-0 items-center gap-2.5 text-sm font-semibold"
        >
          <FileText
            className="h-4 w-4 shrink-0"
            style={{ color: "var(--sp-form-accent)" }}
          />
          <span className="break-words text-start">{title}</span>
          {pageCount > 0 && (
            <span
              style={{ color: "var(--sp-form-muted)" }}
              className="shrink-0 text-xs font-medium tabular-nums"
            >
              {lang === "ar"
                ? `${pageCount} ${pageCount === 1 ? "صفحة" : "صفحات"}`
                : `${pageCount} ${pageCount === 1 ? "page" : "pages"}`}
            </span>
          )}
        </div>

        {allowDownload && (
          <a
            href={url}
            download
            target="_blank"
            rel="noopener noreferrer"
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              borderColor: "var(--sp-form-accent)",
              backgroundColor: "var(--sp-form-accent)",
              color: "var(--sp-form-accent-fg)",
              borderWidth: "1px",
              borderStyle: "solid",
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 px-3 text-xs font-medium transition-opacity hover:opacity-90"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{lang === "ar" ? "تحميل" : "Download"}</span>
          </a>
        )}
      </div>

      {embedPreview && (
        <FormPdfCanvasViewer
          url={url}
          lang={lang}
          allowDownload={allowDownload}
          onPageCount={setPageCount}
        />
      )}
    </div>
  );
}

export function PictureChoiceBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  error,
  onEnter,
  readOnly,
  optionUsage,
}: BlockRenderProps) {
  const isMulti = Boolean(block.config?.multiple);
  const allowOther = Boolean(block.config?.allow_other);
  const columns = Number(block.config?.columns) === 3 ? 3 : 2;
  const isFocused = mode === "focused";

  const selectedIds = Array.isArray(value)
    ? value.map(String)
    : typeof value === "string" && value
      ? [value]
      : [];

  const otherEntry = selectedIds.find(isOtherValue);
  const otherSelected = allowOther && otherEntry !== undefined;

  const handleToggle = (optId: string) => {
    if (readOnly) return;
    const isAlreadySelected = selectedIds.includes(optId);
    if (!isAlreadySelected) {
      const opt = block.options.find((o) => o.id === optId);
      const cap = opt ? getOptionCapacity(opt, optionUsage) : null;
      if (cap?.isFull) return;
    }
    if (isMulti) {
      const next = isAlreadySelected
        ? selectedIds.filter((id) => id !== optId)
        : [...selectedIds, optId];
      onChange(next);
    } else {
      onChange(optId);
      if (isFocused && onEnter) {
        window.setTimeout(() => onEnter(), 180);
      }
    }
  };

  const handleToggleOther = () => {
    if (readOnly) return;
    if (isMulti) {
      const next = otherSelected
        ? selectedIds.filter((id) => !isOtherValue(id))
        : [...selectedIds, OTHER_OPTION_ID];
      onChange(next);
    } else if (!otherSelected) {
      onChange(OTHER_OPTION_ID);
    }
  };

  const handleOtherText = (text: string) => {
    if (readOnly) return;
    const encoded = text ? encodeOtherValue(text) : OTHER_OPTION_ID;
    if (isMulti) {
      onChange(selectedIds.map((id) => (isOtherValue(id) ? encoded : id)));
    } else {
      onChange(encoded);
    }
  };

  return (
    <div className="space-y-3" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div
        role={isMulti ? "group" : "radiogroup"}
        aria-invalid={Boolean(error)}
        className={
          columns === 3
            ? "grid grid-cols-1 gap-3 sm:grid-cols-3"
            : "grid grid-cols-1 gap-3 sm:grid-cols-2"
        }
      >
      {block.options.map((opt, idx) => {
        const selected = selectedIds.includes(opt.id);
        const cap = getOptionCapacity(opt, optionUsage);
        const isFull = Boolean(cap?.isFull);
        const isDisabled = Boolean(readOnly || (isFull && !selected));
        const label = resolveText(opt.label, lang) || opt.id;
        const keycap = LETTERS[idx] ?? String(idx + 1);

        return (
          <button
            key={opt.id}
            type="button"
            role={isMulti ? "checkbox" : "radio"}
            aria-checked={selected}
            disabled={isDisabled}
            onClick={() => handleToggle(opt.id)}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              border: error && !selected ? "1px solid #E11D48" : "none",
              backgroundColor: "var(--sp-form-surface)",
              color: "var(--sp-form-text)",
              boxShadow: selected ? "0 0 0 2px var(--sp-form-accent)" : undefined,
            }}
            className={`group flex flex-col overflow-hidden p-0 text-start ${
              readOnly
                ? "cursor-default"
                : "transition-opacity enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            }`}
          >
            <div
              style={{
                borderBottomWidth: "1px",
                borderBottomStyle: "solid",
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-bg)",
              }}
              className="aspect-[4/3] w-full overflow-hidden"
            >
              {opt.image_url ? (
                <img
                  src={opt.image_url}
                  alt={label}
                  className={
                    isDisabled
                      ? "h-full w-full object-cover"
                      : "h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                  }
                />
              ) : (
                <div
                  style={{ color: "var(--sp-form-muted)" }}
                  className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-xs font-medium"
                >
                  <ImageIcon className="h-5 w-5 opacity-60" />
                  <span>{lang === "ar" ? "بدون صورة" : "No image"}</span>
                </div>
              )}
            </div>

            <div className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5">
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  style={{
                    color: selected
                      ? "var(--sp-form-accent)"
                      : "var(--sp-form-muted)",
                  }}
                  className="w-4 shrink-0 text-center text-xs font-semibold tabular-nums"
                >
                  {keycap}
                </span>
                <span className="break-words text-sm font-medium leading-snug">
                  {label}
                </span>
              </span>

              <span className="flex shrink-0 items-center gap-2">
                {cap && (
                  <span
                    style={
                      cap.isFull ? undefined : { color: "var(--sp-form-muted)" }
                    }
                    className={
                      cap.isFull
                        ? "shrink-0 text-xs font-semibold tabular-nums text-rose-500"
                        : "shrink-0 text-xs font-medium tabular-nums"
                    }
                  >
                    {cap.isFull
                      ? lang === "ar"
                        ? "مكتمل"
                        : "Full"
                      : lang === "ar"
                        ? `متبقي ${cap.remaining}`
                        : `${cap.remaining} left`}
                  </span>
                )}
                {selected && (
                  <Check
                    className="h-4 w-4 shrink-0"
                    style={{ color: "var(--sp-form-accent)" }}
                  />
                )}
              </span>
            </div>
          </button>
        );
      })}
      </div>

      {allowOther && (
        <div className="space-y-2">
          <button
            type="button"
            role={isMulti ? "checkbox" : "radio"}
            aria-checked={otherSelected}
            disabled={readOnly}
            onClick={handleToggleOther}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              border: error && !otherSelected ? "1px solid #E11D48" : "none",
              backgroundColor: otherSelected
                ? "var(--sp-form-accent)"
                : "var(--sp-form-surface)",
              color: otherSelected
                ? "var(--sp-form-accent-fg)"
                : "var(--sp-form-text)",
            }}
            className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-start text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <span className="flex items-center gap-2.5">
              <span
                style={{
                  color: otherSelected
                    ? "var(--sp-form-accent-fg)"
                    : "var(--sp-form-muted)",
                  opacity: otherSelected ? 0.85 : 1,
                }}
                className="w-4 shrink-0 text-center text-xs font-semibold tabular-nums"
              >
                {LETTERS[block.options.length] ?? String(block.options.length + 1)}
              </span>
              <span>{lang === "ar" ? "أخرى" : "Other"}</span>
            </span>
            {otherSelected && <Check className="h-4 w-4 shrink-0" />}
          </button>

          {otherSelected && (
            <input
              type="text"
              dir={lang === "ar" ? "rtl" : "ltr"}
              readOnly={readOnly}
              autoFocus
              value={getOtherText(otherEntry ?? "")}
              onChange={(e) => handleOtherText(e.target.value)}
              onKeyDown={(e) => {
                if (isFocused && !isMulti && e.key === "Enter" && onEnter) {
                  e.preventDefault();
                  onEnter();
                }
              }}
              placeholder={lang === "ar" ? "يرجى التحديد..." : "Please specify..."}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                color: "var(--sp-form-text)",
              }}
              className="h-10 w-full px-3.5 text-sm outline-none transition-colors focus:border-[var(--sp-form-accent)]"
            />
          )}
        </div>
      )}
    </div>
  );
}
