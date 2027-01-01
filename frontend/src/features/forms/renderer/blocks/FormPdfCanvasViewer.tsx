import { useEffect, useRef, useState } from "react";
import { FileWarning } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { FormLang } from "../../schema/types";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

interface FormPdfCanvasViewerProps {
  url: string;
  lang: FormLang;
  allowDownload?: boolean;
  onPageCount?: (count: number) => void;
}

export function FormPdfCanvasViewer({
  url,
  lang,
  allowDownload = false,
  onPageCount,
}: FormPdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRefs = useRef<(HTMLCanvasElement | null)[]>([]);
  const activeTasksRef = useRef<Map<number, RenderTask>>(new Map());
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfError, setPdfError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [containerWidth, setContainerWidth] = useState(640);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let timeoutId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (!width || width <= 0) return;
      if (timeoutId) window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(() => {
        const rounded = Math.round(width);
        setContainerWidth((prev) => (Math.abs(prev - rounded) > 4 ? rounded : prev));
      }, 60);
    });
    observer.observe(el);
    return () => {
      if (timeoutId) window.clearTimeout(timeoutId);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let loadedDoc: PDFDocumentProxy | null = null;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;

    setLoading(true);
    setPdfError(false);
    setDoc(null);
    onPageCount?.(0);
    canvasRefs.current = [];

    async function loadPdf() {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        if (cancelled) return;
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const loaded = await loadingTask.promise;
        if (cancelled) {
          loaded.destroy();
          return;
        }
        loadedDoc = loaded;
        setDoc(loaded);
        onPageCount?.(loaded.numPages);
        setLoading(false);
      } catch {
        if (cancelled) return;
        try {
          loadingTask = pdfjsLib.getDocument({ url, withCredentials: false });
          const loaded = await loadingTask.promise;
          if (cancelled) {
            loaded.destroy();
            return;
          }
          loadedDoc = loaded;
          setDoc(loaded);
          onPageCount?.(loaded.numPages);
          setLoading(false);
        } catch {
          if (!cancelled) {
            setPdfError(true);
            setLoading(false);
          }
        }
      }
    }

    void loadPdf();
    return () => {
      cancelled = true;
      loadingTask?.destroy();
      loadedDoc?.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;

    for (const task of activeTasksRef.current.values()) {
      task.cancel();
    }
    activeTasksRef.current.clear();

    const targetWidth = Math.max(240, containerWidth - 24);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    (async () => {
      for (let i = 1; i <= doc.numPages; i++) {
        if (cancelled) return;
        const canvas = canvasRefs.current[i - 1];
        if (!canvas) continue;
        try {
          const page = await doc.getPage(i);
          if (cancelled) return;

          const prevTask = activeTasksRef.current.get(i);
          if (prevTask) {
            prevTask.cancel();
            try {
              await prevTask.promise;
            } catch {
              // Cancellation expected during resize
            }
            activeTasksRef.current.delete(i);
          }
          if (cancelled) return;

          const unscaled = page.getViewport({ scale: 1 });
          const cssScale = targetWidth / unscaled.width;
          const cssViewport = page.getViewport({ scale: cssScale });
          const renderViewport = page.getViewport({ scale: cssScale * dpr });

          canvas.width = Math.round(renderViewport.width);
          canvas.height = Math.round(renderViewport.height);
          canvas.style.width = `${Math.round(cssViewport.width)}px`;
          canvas.style.height = `${Math.round(cssViewport.height)}px`;

          const task = page.render({ canvas, viewport: renderViewport });
          activeTasksRef.current.set(i, task);
          await task.promise;
        } catch (err: unknown) {
          const name = (err as { name?: string })?.name;
          if (!cancelled && name !== "RenderingCancelledException" && name !== "AbortException") {
            setPdfError(true);
          }
        } finally {
          activeTasksRef.current.delete(i);
        }
      }
    })();

    return () => {
      cancelled = true;
      for (const task of activeTasksRef.current.values()) {
        task.cancel();
      }
      activeTasksRef.current.clear();
    };
  }, [doc, containerWidth]);

  return (
    <div
      ref={containerRef}
      onContextMenu={!allowDownload ? (e) => e.preventDefault() : undefined}
      style={{ backgroundColor: "var(--sp-form-bg)" }}
      className={`max-h-[560px] w-full overflow-y-auto p-3 sm:p-4 ${
        allowDownload ? "" : "select-none"
      }`}
    >
      {loading && (
        <div
          style={{ color: "var(--sp-form-muted)" }}
          className="py-12 text-center text-xs font-medium"
        >
          {lang === "ar" ? "جارٍ تحميل المستند..." : "Loading document..."}
        </div>
      )}

      {!loading && pdfError && (
        <div
          style={{
            borderColor: "var(--sp-form-border)",
            color: "var(--sp-form-muted)",
            borderRadius: "var(--sp-form-radius, 10px)",
            borderWidth: "1px",
            borderStyle: "solid",
          }}
          className="flex items-center justify-center gap-2 px-4 py-8 text-xs font-medium"
        >
          <FileWarning className="h-4 w-4 shrink-0 text-rose-500" />
          <span>
            {lang === "ar"
              ? "تعذر عرض ملف PDF."
              : "Could not render this PDF."}
          </span>
        </div>
      )}

      {!loading && !pdfError && doc && (
        <div className="flex flex-col items-center gap-3">
          {Array.from({ length: doc.numPages }, (_, i) => (
            <canvas
              key={i}
              ref={(el) => {
                canvasRefs.current[i] = el;
              }}
              style={{
                borderColor: "var(--sp-form-border)",
                borderWidth: "1px",
                borderStyle: "solid",
                borderRadius: "4px",
              }}
              className="block max-w-full bg-white"
            />
          ))}
        </div>
      )}
    </div>
  );
}
