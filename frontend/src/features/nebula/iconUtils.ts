import type { NebulaSlide, NebulaThemeTokens } from "@/types/nebula";

export interface BuiltinIconItem {
  id: string;
  name: string;
  category: string;
  tags: string;
  svg: string;
  width: number;
  height: number;
  colorable: boolean;
  source: "spacepoint_pack" | "library_pack";
}

interface RawPackIcon {
  n?: string;
  c?: string;
  t?: string;
  w?: number;
  h?: number;
  b?: number;
  svg?: string;
}

let cachedPacksPromise: Promise<BuiltinIconItem[]> | null = null;

function parseSvgViewBox(svg: string): { w: number; h: number } {
  const vbMatch = svg.match(
    /viewBox\s*=\s*["']\s*[-+]?[\d.]+\s+[-+]?[\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i,
  );
  if (vbMatch) {
    const w = parseFloat(vbMatch[1]);
    const h = parseFloat(vbMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { w, h };
    }
  }
  const openTag = svg.match(/<svg\b[^>]*>/i)?.[0] || "";
  const wMatch = openTag.match(/\bwidth\s*=\s*["']\s*([\d.]+)/i);
  const hMatch = openTag.match(/\bheight\s*=\s*["']\s*([\d.]+)/i);
  const w = wMatch ? parseFloat(wMatch[1]) : 0;
  const h = hMatch ? parseFloat(hMatch[1]) : 0;
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    return { w, h };
  }
  return { w: 24, h: 24 };
}

function normalizePack(raw: RawPackIcon[], source: BuiltinIconItem["source"]): BuiltinIconItem[] {
  const out: BuiltinIconItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item?.n || !item?.svg) continue;
    const vb = parseSvgViewBox(item.svg);
    const hasRaster = /<image\b/i.test(item.svg);
    const hasMultiColorFill =
      !hasRaster &&
      (() => {
        const colors = new Set<string>();
        const re = /(?:fill|stroke)\s*=\s*["'](#[0-9a-fA-F]{3,8})["']/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(item.svg!)) !== null) {
          const val = m[1].toLowerCase();
          if (val !== "#fff" && val !== "#ffffff" && val !== "#000" && val !== "#000000") {
            colors.add(val);
          }
        }
        return colors.size > 1;
      })();

    const colorable = !hasRaster && !hasMultiColorFill && item.b !== 1;
    out.push({
      id: `${source}:${item.n}:${i}`,
      name: item.n,
      category: (item.c || (source === "spacepoint_pack" ? "SpacePoint" : "General")).trim(),
      tags: (item.t || "").toLowerCase(),
      svg: item.svg,
      width: item.w || vb.w,
      height: item.h || vb.h,
      colorable,
      source,
    });
  }
  return out;
}

export function loadBuiltinIconPacks(): Promise<BuiltinIconItem[]> {
  if (cachedPacksPromise) return cachedPacksPromise;
  cachedPacksPromise = (async () => {
    const results: BuiltinIconItem[] = [];
    const fetchPack = async (url: string, source: BuiltinIconItem["source"]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return [];
        const data = (await res.json()) as unknown;
        if (!Array.isArray(data)) return [];
        return normalizePack(data as RawPackIcon[], source);
      } catch {
        return [];
      }
    };
    const [brand, library] = await Promise.all([
      fetchPack("/nebula-icons/brand.json", "spacepoint_pack"),
      fetchPack("/nebula-icons/library.json", "library_pack"),
    ]);
    results.push(...brand, ...library);
    return results;
  })();
  return cachedPacksPromise;
}

export function buildIconDataUrl(
  svg: string,
  color?: string | null,
  colorable = true,
): string {
  let out = (svg || "").trim();
  if (!out) return "";
  const { w: vbW, h: vbH } = parseSvgViewBox(out);
  const scale = 512 / Math.max(vbW, vbH, 1);
  const outW = Math.max(1, Math.round(vbW * scale));
  const outH = Math.max(1, Math.round(vbH * scale));

  // Rewrite strictly the opening <svg ...> tag so inner <image> width/height are untouched
  out = out.replace(/<svg\b[^>]*>/i, (tag) => {
    let cleaned = tag
      .replace(/\s+(?:width|height|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    if (!/\bxmlns\s*=/i.test(cleaned)) {
      cleaned = cleaned.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    return cleaned.replace(
      /\/?>$/,
      (close) => ` width="${outW}" height="${outH}" preserveAspectRatio="xMidYMid meet"${close}`,
    );
  });

  if (color && colorable && !/<image\b/i.test(out)) {
    const safeColor = color.trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(safeColor)) {
      out = out.replace(/currentColor/gi, safeColor);
      out = out.replace(/(stroke\s*=\s*["'])(?!none\b|transparent\b)[^"']*(["'])/gi, `$1${safeColor}$2`);
      out = out.replace(/(fill\s*=\s*["'])(?!none\b|transparent\b)[^"']*(["'])/gi, `$1${safeColor}$2`);
      if (!/(?:fill|stroke)\s*=\s*["']/i.test(out.match(/<svg[^>]*>/i)?.[0] || "")) {
        // Leave explicit path colors untouched above
      }
    }
  } else if (!color && /currentColor/i.test(out)) {
    out = out.replace(/currentColor/gi, "#FFFFFF");
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(out)}`;
}

export async function svgDataUrlToPngDataUrl(svgDataUrl: string, size = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const iw = img.naturalWidth || img.width || size;
      const ih = img.naturalHeight || img.height || size;
      const scale = size / Math.max(iw, ih, 1);
      const cw = Math.max(1, Math.round(iw * scale));
      const ch = Math.max(1, Math.round(ih * scale));
      const canvas = document.createElement("canvas");
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D context unavailable"));
        return;
      }
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("Failed to rasterize SVG icon"));
    img.src = svgDataUrl;
  });
}

function normHex(v?: string | null): string {
  return (v || "").trim().toLowerCase();
}

const KNOWN_INK = new Set(["#ffffff", "#fff", "#f6f0fc", "#fdf7d9", "#140d21", "#231134"]);
const KNOWN_MUTED = new Set(["#d6c7e1", "#cfc6dd", "#bcd3ea", "#c9bdd8", "#5b4d6b", "#5d5068"]);
const KNOWN_PANEL = new Set(["#2d203c", "#1a0f26", "#11406f", "#f1eef7", "#3b3448", "#3a2257"]);
const KNOWN_DEEP = new Set(["#1a0f26", "#231134", "#081e38", "#e4dff0", "#292633", "#24133a"]);
const KNOWN_ACCENT = new Set(["#a880ff", "#8fd3ff", "#653f84", "#b9a3f5", "#c09be8"]);
const KNOWN_CTA = new Set(["#653f84", "#1f5d93"]);
const KNOWN_BORDER = new Set(["#653f84", "#2e203c", "#2e6da4", "#d6c7e1"]);

function remapColor(
  raw: string | undefined,
  prev: NebulaThemeTokens,
  next: NebulaThemeTokens,
  role: "ink" | "muted" | "panel" | "deep" | "accent" | "cta" | "border",
): string | undefined {
  if (!raw || raw === "transparent") return raw;
  const c = normHex(raw);
  if (c === normHex(prev.ink)) return next.ink;
  if (c === normHex(prev.muted)) return next.muted;
  if (c === normHex(prev.panel)) return next.panel;
  if (c === normHex(prev.deep)) return next.deep;
  if (c === normHex(prev.accent)) return next.accent;
  if (c === normHex(prev.cta)) return next.cta;
  if (c === normHex(prev.border)) return next.border;
  if (c === normHex(prev.bg)) return next.bg;

  if (role === "ink" && KNOWN_INK.has(c)) return next.ink;
  if (role === "muted" && KNOWN_MUTED.has(c)) return next.muted;
  if (role === "panel" && KNOWN_PANEL.has(c)) return next.panel;
  if (role === "deep" && KNOWN_DEEP.has(c)) return next.deep;
  if (role === "accent" && KNOWN_ACCENT.has(c)) return next.accent;
  if (role === "cta" && KNOWN_CTA.has(c)) return next.cta;
  if (role === "border" && KNOWN_BORDER.has(c)) return next.border;
  return raw;
}

export function applyThemeToSlide(
  slide: NebulaSlide,
  next: NebulaThemeTokens,
  nextBgImage: string | null | undefined,
  prev: NebulaThemeTokens,
  themeId?: string | null,
): NebulaSlide {
  const updated: NebulaSlide = {
    ...slide,
    bg: next.bg,
    bgImage: nextBgImage ?? null,
    themeId: themeId ?? null,
  };
  if (slide.type !== "canvas" || !slide.els) return updated;

  updated.els = slide.els.map((el) => {
    if (el.k === "text") {
      return { ...el, color: remapColor(el.color, prev, next, "ink") };
    }
    if (el.k === "badge") {
      return {
        ...el,
        fill: remapColor(el.fill, prev, next, "cta"),
        color: el.color && normHex(el.color) === "#140d21" ? "#FFFFFF" : el.color,
      };
    }
    if (el.k === "shape") {
      return {
        ...el,
        fill: remapColor(el.fill, prev, next, "panel"),
        stroke: remapColor(el.stroke, prev, next, "border"),
      };
    }
    if (el.k === "metric") {
      return {
        ...el,
        fill: remapColor(el.fill, prev, next, "deep"),
        color: remapColor(el.color, prev, next, "accent"),
      };
    }
    if (el.k === "table") {
      return {
        ...el,
        headerBg: remapColor(el.headerBg, prev, next, "cta"),
        fill: remapColor(el.fill, prev, next, "deep"),
        color: remapColor(el.color, prev, next, "ink"),
        stroke: remapColor(el.stroke, prev, next, "border"),
      };
    }
    if (el.k === "icon" && el.colorable !== false && el.color) {
      return { ...el, color: remapColor(el.color, prev, next, "accent") };
    }
    return el;
  });
  return updated;
}
