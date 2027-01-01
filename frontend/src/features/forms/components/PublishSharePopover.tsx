import { useEffect, useMemo, useRef, useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import QRCode from "qrcode";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  Upload,
} from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { buildPublicFormPath } from "../engine/bilingual";
import { computeFormAvailability } from "../engine/availability";
import type { FormRecord, PresentationStyle } from "../schema/types";

export interface PublishSharePopoverProps {
  form: FormRecord;
  isPublishing: boolean;
  isUnpublishing: boolean;
  isReopening: boolean;
  hasUnpublishedChanges: boolean;
  onPublish: () => Promise<void> | void;
  onUnpublish: () => Promise<void> | void;
  onReopen: () => Promise<void> | void;
}

type ShareTarget = "default" | "en" | "ar";

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeIdSegment(slug: string): string {
  return slug.replace(/[^a-zA-Z0-9_-]/g, "-") || "form";
}

export function PublishSharePopover({
  form,
  isPublishing,
  isUnpublishing,
  isReopening,
  hasUnpublishedChanges,
  onPublish,
  onUnpublish,
  onReopen,
}: PublishSharePopoverProps) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<PresentationStyle>(form.presentation_style);
  const [target, setTarget] = useState<ShareTarget>(
    form.language_mode === "ar" ? "ar" : form.language_mode === "en" ? "en" : "default"
  );
  const [embedOpen, setEmbedOpen] = useState(false);
  const [autoResize, setAutoResize] = useState(true);
  const [transparentBg, setTransparentBg] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setLayout(form.presentation_style);
  }, [form.presentation_style]);

  useEffect(() => {
    if (form.language_mode === "ar") setTarget("ar");
    else if (form.language_mode === "en") setTarget("en");
  }, [form.language_mode]);

  const isPublished = Boolean(form.published_version_id);
  const triggerLabel = isPublished ? "Published" : "Publish";
  const availability = computeFormAvailability(form);
  const availabilityBlocked =
    isPublished &&
    (availability.key === "closed" || availability.key === "limit_reached");
  const availabilityScheduled = isPublished && availability.key === "scheduled";
  const statusDotClass = !isPublished
    ? "bg-muted-foreground"
    : availabilityBlocked
      ? "bg-rose-500"
      : availabilityScheduled || hasUnpublishedChanges
        ? "bg-amber-500"
        : "bg-emerald-500";
  const statusPillClass = !isPublished
    ? "border-border bg-transparent text-muted-foreground"
    : availabilityBlocked
      ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
      : availabilityScheduled || hasUnpublishedChanges
        ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  const statusSubLabel = !isPublished
    ? "Not published"
    : availability.key === "scheduled"
      ? "Scheduled"
      : availability.key === "closed"
        ? "Closed"
        : availability.key === "limit_reached"
          ? "Limit reached"
          : hasUnpublishedChanges
            ? "Unpublished changes"
            : "Live";

  const effectiveTarget: ShareTarget =
    form.language_mode === "ar" ? "ar" : form.language_mode === "en" ? "en" : target;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const basePath = buildPublicFormPath(form.slug, effectiveTarget);
  const sharePath = layout === "focused" ? `${basePath}?layout=focused` : basePath;
  const shareUrl = `${origin}${sharePath}`;

  const iframeId = `sp-form-${safeIdSegment(form.slug)}`;
  const embedSrc = useMemo(() => {
    const params = new URLSearchParams();
    params.set("embed", "1");
    if (layout === "focused") params.set("layout", "focused");
    if (transparentBg) params.set("transparent", "1");
    return `${origin}${basePath}?${params.toString()}`;
  }, [origin, basePath, layout, transparentBg]);

  const iframeSnippet = useMemo(() => {
    const minHeight = 480;
    const iframeTag = `<iframe id="${iframeId}" src="${escapeHtmlAttr(embedSrc)}" width="100%" height="${minHeight}" style="border:0;border-radius:10px;width:100%;display:block;" loading="lazy"></iframe>`;
    if (!autoResize) return iframeTag;
    const jsSlug = JSON.stringify(form.slug);
    const scriptTag = `<script>
(function(){
  var f=document.getElementById(${JSON.stringify(iframeId)});
  if(!f)return;
  window.addEventListener("message",function(e){
    var d=e.data;
    if(!d||d.type!=="sp-form:resize"||d.slug!==${jsSlug}||typeof d.height!=="number")return;
    f.style.height=Math.max(${minHeight},Math.ceil(d.height))+"px";
  });
})();
</script>`;
    return `${iframeTag}\n${scriptTag}`;
  }, [iframeId, embedSrc, autoResize, form.slug]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled || !canvasRef.current) return;
      QRCode.toCanvas(canvasRef.current, shareUrl, {
        width: 112,
        margin: 1,
        color: { dark: "#1A0F26", light: "#FFFFFF" },
      }).catch(() => {});
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [open, shareUrl]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success("Copied");
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      toast.error("Copy failed");
    }
  };

  const handleDownloadQr = () => {
    if (!canvasRef.current) return;
    const link = document.createElement("a");
    link.download = `${form.slug}-${effectiveTarget}-${layout}-qr.png`;
    link.href = canvasRef.current.toDataURL("image/png");
    link.click();
  };

  const handlePublishClick = async () => {
    await onPublish();
  };

  const handleUnpublishClick = async () => {
    await onUnpublish();
    setOpen(false);
  };

  const statusText = isPublished ? "Published" : "Draft";

  const langOptions: { key: ShareTarget; label: string }[] = [
    { key: "default", label: "Auto" },
    { key: "en", label: "English" },
    { key: "ar", label: "العربية" },
  ];

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          title={isPublished ? availability.description : undefined}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[10px] bg-affair px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90"
        >
          {isPublished && (
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-[10px] ${statusDotClass}`}
            />
          )}
          <span>{triggerLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-85" />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 max-h-[calc(100vh-80px)] w-[360px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[10px] border border-border bg-card p-4 text-foreground shadow-lg outline-none"
        >
          <div className="flex flex-col gap-4 bg-transparent">
            {/* Status Header & Publish Action */}
            <div className="flex flex-col gap-3 border-b border-border bg-transparent pb-3.5">
              <div className="flex items-center justify-between gap-2 bg-transparent">
                <div className="flex items-center gap-2 bg-transparent">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-[10px] ${statusDotClass}`}
                  />
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {statusText}
                  </span>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-[10px] border px-2 py-0.5 text-[11px] font-semibold ${statusPillClass}`}
                >
                  {statusSubLabel}
                </span>
              </div>

              {isPublished && availability.key !== "open" && (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {availability.description}
                </p>
              )}

              <div className="flex flex-col gap-2">
                {!isPublished && (
                  <button
                    type="button"
                    disabled={isPublishing || isUnpublishing || isReopening}
                    onClick={() => void handlePublishClick()}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isPublishing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    <span>{isPublishing ? "Publishing..." : "Publish"}</span>
                  </button>
                )}

                {isPublished && availability.key === "closed" && (
                  <button
                    type="button"
                    disabled={isPublishing || isUnpublishing || isReopening}
                    onClick={() => void onReopen()}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isReopening ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    <span>{isReopening ? "Reopening..." : "Reopen form"}</span>
                  </button>
                )}

                {isPublished &&
                  hasUnpublishedChanges &&
                  availability.key !== "closed" && (
                    <button
                      type="button"
                      disabled={isPublishing || isUnpublishing || isReopening}
                      onClick={() => void handlePublishClick()}
                      className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isPublishing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      <span>{isPublishing ? "Applying..." : "Apply edits"}</span>
                    </button>
                  )}

                {isPublished && (
                  <button
                    type="button"
                    disabled={isPublishing || isUnpublishing || isReopening}
                    onClick={() => void handleUnpublishClick()}
                    style={{
                      borderWidth: "1px",
                      borderStyle: "solid",
                      borderColor: "rgba(244, 63, 94, 0.45)",
                    }}
                    className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-transparent px-4 text-sm font-semibold text-rose-500 transition-colors hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isUnpublishing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ExternalLink className="h-4 w-4" />
                    )}
                    <span>{isUnpublishing ? "Unpublishing..." : "Unpublish"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Layout Picker */}
            <div className="space-y-1.5 bg-transparent">
              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Layout
              </label>
              <div className="grid grid-cols-2 gap-1.5 bg-transparent">
                {(["classic", "focused"] as const).map((item) => {
                  const active = layout === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setLayout(item)}
                      style={{
                        borderWidth: "1px",
                        borderStyle: "solid",
                        borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
                      }}
                      className={`h-8 cursor-pointer rounded-[10px] px-3 text-xs font-semibold capitalize transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-transparent text-foreground hover:border-foreground/30 hover:bg-secondary/40"
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Language Picker (bilingual only) */}
            {form.language_mode === "both" && (
              <div className="space-y-1.5 bg-transparent">
                <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Language
                </label>
                <div className="grid grid-cols-3 gap-1.5 bg-transparent">
                  {langOptions.map((opt) => {
                    const active = effectiveTarget === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setTarget(opt.key)}
                        style={{
                          borderWidth: "1px",
                          borderStyle: "solid",
                          borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
                        }}
                        className={`h-8 cursor-pointer rounded-[10px] px-2 text-xs font-semibold transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground"
                            : "bg-transparent text-foreground hover:border-foreground/30 hover:bg-secondary/40"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Share Link */}
            <div className="space-y-1.5 bg-transparent">
              <label
                htmlFor={`sp-share-url-${form.id}`}
                className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                Share Link
              </label>
              <div className="flex items-center gap-1.5 bg-transparent">
                <input
                  id={`sp-share-url-${form.id}`}
                  type="text"
                  readOnly
                  dir="ltr"
                  value={shareUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-9 min-w-0 flex-1 rounded-[10px] border border-border bg-transparent px-2.5 text-start font-mono text-xs text-foreground outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy(shareUrl, "link")}
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "hsl(var(--border))",
                  }}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
                >
                  {copiedKey === "link" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy</span>
                </button>
                <a
                  href={sharePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open share link"
                  title="Open"
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "hsl(var(--border))",
                  }}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-transparent text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* QR Code */}
            <div className="flex items-center justify-between gap-3 border-t border-border bg-transparent pt-3.5">
              <div className="overflow-hidden rounded-[10px] border border-border bg-white p-1.5">
                <canvas ref={canvasRef} className="block h-[112px] w-[112px]" />
              </div>
              <div className="flex flex-1 flex-col items-start gap-2.5 bg-transparent">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  QR Code
                </span>
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "hsl(var(--border))",
                  }}
                  className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>PNG</span>
                </button>
              </div>
            </div>

            {/* Collapsible Embed Section */}
            <div className="border-t border-border bg-transparent pt-3">
              <button
                type="button"
                onClick={() => setEmbedOpen((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] bg-transparent py-1 text-start text-xs font-semibold text-foreground transition-colors hover:text-primary"
              >
                <span>Embed on a webpage</span>
                {embedOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
              </button>

              {embedOpen && (
                <div className="mt-3 space-y-3 bg-transparent">
                  <div className="flex flex-col gap-2 bg-transparent">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={autoResize}
                        onChange={(e) => setAutoResize(e.target.checked)}
                        className="h-4 w-4 rounded-[10px] accent-[#653F84]"
                      />
                      <span>Auto-resize</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={transparentBg}
                        onChange={(e) => setTransparentBg(e.target.checked)}
                        className="h-4 w-4 rounded-[10px] accent-[#653F84]"
                      />
                      <span>Transparent background</span>
                    </label>
                  </div>

                  <div className="space-y-1.5 bg-transparent">
                    <div className="flex items-center justify-between gap-2 bg-transparent">
                      <label
                        htmlFor={`sp-embed-code-${form.id}`}
                        className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                      >
                        iframe
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleCopy(iframeSnippet, "embed")}
                        style={{
                          borderWidth: "1px",
                          borderStyle: "solid",
                          borderColor: "hsl(var(--border))",
                        }}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[10px] bg-transparent px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
                      >
                        {copiedKey === "embed" ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>Copy</span>
                      </button>
                    </div>
                    <textarea
                      id={`sp-embed-code-${form.id}`}
                      readOnly
                      dir="ltr"
                      rows={autoResize ? 6 : 3}
                      value={iframeSnippet}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full resize-none rounded-[10px] border border-border bg-transparent p-2.5 font-mono text-[11px] leading-relaxed text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
