import { createElement } from "react";
import { createRoot } from "react-dom/client";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import PptxGenJS from "pptxgenjs";
import QRCode from "qrcode";
import { SlideRenderer, resolveTheme } from "@/features/nebula/SlideRenderer";
import { renderCanvasSlideToDataUrl } from "@/features/nebula/FabricCanvasStage";
import { buildIconDataUrl, svgDataUrlToPngDataUrl } from "@/features/nebula/iconUtils";
import { normalizeChartData } from "@/features/nebula/chartUtils";
import { buildPolygonPathD } from "@/features/nebula/shapeUtils";
import {
  NEBULA_FORMATS,
  type DeckFormat,
  type LogoPos,
  type NebulaBrandKit,
  type NebulaSlide,
} from "@/types/nebula";

function safeFilename(title: string) {
  return (title || "nebula-presentation").replace(/[^a-zA-Z0-9-_ ]+/g, "").trim().replace(/\s+/g, "-") || "nebula-deck";
}

function triggerDownload(dataUrl: string, filename: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

function stripHash(color: string | undefined, fallback: string) {
  const raw = (color || fallback).trim();
  return raw.startsWith("#") ? raw.slice(1) : raw;
}

async function renderSlideToDataUrl(
  slide: NebulaSlide,
  format: DeckFormat,
  themeKey: string,
  brandKit: NebulaBrandKit | null | undefined,
  showLogo: boolean,
  logoPos: LogoPos,
  scale: number,
  mime: "image/png" | "image/jpeg",
): Promise<string> {
  if (slide.type === "canvas") {
    return renderCanvasSlideToDataUrl({
      slide,
      format,
      themeKey,
      brandKit,
      showLogo,
      logoPos,
      multiplier: scale,
      imgFormat: mime === "image/jpeg" ? "jpeg" : "png",
    });
  }

  const fmt = NEBULA_FORMATS[format] ?? NEBULA_FORMATS["16:9"];
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.width = `${fmt.w}px`;
  host.style.height = `${fmt.h}px`;
  host.style.overflow = "hidden";
  host.style.zIndex = "-1";
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(
      createElement(SlideRenderer, {
        slide,
        format,
        themeKey,
        brandKit,
        showLogo,
        logoPos,
      }),
    );
    await new Promise((r) => setTimeout(r, 150));
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1000))]);
    }
    const imgs = Array.from(host.querySelectorAll("img"));
    if (imgs.length > 0) {
      await Promise.race([
        Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>((resolve) => {
                  img.addEventListener("load", () => resolve(), { once: true });
                  img.addEventListener("error", () => resolve(), { once: true });
                }),
          ),
        ),
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }
    const canvas = await html2canvas(host, {
      width: fmt.w,
      height: fmt.h,
      scale,
      useCORS: true,
      backgroundColor: null,
      logging: false,
    });
    return canvas.toDataURL(mime, 0.92);
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function exportSlideImage(opts: {
  title: string;
  slide: NebulaSlide;
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
  showLogo: boolean;
  logoPos: LogoPos;
  imgFormat: "png" | "jpeg";
  fabricDataUrl?: string | null;
}) {
  const ext = opts.imgFormat === "jpeg" ? "jpg" : "png";
  const filename = `${safeFilename(opts.title)}-${safeFilename(opts.slide.title)}.${ext}`;
  if (opts.slide.type === "canvas") {
    try {
      const url = await renderCanvasSlideToDataUrl({
        slide: opts.slide,
        format: opts.format,
        themeKey: opts.themeKey,
        brandKit: opts.brandKit,
        showLogo: opts.showLogo,
        logoPos: opts.logoPos,
        multiplier: 2,
        imgFormat: opts.imgFormat,
      });
      triggerDownload(url, filename);
      return;
    } catch {
      if (opts.fabricDataUrl) {
        triggerDownload(opts.fabricDataUrl, filename);
        return;
      }
      throw new Error("Could not export slide image");
    }
  }
  if (opts.fabricDataUrl) {
    triggerDownload(opts.fabricDataUrl, filename);
    return;
  }
  const url = await renderSlideToDataUrl(
    opts.slide,
    opts.format,
    opts.themeKey,
    opts.brandKit,
    opts.showLogo,
    opts.logoPos,
    2,
    opts.imgFormat === "jpeg" ? "image/jpeg" : "image/png",
  );
  triggerDownload(url, filename);
}

export async function exportDeckPdf(opts: {
  title: string;
  slides: NebulaSlide[];
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
  showLogo: boolean;
  logoPos: LogoPos;
}) {
  const visible = opts.slides.filter((s) => !s.hidden);
  if (visible.length === 0) return;
  const fmt = NEBULA_FORMATS[opts.format] ?? NEBULA_FORMATS["16:9"];
  const pdf = new jsPDF({
    orientation: fmt.w >= fmt.h ? "landscape" : "portrait",
    unit: "px",
    format: [fmt.w, fmt.h],
    hotfixes: ["px_scaling"],
  });

  for (let i = 0; i < visible.length; i++) {
    const imgUrl = await renderSlideToDataUrl(
      visible[i],
      opts.format,
      opts.themeKey,
      opts.brandKit,
      opts.showLogo,
      opts.logoPos,
      1.5,
      "image/jpeg",
    );
    if (i > 0) pdf.addPage([fmt.w, fmt.h], fmt.w >= fmt.h ? "landscape" : "portrait");
    pdf.addImage(imgUrl, "JPEG", 0, 0, fmt.w, fmt.h);
  }
  pdf.save(`${safeFilename(opts.title)}.pdf`);
}

export async function exportDeckPptx(opts: {
  title: string;
  slides: NebulaSlide[];
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
}) {
  const visible = opts.slides.filter((s) => !s.hidden);
  if (visible.length === 0) return;
  const fmt = NEBULA_FORMATS[opts.format] ?? NEBULA_FORMATS["16:9"];
  const th = resolveTheme(opts.themeKey, opts.brandKit);

  const pptx = new PptxGenJS();
  pptx.title = opts.title;

  const isLandscape = fmt.w >= fmt.h;
  const slideW = isLandscape ? 10 : Number(((10 * fmt.w) / fmt.h).toFixed(3));
  const slideH = isLandscape ? Number(((10 * fmt.h) / fmt.w).toFixed(3)) : 10;
  pptx.defineLayout({ name: "NEBULA_FMT", width: slideW, height: slideH });
  pptx.layout = "NEBULA_FMT";

  const pxToInX = (px: number) => (px / fmt.w) * slideW;
  const pxToInY = (px: number) => (px / fmt.h) * slideH;
  const pxToPt = (px: number) => Math.max(8, Math.round(px * (72 / (fmt.w / slideW))));

  for (const slide of visible) {
    const pSlide = pptx.addSlide();
    if (slide.bgImage) {
      try {
        pSlide.background = { path: slide.bgImage };
      } catch {
        pSlide.background = { color: stripHash(slide.bg || th.bg, "231134") };
      }
    } else {
      pSlide.background = { color: stripHash(slide.bg || th.bg, "231134") };
    }
    if (slide.notes) pSlide.addNotes(slide.notes);

    if (slide.type === "canvas") {
      for (const el of slide.els ?? []) {
        const x = pxToInX(el.x);
        const y = pxToInY(el.y);
        const w = Math.max(0.1, pxToInX(el.w));
        const h = Math.max(0.08, pxToInY(el.h));
        const rotate = el.angle || 0;

        if (el.k === "text") {
          const align = el.al === "c" ? "center" : el.al === "r" ? "right" : "left";
          pSlide.addText(el.text || "", {
            x,
            y,
            w,
            h,
            margin: 0,
            fontSize: pxToPt(el.size || 36),
            bold: Boolean(el.b),
            italic: Boolean(el.italic),
            color: stripHash(el.color, th.ink),
            align,
            valign: "top",
            rtlMode: el.dir === "rtl",
            rotate,
          });
        } else if (el.k === "badge") {
          const badgeRadius = el.radius ?? 0;
          const badgeAlign = el.al === "l" ? "left" : el.al === "r" ? "right" : "center";
          pSlide.addShape(
            badgeRadius > 0 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect,
            {
              x,
              y,
              w,
              h,
              fill: { color: stripHash(el.fill, th.cta) },
              line: { type: "none" },
              ...(badgeRadius > 0 ? { rectRadius: pxToInX(badgeRadius) } : {}),
              rotate,
            },
          );
          pSlide.addText(el.text || "BADGE", {
            x,
            y,
            w,
            h,
            margin: 0,
            fontSize: pxToPt(el.size || 20),
            bold: true,
            italic: Boolean(el.italic),
            color: stripHash(el.color, "FFFFFF"),
            align: badgeAlign,
            valign: "middle",
            rtlMode: el.dir === "rtl",
            rotate,
          });
        } else if (el.k === "shape") {
          const isPoly = el.shape === "triangle" || el.shape === "polygon";
          const sides = el.shape === "triangle" ? 3 : Math.max(3, Math.min(12, Math.round(el.sides ?? 3)));
          const rad = el.radius ?? (el.shape === "rect" || isPoly ? 0 : 16);
          if (isPoly && (rad > 0 || ![3, 4, 5, 6, 8].includes(sides))) {
            try {
              const d = buildPolygonPathD(el.w, el.h, sides, rad);
              const fill = el.fill === "transparent" ? "none" : (el.fill || th.panel);
              const stroke = el.sw === 0 ? "none" : (el.stroke || th.border);
              const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(16, el.w)}" height="${Math.max(16, el.h)}" viewBox="0 0 ${Math.max(16, el.w)} ${Math.max(16, el.h)}"><path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${el.sw ?? 2}" stroke-linejoin="round"/></svg>`;
              const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
              const pngData = await svgDataUrlToPngDataUrl(svgUrl, 512);
              pSlide.addImage({ data: pngData, x, y, w, h, rotate });
              continue;
            } catch {
              // Fallback to native sharp shape below
            }
          }
          const polyShapeMap: Record<number, PptxGenJS.SHAPE_NAME> = {
            3: pptx.ShapeType.triangle,
            4: pptx.ShapeType.diamond,
            5: pptx.ShapeType.pentagon,
            6: pptx.ShapeType.hexagon,
            8: pptx.ShapeType.octagon,
          };
          const st =
            el.shape === "circle"
              ? pptx.ShapeType.ellipse
              : isPoly
                ? (polyShapeMap[sides] ?? pptx.ShapeType.triangle)
                : el.shape === "line"
                  ? pptx.ShapeType.line
                  : el.shape === "arrow"
                    ? pptx.ShapeType.rightArrow
                    : rad > 0
                      ? pptx.ShapeType.roundRect
                      : pptx.ShapeType.rect;
          pSlide.addShape(st, {
            x,
            y: el.shape === "line" ? y + h / 2 : y,
            w,
            h: el.shape === "line" ? 0 : h,
            fill:
              el.shape === "line" || el.fill === "transparent"
                ? undefined
                : { color: stripHash(el.fill, th.panel) },
            line:
              el.sw === 0
                ? { type: "none" }
                : {
                    color: stripHash(el.stroke, th.border),
                    width: Math.max(1, (el.sw ?? 2) * 0.6),
                  },
            ...(st === pptx.ShapeType.roundRect ? { rectRadius: pxToInX(rad) } : {}),
            rotate,
          });
        } else if (el.k === "metric") {
          pSlide.addShape(pptx.ShapeType.roundRect, {
            x,
            y,
            w,
            h,
            fill: { color: stripHash(el.fill, th.deep) },
            line: { color: stripHash(th.border, "653F84"), width: 1 },
            rectRadius: 0.1,
            rotate,
          });
          pSlide.addText(
            [
              {
                text: `${el.text || "0"}\n`,
                options: { fontSize: pxToPt(el.size || 52), bold: true, color: stripHash(el.color, th.accent) },
              },
              ...(el.sub
                ? [{ text: el.sub, options: { fontSize: pxToPt(22), color: stripHash(th.muted, "D6C7E1") } }]
                : []),
            ],
            { x, y, w, h, align: "center", valign: "middle" },
          );
        } else if (el.k === "qr") {
          try {
            const qrTransparent = el.bg === "transparent";
            const qrData = await QRCode.toDataURL(el.data || "https://spacepoint.ae", {
              width: 512,
              margin: 1,
              errorCorrectionLevel: el.ecl || "M",
              color: {
                dark: el.color || "#140D21",
                light: qrTransparent ? "#00000000" : el.bg || "#FFFFFF",
              },
            });
            pSlide.addImage({ data: qrData, x, y, w, h });
          } catch {
            // Skip invalid QR payload gracefully
          }
        } else if (el.k === "icon") {
          try {
            if (el.svg) {
              const svgUrl = buildIconDataUrl(el.svg, el.color, el.colorable !== false);
              const pngData = await svgDataUrlToPngDataUrl(svgUrl, 512);
              pSlide.addImage({ data: pngData, x, y, w, h, rotate });
            } else if (el.src) {
              pSlide.addImage({ path: el.src, x, y, w, h, rotate });
            }
          } catch {
            // Skip icon if rasterization fails
          }
        } else if (el.k === "image" && el.src) {
          try {
            pSlide.addImage({ path: el.src, x, y, w, h });
          } catch {
            // Skip unreachable image URL gracefully
          }
        } else if (el.k === "table" && el.rows && el.rows.length > 0) {
          const tableData = el.rows.map((row, ri) =>
            row.map((cell) => ({
              text: cell,
              options: {
                fill: { color: stripHash(ri === 0 ? el.headerBg || th.cta : el.fill || th.deep, "1A0F26") },
                color: stripHash(ri === 0 ? "#FFFFFF" : el.color || th.ink, "FFFFFF"),
                bold: ri === 0,
                fontSize: pxToPt(el.size || 20),
                border: { pt: 1, color: stripHash(el.stroke, th.border) },
              },
            })),
          );
          pSlide.addTable(tableData, { x, y, w, h });
        } else if (el.k === "chart") {
          try {
            const ct = el.chartType || "bar";
            const accent = stripHash(el.color, th.accent);
            const data = normalizeChartData(el, el.color || th.accent);
            const chartTypeMap: Record<string, PptxGenJS.CHART_NAME> = {
              bar: pptx.ChartType.bar,
              line: pptx.ChartType.line,
              area: pptx.ChartType.area,
              pie: pptx.ChartType.pie,
              donut: pptx.ChartType.doughnut,
            };
            const chartColors =
              ct === "pie" || ct === "donut"
                ? data.map((d) => stripHash(d.fill, th.accent))
                : [accent];
            pSlide.addChart(
              chartTypeMap[ct] ?? pptx.ChartType.bar,
              [
                {
                  name: el.chartUnit || el.chartTitle || "Value",
                  labels: data.map((d) => d.name),
                  values: data.map((d) => d.value),
                },
              ],
              {
                x,
                y,
                w,
                h,
                chartColors,
                showTitle: Boolean(el.chartTitle),
                title: el.chartTitle || undefined,
                titleColor: stripHash(th.ink, "FFFFFF"),
                showLegend: ct === "pie" || ct === "donut",
                legendPos: "r",
                showValue: true,
                dataLabelColor: stripHash(th.ink, "FFFFFF"),
                catAxisLabelColor: stripHash(th.muted, "D6C7E1"),
                valAxisLabelColor: stripHash(th.muted, "D6C7E1"),
              },
            );
          } catch {
            // Skip chart if PPTX serialization fails
          }
        }
      }
      continue;
    }

    // Non-canvas structured slides (book, simulation, question, media, live_game)
    const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
    pSlide.addText(slide.type.replace("_", " ").toUpperCase(), {
      x: 0.6,
      y: 0.5,
      w: 3.2,
      h: 0.4,
      fontSize: 12,
      bold: true,
      color: stripHash(th.accent, "A880FF"),
    });
    pSlide.addText(slide.title, {
      x: 0.6,
      y: 1.0,
      w: slideW - 1.2,
      h: 1.1,
      fontSize: 32,
      bold: true,
      color: stripHash(th.ink, "FFFFFF"),
    });

    if (slide.type === "question") {
      const lines = (slide.options ?? []).map((o, i) => `${String.fromCharCode(65 + i)}. ${o.text}${o.correct ? " (Correct)" : ""}`);
      if (lines.length) {
        pSlide.addText(lines.join("\n"), {
          x: 0.6,
          y: 2.3,
          w: slideW - 1.2,
          h: 2.6,
          fontSize: 18,
          color: stripHash(th.muted, "D6C7E1"),
        });
      }
    } else if (slide.type === "book" && slide.book_id) {
      const url = `${origin}/learn/books/${slide.book_id}/read?chapter=${encodeURIComponent(slide.chapter_key || "")}`;
      pSlide.addText(slide.chapter_title || slide.book_title || "SpacePoint Book", {
        x: 0.6,
        y: 2.2,
        w: slideW - 3.6,
        h: 1.0,
        fontSize: 20,
        color: stripHash(th.muted, "D6C7E1"),
      });
      if (slide.show_qr !== false) {
        const qrData = await QRCode.toDataURL(url, { width: 400, margin: 1 });
        pSlide.addImage({ data: qrData, x: slideW - 2.6, y: 2.0, w: 2.0, h: 2.0 });
      }
    } else if (slide.type === "live_game") {
      const url = slide.run_id ? `${origin}/learn/games/${slide.run_id}` : `${origin}/learn/games`;
      pSlide.addText(`Join at: ${url}`, {
        x: 0.6,
        y: 2.3,
        w: slideW - 3.6,
        h: 0.8,
        fontSize: 18,
        color: stripHash(th.muted, "D6C7E1"),
      });
      const qrData = await QRCode.toDataURL(url, { width: 400, margin: 1 });
      pSlide.addImage({ data: qrData, x: slideW - 2.6, y: 2.0, w: 2.0, h: 2.0 });
    } else if (slide.type === "simulation") {
      pSlide.addText(`Portal Simulation: ${slide.provider || "arcade"} ${slide.target_id || ""}`, {
        x: 0.6,
        y: 2.3,
        w: slideW - 1.2,
        h: 0.8,
        fontSize: 18,
        color: stripHash(th.muted, "D6C7E1"),
      });
    } else if (slide.type === "media" && slide.media_url) {
      pSlide.addText(slide.media_url, {
        x: 0.6,
        y: 2.3,
        w: slideW - 1.2,
        h: 0.8,
        fontSize: 16,
        color: stripHash(th.accent, "A880FF"),
      });
    }
  }

  await pptx.writeFile({ fileName: `${safeFilename(opts.title)}.pptx` });
}
