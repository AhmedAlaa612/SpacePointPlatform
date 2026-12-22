import { useEffect, type ReactNode } from "react";
import { CheckCircle2, Cpu, Lock, Radio, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useViewportMode } from "../hooks/useViewportMode";

export interface KitOption {
  id: string;
  name: string;
  tag: string;
}

export interface DronePhaseDrawerProps {
  phaseId: string | null;
  phaseTitle: string;
  kit: string;
  kitOptions: KitOption[];
  fullBleed?: boolean;
  immersive?: boolean;
  canEdit: boolean;
  isValid: boolean;
  isConfirmed: boolean;
  isFrozen: boolean;
  pcbWaived?: boolean;
  confirming: boolean;
  readOnly: boolean;
  score: number;
  mistakes: number;
  liveOn: boolean;
  onSelectKit: (kitId: string) => void;
  onOpenLive: () => void;
  onClose: () => void;
  onConfirm?: () => void;
  onWaivePcb?: () => void;
  children: ReactNode;
}

/**
 * Full-screen studio drawer for one Drone Bench phase, aligned with
 * RocketPhaseDrawer & MadarPhaseDrawer: centered max-w-[1440px] header +
 * full-height 3D/IDE workspace + sticky primary CTA footer.
 */
export function DronePhaseDrawer({
  phaseId,
  phaseTitle,
  kit,
  kitOptions,
  fullBleed = false,
  immersive = false,
  canEdit,
  isValid,
  isConfirmed,
  isFrozen,
  pcbWaived = false,
  confirming,
  readOnly,
  score,
  mistakes,
  liveOn,
  onSelectKit,
  onOpenLive,
  onClose,
  onConfirm,
  onWaivePcb,
  children,
}: DronePhaseDrawerProps) {
  const { isShortLandscape } = useViewportMode();

  useEffect(() => {
    if (!phaseId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.classList.add("db-immersive-open");
    return () => {
      document.body.style.overflow = prev;
      document.body.classList.remove("db-immersive-open");
    };
  }, [phaseId]);

  useEffect(() => {
    if (!phaseId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phaseId, onClose]);

  if (!phaseId) return null;

  const kitMeta = kitOptions.find((k) => k.id === kit) || kitOptions[0] || { id: kit, name: kit, tag: "" };

  const header = (
    <div className="w-full px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 border-b border-border/70 bg-card">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 flex-wrap">
        <span className="inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-base font-extrabold uppercase tracking-[0.06em] text-primary whitespace-nowrap shrink-0">
          <Cpu className="size-4 shrink-0" />
          <span className="hidden sm:inline">Drone Bench</span>
        </span>
        <span className="text-xs sm:text-sm font-bold text-foreground truncate">{phaseTitle}</span>

        <select
          disabled={!canEdit}
          value={kit}
          onChange={(e) => onSelectKit(e.target.value)}
          aria-label="Active drone architecture"
          className="h-8 sm:h-9 px-2 sm:px-3 rounded-[10px] border border-border bg-background text-xs sm:text-sm font-semibold text-foreground disabled:opacity-60 max-w-[170px] sm:max-w-none"
        >
          {kitOptions.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>

        {pcbWaived && phaseId === "pcb" && (
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-[10px] bg-green-500/15 text-green-600 text-[11px] sm:text-xs font-semibold shrink-0">
            AIO Integrated (Waived)
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenLive}
          className={`inline-flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
            liveOn
              ? "border-green-500/40 bg-green-500/15 text-green-600"
              : "border-border bg-background hover:bg-muted text-foreground"
          }`}
        >
          <Radio className="size-3.5" />
          <span className="hidden sm:inline">{liveOn ? "Live IMU" : "Live drone"}</span>
        </button>

        <div className="hidden sm:flex items-center gap-3 px-3 h-9 rounded-[10px] border border-border bg-background text-xs font-mono tabular-nums">
          <span>
            <strong className="text-foreground">{score}</strong>{" "}
            <span className="text-muted-foreground">pts</span>
          </span>
          <span className="text-border">|</span>
          <span>
            <strong className="text-foreground">{mistakes}</strong>{" "}
            <span className="text-muted-foreground">err</span>
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${kitMeta.name} phase workspace`}
          className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <X size={18} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  const compactLandscapeBar = (
    <div
      className="w-full h-11 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 border-b border-border/70 bg-card flex-nowrap overflow-x-auto"
      style={{
        paddingLeft: "max(0.75rem, env(safe-area-inset-left))",
        paddingRight: "max(0.75rem, env(safe-area-inset-right))",
      }}
    >
      <div className="flex items-center gap-2 min-w-0 shrink">
        <span className="text-xs font-bold text-foreground truncate whitespace-nowrap">{phaseTitle}</span>
        <select
          disabled={!canEdit}
          value={kit}
          onChange={(e) => onSelectKit(e.target.value)}
          aria-label="Active drone architecture"
          className="h-7 px-2 rounded-[8px] border border-border bg-background text-xs font-semibold text-foreground disabled:opacity-60 max-w-[140px] shrink-0"
        >
          {kitOptions.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {phaseId === "pcb" && kit === "aio" && !isConfirmed && !isFrozen && !readOnly && onWaivePcb && (
          <Button
            variant="outline"
            disabled={confirming}
            onClick={onWaivePcb}
            className="h-7 px-2.5 text-xs font-semibold rounded-[8px] whitespace-nowrap"
          >
            Skip PCB
          </Button>
        )}

        {isFrozen || readOnly ? (
          <Button
            variant="outline"
            disabled
            className="h-7 px-2.5 text-xs font-semibold rounded-[8px] opacity-60 cursor-not-allowed whitespace-nowrap"
          >
            <Lock className="size-3 mr-1" />
            {isConfirmed ? "Done" : "Locked"}
          </Button>
        ) : onConfirm ? (
          <Button
            variant={isConfirmed ? "outline" : "default"}
            disabled={!isValid || isConfirmed || confirming}
            onClick={onConfirm}
            className="h-7 px-3 text-xs font-semibold rounded-[8px] whitespace-nowrap"
          >
            {isConfirmed ? (
              <>
                <CheckCircle2 className="size-3.5 mr-1 text-green-600" />
                Completed
              </>
            ) : confirming ? (
              "Saving..."
            ) : (
              "Complete"
            )}
          </Button>
        ) : null}

        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${kitMeta.name} phase workspace`}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <X size={16} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  const footer = (
    <div
      className="shrink-0 px-3 sm:px-6 py-2 sm:py-3 flex flex-wrap items-center justify-center gap-2 sm:gap-3 border-t border-border bg-card"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      {phaseId === "pcb" && kit === "aio" && !isConfirmed && !isFrozen && !readOnly && onWaivePcb && (
        <Button
          variant="outline"
          disabled={confirming}
          onClick={onWaivePcb}
          className="h-10 sm:h-11 px-4 sm:px-6 text-xs sm:text-sm font-semibold rounded-[10px]"
        >
          Confirm AIO (Skip PCB)
        </Button>
      )}

      {isFrozen || readOnly ? (
        <Button
          variant="outline"
          disabled
          className="h-10 sm:h-11 px-8 sm:px-12 text-sm sm:text-base font-semibold rounded-[10px] opacity-60 cursor-not-allowed"
        >
          <Lock className="size-4 mr-2" />
          {isConfirmed ? "Phase Completed" : "Locked (Read-Only)"}
        </Button>
      ) : onConfirm ? (
        <Button
          variant={isConfirmed ? "outline" : "default"}
          disabled={!isValid || isConfirmed || confirming}
          onClick={onConfirm}
          className="h-10 sm:h-11 px-10 sm:px-14 text-sm sm:text-base font-semibold rounded-[10px] transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98]"
        >
          {isConfirmed ? (
            <>
              <CheckCircle2 className="size-5 mr-2 text-green-600" />
              Completed
            </>
          ) : confirming ? (
            "Confirming..."
          ) : (
            "Complete this step"
          )}
        </Button>
      ) : null}
    </div>
  );

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/55 transition-opacity"
        style={{ background: "var(--drawer-scrim, rgba(5,3,10,0.55))" }}
        onClick={onClose}
      />
      <div className="fixed inset-0 z-50 flex flex-col bg-card h-[100dvh] w-full overflow-hidden shadow-[-28px_0_60px_-30px_rgba(23,17,31,0.6)]">
        {immersive ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
        ) : (
          <>
            {isShortLandscape ? compactLandscapeBar : header}
            {fullBleed ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <div className="mx-auto w-full max-w-[1320px] px-4 sm:px-8 py-4 sm:py-6">{children}</div>
              </div>
            )}
            {!isShortLandscape && footer}
          </>
        )}
      </div>
    </>
  );
}
