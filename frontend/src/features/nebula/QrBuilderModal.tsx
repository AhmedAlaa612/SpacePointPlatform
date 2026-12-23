import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { Copy, Download, QrCode, X } from "lucide-react";
import { listNebulaEmbeddablesApi } from "@/api/nebula";
import { getStandaloneSimUrl } from "./simUrls";
import { useToast } from "@/components/ui/toast";
import type { NebulaCanvasElement } from "@/types/nebula";

type QrKind = "url" | "text" | "email" | "phone" | "wifi";
type PortalKind = "book" | "sim" | "game";
type Ecl = "L" | "M" | "Q" | "H";

interface QrBuilderModalProps {
  open: boolean;
  onClose: () => void;
  initialElement?: NebulaCanvasElement | null;
  onInsert?: (qr: { data: string; color: string; bg: string; ecl: Ecl }) => void;
}

const FG_SWATCHES = ["#140D21", "#231134", "#653F84", "#05030A", "#FFFFFF"];
const BG_SWATCHES = ["#FFFFFF", "#F1EEF7", "#231134", "#1A0F26"];
const TRANSPARENT_BG = "transparent";

const CHECKERBOARD_STYLE: CSSProperties = {
  backgroundColor: "#FFFFFF",
  backgroundImage:
    "linear-gradient(45deg, #D6C7E1 25%, transparent 25%), linear-gradient(-45deg, #D6C7E1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #D6C7E1 75%), linear-gradient(-45deg, transparent 75%, #D6C7E1 75%)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
};

export function QrBuilderModal({ open, onClose, initialElement, onInsert }: QrBuilderModalProps) {
  const toast = useToast();
  const [tab, setTab] = useState<"custom" | "portal">("custom");
  const [kind, setKind] = useState<QrKind>("url");

  // Custom fields
  const [urlVal, setUrlVal] = useState("https://spacepoint.ae");
  const [textVal, setTextVal] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [emailSubj, setEmailSubj] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [phoneVal, setPhoneVal] = useState("+971");
  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPass, setWifiPass] = useState("");
  const [wifiSec, setWifiSec] = useState<"WPA" | "WEP" | "nopass">("WPA");

  // Portal fields
  const [portalKind, setPortalKind] = useState<PortalKind>("book");
  const [bookId, setBookId] = useState("");
  const [chapterKey, setChapterKey] = useState("");
  const [spreadKey, setSpreadKey] = useState("");
  const [simKey, setSimKey] = useState("");
  const [runId, setRunId] = useState("");

  // Style fields
  const [fgColor, setFgColor] = useState("#140D21");
  const [bgColor, setBgColor] = useState("#FFFFFF");
  const [bgIsTransparent, setBgIsTransparent] = useState(false);
  const [ecl, setEcl] = useState<Ecl>("M");
  const [svgPreview, setSvgPreview] = useState("");

  const embedQuery = useQuery({
    queryKey: ["nebula-embeddables"],
    queryFn: listNebulaEmbeddablesApi,
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    if (initialElement?.k === "qr") {
      setFgColor(initialElement.color || "#140D21");
      if (initialElement.bg === TRANSPARENT_BG) {
        setBgIsTransparent(true);
      } else {
        setBgIsTransparent(false);
        setBgColor(initialElement.bg || "#FFFFFF");
      }
      setEcl(initialElement.ecl || "M");
      const raw = initialElement.data || "https://spacepoint.ae";
      setTab("custom");
      if (raw.startsWith("mailto:")) {
        setKind("email");
        setEmailTo(raw.replace(/^mailto:/, "").split("?")[0]);
      } else if (raw.startsWith("tel:")) {
        setKind("phone");
        setPhoneVal(raw.replace(/^tel:/, ""));
      } else if (raw.startsWith("WIFI:")) {
        setKind("wifi");
        const sMatch = raw.match(/S:([^;]*)/);
        const pMatch = raw.match(/P:([^;]*)/);
        if (sMatch) setWifiSsid(sMatch[1]);
        if (pMatch) setWifiPass(pMatch[1]);
      } else if (/^https?:\/\//i.test(raw)) {
        setKind("url");
        setUrlVal(raw);
      } else {
        setKind("text");
        setTextVal(raw);
      }
    }
  }, [open, initialElement]);

  const books = embedQuery.data?.books ?? [];
  const sims = embedQuery.data?.simulations ?? [];
  const runs = embedQuery.data?.game_runs ?? [];

  const selectedBook = books.find((b) => b.id === bookId) ?? books[0];
  const selectedChapter =
    selectedBook?.chapters.find((c) => c.key === chapterKey) ?? selectedBook?.chapters[0];
  const selectedSim = sims.find((s) => `${s.provider}:${s.key}` === simKey) ?? sims[0];
  const selectedRun = runs.find((r) => r.run_id === runId) ?? runs[0];

  const payload = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
    if (tab === "portal") {
      if (portalKind === "book" && selectedBook) {
        const ch = selectedChapter?.key || "";
        const sp = spreadKey || selectedChapter?.spreads[0]?.spread || "";
        return `${origin}/learn/books/${selectedBook.id}/read?chapter=${encodeURIComponent(ch)}&spread=${encodeURIComponent(sp)}`;
      }
      if (portalKind === "sim" && selectedSim) {
        return getStandaloneSimUrl(selectedSim.provider, selectedSim.key);
      }
      if (portalKind === "game" && selectedRun) {
        return `${origin}/learn/games/${selectedRun.run_id}`;
      }
      return origin;
    }

    if (kind === "url") return urlVal.trim() || "https://spacepoint.ae";
    if (kind === "text") return textVal || "SpacePoint";
    if (kind === "email") {
      const qs = new URLSearchParams();
      if (emailSubj.trim()) qs.set("subject", emailSubj.trim());
      if (emailBody.trim()) qs.set("body", emailBody.trim());
      const q = qs.toString();
      return `mailto:${emailTo.trim()}${q ? `?${q}` : ""}`;
    }
    if (kind === "phone") return `tel:${phoneVal.trim()}`;
    return `WIFI:T:${wifiSec};S:${wifiSsid};P:${wifiPass};;`;
  }, [
    tab,
    kind,
    urlVal,
    textVal,
    emailTo,
    emailSubj,
    emailBody,
    phoneVal,
    wifiSsid,
    wifiPass,
    wifiSec,
    portalKind,
    selectedBook,
    selectedChapter,
    spreadKey,
    selectedSim,
    selectedRun,
  ]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toString(payload || "https://spacepoint.ae", {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: ecl,
      color: { dark: fgColor, light: bgIsTransparent ? "#00000000" : bgColor },
    })
      .then((svg) => {
        if (active) setSvgPreview(svg);
      })
      .catch(() => {
        if (active) setSvgPreview("");
      });
    return () => {
      active = false;
    };
  }, [open, payload, fgColor, bgColor, bgIsTransparent, ecl]);

  if (!open) return null;

  const downloadPng = async () => {
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 1024,
      margin: 2,
      errorCorrectionLevel: ecl,
      color: { dark: fgColor, light: bgIsTransparent ? "#00000000" : bgColor },
    });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = "spacepoint-qr.png";
    a.click();
  };

  const downloadSvg = () => {
    if (!svgPreview) return;
    const blob = new Blob([svgPreview], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "spacepoint-qr.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-[10px] bg-card border border-border p-5 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-primary" />
            <h2 className="text-base font-semibold">QR Code Builder</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Close QR Builder"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_0.8fr] gap-5">
          {/* Controls */}
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-1.5 border-b border-border pb-2.5">
              <button
                type="button"
                onClick={() => setTab("custom")}
                className={`h-8 px-3 rounded-[10px] border font-medium ${
                  tab === "custom" ? "bg-affair text-white border-affair" : "bg-background border-border"
                }`}
              >
                Custom QR
              </button>
              <button
                type="button"
                onClick={() => setTab("portal")}
                className={`h-8 px-3 rounded-[10px] border font-medium ${
                  tab === "portal" ? "bg-affair text-white border-affair" : "bg-background border-border"
                }`}
              >
                Portal Target
              </button>
            </div>

            {tab === "custom" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["url", "Website Link"],
                      ["text", "Text"],
                      ["email", "Email"],
                      ["phone", "Phone"],
                      ["wifi", "Wi-Fi"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      className={`h-8 px-2.5 rounded-[10px] border font-medium ${
                        kind === k ? "border-primary bg-secondary text-foreground" : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {kind === "url" && (
                  <label className="block space-y-1">
                    <span className="text-muted-foreground font-medium">Website URL</span>
                    <input
                      type="url"
                      value={urlVal}
                      onChange={(e) => setUrlVal(e.target.value)}
                      placeholder="https://..."
                      className="w-full h-9 px-3 rounded-[10px] border border-border bg-background font-mono"
                    />
                  </label>
                )}

                {kind === "text" && (
                  <label className="block space-y-1">
                    <span className="text-muted-foreground font-medium">Plain text</span>
                    <textarea
                      rows={4}
                      value={textVal}
                      onChange={(e) => setTextVal(e.target.value)}
                      placeholder="Enter text encoded in QR"
                      className="w-full p-2.5 rounded-[10px] border border-border bg-background"
                    />
                  </label>
                )}

                {kind === "email" && (
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Email address</span>
                      <input
                        type="email"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        placeholder="team@spacepoint.ae"
                        className="w-full h-9 px-3 rounded-[10px] border border-border bg-background"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Subject</span>
                      <input
                        type="text"
                        value={emailSubj}
                        onChange={(e) => setEmailSubj(e.target.value)}
                        className="w-full h-9 px-3 rounded-[10px] border border-border bg-background"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Message</span>
                      <textarea
                        rows={2}
                        value={emailBody}
                        onChange={(e) => setEmailBody(e.target.value)}
                        className="w-full p-2 rounded-[10px] border border-border bg-background"
                      />
                    </label>
                  </div>
                )}

                {kind === "phone" && (
                  <label className="block space-y-1">
                    <span className="text-muted-foreground font-medium">Phone number</span>
                    <input
                      type="tel"
                      value={phoneVal}
                      onChange={(e) => setPhoneVal(e.target.value)}
                      placeholder="+971..."
                      className="w-full h-9 px-3 rounded-[10px] border border-border bg-background font-mono"
                    />
                  </label>
                )}

                {kind === "wifi" && (
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Network name (SSID)</span>
                      <input
                        type="text"
                        value={wifiSsid}
                        onChange={(e) => setWifiSsid(e.target.value)}
                        className="w-full h-9 px-3 rounded-[10px] border border-border bg-background"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-muted-foreground font-medium">Password</span>
                        <input
                          type="text"
                          value={wifiPass}
                          onChange={(e) => setWifiPass(e.target.value)}
                          className="w-full h-9 px-3 rounded-[10px] border border-border bg-background font-mono"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-muted-foreground font-medium">Security</span>
                        <select
                          value={wifiSec}
                          onChange={(e) => setWifiSec(e.target.value as "WPA" | "WEP" | "nopass")}
                          className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                        >
                          <option value="WPA">WPA / WPA2</option>
                          <option value="WEP">WEP</option>
                          <option value="nopass">None (Open)</option>
                        </select>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["book", "Book Chapter / Page"],
                      ["sim", "Simulation"],
                      ["game", "Live Game Run"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPortalKind(k)}
                      className={`h-8 px-2.5 rounded-[10px] border font-medium ${
                        portalKind === k ? "border-primary bg-secondary text-foreground" : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {portalKind === "book" && (
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Book</span>
                      <select
                        value={selectedBook?.id || ""}
                        onChange={(e) => {
                          setBookId(e.target.value);
                          setChapterKey("");
                          setSpreadKey("");
                        }}
                        className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                      >
                        {books.length === 0 && <option value="">No published books available</option>}
                        {books.map((b) => (
                          <option key={b.id} value={b.id}>{b.title}</option>
                        ))}
                      </select>
                    </label>
                    {selectedBook && (
                      <label className="block space-y-1">
                        <span className="text-muted-foreground font-medium">Chapter</span>
                        <select
                          value={selectedChapter?.key || ""}
                          onChange={(e) => {
                            setChapterKey(e.target.value);
                            setSpreadKey("");
                          }}
                          className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                        >
                          {selectedBook.chapters.map((c) => (
                            <option key={c.key} value={c.key}>{c.title_en}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {selectedChapter && selectedChapter.spreads.length > 0 && (
                      <label className="block space-y-1">
                        <span className="text-muted-foreground font-medium">Exact page / spread</span>
                        <select
                          value={spreadKey || selectedChapter.spreads[0]?.spread || ""}
                          onChange={(e) => setSpreadKey(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                        >
                          {selectedChapter.spreads.map((sp) => (
                            <option key={sp.spread} value={sp.spread}>
                              {sp.spread} - {sp.title_en}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {portalKind === "sim" && (
                  <label className="block space-y-1">
                    <span className="text-muted-foreground font-medium">Simulation</span>
                    <select
                      value={selectedSim ? `${selectedSim.provider}:${selectedSim.key}` : ""}
                      onChange={(e) => setSimKey(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                    >
                      {sims.map((s) => (
                        <option key={`${s.provider}:${s.key}`} value={`${s.provider}:${s.key}`}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {portalKind === "game" && (
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="text-muted-foreground font-medium">Live Game Run</span>
                      <select
                        value={selectedRun?.run_id || ""}
                        onChange={(e) => setRunId(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-[10px] border border-border bg-background"
                      >
                        {runs.length === 0 && <option value="">No live game runs created yet</option>}
                        {runs.map((r) => (
                          <option key={r.run_id} value={r.run_id}>
                            {r.game_title} - {r.session_title} ({r.status.toUpperCase()})
                          </option>
                        ))}
                      </select>
                    </label>
                    {runs.length === 0 && (
                      <p className="text-muted-foreground">
                        Start or create a live game run inside a session first, then link its join QR here.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Styling */}
            <div className="pt-3 border-t border-border space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-muted-foreground font-medium block">Foreground</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {FG_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setFgColor(c)}
                        className={`w-6 h-6 rounded-[10px] border ${fgColor === c ? "border-primary ring-2 ring-primary/40" : "border-border"}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={fgColor}
                      onChange={(e) => setFgColor(e.target.value)}
                      className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className="text-muted-foreground font-medium block">Background</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBgIsTransparent(true)}
                      title="Transparent background"
                      aria-label="Transparent background"
                      aria-pressed={bgIsTransparent}
                      className={`w-6 h-6 rounded-[10px] border ${
                        bgIsTransparent ? "border-primary ring-2 ring-primary/40" : "border-border"
                      }`}
                      style={CHECKERBOARD_STYLE}
                    />
                    {BG_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setBgColor(c);
                          setBgIsTransparent(false);
                        }}
                        className={`w-6 h-6 rounded-[10px] border ${
                          !bgIsTransparent && bgColor === c ? "border-primary ring-2 ring-primary/40" : "border-border"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={bgColor}
                      onChange={(e) => {
                        setBgColor(e.target.value);
                        setBgIsTransparent(false);
                      }}
                      className="w-7 h-6 rounded-[10px] border border-border cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Preview */}
          <div className="flex flex-col items-center justify-between gap-4 p-4 rounded-[10px] border border-border bg-background">
            <div
              className="w-56 h-56 p-3 rounded-[10px] border border-border flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
              style={bgIsTransparent ? CHECKERBOARD_STYLE : { backgroundColor: bgColor }}
              dangerouslySetInnerHTML={{ __html: svgPreview }}
            />
            <div className="w-full space-y-2 text-xs">
              <div className="p-2 rounded-[10px] border border-border bg-card font-mono break-all text-muted-foreground">
                {payload}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={downloadPng}
                  className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card font-medium hover:border-primary"
                >
                  <Download className="w-3.5 h-3.5" /> PNG
                </button>
                <button
                  type="button"
                  onClick={downloadSvg}
                  className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card font-medium hover:border-primary"
                >
                  <Download className="w-3.5 h-3.5" /> SVG
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(payload);
                  toast.success("Copied QR payload");
                }}
                className="w-full h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card font-medium hover:border-primary"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Payload
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-[10px] border border-border text-xs font-medium"
          >
            Close
          </button>
          {onInsert && (
            <button
              type="button"
              onClick={() => {
                onInsert({
                  data: payload,
                  color: fgColor,
                  bg: bgIsTransparent ? TRANSPARENT_BG : bgColor,
                  ecl,
                });
                onClose();
              }}
              className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
            >
              {initialElement ? "Update QR" : "Insert on Slide"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
