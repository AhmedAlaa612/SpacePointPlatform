import { useEffect, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { BookOpen, Cpu, ExternalLink, Image as ImageIcon, PlayCircle, QrCode } from "lucide-react";
import { apiBaseUrl } from "@/api/client";
import { createBookReaderSession } from "@/api/lms_books";
import { getStandaloneSimPath, getStandaloneSimUrl, type ArcadeMode } from "./simUrls";
import { buildIconDataUrl } from "./iconUtils";
import { NebulaChart } from "./NebulaChart";
import { buildPolygonPathD } from "./shapeUtils";
import spLogoOriginal from "@/assets/icons/spacepoint-logo-original.png";
import {
  NEBULA_FORMATS,
  NEBULA_THEMES,
  type DeckFormat,
  type LogoPos,
  type NebulaBrandKit,
  type NebulaCanvasElement,
  type NebulaSlide,
  type NebulaThemeTokens,
} from "@/types/nebula";

export function isDarkHex(hex?: string | null): boolean {
  if (!hex) return true;
  const h = hex.trim().replace(/^#/, "");
  if (h.length !== 6) return true;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return true;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.55;
}

export function resolveTheme(themeKey: string, brandKit?: NebulaBrandKit | null): NebulaThemeTokens {
  const base = NEBULA_THEMES[themeKey] ?? NEBULA_THEMES.workshop;
  const tok = brandKit?.tokens_json;
  if (!tok) return base;
  return {
    name: brandKit?.name ?? base.name,
    bg: String(tok.bg || base.bg),
    panel: String(tok.panel || base.panel),
    deep: String(tok.deep || base.deep),
    ink: String(tok.ink || base.ink),
    muted: String(tok.muted || base.muted),
    accent: String(tok.accent || base.accent),
    cta: String(tok.cta || base.cta),
    border: String(tok.border || base.border),
  };
}

function QrSvgBlock({
  data,
  color,
  bg,
  ecl = "M",
}: {
  data: string;
  color?: string;
  bg?: string;
  ecl?: "L" | "M" | "Q" | "H";
}) {
  const [svg, setSvg] = useState<string>("");
  const transparent = bg === "transparent";
  useEffect(() => {
    let active = true;
    QRCode.toString(data || "https://spacepoint.ae", {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: ecl,
      color: {
        dark: color || "#140D21",
        light: transparent ? "#00000000" : bg || "#FFFFFF",
      },
    })
      .then((res) => {
        if (active) setSvg(res);
      })
      .catch(() => {
        if (active) setSvg("");
      });
    return () => {
      active = false;
    };
  }, [data, color, bg, transparent, ecl]);

  if (!svg) {
    return (
      <div
        className={`w-full h-full flex items-center justify-center text-[#140D21] text-sm font-medium rounded-[10px] ${
          transparent ? "bg-transparent" : "bg-white"
        }`}
      >
        QR
      </div>
    );
  }
  return (
    <div
      className="w-full h-full rounded-[10px] overflow-hidden [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
      style={{ backgroundColor: transparent ? "transparent" : bg || "#FFFFFF" }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

interface SlideRendererProps {
  slide: NebulaSlide;
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
  showLogo?: boolean;
  logoPos?: LogoPos;
  interactive?: boolean;
  selectedElId?: string | null;
  onSelectEl?: (id: string | null) => void;
}

function BookSlideView({
  slide,
  fmt,
  th,
  interactive,
  renderLogo,
}: {
  slide: NebulaSlide;
  fmt: { w: number; h: number };
  th: NebulaThemeTokens;
  interactive: boolean;
  renderLogo: (bgHex?: string | null) => ReactNode;
}) {
  const [spreadIdx, setSpreadIdx] = useState(0);
  const [bookOpened, setBookOpened] = useState(false);
  const [bundleUrl, setBundleUrl] = useState<string | null>(null);
  const [loadingBook, setLoadingBook] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const spreads = slide.spreads ?? [];
  const safeIdx = Math.min(spreadIdx, Math.max(0, spreads.length - 1));
  const current = spreads[safeIdx];
  const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
  const bookUrl = slide.book_id
    ? `${origin}/learn/books/${slide.book_id}/read?chapter=${encodeURIComponent(slide.chapter_key || "")}&spread=${encodeURIComponent(current?.spread || "")}`
    : origin;

  useEffect(() => {
    setSpreadIdx(0);
    setBookOpened(false);
    setBundleUrl(null);
    setBookError(null);
  }, [slide.id, slide.book_id, slide.chapter_key]);

  useEffect(() => {
    if (!bookOpened || !interactive || !slide.book_id) return;
    let cancelled = false;
    setLoadingBook(true);
    setBookError(null);
    createBookReaderSession(slide.book_id, {
      chapter: slide.chapter_key || undefined,
      spread: current?.spread || undefined,
      spreads: spreads.map((s) => s.spread).filter(Boolean).join(",") || undefined,
      theme: isDarkHex(slide.bg || th.bg) ? "dark" : "light",
    })
      .then((sess) => {
        if (cancelled) return;
        const src = sess.bundle_url.startsWith("http")
          ? sess.bundle_url
          : `${apiBaseUrl.replace(/\/$/, "")}${sess.bundle_url}`;
        setBundleUrl(src);
      })
      .catch(() => {
        if (!cancelled) setBookError("Could not open interactive book here. Use Open in new tab or scan the QR.");
      })
      .finally(() => {
        if (!cancelled) setLoadingBook(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bookOpened, interactive, slide.book_id, slide.chapter_key]); // eslint-disable-line react-hooks/exhaustive-deps

  const jumpToSpread = (idx: number) => {
    setSpreadIdx(idx);
    const sp = spreads[idx];
    if (sp?.spread && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        { type: "SP_BOOK_CMD", cmd: "gotoSpread", value: sp.spread },
        "*",
      );
    }
  };

  if (bookOpened && interactive && slide.book_id) {
    return (
      <div
        style={{
          position: "relative",
          width: fmt.w,
          height: fmt.h,
          backgroundColor: slide.bg || th.bg,
          backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
          backgroundSize: slide.bgImage ? "cover" : undefined,
          backgroundPosition: slide.bgImage ? "center" : undefined,
          display: "flex",
          flexDirection: "column",
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Compact Embedded Book Bar */}
        <div
          style={{
            height: 52,
            padding: "0 20px",
            backgroundColor: th.panel,
            borderBottom: `1px solid ${th.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            <span style={{ fontSize: 18, fontWeight: 600, color: th.ink, whiteSpace: "nowrap" }}>
              {slide.book_title || "Interactive Book"}
            </span>
            {spreads.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, overflowX: "auto" }}>
                {spreads.map((sp, i) => (
                  <button
                    key={`${sp.spread}-${i}`}
                    type="button"
                    onClick={() => jumpToSpread(i)}
                    style={{
                      padding: "4px 12px",
                      borderRadius: 6,
                      border: "none",
                      backgroundColor: i === safeIdx ? th.cta : "rgba(255,255,255,0.08)",
                      color: i === safeIdx ? "#FFFFFF" : th.muted,
                      fontSize: 15,
                      fontWeight: 500,
                      whiteSpace: "nowrap",
                      cursor: "pointer",
                    }}
                  >
                    {sp.title_en}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => setBookOpened(false)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 6,
                border: "none",
                backgroundColor: "rgba(255,255,255,0.08)",
                color: th.ink,
                fontSize: 15,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <QrCode size={15} /> QR
            </button>
            <a
              href={bookUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 6,
                backgroundColor: "rgba(255,255,255,0.08)",
                color: th.ink,
                fontSize: 15,
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              New Tab <ExternalLink size={14} />
            </a>
          </div>
        </div>

        {/* Live Book Iframe */}
        <div style={{ flex: 1, minHeight: 0, position: "relative", backgroundColor: "#140D21" }}>
          {loadingBook ? (
            <div
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: th.muted,
                fontSize: 28,
              }}
            >
              Opening interactive book...
            </div>
          ) : bookError ? (
            <div
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 20,
                color: th.ink,
                fontSize: 24,
              }}
            >
              <span>{bookError}</span>
              <button
                type="button"
                onClick={() => setBookOpened(false)}
                style={{
                  padding: "12px 24px",
                  borderRadius: 10,
                  backgroundColor: th.accent,
                  color: "#140D21",
                  fontSize: 20,
                  fontWeight: 700,
                  border: 0,
                  cursor: "pointer",
                }}
              >
                Back to Book Cover &amp; QR
              </button>
            </div>
          ) : bundleUrl ? (
            <iframe
              ref={iframeRef}
              src={bundleUrl}
              title={slide.book_title || "Interactive Book"}
              style={{ width: "100%", height: "100%", border: 0, display: "block" }}
              allow="fullscreen"
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "relative",
        width: fmt.w,
        height: fmt.h,
        backgroundColor: slide.bg || th.bg,
        backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
        backgroundSize: slide.bgImage ? "cover" : undefined,
        backgroundPosition: slide.bgImage ? "center" : undefined,
        padding: "70px 84px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span
          style={{
            padding: "10px 22px",
            borderRadius: 10,
            backgroundColor: th.cta,
            color: "#FFFFFF",
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: "0.08em",
          }}
        >
          INTERACTIVE BOOK
        </span>
        <span className="tabular-nums" style={{ fontSize: 24, color: th.muted }}>
          {spreads.length > 0
            ? `${spreads.length} ${spreads.length === 1 ? "lesson" : "lessons"} selected`
            : "Book Link"}
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: slide.show_qr !== false ? "1.35fr 0.65fr" : "1fr",
          gap: 56,
          alignItems: "center",
          margin: "auto 0",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, color: th.accent, fontSize: 26, fontWeight: 600 }}>
            <BookOpen size={30} />
            <span>{slide.book_title || "SpacePoint Interactive Book"}</span>
          </div>
          <h2 style={{ fontSize: 64, lineHeight: 1.12, fontWeight: 700, color: th.ink, margin: 0 }}>
            {current?.title_en || slide.chapter_title || slide.title}
          </h2>
          <div style={{ fontSize: 26, color: th.muted }}>
            {slide.chapter_title || "Selected chapter"}
            {current?.spread ? ` — ${current.spread}` : ""}
          </div>

          {spreads.length > 1 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {spreads.slice(0, 6).map((sp, i) => (
                <button
                  key={`${sp.spread}-${i}`}
                  type="button"
                  disabled={!interactive}
                  onClick={() => setSpreadIdx(i)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 10,
                    backgroundColor: i === safeIdx ? th.cta : th.panel,
                    border: `2px solid ${i === safeIdx ? th.accent : th.border}`,
                    color: i === safeIdx ? "#FFFFFF" : th.ink,
                    fontSize: 20,
                    fontWeight: 600,
                    cursor: interactive ? "pointer" : "default",
                  }}
                >
                  {sp.title_en}
                </button>
              ))}
              {spreads.length > 6 && (
                <span style={{ padding: "8px 12px", fontSize: 20, color: th.muted }}>
                  +{spreads.length - 6} more
                </span>
              )}
            </div>
          )}

          {interactive && (
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 10 }}>
              {slide.book_id && (
                <button
                  type="button"
                  onClick={() => setBookOpened(true)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "18px 32px",
                    borderRadius: 12,
                    backgroundColor: th.accent,
                    border: 0,
                    color: "#140D21",
                    fontSize: 26,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  <BookOpen size={26} /> Open Book
                </button>
              )}
              {slide.book_id && (
                <a
                  href={bookUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "18px 24px",
                    borderRadius: 12,
                    border: `2px solid ${th.border}`,
                    color: th.ink,
                    fontSize: 22,
                    textDecoration: "none",
                  }}
                >
                  Open in new tab <ExternalLink size={20} />
                </a>
              )}
            </div>
          )}
        </div>

        {slide.show_qr !== false && (
          <div
            style={{
              padding: 34,
              borderRadius: 12,
              backgroundColor: th.panel,
              border: `2px solid ${th.border}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 18,
            }}
          >
            <div style={{ width: 290, height: 290, padding: 14, backgroundColor: "#FFFFFF", borderRadius: 12 }}>
              <QrSvgBlock data={bookUrl} color="#140D21" bg="#FFFFFF" />
            </div>
            <div style={{ fontSize: 24, fontWeight: 600, color: th.ink, textAlign: "center" }}>
              Scan to open book
            </div>
          </div>
        )}
      </div>
      {renderLogo(slide.bg || th.bg)}
    </div>
  );
}

function SimulationSlideView({
  slide,
  fmt,
  th,
  interactive,
  renderLogo,
}: {
  slide: NebulaSlide;
  fmt: { w: number; h: number };
  th: NebulaThemeTokens;
  interactive: boolean;
  renderLogo: (bgHex?: string | null) => ReactNode;
}) {
  const [simOpened, setSimOpened] = useState(false);
  const [arcadeMode, setArcadeMode] = useState<ArcadeMode>("explorer");
  const [bookSimUrl, setBookSimUrl] = useState<string | null>(null);
  const [bookSimLoading, setBookSimLoading] = useState(false);
  const [bookSimError, setBookSimError] = useState<string | null>(null);
  const provider = slide.provider || "arcade";
  const targetPath = getStandaloneSimPath(provider, slide.target_id || "", arcadeMode);
  const fullSimUrl = getStandaloneSimUrl(provider, slide.target_id || "", arcadeMode);

  useEffect(() => {
    setSimOpened(false);
    setBookSimUrl(null);
    setBookSimError(null);
    setBookSimLoading(false);
  }, [slide.id, slide.provider, slide.target_id]);

  useEffect(() => {
    if (!simOpened || !interactive || provider !== "book_sim") return;
    const raw = slide.target_id || "";
    const sepIdx = raw.indexOf(":");
    const bookId = sepIdx > -1 ? raw.slice(0, sepIdx) : "";
    const spread = sepIdx > -1 ? raw.slice(sepIdx + 1) : "";
    if (!bookId || !spread) {
      setBookSimError("Invalid book sandbox reference.");
      return;
    }
    let active = true;
    setBookSimLoading(true);
    setBookSimError(null);
    createBookReaderSession(bookId, {
      spread,
      spreads: spread,
      standalone: true,
    })
      .then((res) => {
        if (active) setBookSimUrl(`${apiBaseUrl}${res.bundle_url}`);
      })
      .catch(() => {
        if (active) setBookSimError("Could not open this book sandbox.");
      })
      .finally(() => {
        if (active) setBookSimLoading(false);
      });
    return () => {
      active = false;
    };
  }, [simOpened, interactive, provider, slide.target_id]);

  if (simOpened && interactive) {
    return (
      <div
        style={{
          position: "relative",
          width: fmt.w,
          height: fmt.h,
          backgroundColor: slide.bg || th.bg,
          backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
          backgroundSize: slide.bgImage ? "cover" : undefined,
          backgroundPosition: slide.bgImage ? "center" : undefined,
          display: "flex",
          flexDirection: "column",
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div
          style={{
            height: 52,
            padding: "0 20px",
            backgroundColor: th.panel,
            borderBottom: `1px solid ${th.border}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: 18, fontWeight: 600, color: th.ink }}>
            {slide.sim_title || slide.title}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {provider === "arcade" && (
              <div
                style={{
                  display: "inline-flex",
                  padding: 2,
                  borderRadius: 10,
                  backgroundColor: "rgba(255,255,255,0.06)",
                  marginRight: 4,
                }}
              >
                {(["explorer", "engineer"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setArcadeMode(m)}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 8,
                      border: "none",
                      backgroundColor: arcadeMode === m ? "#653F84" : "transparent",
                      color: arcadeMode === m ? "#FFFFFF" : th.ink,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                      textTransform: "capitalize",
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setSimOpened(false)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 10,
                border: "none",
                backgroundColor: "rgba(255,255,255,0.08)",
                color: th.ink,
                fontSize: 15,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <QrCode size={15} /> QR
            </button>
            <a
              href={fullSimUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 10,
                backgroundColor: "rgba(255,255,255,0.08)",
                color: th.ink,
                fontSize: 15,
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              Open outside <ExternalLink size={14} />
            </a>
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, backgroundColor: "#05030A" }}>
          {provider === "book_sim" ? (
            bookSimLoading ? (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: th.muted,
                  fontSize: 28,
                }}
              >
                Opening book sandbox...
              </div>
            ) : bookSimError ? (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 20,
                  color: th.ink,
                  fontSize: 24,
                }}
              >
                <span>{bookSimError}</span>
                <button
                  type="button"
                  onClick={() => setSimOpened(false)}
                  style={{
                    padding: "12px 24px",
                    borderRadius: 10,
                    border: "none",
                    backgroundColor: th.cta,
                    color: "#FFFFFF",
                    fontSize: 18,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Back
                </button>
              </div>
            ) : bookSimUrl ? (
              <iframe
                src={bookSimUrl}
                title={slide.sim_title || slide.title}
                style={{ width: "100%", height: "100%", border: 0, display: "block" }}
                allow="fullscreen"
              />
            ) : null
          ) : (
            <iframe
              src={targetPath}
              title={slide.sim_title || slide.title}
              style={{ width: "100%", height: "100%", border: 0, display: "block" }}
              allow="fullscreen"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: "relative",
        width: fmt.w,
        height: fmt.h,
        backgroundColor: slide.bg || th.bg,
        backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
        backgroundSize: slide.bgImage ? "cover" : undefined,
        backgroundPosition: slide.bgImage ? "center" : undefined,
        padding: "70px 84px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span
          style={{
            padding: "10px 22px",
            borderRadius: 10,
            backgroundColor: th.cta,
            color: "#FFFFFF",
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: "0.08em",
          }}
        >
          PORTAL SIMULATION
        </span>
        <span style={{ fontSize: 22, color: th.muted, fontFamily: "monospace" }}>
          {provider} {slide.target_id || ""}
        </span>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: slide.show_qr !== false ? "1.35fr 0.65fr" : "1fr",
          gap: 56,
          alignItems: "center",
          margin: "auto 0",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <h2 style={{ fontSize: 64, lineHeight: 1.12, fontWeight: 700, color: th.ink, margin: 0 }}>
            {slide.sim_title || slide.title}
          </h2>
          <p style={{ fontSize: 26, color: th.muted, margin: 0 }}>
            Interactive simulation linked from SpacePoint Portal.
          </p>
          {interactive && (
            <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 10 }}>
              <button
                type="button"
                onClick={() => setSimOpened(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "18px 32px",
                  borderRadius: 10,
                  backgroundColor: th.accent,
                  border: 0,
                  color: "#140D21",
                  fontSize: 26,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                <Cpu size={24} /> Open Simulation
              </button>
              <a
                href={fullSimUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "18px 24px",
                  borderRadius: 10,
                  border: `2px solid ${th.border}`,
                  color: th.ink,
                  fontSize: 22,
                  textDecoration: "none",
                }}
              >
                Open outside <ExternalLink size={20} />
              </a>
            </div>
          )}
        </div>

        {slide.show_qr !== false && (
          <div
            style={{
              padding: 34,
              borderRadius: 10,
              backgroundColor: th.panel,
              border: `2px solid ${th.border}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 18,
            }}
          >
            <div style={{ width: 290, height: 290, padding: 14, backgroundColor: "#FFFFFF", borderRadius: 10 }}>
              <QrSvgBlock data={fullSimUrl} color="#140D21" bg="#FFFFFF" />
            </div>
            <div style={{ fontSize: 24, fontWeight: 600, color: th.ink, textAlign: "center" }}>
              Scan to test simulation
            </div>
          </div>
        )}
      </div>
      {renderLogo(slide.bg || th.bg)}
    </div>
  );
}

export function SlideRenderer({
  slide,
  format,
  themeKey,
  brandKit,
  showLogo = true,
  logoPos = "bl",
  interactive = false,
  selectedElId = null,
  onSelectEl,
}: SlideRendererProps) {
  const fmt = NEBULA_FORMATS[format] ?? NEBULA_FORMATS["16:9"];
  const th = resolveTheme(themeKey, brandKit);

  const [pickedOpt, setPickedOpt] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [numInput, setNumInput] = useState("");
  const [ratingVal, setRatingVal] = useState<number | null>(null);

  useEffect(() => {
    setPickedOpt(null);
    setRevealed(false);
    setNumInput("");
    setRatingVal(null);
  }, [slide.id]);

  const logoPosStyle: Record<LogoPos, React.CSSProperties> = {
    bl: { bottom: 28, left: 40 },
    bc: { bottom: 28, left: "50%", transform: "translateX(-50%)" },
    tl: { top: 28, left: 40 },
    br: { bottom: 28, right: 40 },
  };

  const renderLogo = (_bgHex?: string | null) => {
    if (!showLogo) return null;
    if (brandKit?.logo_url) {
      const customH = Math.max(16, Math.min(160, Number(brandKit.tokens_json?.logo_size) || 42));
      const mode = String(brandKit.tokens_json?.logo_color || "original");
      const filter =
        mode === "white"
          ? "brightness(0) invert(1)"
          : mode === "black"
            ? "brightness(0)"
            : undefined;
      return (
        <img
          src={brandKit.logo_url}
          alt={brandKit.name}
          style={{
            position: "absolute",
            height: customH,
            width: "auto",
            objectFit: "contain",
            opacity: 0.92,
            filter,
            pointerEvents: "none",
            ...logoPosStyle[logoPos],
          }}
        />
      );
    }
    const logoSrc = spLogoOriginal;
    return (
      <img
        src={logoSrc}
        alt="SpacePoint"
        style={{
          position: "absolute",
          height: 28,
          width: "auto",
          objectFit: "contain",
          opacity: 0.85,
          pointerEvents: "none",
          ...logoPosStyle[logoPos],
        }}
      />
    );
  };

  if (slide.type === "canvas") {
    const els: NebulaCanvasElement[] = slide.els ?? [];
    return (
      <div
        onClick={() => onSelectEl?.(null)}
        style={{
          position: "relative",
          width: fmt.w,
          height: fmt.h,
          backgroundColor: slide.bg || th.bg,
          backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
          backgroundSize: slide.bgImage ? "cover" : undefined,
          backgroundPosition: slide.bgImage ? "center" : undefined,
          overflow: "hidden",
        }}
      >
        {els.map((el) => {
          const isSel = selectedElId === el.id;
          const wrapStyle: React.CSSProperties = {
            position: "absolute",
            left: el.x,
            top: el.y,
            width: el.w,
            ...(el.k === "text" ? { minHeight: el.h } : { height: el.h }),
            transform: el.angle ? `rotate(${el.angle}deg)` : undefined,
            transformOrigin: "top left",
            opacity: el.opacity ?? 1,
            outline: isSel ? "4px solid #A880FF" : undefined,
            outlineOffset: isSel ? 2 : undefined,
            cursor: onSelectEl ? "pointer" : undefined,
          };

          let content: React.ReactNode = null;
          if (el.k === "text") {
            const align = el.al === "c" ? "center" : el.al === "r" ? "right" : "left";
            content = (
              <div
                dir={el.dir || "ltr"}
                style={{
                  width: "100%",
                  fontSize: el.size || 36,
                  lineHeight: 1.24,
                  fontWeight: el.b ? 700 : 400,
                  fontStyle: el.italic ? "italic" : "normal",
                  color: el.color || th.ink,
                  textAlign: align,
                  whiteSpace: "pre-wrap",
                  overflow: "visible",
                }}
              >
                {el.text || ""}
              </div>
            );
          } else if (el.k === "badge") {
            content = (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: el.radius ?? 0,
                  backgroundColor: el.fill || th.cta,
                  color: el.color || "#FFFFFF",
                  fontSize: el.size || 22,
                  fontWeight: 700,
                  fontStyle: el.italic ? "italic" : "normal",
                  letterSpacing: "0.08em",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: el.al === "l" ? "flex-start" : el.al === "r" ? "flex-end" : "center",
                  padding: "0 10px",
                }}
              >
                {el.text || "BADGE"}
              </div>
            );
          } else if (el.k === "shape") {
            const variant = el.shape || "round";
            if (variant === "line") {
              const sw = el.sw || 4;
              content = (
                <svg width="100%" height="100%" viewBox={`0 0 ${Math.max(1, el.w)} ${Math.max(1, el.h)}`} preserveAspectRatio="none">
                  <line x1={0} y1={el.h / 2} x2={el.w} y2={el.h / 2} stroke={el.stroke || th.accent} strokeWidth={sw} strokeLinecap="round" />
                </svg>
              );
            } else if (variant === "arrow") {
              const sw = el.sw || 5;
              const midY = el.h / 2;
              const head = Math.min(el.w * 0.35, Math.max(18, el.h * 0.45));
              content = (
                <svg width="100%" height="100%" viewBox={`0 0 ${Math.max(1, el.w)} ${Math.max(1, el.h)}`} preserveAspectRatio="none">
                  <line x1={0} y1={midY} x2={Math.max(0, el.w - head * 0.7)} y2={midY} stroke={el.stroke || th.accent} strokeWidth={sw} strokeLinecap="round" />
                  <polygon
                    points={`${el.w},${midY} ${Math.max(0, el.w - head)},${midY - head * 0.6} ${Math.max(0, el.w - head)},${midY + head * 0.6}`}
                    fill={el.stroke || th.accent}
                  />
                </svg>
              );
            } else if (variant === "triangle" || variant === "polygon") {
              const sides = variant === "triangle" ? 3 : Math.max(3, Math.min(12, Math.round(el.sides ?? 3)));
              const d = buildPolygonPathD(el.w, el.h, sides, el.radius ?? 0);
              const fillColor = el.fill === "transparent" ? "none" : (el.fill || th.panel);
              const strokeColor = el.sw === 0 ? "none" : (el.stroke || th.border);
              content = (
                <svg
                  width="100%"
                  height="100%"
                  viewBox={`0 0 ${Math.max(16, el.w)} ${Math.max(16, el.h)}`}
                  preserveAspectRatio="none"
                  style={{ display: "block", overflow: "visible" }}
                >
                  <path
                    d={d}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={el.sw ?? 2}
                    strokeLinejoin="round"
                  />
                </svg>
              );
            } else {
              const radius =
                variant === "circle" ? "9999px" : (el.radius ?? (variant === "rect" ? 0 : 16));
              const fillColor = el.fill === "transparent" ? "transparent" : (el.fill || th.panel);
              content = (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: radius,
                    backgroundColor: fillColor,
                    border: el.sw === 0 ? "none" : `${el.sw ?? 2}px solid ${el.stroke || th.border}`,
                  }}
                />
              );
            }
          } else if (el.k === "icon") {
            const iconSrc = el.svg
              ? buildIconDataUrl(el.svg, el.color, el.colorable !== false)
              : el.src || "";
            content = iconSrc ? (
              <img
                src={iconSrc}
                alt={el.iconName || el.label || "Icon"}
                style={{ width: "100%", height: "100%", objectFit: "contain", pointerEvents: "none" }}
              />
            ) : null;
          } else if (el.k === "chart") {
            content = <NebulaChart el={el} th={th} />;
          } else if (el.k === "metric") {
            content = (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: 12,
                  backgroundColor: el.fill || th.deep,
                  border: `2px solid ${th.border}`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  padding: 16,
                }}
              >
                <div
                  className="tabular-nums"
                  style={{ fontSize: el.size || 52, fontWeight: 700, color: el.color || th.accent }}
                >
                  {el.text || "0"}
                </div>
                {el.sub && (
                  <div style={{ fontSize: 22, color: th.muted, marginTop: 8 }}>{el.sub}</div>
                )}
              </div>
            );
          } else if (el.k === "qr") {
            const qrTransparent = el.bg === "transparent";
            content = (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: 12,
                  padding: 12,
                  backgroundColor: qrTransparent ? "transparent" : el.bg || "#FFFFFF",
                  border: qrTransparent ? "none" : `2px solid ${th.border}`,
                }}
              >
                <QrSvgBlock
                  data={el.data || "https://spacepoint.ae"}
                  color={el.color}
                  bg={el.bg}
                  ecl={el.ecl || "M"}
                />
              </div>
            );
          } else if (el.k === "table") {
            const rows = el.rows && el.rows.length > 0 ? el.rows : [["Column 1", "Column 2"], ["Value", "Value"]];
            const borderColor = el.stroke || th.border;
            const bodyBg = el.fill || th.deep;
            const headerBg = el.headerBg || th.cta;
            const cellColor = el.color || th.ink;
            const fontSize = el.size || 22;
            content = (
              <table
                style={{
                  width: "100%",
                  height: "100%",
                  borderCollapse: "collapse",
                  tableLayout: "fixed",
                  borderRadius: 10,
                  overflow: "hidden",
                  border: `2px solid ${borderColor}`,
                  fontSize,
                }}
              >
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="tabular-nums"
                          style={{
                            backgroundColor: ri === 0 ? headerBg : bodyBg,
                            color: ri === 0 ? "#FFFFFF" : cellColor,
                            fontWeight: ri === 0 ? 700 : 400,
                            border: `1px solid ${borderColor}`,
                            padding: "10px 16px",
                            verticalAlign: "middle",
                            textAlign: "left",
                            overflow: "hidden",
                          }}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          } else if (el.k === "image") {
            content = el.src ? (
              <img
                src={el.src}
                alt={el.label || "Slide image"}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: el.fit || "cover",
                  borderRadius: el.radius ?? 12,
                }}
              />
            ) : (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: el.radius ?? 12,
                  backgroundColor: th.deep,
                  border: `3px dashed ${th.border}`,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 14,
                  color: th.muted,
                }}
              >
                <ImageIcon size={56} />
                <div style={{ fontSize: 26, fontWeight: 600 }}>{el.label || "Upload image"}</div>
              </div>
            );
          }

          return (
            <div
              key={el.id}
              style={wrapStyle}
              onClick={(e) => {
                if (onSelectEl) {
                  e.stopPropagation();
                  onSelectEl(el.id);
                }
              }}
            >
              {content}
            </div>
          );
        })}
        {renderLogo(slide.bg || th.bg)}
      </div>
    );
  }

  if (slide.type === "book") {
    return (
      <BookSlideView
        slide={slide}
        fmt={fmt}
        th={th}
        interactive={interactive}
        renderLogo={renderLogo}
      />
    );
  }

  if (slide.type === "simulation") {
    return (
      <SimulationSlideView
        slide={slide}
        fmt={fmt}
        th={th}
        interactive={interactive}
        renderLogo={renderLogo}
      />
    );
  }

  if (slide.type === "question") {
    const kind = slide.kind || "choice";
    const opts = slide.options ?? [];
    const correctIdx = opts.findIndex((o) => o.correct);

    return (
      <div
        style={{
          position: "relative",
          width: fmt.w,
          height: fmt.h,
          backgroundColor: slide.bg || th.bg,
          backgroundImage: slide.bgImage ? `url(${slide.bgImage})` : undefined,
          backgroundSize: slide.bgImage ? "cover" : undefined,
          backgroundPosition: slide.bgImage ? "center" : undefined,
          padding: "70px 84px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span
            style={{
              padding: "10px 22px",
              borderRadius: 10,
              backgroundColor: th.cta,
              color: "#FFFFFF",
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: "0.08em",
            }}
          >
            {slide.badge || "QUICK CHECK"}
          </span>
          <span style={{ fontSize: 22, color: th.muted, textTransform: "uppercase" }}>
            {kind === "thisorthat" ? "This or that" : kind}
          </span>
        </div>

        <div style={{ margin: "auto 0", display: "flex", flexDirection: "column", gap: 32 }}>
          <h2 style={{ fontSize: 54, lineHeight: 1.16, fontWeight: 700, color: th.ink, margin: 0 }}>
            {slide.title}
          </h2>

          {kind === "choice" && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: opts.length === 2 || opts.length === 4 ? "1fr 1fr" : "1fr",
                gap: 20,
              }}
            >
              {opts.map((opt, idx) => {
                const isPicked = pickedOpt === idx;
                const isCorrect = revealed && opt.correct;
                const isWrong = revealed && isPicked && !opt.correct;
                const bg = isCorrect
                  ? "rgba(22,163,74,0.22)"
                  : isWrong
                    ? "rgba(225,29,72,0.2)"
                    : isPicked
                      ? th.deep
                      : th.panel;
                const border = isCorrect
                  ? "#16A34A"
                  : isWrong
                    ? "#E11D48"
                    : isPicked
                      ? th.accent
                      : th.border;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!interactive}
                    onClick={() => setPickedOpt(idx)}
                    style={{
                      padding: "26px 30px",
                      borderRadius: 10,
                      backgroundColor: bg,
                      border: `2px solid ${border}`,
                      color: th.ink,
                      fontSize: 30,
                      fontWeight: 600,
                      textAlign: "left",
                      display: "flex",
                      alignItems: "center",
                      gap: 18,
                      cursor: interactive ? "pointer" : "default",
                    }}
                  >
                    <span
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 10,
                        backgroundColor: th.cta,
                        color: "#FFFFFF",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 24,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span style={{ flex: 1 }}>{opt.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {kind === "thisorthat" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 24, alignItems: "center" }}>
              {opts.slice(0, 2).map((opt, idx) => {
                const isPicked = pickedOpt === idx;
                const isCorrect = revealed && opt.correct;
                const isWrong = revealed && isPicked && !opt.correct;
                const border = isCorrect ? "#16A34A" : isWrong ? "#E11D48" : isPicked ? th.accent : th.border;
                return (
                  <div key={idx} style={{ display: "contents" }}>
                    {idx === 1 && (
                      <span
                        style={{
                          padding: "12px 20px",
                          borderRadius: 10,
                          backgroundColor: th.deep,
                          border: `2px solid ${th.border}`,
                          color: th.muted,
                          fontSize: 24,
                          fontWeight: 700,
                        }}
                      >
                        or
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!interactive}
                      onClick={() => setPickedOpt(idx)}
                      style={{
                        minHeight: 220,
                        padding: "36px 32px",
                        borderRadius: 10,
                        backgroundColor: isCorrect ? "rgba(22,163,74,0.22)" : th.panel,
                        border: `3px solid ${border}`,
                        color: th.ink,
                        fontSize: 38,
                        fontWeight: 700,
                        textAlign: "center",
                        cursor: interactive ? "pointer" : "default",
                      }}
                    >
                      {opt.text}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {kind === "number" && (
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <input
                type="number"
                disabled={!interactive}
                value={numInput}
                onChange={(e) => setNumInput(e.target.value)}
                placeholder="?"
                style={{
                  width: 340,
                  height: 82,
                  padding: "0 24px",
                  borderRadius: 10,
                  backgroundColor: th.panel,
                  border: `2px solid ${th.border}`,
                  color: th.ink,
                  fontSize: 36,
                  fontWeight: 700,
                }}
              />
              {slide.unit && <span style={{ fontSize: 32, color: th.muted }}>{slide.unit}</span>}
              {revealed && slide.answer != null && (
                <span className="tabular-nums" style={{ fontSize: 36, fontWeight: 700, color: "#16A34A" }}>
                  Answer: {slide.answer} {slide.unit || ""}
                </span>
              )}
            </div>
          )}

          {kind === "rating" && (
            <div style={{ display: "flex", gap: 20 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={!interactive}
                  onClick={() => setRatingVal(n)}
                  className="tabular-nums"
                  style={{
                    flex: 1,
                    height: 120,
                    borderRadius: 10,
                    backgroundColor: ratingVal === n ? th.accent : th.panel,
                    color: ratingVal === n ? "#140D21" : th.ink,
                    border: `2px solid ${ratingVal === n ? th.accent : th.border}`,
                    fontSize: 34,
                    fontWeight: 700,
                    cursor: interactive ? "pointer" : "default",
                  }}
                >
                  {"★".repeat(n)}
                </button>
              ))}
            </div>
          )}

          {kind === "match" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {opts.map((opt, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr auto 1fr",
                    gap: 20,
                    alignItems: "center",
                  }}
                >
                  <div
                    style={{
                      padding: "20px 26px",
                      borderRadius: 10,
                      backgroundColor: th.panel,
                      border: `2px solid ${th.border}`,
                      color: th.ink,
                      fontSize: 28,
                      fontWeight: 600,
                    }}
                  >
                    {opt.text}
                  </div>
                  <span style={{ fontSize: 26, color: th.accent, fontWeight: 700 }}>→</span>
                  <div
                    style={{
                      padding: "20px 26px",
                      borderRadius: 10,
                      backgroundColor: revealed ? "rgba(22,163,74,0.2)" : th.deep,
                      border: `2px solid ${revealed ? "#16A34A" : th.border}`,
                      color: revealed ? th.ink : th.muted,
                      fontSize: 28,
                      fontWeight: 600,
                    }}
                  >
                    {revealed ? opt.pair || "—" : "?"}
                  </div>
                </div>
              ))}
            </div>
          )}

          {kind === "order" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {opts.map((opt, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: "20px 26px",
                    borderRadius: 10,
                    backgroundColor: revealed ? "rgba(22,163,74,0.18)" : th.panel,
                    border: `2px solid ${revealed ? "#16A34A" : th.border}`,
                    color: th.ink,
                    fontSize: 28,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 18,
                  }}
                >
                  <span
                    className="tabular-nums"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 10,
                      backgroundColor: revealed ? "#16A34A" : th.cta,
                      color: "#FFFFFF",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 22,
                      fontWeight: 700,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{opt.text}</span>
                </div>
              ))}
            </div>
          )}

          {(kind === "words" || kind === "open") && (
            <div
              style={{
                padding: 44,
                borderRadius: 10,
                backgroundColor: th.panel,
                border: `2px solid ${th.border}`,
                fontSize: 28,
                color: th.muted,
                textAlign: "center",
              }}
            >
              {kind === "words"
                ? "Words from the audience appear here when presenting."
                : "Answers from the audience appear here when presenting."}
            </div>
          )}

          {interactive && (
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <button
                type="button"
                onClick={() => setRevealed((v) => !v)}
                style={{
                  padding: "16px 32px",
                  borderRadius: 10,
                  backgroundColor: revealed ? th.panel : "#16A34A",
                  color: "#FFFFFF",
                  border: revealed ? `2px solid ${th.border}` : 0,
                  fontSize: 26,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {revealed ? "Hide Answer" : "Reveal Answer"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPickedOpt(null);
                  setNumInput("");
                  setRatingVal(null);
                  setRevealed(false);
                }}
                style={{
                  padding: "16px 26px",
                  borderRadius: 10,
                  backgroundColor: th.panel,
                  color: th.ink,
                  border: `2px solid ${th.border}`,
                  fontSize: 24,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reset
              </button>
              {revealed && (slide.explain || correctIdx >= 0) && (
                <div style={{ fontSize: 26, color: th.muted }}>
                  {slide.explain || `Answer: ${String.fromCharCode(65 + correctIdx)}`}
                </div>
              )}
            </div>
          )}
        </div>
        {renderLogo(slide.bg || th.bg)}
      </div>
    );
  }

  if (slide.type === "live_game") {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
    const joinUrl = slide.run_id ? `${origin}/learn/games/${slide.run_id}` : `${origin}/learn/games`;
    return (
      <div
        style={{
          position: "relative",
          width: fmt.w,
          height: fmt.h,
          backgroundColor: th.bg,
          padding: "70px 84px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span
            style={{
              padding: "10px 22px",
              borderRadius: 10,
              backgroundColor: th.cta,
              color: "#FFFFFF",
              fontSize: 22,
              fontWeight: 700,
              letterSpacing: "0.08em",
            }}
          >
            LIVE QUIZ GAME
          </span>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.3fr 0.7fr",
            gap: 56,
            alignItems: "center",
            margin: "auto 0",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            <h2 style={{ fontSize: 64, fontWeight: 700, color: th.ink, margin: 0 }}>
              {slide.game_title || slide.title}
            </h2>
            {slide.join_code && (
              <div
                className="tabular-nums"
                style={{ fontSize: 72, fontWeight: 700, fontFamily: "monospace", color: th.accent }}
              >
                {slide.join_code}
              </div>
            )}
            <a
              href={joinUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                padding: "16px 30px",
                borderRadius: 10,
                backgroundColor: th.accent,
                color: "#140D21",
                fontSize: 26,
                fontWeight: 700,
                textDecoration: "none",
                width: "fit-content",
              }}
            >
              <PlayCircle size={26} /> Open Live Game Console
            </a>
          </div>
          <div
            style={{
              padding: 34,
              borderRadius: 12,
              backgroundColor: th.panel,
              border: `2px solid ${th.border}`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 18,
            }}
          >
            <div style={{ width: 290, height: 290, padding: 14, backgroundColor: "#FFFFFF", borderRadius: 12 }}>
              <QrSvgBlock data={joinUrl} color="#140D21" bg="#FFFFFF" />
            </div>
            <div style={{ fontSize: 24, fontWeight: 600, color: th.ink }}>Scan to join game</div>
          </div>
        </div>
        {renderLogo(slide.bg || th.bg)}
      </div>
    );
  }

  // media / pdf / fallback
  return (
    <div
      style={{
        position: "relative",
        width: fmt.w,
        height: fmt.h,
        backgroundColor: th.bg,
        padding: "70px 84px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span
          style={{
            padding: "10px 22px",
            borderRadius: 10,
            backgroundColor: th.cta,
            color: "#FFFFFF",
            fontSize: 22,
            fontWeight: 700,
          }}
        >
          {slide.media_kind === "video" ? "VIDEO" : "MEDIA"}
        </span>
        <span style={{ fontSize: 28, fontWeight: 600, color: th.ink }}>{slide.title}</span>
      </div>
      <div
        style={{
          flex: 1,
          margin: "36px 0",
          borderRadius: 12,
          overflow: "hidden",
          backgroundColor: th.deep,
          border: `2px solid ${th.border}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {slide.media_kind === "video" && slide.media_url ? (
          <video src={slide.media_url} controls={interactive} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        ) : slide.imageUrl ? (
          <img src={slide.imageUrl} alt={slide.title} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
        ) : (
          <div style={{ fontSize: 30, color: th.muted }}>{slide.caption || "Attach a video or PDF URL in Slide Inspector"}</div>
        )}
      </div>
      {renderLogo()}
    </div>
  );
}

/** Scales any `SlideRenderer` cleanly to fit its container box (stage, thumbnail, grid card). */
export function ScaledSlideBox({
  slide,
  format,
  themeKey,
  brandKit,
  showLogo,
  logoPos,
  interactive,
  selectedElId,
  onSelectEl,
  overlay,
  className = "",
}: SlideRendererProps & { overlay?: ReactNode; className?: string }) {
  const fmt = NEBULA_FORMATS[format] ?? NEBULA_FORMATS["16:9"];
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [node, setNode] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!node) return;
    const update = () => setBox({ w: node.clientWidth, h: node.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);

  const scale = box.w > 0 && box.h > 0 ? Math.min(box.w / fmt.w, box.h / fmt.h) : 0;

  return (
    <div
      ref={setNode}
      className={`relative overflow-hidden ${className}`}
    >
      {scale > 0 && (
        <div
          style={{
            position: "absolute",
            width: fmt.w,
            height: fmt.h,
            left: Math.max(0, (box.w - fmt.w * scale) / 2),
            top: Math.max(0, (box.h - fmt.h * scale) / 2),
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
        >
          <SlideRenderer
            slide={slide}
            format={format}
            themeKey={themeKey}
            brandKit={brandKit}
            showLogo={showLogo}
            logoPos={logoPos}
            interactive={interactive}
            selectedElId={selectedElId}
            onSelectEl={onSelectEl}
          />
          {overlay && (
            <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              {overlay}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
