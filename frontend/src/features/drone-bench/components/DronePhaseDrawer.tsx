import { useEffect, type ReactNode } from "react";
import { CheckCircle2, Cpu, Lock, Radio, X } from "lucide-react";
import { Button } from "@/components/ui/button";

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
  useEffect(() => {
    if (!phaseId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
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
    <div className="w-full px-5 sm:px-6 py-2.5 flex items-center justify-between gap-3 shrink-0 border-b border-border/70 bg-card">
      <div className="flex items-center gap-3 min-w-0 flex-1 flex-wrap">
        <span className="inline-flex items-center gap-2 text-sm sm:text-base font-extrabold uppercase tracking-[0.06em] text-primary whitespace-nowrap shrink-0">
          <Cpu className="size-4 shrink-0" />
          <span>Drone Bench</span>
        </span>
        <span className="text-sm font-bold text-foreground">{phaseTitle}</span>

        <select
          disabled={!canEdit}
          value={kit}
          onChange={(e) => onSelectKit(e.target.value)}
          aria-label="Active drone architecture"
          className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs sm:text-sm font-semibold text-foreground disabled:opacity-60"
        >
          {kitOptions.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>

        {pcbWaived && phaseId === "pcb" && (
          <span className="px-2.5 py-1 rounded-[10px] bg-green-500/15 text-green-600 text-xs font-semibold shrink-0">
            AIO Integrated (Waived)
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenLive}
          className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
            liveOn
              ? "border-green-500/40 bg-green-500/15 text-green-600"
              : "border-border bg-background hover:bg-muted text-foreground"
          }`}
        >
          <Radio className="size-3.5" />
          <span>{liveOn ? "Live IMU" : "Live drone"}</span>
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
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <X size={18} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );

  const footer = (
    <div className="shrink-0 px-5 sm:px-6 py-3 flex flex-wrap items-center justify-center gap-3 border-t border-border bg-card">
      {phaseId === "pcb" && kit === "aio" && !isConfirmed && !isFrozen && !readOnly && onWaivePcb && (
        <Button
          variant="outline"
          disabled={confirming}
          onClick={onWaivePcb}
          className="h-11 px-6 text-sm font-semibold rounded-[10px]"
        >
          Confirm AIO (Skip PCB)
        </Button>
      )}

      {isFrozen || readOnly ? (
        <Button
          variant="outline"
          disabled
          className="h-11 px-12 text-base font-semibold rounded-[10px] opacity-60 cursor-not-allowed"
        >
          <Lock className="size-4 mr-2" />
          {isConfirmed ? "Phase Completed" : "Locked (Read-Only)"}
        </Button>
      ) : onConfirm ? (
        <Button
          variant={isConfirmed ? "outline" : "default"}
          disabled={!isValid || isConfirmed || confirming}
          onClick={onConfirm}
          className="h-11 px-14 text-base font-semibold rounded-[10px] transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98]"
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
      <div className="hidden md:flex fixed inset-0 z-50 flex-col bg-card shadow-[-28px_0_60px_-30px_rgba(23,17,31,0.6)]">
        {header}
        {fullBleed ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1320px] px-6 sm:px-8 py-6">{children}</div>
          </div>
        )}
        {footer}
      </div>
      <div className="md:hidden fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-[10px] bg-card px-4 pt-3 pb-4 gap-3 max-h-[90vh]">
        <div className="mx-auto h-1.5 w-12 rounded-[10px] bg-border shrink-0" />
        {header}
        <div className="flex-1 min-h-0 overflow-y-auto pb-3">{children}</div>
        {footer}
      </div>
    </>
  );
}
