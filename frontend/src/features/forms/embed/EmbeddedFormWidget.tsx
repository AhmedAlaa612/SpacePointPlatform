import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { buildPublicFormPath } from "../engine/bilingual";
import type { FormLang } from "../schema/types";

export interface InlineFormEmbedProps {
  slug: string;
  lang?: FormLang;
  transparent?: boolean;
  hideHeader?: boolean;
  lockLang?: boolean;
  minHeight?: number;
  className?: string;
  onSubmitted?: (submissionId: string) => void;
}

export function InlineFormEmbed({
  slug,
  lang,
  transparent = false,
  hideHeader = false,
  lockLang = false,
  minHeight = 360,
  className = "",
  onSubmitted,
}: InlineFormEmbedProps) {
  const floorHeight = Math.max(360, minHeight ?? 360);
  const [height, setHeight] = useState<number>(floorHeight);
  const onSubmittedRef = useRef(onSubmitted);
  onSubmittedRef.current = onSubmitted;

  useEffect(() => {
    setHeight((prev) => (prev < floorHeight ? floorHeight : prev));
  }, [floorHeight]);

  const src = useMemo(() => {
    const base = buildPublicFormPath(slug, lang ?? "default");
    const params = new URLSearchParams();
    params.set("embed", "1");
    if (transparent) params.set("transparent", "1");
    if (hideHeader) params.set("hide_header", "1");
    if (lockLang) params.set("lock_lang", "1");
    return `${base}?${params.toString()}`;
  }, [slug, lang, transparent, hideHeader, lockLang]);

  useEffect(() => {
    setHeight(floorHeight);
  }, [src, floorHeight]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: unknown; slug?: unknown; height?: unknown; submissionId?: unknown }
        | null
        | undefined;
      if (!data || typeof data !== "object" || data.slug !== slug) return;

      if (data.type === "sp-form:resize" && typeof data.height === "number" && Number.isFinite(data.height)) {
        const nextHeight = Math.max(floorHeight, Math.ceil(data.height));
        setHeight((prev) => (Math.abs(nextHeight - prev) > 2 ? nextHeight : prev));
      } else if (data.type === "sp-form:submitted" && typeof data.submissionId === "string") {
        onSubmittedRef.current?.(data.submissionId);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [slug, floorHeight]);

  return (
    <iframe
      key={src}
      src={src}
      title={`Form: ${slug}`}
      style={{ height: `${height}px`, border: 0, width: "100%" }}
      className={`block w-full transition-[height] duration-150 ${className}`.trim()}
      loading="lazy"
    />
  );
}

export interface PopupFormTriggerProps {
  slug: string;
  lang?: FormLang;
  label?: string;
  buttonColor?: string;
  transparent?: boolean;
  lockLang?: boolean;
  className?: string;
  onSubmitted?: (submissionId: string) => void;
}

export function PopupFormTrigger({
  slug,
  lang,
  label = "Open Form",
  buttonColor,
  transparent = false,
  lockLang = false,
  className = "",
  onSubmitted,
}: PopupFormTriggerProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const resolvedColor = buttonColor?.trim() || "#653F84";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{ backgroundColor: resolvedColor, color: "#FFFFFF" }}
        className={`inline-flex h-10 items-center justify-center rounded-[10px] px-5 text-sm font-semibold transition-opacity hover:opacity-90 ${className}`.trim()}
      >
        {label}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-[10px] border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-transparent px-5 py-3.5">
              <span className="text-sm font-semibold text-foreground">{label}</span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-transparent">
              <InlineFormEmbed
                slug={slug}
                lang={lang}
                transparent={transparent}
                hideHeader
                lockLang={lockLang}
                minHeight={480}
                onSubmitted={onSubmitted}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
