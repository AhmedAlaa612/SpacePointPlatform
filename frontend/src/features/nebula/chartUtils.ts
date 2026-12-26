import type { NebulaCanvasElement, NebulaThemeTokens } from "@/types/nebula";

export type NebulaChartType = "bar" | "line" | "area" | "pie" | "donut";

export const CHART_TYPES: { id: NebulaChartType; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "pie", label: "Pie" },
  { id: "donut", label: "Donut" },
];

// SpacePoint palette for multi-series / pie / donut slices
export const CHART_PALETTE = [
  "#A880FF",
  "#653F84",
  "#D6C7E1",
  "#8C62CC",
  "#4C2F66",
  "#C4A7FF",
];

export interface NormalizedChartPoint {
  name: string;
  value: number;
  fill: string;
}

export function normalizeChartData(
  el: NebulaCanvasElement,
  primaryColor?: string,
): NormalizedChartPoint[] {
  const labels = el.chartLabels && el.chartLabels.length > 0
    ? el.chartLabels
    : ["Q1", "Q2", "Q3", "Q4"];
  const vals = el.chartValues && el.chartValues.length > 0
    ? el.chartValues
    : [32, 48, 41, 67];
  const customColors = el.chartColors || [];
  const palette = primaryColor
    ? [primaryColor, ...CHART_PALETTE.filter((c) => c.toLowerCase() !== primaryColor.toLowerCase())]
    : CHART_PALETTE;
  return labels.map((label, idx) => ({
    name: String(label ?? `Item ${idx + 1}`),
    value: Number.isFinite(Number(vals[idx])) ? Number(vals[idx]) : 0,
    fill: customColors[idx] || palette[idx % palette.length],
  }));
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return Math.abs(n) >= 1000
    ? n.toLocaleString("en-US", { maximumFractionDigits: 1 })
    : Number.isInteger(n)
      ? String(n)
      : n.toFixed(1);
}

/**
 * Generates a crisp standalone SVG representing the chart for the Fabric.js
 * editor canvas and PNG/PDF raster exports. Mirrors the Recharts layout and
 * SpacePoint theme tokens used in SlideRenderer.
 */
export function buildChartSvg(
  el: NebulaCanvasElement,
  th: NebulaThemeTokens,
): string {
  const w = Math.max(200, Math.round(el.w || 680));
  const h = Math.max(140, Math.round(el.h || 400));
  const ct: NebulaChartType = el.chartType || "bar";
  const accent = el.color || th.accent || "#A880FF";
  const ink = th.ink || "#FFFFFF";
  const muted = th.muted || "#D6C7E1";
  const panel = el.fill || th.deep || "#1A0F26";
  const border = th.border || "#653F84";
  const unit = el.chartUnit ? ` ${el.chartUnit}` : "";
  const data = normalizeChartData(el, accent);
  const titleText = (el.chartTitle || "").trim();
  const titleH = titleText ? 38 : 0;

  const font = "system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  const pad = 20;
  const innerY = pad + titleH;
  const innerH = h - innerY - pad;
  const innerW = w - pad * 2;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${font}">`,
  );
  if (titleText) {
    parts.push(
      `<text x="${pad + 4}" y="${pad + 22}" font-size="22" font-weight="700" fill="${escapeXml(ink)}">${escapeXml(titleText)}</text>`,
    );
  }

  if (data.length === 0) {
    parts.push(
      `<text x="${w / 2}" y="${h / 2}" font-size="16" fill="${escapeXml(muted)}" text-anchor="middle">No chart data</text>`,
    );
    parts.push(`</svg>`);
    return parts.join("");
  }

  if (ct === "pie" || ct === "donut") {
    const total = data.reduce((acc, d) => acc + Math.max(0, d.value), 0) || 1;
    const r = Math.max(24, Math.min(innerH, innerW * 0.5) / 2 - 10);
    const cx = pad + r + 18;
    const cy = innerY + innerH / 2;
    const innerR = ct === "donut" ? r * 0.54 : 0;

    let a0 = -Math.PI / 2;
    for (const d of data) {
      const val = Math.max(0, d.value);
      const frac = val / total;
      const a1 = a0 + frac * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const x1 = cx + r * Math.cos(a0);
      const y1 = cy + r * Math.sin(a0);
      const x2 = cx + r * Math.cos(a1);
      const y2 = cy + r * Math.sin(a1);

      if (data.length === 1 || frac >= 0.9999) {
        parts.push(
          `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${escapeXml(d.fill)}" />`,
        );
        if (innerR > 0) {
          parts.push(
            `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="${escapeXml(panel)}" />`,
          );
        }
      } else if (innerR > 0) {
        const ix1 = cx + innerR * Math.cos(a1);
        const iy1 = cy + innerR * Math.sin(a1);
        const ix2 = cx + innerR * Math.cos(a0);
        const iy2 = cy + innerR * Math.sin(a0);
        const path = [
          `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
          `A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`,
          `L ${ix1.toFixed(1)} ${iy1.toFixed(1)}`,
          `A ${innerR.toFixed(1)} ${innerR.toFixed(1)} 0 ${large} 0 ${ix2.toFixed(1)} ${iy2.toFixed(1)}`,
          "Z",
        ].join(" ");
        parts.push(
          `<path d="${path}" fill="${escapeXml(d.fill)}" stroke="none" />`,
        );
      } else {
        const path = [
          `M ${cx.toFixed(1)} ${cy.toFixed(1)}`,
          `L ${x1.toFixed(1)} ${y1.toFixed(1)}`,
          `A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`,
          "Z",
        ].join(" ");
        parts.push(
          `<path d="${path}" fill="${escapeXml(d.fill)}" stroke="none" />`,
        );
      }
      a0 = a1;
    }

    if (ct === "donut") {
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(cy + 6).toFixed(1)}" font-size="22" font-weight="700" fill="${escapeXml(ink)}" text-anchor="middle">${escapeXml(fmtNum(total) + unit)}</text>`,
      );
    }

    // Legend on the right
    const legX = cx + r + 32;
    const fs = Math.max(13, Math.min(18, Math.round(innerH / Math.max(data.length + 2, 6))));
    const rowH = Math.max(24, fs * 1.6);
    const legStartY = cy - (data.length * rowH) / 2 + rowH * 0.65;
    data.forEach((d, i) => {
      const ly = legStartY + i * rowH;
      const pct = Math.round((Math.max(0, d.value) / total) * 100);
      parts.push(
        `<rect x="${legX.toFixed(1)}" y="${(ly - fs * 0.72).toFixed(1)}" width="${fs * 0.85}" height="${fs * 0.85}" rx="4" fill="${escapeXml(d.fill)}" />`,
      );
      parts.push(
        `<text x="${(legX + fs * 1.25).toFixed(1)}" y="${ly.toFixed(1)}" font-size="${fs}" fill="${escapeXml(ink)}">${escapeXml(d.name)}: ${escapeXml(fmtNum(d.value) + unit)} (${pct}%)</text>`,
      );
    });
  } else {
    // Bar / Line / Area
    const n = data.length;
    const fs = Math.max(12, Math.min(16, Math.round(el.size || 15)));
    const padL = 48;
    const padR = 20;
    const padT = innerY + 26;
    const padB = h - pad - fs - 14;
    const cw = Math.max(60, w - padL - padR);
    const ch = Math.max(40, padB - padT);

    const maxVal = Math.max(...data.map((d) => d.value), 0) || 1;
    const minVal = Math.min(...data.map((d) => d.value), 0);
    const span = maxVal - minVal || 1;
    const yPos = (v: number) => padT + ch - ((v - minVal) / span) * ch;
    const zeroY = yPos(0);
    const step = cw / n;

    // Subtle horizontal grid lines
    for (let g = 0; g <= 4; g++) {
      const gv = minVal + (span * g) / 4;
      const gy = yPos(gv);
      parts.push(
        `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${w - padR}" y2="${gy.toFixed(1)}" stroke="${escapeXml(border)}" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="4 4" />`,
      );
      parts.push(
        `<text x="${padL - 8}" y="${(gy + 4).toFixed(1)}" font-size="${Math.max(10, fs - 3)}" fill="${escapeXml(muted)}" text-anchor="end">${escapeXml(fmtNum(gv))}</text>`,
      );
    }
    // Baseline
    parts.push(
      `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="${escapeXml(muted)}" stroke-opacity="0.7" stroke-width="1.5" />`,
    );

    if (ct === "bar") {
      const bw = Math.min(84, step * 0.62);
      data.forEach((d, i) => {
        const bx = padL + step * i + (step - bw) / 2;
        const vy = yPos(d.value);
        const by = Math.min(vy, zeroY);
        const bh = Math.max(3, Math.abs(vy - zeroY));
        parts.push(
          `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" ry="6" fill="${escapeXml(accent)}" />`,
        );
      });
    } else {
      const pts = data.map((d, i) => ({
        x: padL + step * (i + 0.5),
        y: yPos(d.value),
      }));
      if (ct === "area" && pts.length > 0) {
        const areaPath = [
          `M ${pts[0].x.toFixed(1)} ${zeroY.toFixed(1)}`,
          ...pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${pts[pts.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)}`,
          "Z",
        ].join(" ");
        parts.push(
          `<path d="${areaPath}" fill="${escapeXml(accent)}" fill-opacity="0.24" />`,
        );
      }
      const linePts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      parts.push(
        `<polyline fill="none" stroke="${escapeXml(accent)}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" points="${linePts}" />`,
      );
      pts.forEach((p) => {
        parts.push(
          `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="6" fill="${escapeXml(accent)}" stroke="${escapeXml(panel)}" stroke-width="2.5" />`,
        );
      });
    }

    // Value labels & X axis labels
    data.forEach((d, i) => {
      const cx = padL + step * (i + 0.5);
      const vy = yPos(d.value);
      const labelY = d.value >= 0 ? vy - 10 : vy + fs + 6;
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" font-size="${fs}" font-weight="700" fill="${escapeXml(ink)}" text-anchor="middle">${escapeXml(fmtNum(d.value) + unit)}</text>`,
      );
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(h - pad - 2).toFixed(1)}" font-size="${fs}" fill="${escapeXml(muted)}" text-anchor="middle">${escapeXml(d.name)}</text>`,
      );
    });
  }

  parts.push(`</svg>`);
  return parts.join("");
}

export function buildChartDataUrl(
  el: NebulaCanvasElement,
  th: NebulaThemeTokens,
): string {
  const svg = buildChartSvg(el, th);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
