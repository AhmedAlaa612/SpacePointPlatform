import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
} from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { InlineFormEmbed, PopupFormTrigger } from "../embed/EmbeddedFormWidget";
import { buildPublicFormPath } from "../engine/bilingual";
import type { FormLang, FormRecord } from "../schema/types";

type ShareTarget = "default" | "ar" | "en";
type EmbedMode = "inline" | "popup" | "react";
type PopupPlacement = "inline" | "floating";

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function sanitizeColor(value: string): string {
  const trimmed = value.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) return trimmed;
  return "#653F84";
}

function safeIdSegment(slug: string): string {
  return slug.replace(/[^a-zA-Z0-9_-]/g, "-") || "form";
}

export function ShareTab({ form }: { form: FormRecord }) {
  const toast = useToast();
  const initialTarget: ShareTarget =
    form.language_mode === "ar" ? "ar" : form.language_mode === "en" ? "en" : "default";
  const [target, setTarget] = useState<ShareTarget>(initialTarget);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [embedMode, setEmbedMode] = useState<EmbedMode>("inline");

  // Inline embed options
  const [autoResize, setAutoResize] = useState(true);
  const [transparent, setTransparent] = useState(false);
  const [hideHeader, setHideHeader] = useState(false);
  const [minHeightInput, setMinHeightInput] = useState("480");
  const [previewOpen, setPreviewOpen] = useState(false);

  // Popup widget options
  const [popupLabel, setPopupLabel] = useState("Open Form");
  const [popupColor, setPopupColor] = useState(form.theme?.accent_color?.trim() || "#653F84");
  const [popupPlacement, setPopupPlacement] = useState<PopupPlacement>("inline");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isPublished = Boolean(form.published_version_id);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const sharePath = buildPublicFormPath(form.slug, target);
  const shareUrl = `${origin}${sharePath}`;
  const embedLang: FormLang | undefined = target === "default" ? undefined : target;
  const safeMinHeight = useMemo(() => {
    const parsed = Number.parseInt(minHeightInput, 10);
    if (!Number.isFinite(parsed)) return 480;
    return Math.max(240, Math.min(2000, parsed));
  }, [minHeightInput]);

  const inlineQuery = useMemo(() => {
    const params = new URLSearchParams();
    params.set("embed", "1");
    if (transparent) params.set("transparent", "1");
    if (hideHeader) params.set("hide_header", "1");
    return params.toString();
  }, [transparent, hideHeader]);

  const iframeId = `sp-form-${safeIdSegment(form.slug)}`;
  const embedUrl = `${shareUrl}?${inlineQuery}`;

  const inlineSnippet = useMemo(() => {
    const iframeTag = `<iframe id="${iframeId}" src="${escapeHtmlAttr(embedUrl)}" width="100%" height="${safeMinHeight}" style="border:0;border-radius:10px;width:100%;display:block;" loading="lazy"></iframe>`;
    if (!autoResize) return iframeTag;
    const jsSlug = JSON.stringify(form.slug);
    const scriptTag = `<script>
(function(){
  var f=document.getElementById(${JSON.stringify(iframeId)});
  if(!f)return;
  window.addEventListener("message",function(e){
    var d=e.data;
    if(!d||d.type!=="sp-form:resize"||d.slug!==${jsSlug}||typeof d.height!=="number")return;
    f.style.height=Math.max(${safeMinHeight},Math.ceil(d.height))+"px";
  });
})();
</script>`;
    return `${iframeTag}\n${scriptTag}`;
  }, [iframeId, embedUrl, safeMinHeight, autoResize, form.slug]);

  const popupSnippet = useMemo(() => {
    const safeColor = sanitizeColor(popupColor);
    const safeLabel = popupLabel.trim() || "Open Form";
    const btnId = `sp-popup-btn-${safeIdSegment(form.slug)}`;
    const popupUrl = `${shareUrl}?embed=1`;
    const btnStyle =
      popupPlacement === "floating"
        ? `position:fixed;bottom:20px;right:20px;z-index:9998;background:${safeColor};color:#fff;border:0;border-radius:10px;padding:12px 20px;font:600 14px/1 system-ui,sans-serif;cursor:pointer;`
        : `background:${safeColor};color:#fff;border:0;border-radius:10px;padding:12px 20px;font:600 14px/1 system-ui,sans-serif;cursor:pointer;`;
    return `<button id="${btnId}" type="button" style="${btnStyle}">${escapeHtmlAttr(safeLabel)}</button>
<script>
(function(){
  var btn=document.getElementById(${JSON.stringify(btnId)});
  if(!btn)return;
  btn.addEventListener("click",function(){
    var o=document.createElement("div");
    o.style.cssText="position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:16px;";
    var m=document.createElement("div");
    m.style.cssText="width:100%;max-width:768px;max-height:90vh;background:#fff;border-radius:10px;overflow:hidden;display:flex;flex-direction:column;";
    var h=document.createElement("div");
    h.style.cssText="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #e5e7eb;font:600 14px system-ui,sans-serif;";
    var t=document.createElement("span");
    t.textContent=${JSON.stringify(safeLabel)};
    var x=document.createElement("button");
    x.type="button";
    x.textContent="×";
    x.setAttribute("aria-label","Close");
    x.style.cssText="border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;padding:2px 6px;";
    var f=document.createElement("iframe");
    f.src=${JSON.stringify(popupUrl)};
    f.style.cssText="width:100%;height:70vh;border:0;display:block;";
    var close=function(){document.removeEventListener("keydown",onKey);o.remove();};
    var onKey=function(e){if(e.key==="Escape")close();};
    x.addEventListener("click",close);
    o.addEventListener("click",function(e){if(e.target===o)close();});
    document.addEventListener("keydown",onKey);
    h.appendChild(t);h.appendChild(x);m.appendChild(h);m.appendChild(f);o.appendChild(m);document.body.appendChild(o);
  });
})();
</script>`;
  }, [popupColor, popupLabel, popupPlacement, form.slug, shareUrl]);

  const reactInlineSnippet = useMemo(() => {
    const props: string[] = [`slug=${JSON.stringify(form.slug)}`];
    if (embedLang) props.push(`lang=${JSON.stringify(embedLang)}`);
    if (transparent) props.push("transparent");
    if (hideHeader) props.push("hideHeader");
    if (safeMinHeight !== 360) props.push(`minHeight={${safeMinHeight}}`);
    return `import { InlineFormEmbed } from "@/features/forms/embed/EmbeddedFormWidget";\n\n<InlineFormEmbed\n  ${props.join("\n  ")}\n/>`;
  }, [form.slug, embedLang, transparent, hideHeader, safeMinHeight]);

  const reactPopupSnippet = useMemo(() => {
    const safeColor = sanitizeColor(popupColor);
    const safeLabel = popupLabel.trim() || "Open Form";
    const props: string[] = [`slug=${JSON.stringify(form.slug)}`];
    if (embedLang) props.push(`lang=${JSON.stringify(embedLang)}`);
    if (safeLabel !== "Open Form") props.push(`label=${JSON.stringify(safeLabel)}`);
    if (safeColor !== "#653F84") props.push(`buttonColor=${JSON.stringify(safeColor)}`);
    return `import { PopupFormTrigger } from "@/features/forms/embed/EmbeddedFormWidget";\n\n<PopupFormTrigger\n  ${props.join("\n  ")}\n/>`;
  }, [form.slug, embedLang, popupLabel, popupColor]);

  useEffect(() => {
    if (!canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, shareUrl, {
      width: 220,
      margin: 2,
      color: { dark: "#1A0F26", light: "#FFFFFF" },
    }).catch(() => {});
  }, [shareUrl]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success("Copied");
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast.error("Copy failed");
    }
  };

  const downloadQr = () => {
    if (!canvasRef.current) return;
    const link = document.createElement("a");
    link.download = `${form.slug}-${target}-qr.png`;
    link.href = canvasRef.current.toDataURL("image/png");
    link.click();
  };

  const allowedTargets: { key: ShareTarget; label: string }[] =
    form.language_mode === "ar"
      ? [{ key: "ar", label: "Arabic (/ar)" }]
      : form.language_mode === "en"
        ? [{ key: "en", label: "English (/en)" }]
        : [
            { key: "default", label: `Default (${form.default_language.toUpperCase()})` },
            { key: "ar", label: "Arabic (/ar)" },
            { key: "en", label: "English (/en)" },
          ];

  const embedTabs: { key: EmbedMode; label: string }[] = [
    { key: "inline", label: "Inline Embed" },
    { key: "popup", label: "Popup Widget" },
    { key: "react", label: "Portal (React)" },
  ];

  const safeColorPreview = sanitizeColor(popupColor);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      {!isPublished && (
        <div className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-600 dark:text-rose-400">
          Publish this form before sharing the public link.
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Language target picker */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Link Language
            </label>
            <div className="flex flex-wrap gap-2">
              {allowedTargets.map((item) => {
                const active = target === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTarget(item.key)}
                    style={{
                      border: `1px solid ${active ? "hsl(var(--primary))" : "hsl(var(--border))"}`,
                    }}
                    className={`h-9 rounded-[10px] px-4 text-sm font-medium transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground hover:bg-secondary/50"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct link */}
          <div className="space-y-2">
            <label
              htmlFor="sp-share-direct-link"
              className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Direct Link
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="sp-share-direct-link"
                type="text"
                readOnly
                value={shareUrl}
                className="h-10 min-w-[240px] flex-1 rounded-[10px] border border-border bg-card px-3.5 font-mono text-xs text-foreground outline-none"
              />
              <button
                type="button"
                onClick={() => copy(shareUrl, "link")}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-affair px-4 text-sm font-medium text-white transition-opacity hover:opacity-90"
              >
                {copiedKey === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>Copy</span>
              </button>
              <a
                href={sharePath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary/50"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Open</span>
              </a>
            </div>
          </div>

          {/* Embed Studio card — bg-card ONLY on outer container */}
          <div className="overflow-hidden rounded-[10px] border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Code2 className="h-4 w-4 text-primary" />
                <span>Embed Studio</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {embedTabs.map((tab) => {
                  const active = embedMode === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setEmbedMode(tab.key)}
                      style={{
                        border: `1px solid ${active ? "hsl(var(--primary))" : "hsl(var(--border))"}`,
                      }}
                      className={`h-8 rounded-[10px] px-3 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-transparent text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {embedMode === "inline" && (
              <div className="bg-transparent">
                <div className="grid grid-cols-1 gap-4 border-b border-border bg-transparent px-5 py-4 sm:grid-cols-4 sm:items-end">
                  <div className="flex flex-col gap-3 sm:col-span-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={autoResize}
                        onChange={(e) => setAutoResize(e.target.checked)}
                        className="h-4 w-4 rounded-[10px] accent-primary"
                      />
                      <span>Auto-resize height</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={transparent}
                        onChange={(e) => setTransparent(e.target.checked)}
                        className="h-4 w-4 rounded-[10px] accent-primary"
                      />
                      <span>Transparent background</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={hideHeader}
                        onChange={(e) => setHideHeader(e.target.checked)}
                        className="h-4 w-4 rounded-[10px] accent-primary"
                      />
                      <span>Hide header</span>
                    </label>
                  </div>
                  <div>
                    <label
                      htmlFor="sp-embed-min-height"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Min height (px)
                    </label>
                    <input
                      id="sp-embed-min-height"
                      type="number"
                      min={240}
                      max={2000}
                      step={20}
                      value={minHeightInput}
                      onChange={(e) => setMinHeightInput(e.target.value)}
                      className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm tabular-nums text-foreground outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 bg-transparent px-5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      HTML Snippet
                    </label>
                    <button
                      type="button"
                      onClick={() => copy(inlineSnippet, "inline")}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/50"
                    >
                      {copiedKey === "inline" ? (
                        <Check className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>Copy snippet</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-[10px] border border-border bg-transparent p-4 font-mono text-xs leading-relaxed text-foreground">
                    {inlineSnippet}
                  </pre>
                </div>

                <div className="border-t border-border bg-transparent">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between bg-transparent px-5 py-3.5 text-start text-sm font-medium text-foreground transition-colors hover:bg-secondary/40"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Eye className="h-4 w-4 text-muted-foreground" />
                      <span>Live Embed Preview</span>
                    </span>
                    {previewOpen ? (
                      <ChevronUp className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    )}
                  </button>
                  {previewOpen && (
                    <div className="border-t border-border bg-transparent p-4">
                      {isPublished ? (
                        <div className="overflow-hidden rounded-[10px] border border-border bg-transparent">
                          <InlineFormEmbed
                            slug={form.slug}
                            lang={embedLang}
                            transparent={transparent}
                            hideHeader={hideHeader}
                            minHeight={safeMinHeight}
                          />
                        </div>
                      ) : (
                        <div className="rounded-[10px] border border-border bg-transparent px-4 py-8 text-center text-sm text-muted-foreground">
                          Publish form to preview live embed
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {embedMode === "popup" && (
              <div className="bg-transparent">
                <div className="grid grid-cols-1 gap-4 border-b border-border bg-transparent px-5 py-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="sp-popup-label"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Button label
                    </label>
                    <input
                      id="sp-popup-label"
                      type="text"
                      value={popupLabel}
                      onChange={(e) => setPopupLabel(e.target.value)}
                      placeholder="Open Form"
                      className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm text-foreground outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="sp-popup-color"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Button color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="Button color swatch"
                        value={safeColorPreview}
                        onChange={(e) => setPopupColor(e.target.value)}
                        className="h-9 w-10 shrink-0 cursor-pointer rounded-[10px] border border-border bg-transparent p-0.5"
                      />
                      <input
                        id="sp-popup-color"
                        type="text"
                        value={popupColor}
                        onChange={(e) => setPopupColor(e.target.value)}
                        placeholder="#653F84"
                        className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 font-mono text-xs text-foreground outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Placement
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { key: "inline", label: "Inline button" },
                          { key: "floating", label: "Floating corner" },
                        ] as const
                      ).map((opt) => {
                        const active = popupPlacement === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setPopupPlacement(opt.key)}
                            style={{
                              border: `1px solid ${active ? "hsl(var(--primary))" : "hsl(var(--border))"}`,
                            }}
                            className={`h-9 rounded-[10px] px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                              active
                                ? "bg-primary text-primary-foreground"
                                : "bg-transparent text-foreground hover:bg-secondary/50"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 bg-transparent px-5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      HTML &amp; JS Snippet
                    </label>
                    <button
                      type="button"
                      onClick={() => copy(popupSnippet, "popup")}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/50"
                    >
                      {copiedKey === "popup" ? (
                        <Check className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>Copy snippet</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-[10px] border border-border bg-transparent p-4 font-mono text-xs leading-relaxed text-foreground">
                    {popupSnippet}
                  </pre>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-transparent px-5 py-4">
                  <span className="text-sm font-medium text-foreground">Test Popup</span>
                  {isPublished ? (
                    <PopupFormTrigger
                      slug={form.slug}
                      lang={embedLang}
                      label={popupLabel.trim() || "Open Form"}
                      buttonColor={safeColorPreview}
                    />
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs text-muted-foreground">
                        Publish form to test popup widget
                      </span>
                      <button
                        type="button"
                        disabled
                        className="inline-flex h-10 cursor-not-allowed items-center justify-center rounded-[10px] border border-border bg-transparent px-5 text-sm font-semibold text-muted-foreground opacity-60"
                      >
                        {popupLabel.trim() || "Open Form"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {embedMode === "react" && (
              <div className="space-y-5 bg-transparent px-5 py-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Inline Component
                    </label>
                    <button
                      type="button"
                      onClick={() => copy(reactInlineSnippet, "react-inline")}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/50"
                    >
                      {copiedKey === "react-inline" ? (
                        <Check className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>Copy snippet</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-[10px] border border-border bg-transparent p-4 font-mono text-xs leading-relaxed text-foreground">
                    {reactInlineSnippet}
                  </pre>
                </div>

                <div className="space-y-2.5 border-t border-border pt-5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Popup Trigger Component
                    </label>
                    <button
                      type="button"
                      onClick={() => copy(reactPopupSnippet, "react-popup")}
                      className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-secondary/50"
                    >
                      {copiedKey === "react-popup" ? (
                        <Check className="h-3.5 w-3.5 text-primary" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>Copy snippet</span>
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-[10px] border border-border bg-transparent p-4 font-mono text-xs leading-relaxed text-foreground">
                    {reactPopupSnippet}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* QR Code */}
        <div className="flex flex-col items-center justify-between gap-4 rounded-[10px] border border-border bg-card p-6">
          <div className="w-full text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            QR Code
          </div>
          <div className="overflow-hidden rounded-[10px] border border-border bg-white p-2">
            <canvas ref={canvasRef} />
          </div>
          <button
            type="button"
            onClick={downloadQr}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-border bg-transparent px-4 text-sm font-medium text-foreground transition-colors hover:bg-secondary/50"
          >
            <Download className="h-4 w-4" />
            <span>Download PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
