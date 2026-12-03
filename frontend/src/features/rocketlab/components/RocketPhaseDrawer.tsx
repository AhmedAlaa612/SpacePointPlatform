import { useEffect, type ReactNode } from "react";
import { CheckCircle2, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RocketClass, RocketStepKey } from "../engine/types";

export interface RocketPhaseDrawerProps {
  stepKey: RocketStepKey | null;
  stepTitle: string;
  rocketClass: RocketClass;
  isValid: boolean;
  isConfirmed: boolean;
  isFrozen: boolean;
  confirming: boolean;
  readOnly: boolean;
  onClose: () => void;
  onConfirm?: () => void;
  children: ReactNode;
}

const CLASS_LABEL: Record<RocketClass, string> = {
  water: "Water Rocket",
  model: "Model Rocket",
  hpr: "Solid HPR",
};

/**
 * Full-screen studio drawer for one RocketLab phase, matching
 * MadarPhaseDrawer's calm focused shell: header + scrollable workspace + sticky
 * single primary CTA footer.
 */
export function RocketPhaseDrawer({
  stepKey,
  stepTitle,
  rocketClass,
  isValid,
  isConfirmed,
  isFrozen,
  confirming,
  readOnly,
  onClose,
  onConfirm,
  children,
}: RocketPhaseDrawerProps) {
  useEffect(() => {
    if (!stepKey) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [stepKey]);

  useEffect(() => {
    if (!stepKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepKey, onClose]);

  if (!stepKey) return null;

  const header = (
    <div className="mx-auto w-full max-w-[1440px] flex items-center justify-between gap-3 shrink-0 pb-3 border-b border-border/60">
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <span className="text-sm sm:text-base font-extrabold uppercase tracking-[0.06em] text-primary">
          RocketLab &middot; {stepTitle}
        </span>
        <span className="px-2.5 py-1 rounded-[10px] bg-secondary text-secondary-foreground text-xs font-semibold">
          {CLASS_LABEL[rocketClass] || rocketClass.toUpperCase()}
        </span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close phase workspace"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
      >
        <X size={20} strokeWidth={2.5} />
      </button>
    </div>
  );

  const footer = (
    <div className="shrink-0 pt-3 pb-1 flex flex-col items-center gap-2 border-t border-border bg-card">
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
              <CheckCircle2 className="size-5 mr-2 text-emerald-500" />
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
      <div className="hidden md:flex fixed inset-0 z-50 flex-col bg-card px-6 lg:px-10 pt-6 pb-4 gap-5 shadow-[-28px_0_60px_-30px_rgba(23,17,31,0.6)]">
        {header}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] pb-6">{children}</div>
        </div>
        {footer}
      </div>
      <div className="md:hidden fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-[22px] bg-card px-5 pt-3 pb-4 gap-3 max-h-[88vh]">
        <div className="mx-auto h-1.5 w-12 rounded-full bg-border shrink-0" />
        {header}
        <div className="flex-1 min-h-0 overflow-y-auto pb-4">{children}</div>
        {footer}
      </div>
    </>
  );
}
