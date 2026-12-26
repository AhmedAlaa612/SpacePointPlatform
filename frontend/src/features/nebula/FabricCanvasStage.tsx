import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ActiveSelection,
  Canvas,
  Ellipse,
  FabricImage,
  Group,
  Line,
  Path,
  Rect,
  StaticCanvas,
  Textbox,
  type FabricObject,
} from "fabric";
import {
  NEBULA_FORMATS,
  type DeckFormat,
  type LogoPos,
  type NebulaBrandKit,
  type NebulaCanvasElement,
  type NebulaSlide,
} from "@/types/nebula";
import spLogoOriginal from "@/assets/icons/spacepoint-logo-original.png";
import { isDarkHex, resolveTheme } from "@/features/nebula/SlideRenderer";
import { buildIconDataUrl } from "@/features/nebula/iconUtils";
import { buildChartDataUrl } from "@/features/nebula/chartUtils";
import { buildPolygonPathD } from "@/features/nebula/shapeUtils";

export interface FabricStageHandle {
  exportDataUrl: (format: "png" | "jpeg", multiplier?: number) => string | null;
}

interface FabricCanvasStageProps {
  slide: NebulaSlide;
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
  showLogo?: boolean;
  logoPos?: LogoPos;
  canEdit: boolean;
  selectedElId: string | null;
  onSelectEl: (id: string | null) => void;
  onChangeEls: (els: NebulaCanvasElement[]) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onDuplicateSelected?: () => void;
  onDeleteSelected?: () => void;
}

type TaggedFabricObject = FabricObject & {
  nebulaId?: string;
  nebulaKind?: NebulaCanvasElement["k"];
};

const SNAP_TOLERANCE = 10;

async function buildFabricObject(
  el: NebulaCanvasElement,
  th: ReturnType<typeof resolveTheme>,
  canEdit: boolean,
): Promise<FabricObject | null> {
  const locked = Boolean(el.lock) || !canEdit;
  const commonProps = {
    left: el.x,
    top: el.y,
    angle: el.angle || 0,
    opacity: el.opacity ?? 1,
    originX: "left" as const,
    originY: "top" as const,
    selectable: canEdit,
    evented: canEdit,
    lockMovementX: locked,
    lockMovementY: locked,
    lockScalingX: locked,
    lockScalingY: locked,
    lockRotation: locked,
    hasControls: !locked,
    hasBorders: canEdit,
    transparentCorners: false,
    cornerColor: "#A880FF",
    cornerStrokeColor: "#140D21",
    borderColor: "#A880FF",
    cornerSize: 12,
    touchCornerSize: 20,
    cornerStyle: "rect" as const,
  };

  let obj: FabricObject | null = null;

  if (el.k === "text") {
    const isRtl = el.dir === "rtl";
    const textAlign = el.al === "c" ? "center" : el.al === "r" ? "right" : el.al === "l" ? "left" : isRtl ? "right" : "left";
    obj = new Textbox(el.text ?? "", {
      ...commonProps,
      width: Math.max(40, el.w),
      fontSize: el.size || 36,
      fontWeight: el.b ? "700" : "400",
      fontStyle: el.italic ? "italic" : "normal",
      fill: el.color || th.ink,
      textAlign,
      direction: isRtl ? "rtl" : "ltr",
      lineHeight: 1.24,
      editable: !locked,
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      splitByGrapheme: false,
    });
  } else if (el.k === "badge") {
    obj = new Textbox(el.text ?? "BADGE", {
      ...commonProps,
      width: Math.max(60, el.w),
      fontSize: el.size || 22,
      fontWeight: "700",
      fontStyle: el.italic ? "italic" : "normal",
      fill: el.color || "#FFFFFF",
      backgroundColor: el.fill || th.cta,
      textAlign: el.al === "l" ? "left" : el.al === "r" ? "right" : "center",
      direction: el.dir || "ltr",
      padding: 10,
      editable: !locked,
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
    });
  } else if (el.k === "shape") {
    const variant = el.shape || "round";
    const shapeFill = el.fill === "transparent" ? "" : (el.fill || th.panel);
    if (variant === "circle") {
      obj = new Ellipse({
        ...commonProps,
        rx: Math.max(10, el.w / 2),
        ry: Math.max(10, el.h / 2),
        fill: shapeFill,
        stroke: el.sw === 0 ? undefined : el.stroke || th.border,
        strokeWidth: el.sw ?? 2,
      });
    } else if (variant === "triangle" || variant === "polygon") {
      const sides = variant === "triangle" ? 3 : Math.max(3, Math.min(12, Math.round(el.sides ?? 3)));
      const d = buildPolygonPathD(el.w, el.h, sides, el.radius ?? 0);
      obj = new Path(d, {
        ...commonProps,
        fill: shapeFill,
        stroke: el.sw === 0 ? undefined : el.stroke || th.border,
        strokeWidth: el.sw ?? 2,
        strokeLineJoin: "round",
      });
    } else if (variant === "line") {
      obj = new Line([0, 0, Math.max(20, el.w), 0], {
        ...commonProps,
        stroke: el.stroke || th.accent,
        strokeWidth: el.sw || 5,
        strokeLineCap: "round",
        fill: "",
      });
    } else if (variant === "arrow") {
      const w = Math.max(40, el.w);
      const h = Math.max(24, el.h);
      const midY = h / 2;
      const head = Math.min(w * 0.35, Math.max(20, h * 0.55));
      const d = `M 0 ${midY} L ${w - head} ${midY} M ${w - head} ${midY - head * 0.6} L ${w} ${midY} L ${w - head} ${midY + head * 0.6}`;
      obj = new Path(d, {
        ...commonProps,
        stroke: el.stroke || th.accent,
        strokeWidth: el.sw || 5,
        strokeLineCap: "round",
        strokeLineJoin: "round",
        fill: "",
      });
      const sx = w / Math.max(1, obj.width || w);
      const sy = h / Math.max(1, obj.height || h);
      obj.set({ scaleX: sx, scaleY: sy });
    } else {
      const rad = el.radius ?? (variant === "rect" ? 0 : 16);
      obj = new Rect({
        ...commonProps,
        width: Math.max(16, el.w),
        height: Math.max(16, el.h),
        rx: rad,
        ry: rad,
        fill: shapeFill,
        stroke: el.sw === 0 ? undefined : el.stroke || th.border,
        strokeWidth: el.sw ?? 2,
      });
    }
  } else if (el.k === "metric") {
    const w = Math.max(100, el.w);
    const h = Math.max(80, el.h);
    const card = new Rect({
      left: 0,
      top: 0,
      width: w,
      height: h,
      rx: 12,
      ry: 12,
      fill: el.fill || th.deep,
      stroke: th.border,
      strokeWidth: 2,
      originX: "left",
      originY: "top",
    });
    const valText = new Textbox(el.text || "0", {
      left: 16,
      top: el.sub ? Math.max(12, h * 0.28) : Math.max(12, h * 0.34),
      width: w - 32,
      fontSize: el.size || 52,
      fontWeight: "700",
      fill: el.color || th.accent,
      textAlign: "center",
      originX: "left",
      originY: "top",
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
    });
    const items: FabricObject[] = [card, valText];
    if (el.sub) {
      items.push(
        new Textbox(el.sub, {
          left: 16,
          top: Math.min(h - 36, h * 0.62),
          width: w - 32,
          fontSize: 22,
          fill: th.muted,
          textAlign: "center",
          originX: "left",
          originY: "top",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        }),
      );
    }
    obj = new Group(items, commonProps);
  } else if (el.k === "qr") {
    const qrTransparent = el.bg === "transparent";
    try {
      const dataUrl = await QRCode.toDataURL(el.data || "https://spacepoint.ae", {
        width: 512,
        margin: 1,
        errorCorrectionLevel: el.ecl || "M",
        color: {
          dark: el.color || "#140D21",
          light: qrTransparent ? "#00000000" : el.bg || "#FFFFFF",
        },
      });
      const img = await FabricImage.fromURL(dataUrl);
      const iw = img.width || 512;
      const ih = img.height || 512;
      const pad = 12;
      const box = new Rect({
        left: 0,
        top: 0,
        width: Math.max(60, el.w),
        height: Math.max(60, el.h),
        rx: 12,
        ry: 12,
        fill: qrTransparent ? "rgba(0,0,0,0)" : el.bg || "#FFFFFF",
        stroke: qrTransparent ? "rgba(0,0,0,0)" : th.border,
        strokeWidth: 2,
        originX: "left",
        originY: "top",
      });
      img.set({
        left: pad,
        top: pad,
        scaleX: Math.max(20, el.w - pad * 2) / iw,
        scaleY: Math.max(20, el.h - pad * 2) / ih,
        originX: "left",
        originY: "top",
      });
      obj = new Group([box, img], commonProps);
    } catch {
      obj = new Rect({
        ...commonProps,
        width: el.w,
        height: el.h,
        rx: 12,
        ry: 12,
        fill: qrTransparent ? "rgba(0,0,0,0)" : "#FFFFFF",
        stroke: qrTransparent ? "rgba(0,0,0,0)" : th.border,
        strokeWidth: 2,
      });
    }
  } else if (el.k === "table") {
    const rows =
      el.rows && el.rows.length > 0
        ? el.rows
        : [
            ["Column 1", "Column 2"],
            ["Value A", "Value B"],
          ];
    const rowCount = rows.length;
    const colCount = Math.max(1, ...rows.map((r) => r.length));
    const w = Math.max(120, el.w);
    const h = Math.max(80, el.h);
    const cellW = w / colCount;
    const cellH = h / rowCount;
    const borderColor = el.stroke || th.border;
    const bodyBg = el.fill || th.deep;
    const headerBg = el.headerBg || th.cta;
    const cellColor = el.color || th.ink;
    const fontSize = el.size || 22;
    const children: FabricObject[] = [];
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        children.push(
          new Rect({
            left: c * cellW,
            top: r * cellH,
            width: cellW,
            height: cellH,
            fill: r === 0 ? headerBg : bodyBg,
            stroke: borderColor,
            strokeWidth: 1.5,
            originX: "left",
            originY: "top",
          }),
        );
        children.push(
          new Textbox(rows[r]?.[c] ?? "", {
            left: c * cellW + 12,
            top: r * cellH + Math.max(6, (cellH - fontSize * 1.3) / 2),
            width: Math.max(20, cellW - 24),
            fontSize,
            fontWeight: r === 0 ? "700" : "400",
            fill: r === 0 ? "#FFFFFF" : cellColor,
            textAlign: "left",
            originX: "left",
            originY: "top",
            fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
          }),
        );
      }
    }
    obj = new Group(children, commonProps);
  } else if (el.k === "image") {
    if (el.src) {
      try {
        const img = await FabricImage.fromURL(el.src, { crossOrigin: "anonymous" });
        const iw = img.width || el.w;
        const ih = img.height || el.h;
        img.set({
          ...commonProps,
          scaleX: el.w / Math.max(1, iw),
          scaleY: el.h / Math.max(1, ih),
        });
        obj = img;
      } catch {
        try {
          const imgFallback = await FabricImage.fromURL(el.src);
          const iw = imgFallback.width || el.w;
          const ih = imgFallback.height || el.h;
          imgFallback.set({
            ...commonProps,
            scaleX: el.w / Math.max(1, iw),
            scaleY: el.h / Math.max(1, ih),
          });
          obj = imgFallback;
        } catch {
          obj = null;
        }
      }
    }
    if (!obj) {
      const box = new Rect({
        left: 0,
        top: 0,
        width: Math.max(60, el.w),
        height: Math.max(60, el.h),
        rx: el.radius ?? 12,
        ry: el.radius ?? 12,
        fill: th.deep,
        stroke: th.border,
        strokeWidth: 3,
        strokeDashArray: [10, 8],
        originX: "left",
        originY: "top",
      });
      const lbl = new Textbox(el.label || "Upload image", {
        left: 20,
        top: Math.max(12, el.h / 2 - 16),
        width: Math.max(40, el.w - 40),
        fontSize: 24,
        fontWeight: "600",
        fill: th.muted,
        textAlign: "center",
        originX: "left",
        originY: "top",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      });
      obj = new Group([box, lbl], commonProps);
    }
  } else if (el.k === "icon") {
    const iconSrc = el.svg
      ? buildIconDataUrl(el.svg, el.color, el.colorable !== false)
      : el.src || "";
    if (iconSrc) {
      let img: FabricImage | null = null;
      try {
        img = await FabricImage.fromURL(iconSrc, el.svg ? undefined : { crossOrigin: "anonymous" });
      } catch {
        try {
          img = await FabricImage.fromURL(iconSrc);
        } catch {
          img = null;
        }
      }
      if (img) {
        const iw = img.width || el.w || 120;
        const ih = img.height || el.h || 120;
        const fit = Math.min(el.w / Math.max(1, iw), el.h / Math.max(1, ih));
        const drawW = iw * fit;
        const drawH = ih * fit;
        img.set({
          ...commonProps,
          left: el.x + (el.w - drawW) / 2,
          top: el.y + (el.h - drawH) / 2,
          scaleX: fit,
          scaleY: fit,
          objectCaching: false,
          lockScalingX: locked,
          lockScalingY: locked,
          hasControls: !locked,
          hasBorders: canEdit,
        });
        img.setControlsVisibility({
          tl: true,
          tr: true,
          bl: true,
          br: true,
          ml: true,
          mr: true,
          mt: true,
          mb: true,
          mtr: true,
        });
        img.setCoords();
        obj = img;
      }
    }
  } else if (el.k === "chart") {
    const chartSrc = buildChartDataUrl(el, th);
    try {
      const img = await FabricImage.fromURL(chartSrc);
      const iw = img.width || el.w || 680;
      const ih = img.height || el.h || 400;
      img.set({
        ...commonProps,
        scaleX: el.w / Math.max(1, iw),
        scaleY: el.h / Math.max(1, ih),
        objectCaching: false,
        lockScalingX: locked,
        lockScalingY: locked,
        hasControls: !locked,
        hasBorders: canEdit,
      });
      img.setControlsVisibility({
        tl: true,
        tr: true,
        bl: true,
        br: true,
        ml: true,
        mr: true,
        mt: true,
        mb: true,
        mtr: true,
      });
      img.setCoords();
      obj = img;
    } catch {
      obj = null;
    }
  }

  if (obj) {
    (obj as TaggedFabricObject).nebulaId = el.id;
    (obj as TaggedFabricObject).nebulaKind = el.k;
  }
  return obj;
}

async function loadCoverBgImage(url: string, fmtW: number, fmtH: number): Promise<FabricImage | null> {
  let img: FabricImage | null = null;
  try {
    img = await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
  } catch {
    try {
      img = await FabricImage.fromURL(url);
    } catch {
      return null;
    }
  }
  const iw = img.width || fmtW;
  const ih = img.height || fmtH;
  const s = Math.max(fmtW / Math.max(1, iw), fmtH / Math.max(1, ih));
  img.set({
    left: (fmtW - iw * s) / 2,
    top: (fmtH - ih * s) / 2,
    scaleX: s,
    scaleY: s,
    originX: "left",
    originY: "top",
    selectable: false,
    evented: false,
  });
  return img;
}

/**
 * Headlessly renders a `canvas` slide through Fabric.js `StaticCanvas` so PDF and PNG/JPG
 * exports match the interactive editor canvas pixel-for-pixel (including the workspace logo).
 */
export async function renderCanvasSlideToDataUrl(opts: {
  slide: NebulaSlide;
  format: DeckFormat;
  themeKey: string;
  brandKit?: NebulaBrandKit | null;
  showLogo?: boolean;
  logoPos?: LogoPos;
  multiplier?: number;
  imgFormat?: "png" | "jpeg";
}): Promise<string> {
  const fmt = NEBULA_FORMATS[opts.format] ?? NEBULA_FORMATS["16:9"];
  const th = resolveTheme(opts.themeKey, opts.brandKit);
  const bgColor = opts.slide.bg || th.bg;

  const canvasEl = document.createElement("canvas");
  const sc = new StaticCanvas(canvasEl, {
    width: fmt.w,
    height: fmt.h,
    renderOnAddRemove: false,
  });
  sc.backgroundColor = bgColor;

  try {
    if (opts.slide.bgImage) {
      const bgImg = await loadCoverBgImage(opts.slide.bgImage, fmt.w, fmt.h);
      if (bgImg) sc.backgroundImage = bgImg;
    }
    for (const el of opts.slide.els ?? []) {
      const obj = await buildFabricObject(el, th, false);
      if (obj) sc.add(obj);
    }

    if (opts.showLogo !== false) {
      const hasCustomLogo = Boolean(opts.brandKit?.logo_url);
      const logoSrc = opts.brandKit?.logo_url || spLogoOriginal;
      const targetH = hasCustomLogo
        ? Math.max(16, Math.min(160, Number(opts.brandKit?.tokens_json?.logo_size) || 42))
        : 28;
      const logoMode = hasCustomLogo ? String(opts.brandKit?.tokens_json?.logo_color || "original") : "original";
      let logoImg: FabricImage | null = null;
      try {
        logoImg = await FabricImage.fromURL(logoSrc, { crossOrigin: "anonymous" });
      } catch {
        try {
          logoImg = await FabricImage.fromURL(logoSrc);
        } catch {
          logoImg = null;
        }
      }
      if (logoImg) {
        if (logoMode === "white" || logoMode === "black") {
          const tintCanvas = document.createElement("canvas");
          const iw = logoImg.width || targetH;
          const ih = logoImg.height || targetH;
          tintCanvas.width = iw;
          tintCanvas.height = ih;
          const tctx = tintCanvas.getContext("2d");
          if (tctx) {
            tctx.drawImage(logoImg.getElement() as CanvasImageSource, 0, 0, iw, ih);
            tctx.globalCompositeOperation = "source-in";
            tctx.fillStyle = logoMode === "white" ? "#FFFFFF" : "#000000";
            tctx.fillRect(0, 0, iw, ih);
            const tinted = await FabricImage.fromURL(tintCanvas.toDataURL("image/png"));
            logoImg = tinted;
          }
        }
        const scaleFactor = targetH / Math.max(1, logoImg.height || targetH);
        const drawW = (logoImg.width || targetH) * scaleFactor;
        const drawH = targetH;
        const pos = opts.logoPos || "bl";
        let left = 40;
        let top = fmt.h - 28 - drawH;
        if (pos === "bc") {
          left = (fmt.w - drawW) / 2;
          top = fmt.h - 28 - drawH;
        } else if (pos === "tl") {
          left = 40;
          top = 28;
        } else if (pos === "br") {
          left = fmt.w - 40 - drawW;
          top = fmt.h - 28 - drawH;
        }
        logoImg.set({
          left,
          top,
          scaleX: scaleFactor,
          scaleY: scaleFactor,
          opacity: hasCustomLogo ? 0.9 : 0.85,
          originX: "left",
          originY: "top",
        });
        sc.add(logoImg);
      }
    }

    sc.renderAll();
    return sc.toDataURL({
      format: opts.imgFormat || "png",
      quality: 0.94,
      multiplier: opts.multiplier ?? 2,
    });
  } finally {
    sc.dispose();
  }
}

export const FabricCanvasStage = forwardRef<FabricStageHandle, FabricCanvasStageProps>(
  function FabricCanvasStage(
    {
      slide,
      format,
      themeKey,
      brandKit,
      showLogo = true,
      logoPos = "bl",
      canEdit,
      selectedElId,
      onSelectEl,
      onChangeEls,
      onUndo,
      onRedo,
      onDuplicateSelected,
      onDeleteSelected,
    },
    ref,
  ) {
    const fmt = NEBULA_FORMATS[format] ?? NEBULA_FORMATS["16:9"];
    const th = resolveTheme(themeKey, brandKit);
    const bgColor = slide.bg || th.bg;

    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasElRef = useRef<HTMLCanvasElement | null>(null);
    const fabricRef = useRef<Canvas | null>(null);
    const elsRef = useRef<NebulaCanvasElement[]>(slide.els ?? []);
    const bgRef = useRef<{ bgImage: string | null; bg: string }>({
      bgImage: slide.bgImage || null,
      bg: bgColor,
    });
    const lastSyncedJsonRef = useRef<string>("");
    const guidesRef = useRef<{ x: number | null; y: number | null }>({ x: null, y: null });
    const [scale, setScale] = useState(0.5);

    const callbacksRef = useRef({
      onSelectEl,
      onChangeEls,
      onUndo,
      onRedo,
      onDuplicateSelected,
      onDeleteSelected,
      canEdit,
      fmt,
    });
    callbacksRef.current = {
      onSelectEl,
      onChangeEls,
      onUndo,
      onRedo,
      onDuplicateSelected,
      onDeleteSelected,
      canEdit,
      fmt,
    };
    elsRef.current = slide.els ?? [];
    bgRef.current = {
      bgImage: slide.bgImage || null,
      bg: bgColor,
    };

    useImperativeHandle(ref, () => ({
      exportDataUrl: (imgFmt: "png" | "jpeg", multiplier = 2) => {
        const fc = fabricRef.current;
        if (!fc) return null;
        const prevZoom = fc.getZoom();
        const prevW = fc.getWidth();
        const prevH = fc.getHeight();
        const prevActive = fc.getActiveObject();
        fc.discardActiveObject();
        fc.setZoom(1);
        fc.setDimensions({ width: fmt.w, height: fmt.h });
        fc.renderAll();
        const url = fc.toDataURL({
          format: imgFmt,
          quality: 0.94,
          multiplier,
        });
        fc.setZoom(prevZoom);
        fc.setDimensions({ width: prevW, height: prevH });
        if (prevActive) {
          fc.setActiveObject(prevActive);
        }
        fc.renderAll();
        return url;
      },
    }));

    // Initialize Fabric canvas once
    useEffect(() => {
      if (!canvasElRef.current) return;
      const fc = new Canvas(canvasElRef.current, {
        preserveObjectStacking: true,
        selection: true,
        renderOnAddRemove: false,
      });
      fabricRef.current = fc;

      const commitObjects = (target?: FabricObject | null) => {
        if (!callbacksRef.current.canEdit) return;
        let activeIds: string[] = [];
        if (target instanceof ActiveSelection) {
          activeIds = target
            .getObjects()
            .map((o) => (o as TaggedFabricObject).nebulaId)
            .filter((x): x is string => Boolean(x));
          fc.discardActiveObject();
        }
        const byId = new Map<string, TaggedFabricObject>();
        fc.getObjects().forEach((o) => {
          const id = (o as TaggedFabricObject).nebulaId;
          if (id) byId.set(id, o as TaggedFabricObject);
        });

        const nextEls = elsRef.current.map((el) => {
          const o = byId.get(el.id);
          if (!o) return el;
          const x = Math.round(o.left ?? el.x);
          const y = Math.round(o.top ?? el.y);
          const angle = Math.round(o.angle ?? 0);
          if (o instanceof Textbox) {
            const sx = o.scaleX ?? 1;
            const sy = o.scaleY ?? 1;
            const nextW = Math.max(40, Math.round((o.width ?? el.w) * sx));
            const nextH = Math.max(24, Math.round((o.height ?? el.h) * sy));
            const nextSize =
              el.k === "text" || el.k === "badge"
                ? Math.max(10, Math.round((o.fontSize || el.size || 36) * sy))
                : el.size;
            if (sx !== 1 || sy !== 1) {
              o.set({ width: nextW, fontSize: nextSize, scaleX: 1, scaleY: 1 });
              o.setCoords();
            }
            return {
              ...el,
              x,
              y,
              w: nextW,
              h: nextH,
              angle,
              text: o.text ?? el.text,
              size: nextSize,
            };
          }
          const nextW = Math.max(16, Math.round((o.width ?? el.w) * (o.scaleX ?? 1)));
          const nextH = Math.max(
            el.k === "shape" && el.shape === "line" ? 4 : 16,
            Math.round((o.height ?? el.h) * (o.scaleY ?? 1)),
          );
          return { ...el, x, y, w: nextW, h: nextH, angle };
        });

        lastSyncedJsonRef.current = JSON.stringify({
          els: nextEls,
          bgImage: bgRef.current.bgImage,
          bg: bgRef.current.bg,
        });
        callbacksRef.current.onChangeEls(nextEls);

        if (activeIds.length > 1) {
          const toReselect = activeIds
            .map((id) => byId.get(id))
            .filter((x): x is TaggedFabricObject => Boolean(x));
          if (toReselect.length > 1) {
            fc.setActiveObject(new ActiveSelection(toReselect, { canvas: fc }));
          }
        }
        fc.requestRenderAll();
      };

      fc.on("selection:created", (e) => {
        const obj = e.selected?.[0] as TaggedFabricObject | undefined;
        if (e.selected && e.selected.length === 1 && obj?.nebulaId) {
          callbacksRef.current.onSelectEl(obj.nebulaId);
        }
      });

      fc.on("selection:updated", (e) => {
        const obj = e.selected?.[0] as TaggedFabricObject | undefined;
        if (e.selected && e.selected.length === 1 && obj?.nebulaId) {
          callbacksRef.current.onSelectEl(obj.nebulaId);
        }
      });

      fc.on("selection:cleared", () => {
        callbacksRef.current.onSelectEl(null);
      });

      fc.on("object:moving", (e) => {
        const obj = e.target;
        if (!obj) return;
        const { w: fw, h: fh } = callbacksRef.current.fmt;
        const ow = (obj.width ?? 0) * (obj.scaleX ?? 1);
        const oh = (obj.height ?? 0) * (obj.scaleY ?? 1);
        const curL = obj.left ?? 0;
        const curT = obj.top ?? 0;
        const xTargets = [96, fw / 2, fw - 96];
        const yTargets = [96, fh / 2, fh - 96];
        fc.getObjects().forEach((other) => {
          if (other === obj) return;
          const ol = other.left ?? 0;
          const ot = other.top ?? 0;
          const ow2 = (other.width ?? 0) * (other.scaleX ?? 1);
          const oh2 = (other.height ?? 0) * (other.scaleY ?? 1);
          xTargets.push(ol, ol + ow2 / 2, ol + ow2);
          yTargets.push(ot, ot + oh2 / 2, ot + oh2);
        });

        let snapX: number | null = null;
        let newL = curL;
        for (const tx of xTargets) {
          if (Math.abs(curL - tx) < SNAP_TOLERANCE) {
            newL = tx;
            snapX = tx;
            break;
          }
          if (Math.abs(curL + ow / 2 - tx) < SNAP_TOLERANCE) {
            newL = tx - ow / 2;
            snapX = tx;
            break;
          }
          if (Math.abs(curL + ow - tx) < SNAP_TOLERANCE) {
            newL = tx - ow;
            snapX = tx;
            break;
          }
        }

        let snapY: number | null = null;
        let newT = curT;
        for (const ty of yTargets) {
          if (Math.abs(curT - ty) < SNAP_TOLERANCE) {
            newT = ty;
            snapY = ty;
            break;
          }
          if (Math.abs(curT + oh / 2 - ty) < SNAP_TOLERANCE) {
            newT = ty - oh / 2;
            snapY = ty;
            break;
          }
          if (Math.abs(curT + oh - ty) < SNAP_TOLERANCE) {
            newT = ty - oh;
            snapY = ty;
            break;
          }
        }

        obj.set({ left: newL, top: newT });
        obj.setCoords();
        guidesRef.current = { x: snapX, y: snapY };
      });

      fc.on("object:modified", (e) => {
        guidesRef.current = { x: null, y: null };
        commitObjects(e.target);
      });

      fc.on("mouse:up", () => {
        if (guidesRef.current.x !== null || guidesRef.current.y !== null) {
          guidesRef.current = { x: null, y: null };
          fc.requestRenderAll();
        }
      });

      const clearStuckGuides = () => {
        if (guidesRef.current.x !== null || guidesRef.current.y !== null) {
          guidesRef.current = { x: null, y: null };
          fc.requestRenderAll();
        }
      };
      window.addEventListener("pointerup", clearStuckGuides);
      window.addEventListener("blur", clearStuckGuides);

      fc.on("text:editing:exited", (e) => {
        commitObjects(e.target);
      });

      fc.on("after:render", () => {
        const g = guidesRef.current;
        if (g.x === null && g.y === null) return;
        const ctx = fc.getContext();
        const z = fc.getZoom();
        ctx.save();
        ctx.strokeStyle = "#A880FF";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        if (g.x !== null) {
          ctx.beginPath();
          ctx.moveTo(g.x * z, 0);
          ctx.lineTo(g.x * z, fc.getHeight());
          ctx.stroke();
        }
        if (g.y !== null) {
          ctx.beginPath();
          ctx.moveTo(0, g.y * z);
          ctx.lineTo(fc.getWidth(), g.y * z);
          ctx.stroke();
        }
        ctx.restore();
      });

      return () => {
        window.removeEventListener("pointerup", clearStuckGuides);
        window.removeEventListener("blur", clearStuckGuides);
        fc.dispose();
        fabricRef.current = null;
      };
    }, []);

    // ResizeObserver for crisp logical-space scaling
    useEffect(() => {
      const node = wrapRef.current;
      if (!node) return;
      const updateSize = () => {
        const rect = node.getBoundingClientRect();
        const availW = Math.max(100, rect.width - 24);
        const availH = Math.max(100, rect.height - 24);
        const nextScale = Math.min(availW / fmt.w, availH / fmt.h);
        setScale(nextScale);
        const fc = fabricRef.current;
        if (fc) {
          fc.setDimensions({
            width: Math.max(1, Math.round(fmt.w * nextScale)),
            height: Math.max(1, Math.round(fmt.h * nextScale)),
          });
          fc.setZoom(nextScale);
          fc.requestRenderAll();
        }
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(node);
      return () => ro.disconnect();
    }, [fmt.w, fmt.h]);

    // Sync slide background and elements into Fabric
    useEffect(() => {
      const fc = fabricRef.current;
      if (!fc) return;
      fc.backgroundColor = bgColor;
      const activeObj = fc.getActiveObject();
      if (activeObj instanceof Textbox && activeObj.isEditing) {
        fc.requestRenderAll();
        return;
      }
      if ((fc as unknown as { _currentTransform?: unknown })._currentTransform) {
        return;
      }

      const incomingJson = JSON.stringify({
        els: slide.els ?? [],
        bgImage: slide.bgImage || null,
        bg: bgColor,
      });
      if (incomingJson === lastSyncedJsonRef.current && fc.getObjects().length === (slide.els ?? []).length) {
        fc.requestRenderAll();
        return;
      }

      let cancelled = false;
      (async () => {
        const bgImg = slide.bgImage
          ? await loadCoverBgImage(slide.bgImage, fmt.w, fmt.h)
          : null;
        const built: FabricObject[] = [];
        for (const el of slide.els ?? []) {
          const obj = await buildFabricObject(el, th, canEdit);
          if (obj) built.push(obj);
        }
        if (cancelled) return;
        const currActive = fc.getActiveObject();
        if (currActive instanceof Textbox && currActive.isEditing) return;
        if ((fc as unknown as { _currentTransform?: unknown })._currentTransform) return;

        guidesRef.current = { x: null, y: null };
        fc.clear();
        fc.backgroundColor = bgColor;
        fc.backgroundImage = bgImg ?? undefined;
        fc.selection = canEdit;
        built.forEach((o) => fc.add(o));
        if (selectedElId && canEdit) {
          const match = built.find((o) => (o as TaggedFabricObject).nebulaId === selectedElId);
          if (match) fc.setActiveObject(match);
        }
        lastSyncedJsonRef.current = incomingJson;
        fc.renderAll();
      })();

      return () => {
        cancelled = true;
      };
    }, [slide.id, slide.els, slide.bgImage, bgColor, themeKey, brandKit, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

    // Keep selection highlight synced when user picks element externally (e.g., inspector/toolbar)
    useEffect(() => {
      const fc = fabricRef.current;
      if (!fc) return;
      const active = fc.getActiveObject() as TaggedFabricObject | undefined;
      if (active instanceof Textbox && active.isEditing) return;
      if (!selectedElId) {
        if (active) {
          fc.discardActiveObject();
          fc.requestRenderAll();
        }
        return;
      }
      if (active?.nebulaId === selectedElId) return;
      const target = fc.getObjects().find((o) => (o as TaggedFabricObject).nebulaId === selectedElId);
      if (target) {
        fc.setActiveObject(target);
        fc.requestRenderAll();
      }
    }, [selectedElId]);

    // Keyboard shortcuts when editing canvas
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if ((e.target as HTMLElement | null)?.isContentEditable) return;

        const fc = fabricRef.current;
        const active = fc?.getActiveObject();
        if (active instanceof Textbox && active.isEditing) return;

        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
          e.preventDefault();
          callbacksRef.current.onUndo?.();
          return;
        }
        if ((mod && e.key.toLowerCase() === "y") || (mod && e.shiftKey && e.key.toLowerCase() === "z")) {
          e.preventDefault();
          callbacksRef.current.onRedo?.();
          return;
        }
        if (e.key === "Escape") {
          guidesRef.current = { x: null, y: null };
          fc?.discardActiveObject();
          fc?.requestRenderAll();
          return;
        }
        if (!callbacksRef.current.canEdit) return;
        if (mod && e.key.toLowerCase() === "d" && active) {
          e.preventDefault();
          callbacksRef.current.onDuplicateSelected?.();
          return;
        }
        if ((e.key === "Delete" || e.key === "Backspace") && active) {
          e.preventDefault();
          callbacksRef.current.onDeleteSelected?.();
          return;
        }
        if (active && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          const step = e.shiftKey ? 20 : 4;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          active.set({ left: (active.left ?? 0) + dx, top: (active.top ?? 0) + dy });
          active.setCoords();
          fc?.fire("object:modified", { target: active });
          fc?.requestRenderAll();
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, []);

    const logoPosStyle: Record<LogoPos, React.CSSProperties> = {
      bl: { bottom: Math.round(28 * scale), left: Math.round(40 * scale) },
      bc: { bottom: Math.round(28 * scale), left: "50%", transform: "translateX(-50%)" },
      tl: { top: Math.round(28 * scale), left: Math.round(40 * scale) },
      br: { bottom: Math.round(28 * scale), right: Math.round(40 * scale) },
    };

    return (
      <div
        ref={wrapRef}
        className="w-full h-full flex items-center justify-center bg-secondary/40 relative overflow-hidden p-3"
      >
        <div
          className="relative rounded-[10px] border border-border overflow-hidden"
          style={{
            width: Math.max(1, Math.round(fmt.w * scale)),
            height: Math.max(1, Math.round(fmt.h * scale)),
          }}
        >
          <canvas ref={canvasElRef} />
          {showLogo && (
            brandKit?.logo_url ? (
              <img
                src={brandKit.logo_url}
                alt={brandKit.name}
                className="pointer-events-none absolute object-contain opacity-90"
                style={{
                  height: Math.max(
                    12,
                    Math.round((Number(brandKit.tokens_json?.logo_size) || 42) * scale),
                  ),
                  width: "auto",
                  filter:
                    String(brandKit.tokens_json?.logo_color || "original") === "white"
                      ? "brightness(0) invert(1)"
                      : String(brandKit.tokens_json?.logo_color || "original") === "black"
                        ? "brightness(0)"
                        : undefined,
                  ...logoPosStyle[logoPos],
                }}
              />
            ) : (
              <img
                src={spLogoOriginal}
                alt="SpacePoint"
                className="pointer-events-none absolute object-contain opacity-85"
                style={{
                  height: Math.max(10, Math.round(28 * scale)),
                  width: "auto",
                  ...logoPosStyle[logoPos],
                }}
              />
            )
          )}
        </div>
      </div>
    );
  },
);
