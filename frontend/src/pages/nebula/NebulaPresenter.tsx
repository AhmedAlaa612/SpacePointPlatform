import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Maximize2,
  MousePointer2,
  PanelRight,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { getNebulaDeckApi, getNebulaPublicDeckApi, getNebulaStudentDeckApi } from "@/api/nebula";
import { EmbeddedLiveGameSlide } from "@/features/nebula/EmbeddedLiveGameSlide";
import { LiveQuestionOverlay } from "@/features/nebula/LiveQuestionOverlay";
import { ScaledSlideBox } from "@/features/nebula/SlideRenderer";
import { NEBULA_FORMATS } from "@/types/nebula";

interface Stroke {
  color: string;
  pts: Array<{ x: number; y: number }>;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function NebulaPresenter({
  mode = "team",
}: {
  mode?: "team" | "public" | "student";
}) {
  const { deckId, publicToken } = useParams({ strict: false }) as {
    deckId?: string;
    publicToken?: string;
  };
  const navigate = useNavigate();

  const query = useQuery({
    queryKey: ["nebula-present", mode, deckId, publicToken],
    queryFn: () => {
      if (mode === "public" && publicToken) return getNebulaPublicDeckApi(publicToken);
      if (mode === "student" && deckId) return getNebulaStudentDeckApi(deckId);
      return getNebulaDeckApi(deckId!);
    },
    enabled: Boolean(deckId || publicToken),
  });

  const deck = query.data;
  const rawPickParam =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("slides") : null;
  const pickedIds = rawPickParam
    ? rawPickParam.split(",").map((x) => x.trim()).filter(Boolean)
    : [];
  const allSlides = deck?.slides_json ?? [];
  const slides =
    pickedIds.length > 0
      ? pickedIds
          .map((id) => allSlides.find((s) => s.id === id))
          .filter((s): s is NonNullable<typeof s> => Boolean(s))
      : allSlides.filter((s) => !s.hidden);

  const [idx, setIdx] = useState(0);
  const [tool, setTool] = useState<"pointer" | "laser" | "draw">("pointer");
  const [penColor, setPenColor] = useState("#A880FF");
  const [strokesBySlide, setStrokesBySlide] = useState<Record<string, Stroke[]>>({});
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const [sideOpen, setSideOpen] = useState(mode === "team");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(true);

  const drawingRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const safeIdx = Math.min(idx, Math.max(0, slides.length - 1));
  const slide = slides[safeIdx];
  const nextSlide = safeIdx < slides.length - 1 ? slides[safeIdx + 1] : null;
  const fmt = NEBULA_FORMATS[deck?.format ?? "16:9"] ?? NEBULA_FORMATS["16:9"];
  const slideStrokes = slide ? strokesBySlide[slide.id] ?? [] : [];

  useEffect(() => {
    if (!timerRunning || mode === "student") return;
    const t = setInterval(() => setElapsedSec((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [timerRunning, mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((v) => Math.min(slides.length - 1, v + 1));
      else if (e.key === "ArrowLeft") setIdx((v) => Math.max(0, v - 1));
      else if (e.key === "Escape") {
        if (mode === "team" && deckId) navigate({ to: "/nebula/$deckId/edit", params: { deckId } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slides.length, mode, deckId, navigate]);

  const toLogical = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * fmt.w),
      y: Math.round(((e.clientY - rect.top) / rect.height) * fmt.h),
    };
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  if (query.isLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-[#05030A] text-[#D6C7E1] text-sm">
        Loading presentation
      </div>
    );
  }
  if (query.isError || !deck || !slide) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-3 bg-[#05030A] text-white p-6">
        <p className="text-sm">Presentation could not be loaded.</p>
        {mode === "team" && (
          <button
            type="button"
            onClick={() => navigate({ to: "/nebula" })}
            className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold"
          >
            Back to Nebula
          </button>
        )}
      </div>
    );
  }

  // Exact-aligned Laser + Ink SVG overlay rendered inside the scaled slide coordinate box
  const drawOverlay = (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${fmt.w} ${fmt.h}`}
      className={`w-full h-full ${
        tool === "draw"
          ? "cursor-crosshair pointer-events-auto"
          : tool === "laser"
            ? "cursor-none pointer-events-auto"
            : "pointer-events-none"
      }`}
      onPointerDown={(e) => {
        if (tool !== "draw") return;
        drawingRef.current = true;
        const p = toLogical(e);
        setStrokesBySlide((prev) => ({
          ...prev,
          [slide.id]: [...(prev[slide.id] ?? []), { color: penColor, pts: [p] }],
        }));
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = toLogical(e);
        if (tool === "laser") {
          setLaser(p);
          return;
        }
        if (tool !== "draw" || !drawingRef.current) return;
        setStrokesBySlide((prev) => {
          const list = [...(prev[slide.id] ?? [])];
          if (!list.length) return prev;
          const last = { ...list[list.length - 1], pts: [...list[list.length - 1].pts, p] };
          list[list.length - 1] = last;
          return { ...prev, [slide.id]: list };
        });
      }}
      onPointerUp={() => {
        drawingRef.current = false;
      }}
      onPointerLeave={() => {
        drawingRef.current = false;
        setLaser(null);
      }}
    >
      {slideStrokes.map((st, i) => (
        <polyline
          key={i}
          points={st.pts.map((pt) => `${pt.x},${pt.y}`).join(" ")}
          fill="none"
          stroke={st.color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {tool === "laser" && laser && (
        <g>
          <circle cx={laser.x} cy={laser.y} r="20" fill="#E11D48" opacity="0.28" />
          <circle cx={laser.x} cy={laser.y} r="8" fill="#E11D48" />
        </g>
      )}
    </svg>
  );

  return (
    <div className="h-screen flex bg-[#0E0916] text-white overflow-hidden">
      {/* Main Slide Stage */}
      <div className="flex-1 min-w-0 flex flex-col relative">
        <div
          className={`flex-1 min-h-0 flex items-center justify-center ${
            sideOpen ? "p-4" : "p-0"
          }`}
        >
          {mode === "team" && deckId && slide.type === "question" ? (
            <div className="w-full h-full overflow-hidden">
              <LiveQuestionOverlay deckId={deckId} slide={slide} />
            </div>
          ) : mode === "team" && slide.type === "live_game" ? (
            <div className="w-full h-full overflow-hidden">
              <EmbeddedLiveGameSlide slide={slide} />
            </div>
          ) : (
            <ScaledSlideBox
              slide={slide}
              format={deck.format}
              themeKey={deck.theme_key}
              brandKit={deck.brand_kit}
              showLogo={deck.show_logo}
              logoPos={deck.logo_pos}
              interactive
              overlay={drawOverlay}
              className="w-full h-full"
            />
          )}
        </div>

        {/* Bottom Control Dock (floating in full view so slide fills 100% of screen) */}
        <footer
          className={
            sideOpen
              ? "shrink-0 pb-4 px-4 flex justify-center"
              : "absolute bottom-3 left-1/2 -translate-x-1/2 z-30 opacity-85 hover:opacity-100 transition-opacity"
          }
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-[10px] bg-[#1A0F26] border border-[#2E203C] text-xs">
            <button
              type="button"
              disabled={safeIdx <= 0}
              onClick={() => setIdx((v) => Math.max(0, v - 1))}
              className="h-9 px-3 inline-flex items-center gap-1 rounded-[10px] bg-[#2D203C] disabled:opacity-40 hover:bg-[#3A294E]"
            >
              <ChevronLeft className="w-4 h-4" /> Prev
            </button>
            <span className="px-2.5 font-mono tabular-nums text-[#D6C7E1]">
              {safeIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              disabled={safeIdx >= slides.length - 1}
              onClick={() => setIdx((v) => Math.min(slides.length - 1, v + 1))}
              className="h-9 px-3 inline-flex items-center gap-1 rounded-[10px] bg-affair text-white font-semibold disabled:opacity-40"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>

            {mode !== "student" && (
              <>
                <span className="w-px h-5 bg-[#2E203C] mx-1" />
                <button
                  type="button"
                  onClick={() => setTool("pointer")}
                  className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] ${
                    tool === "pointer" ? "bg-primary text-[#140D21] font-semibold" : "bg-[#2D203C] hover:bg-[#3A294E]"
                  }`}
                >
                  <MousePointer2 className="w-4 h-4" /> Interact
                </button>
                <button
                  type="button"
                  onClick={() => setTool("laser")}
                  className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] ${
                    tool === "laser" ? "bg-rose-600 text-white font-semibold" : "bg-[#2D203C] hover:bg-[#3A294E]"
                  }`}
                >
                  Laser
                </button>
                <button
                  type="button"
                  onClick={() => setTool("draw")}
                  className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] ${
                    tool === "draw" ? "bg-primary text-[#140D21] font-semibold" : "bg-[#2D203C] hover:bg-[#3A294E]"
                  }`}
                >
                  <PenTool className="w-4 h-4" /> Draw
                </button>
                {tool === "draw" && (
                  <div className="flex items-center gap-1 px-1">
                    {["#A880FF", "#FFFFFF", "#16A34A", "#E11D48"].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPenColor(c)}
                        className={`w-5 h-5 rounded-[10px] border ${
                          penColor === c ? "border-white scale-110" : "border-transparent"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                )}
                {slideStrokes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStrokesBySlide((prev) => ({ ...prev, [slide.id]: [] }))}
                    className="h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-[#2D203C] text-rose-400"
                  >
                    <Eraser className="w-4 h-4" /> Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSideOpen((v) => !v)}
                  className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] ${
                    sideOpen ? "bg-affair text-white font-semibold" : "bg-[#2D203C] hover:bg-[#3A294E]"
                  }`}
                  title="Presenter View"
                >
                  <PanelRight className="w-4 h-4" /> Presenter
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-[10px] bg-[#2D203C] hover:bg-[#3A294E]"
                  title="Fullscreen"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </>
            )}

            {mode === "team" && (
              <button
                type="button"
                onClick={() =>
                  deckId
                    ? navigate({ to: "/nebula/$deckId/edit", params: { deckId } })
                    : navigate({ to: "/nebula" })
                }
                className="h-9 px-3 inline-flex items-center gap-1 rounded-[10px] bg-[#2D203C] hover:bg-[#3A294E]"
              >
                <X className="w-4 h-4" /> Exit
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* Cool Side Presenter Panel (Timer + Up Next + Speaker Notes + Slide Strip) */}
      {sideOpen && mode !== "student" && (
        <aside className="hidden lg:flex w-80 shrink-0 flex-col bg-[#1A0F26] border-l border-[#2E203C] p-4 gap-4 overflow-y-auto">
          {/* Timer */}
          <div className="p-4 rounded-[10px] bg-[#231134] border border-affair space-y-2">
            <div className="flex items-center justify-between text-xs text-[#D6C7E1]">
              <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider">
                <Clock className="w-3.5 h-3.5 text-primary" /> Session Timer
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTimerRunning((v) => !v)}
                  className="p-1.5 rounded-[10px] bg-[#2D203C] hover:bg-[#3A294E]"
                  title={timerRunning ? "Pause timer" : "Resume timer"}
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setElapsedSec(0)}
                  className="p-1.5 rounded-[10px] bg-[#2D203C] hover:bg-[#3A294E]"
                  title="Reset timer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="text-3xl font-mono font-bold tabular-nums text-white tracking-tight">
              {formatTimer(elapsedSec)}
            </div>
          </div>

          {/* Up Next */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#D6C7E1]">
              Up Next
            </div>
            {nextSlide ? (
              <div
                onClick={() => setIdx((v) => Math.min(slides.length - 1, v + 1))}
                className="rounded-[10px] border border-[#2E203C] hover:border-primary overflow-hidden cursor-pointer space-y-1 bg-[#231134]"
              >
                <div style={{ aspectRatio: `${fmt.w}/${fmt.h}` }}>
                  <ScaledSlideBox
                    slide={nextSlide}
                    format={deck.format}
                    themeKey={deck.theme_key}
                    brandKit={deck.brand_kit}
                    showLogo={deck.show_logo}
                    logoPos={deck.logo_pos}
                    className="w-full h-full"
                  />
                </div>
                <div className="px-2.5 py-1.5 text-xs text-[#D6C7E1]">{nextSlide.title}</div>
              </div>
            ) : (
              <div className="p-4 rounded-[10px] border border-[#2E203C] bg-[#231134] text-xs text-[#D6C7E1]">
                End of presentation
              </div>
            )}
          </div>

          {/* Speaker Notes */}
          <div className="flex-1 flex flex-col gap-2 min-h-[140px]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#D6C7E1]">
              Speaker Notes
            </div>
            <div className="flex-1 p-3.5 rounded-[10px] bg-[#231134] border border-[#2E203C] text-sm text-white leading-relaxed whitespace-pre-wrap overflow-y-auto">
              {slide.notes || "No speaker notes for this slide."}
            </div>
          </div>

          {/* Quick Jump */}
          <div className="space-y-2 pt-2 border-t border-[#2E203C]">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#D6C7E1]">
              Slides
            </div>
            <div className="flex flex-wrap gap-1.5">
              {slides.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setIdx(i)}
                  className={`h-7 min-w-7 px-2 rounded-[10px] text-xs font-mono tabular-nums ${
                    i === safeIdx
                      ? "bg-primary text-[#140D21] font-bold"
                      : "bg-[#2D203C] text-[#D6C7E1] hover:bg-[#3A294E]"
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
