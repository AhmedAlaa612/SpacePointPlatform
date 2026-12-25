import { useEffect, useState, type CSSProperties } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { actionLineText, type BoardTile, type TileState } from "./roadmap";
import { formatCountdown } from "./FinalGateBar";

const TILE_BORDER: Record<TileState, string> = {
  cleared: "var(--board-cleared-ring)",
  live: "var(--board-live-ring)",
  locked: "var(--board-locked-ring)",
};

const TILE_GLOW: Record<TileState, string> = {
  cleared: "0 0 18px var(--board-cleared-glow), inset 0 0 12px var(--board-cleared-glow)",
  live: "0 0 22px var(--board-live-glow), inset 0 0 12px var(--board-live-glow)",
  locked: "none",
};

const TILE_STYLE: Record<TileState, CSSProperties> = {
  cleared: {
    border: "1.5px solid " + TILE_BORDER.cleared,
    boxShadow: TILE_GLOW.cleared,
  },
  live: {
    border: "1.5px solid " + TILE_BORDER.live,
    boxShadow: TILE_GLOW.live,
  },
  locked: {
    border: "1px solid " + TILE_BORDER.locked,
    boxShadow: TILE_GLOW.locked,
  },
};

const INK: Record<TileState, string> = {
  cleared: "var(--board-cleared-ink)", live: "var(--board-live-ink)", locked: "var(--board-locked-ink)",
};

/** One roadmap tile — 158×136 desktop / 200×104 mobile per the design
 * spec's "Tile anatomy". State (cleared/live/locked) drives the ring,
 * glow, ink colour and cursor; `isPulsing` (only the single computed
 * live task) adds the dark-mode pulse. Locked tiles are `aria-disabled`
 * and inert — flow rule 2, "not-powered tile → no-op": no handler, no
 * alert, the card body just states the condition.
 *
 * Takes a `BoardTile`, not a raw checklist item — this same component
 * renders both the checklist's Roadmap board and Madar's own phase board
 * (`pages/learn/missions/MadarPhaseBoard.tsx`), each reducing its own
 * domain object to this shape rather than two look-alike tile components. */
export function TaskTile({
  tile, number, isPulsing, onOpen, tileRef,
}: {
  tile: BoardTile;
  number: number;
  isPulsing: boolean;
  onOpen: () => void;
  tileRef: (el: HTMLDivElement | null) => void;
}) {
  const state = tile.state;
  const Icon = tile.icon;
  const isLocked = state === "locked";
  const meta = tile.meta;
  // Checkpoint gates get the moving light border (same rotating beam as the
  // final gate card). A cleared gate settles into the green lighting stroke.
  const isCheckpoint = tile.accent === "checkpoint";
  const isGateBeam = isCheckpoint && state !== "cleared";
  const isLiveGate = isCheckpoint && state === "live";

  const activeWindow = tile.timingWindow?.activeWindow;
  const isDeadlinePassed = !!tile.timingWindow?.isDeadlinePassed;

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (activeWindow?.cutoff_at) {
      const ms = new Date(activeWindow.cutoff_at).getTime() - Date.now();
      return Math.max(0, Math.floor(ms / 1000));
    }
    return Math.max(0, activeWindow?.seconds_remaining ?? 0);
  });

  useEffect(() => {
    if (!activeWindow?.cutoff_at) {
      setSecondsLeft(0);
      return;
    }
    const cutoffMs = new Date(activeWindow.cutoff_at).getTime();
    const update = () => {
      setSecondsLeft(Math.max(0, Math.floor((cutoffMs - Date.now()) / 1000)));
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [activeWindow?.cutoff_at, activeWindow?.seconds_remaining]);

  const content = (
    <>
      <div className="flex items-center justify-between gap-2">
        <Icon size={17} className="shrink-0" style={{ color: INK[state] }} />
        <div className="flex items-center gap-1.5">
          {tile.optional && (
            <span className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
              Optional
            </span>
          )}
          {activeWindow && state !== "cleared" && !isDeadlinePassed && activeWindow.points !== 0 && (
            <span
              className={cn(
                "text-[9px] font-mono font-bold",
                activeWindow.points > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
              )}
            >
              {activeWindow.points > 0 ? `+${activeWindow.points}` : activeWindow.points}
            </span>
          )}
          <span
            className="font-display text-[12px] font-bold tabular-nums"
            style={{ color: INK[state] }}
          >
            {number}
          </span>
        </div>
      </div>

      <div
        className="mt-2 md:mt-2.5 font-display text-[12px] font-bold leading-[1.25] tracking-[-0.01em] text-foreground line-clamp-2"
      >
        {tile.title}
      </div>

      {/* Checkpoint countdown line on desktop */}
      {isCheckpoint && state !== "cleared" && (
        isDeadlinePassed ? (
          <div className="hidden md:flex mt-auto text-[10px] font-bold text-rose-600 dark:text-rose-400 truncate">
            Deadline passed
          </div>
        ) : activeWindow && secondsLeft > 0 ? (
          <div className="hidden md:flex items-center gap-1 mt-auto text-[10px] font-mono font-bold text-primary truncate">
            <Clock size={10} className="shrink-0 text-primary" />
            <span className="truncate">{formatCountdown(secondsLeft)}</span>
          </div>
        ) : null
      )}

      {meta && !(isCheckpoint && (activeWindow || isDeadlinePassed)) && (
        <div className="hidden md:block mt-auto text-[10px] text-muted-foreground truncate">{meta}</div>
      )}

      {/* Desktop action line */}
      <div
        className={cn(
          "hidden md:block text-[10px] font-bold tracking-[0.03em]",
          isCheckpoint && state !== "cleared" && (activeWindow || isDeadlinePassed) ? "mt-0.5" : "mt-auto md:mt-1.5",
          state === "locked" && "md:flex items-center gap-1"
        )}
        style={{ color: INK[state] }}
      >
        {isLiveGate ? "Review gate →" : actionLineText(state)}
      </div>

      {/* Mobile action line / countdown */}
      <div className="md:hidden mt-auto">
        {isCheckpoint && state !== "cleared" && isDeadlinePassed ? (
          <div className="flex items-center justify-between text-[10px] font-bold">
            <span className="text-rose-600 dark:text-rose-400">Deadline passed</span>
            <span style={{ color: INK[state] }}>Review →</span>
          </div>
        ) : isCheckpoint && state !== "cleared" && activeWindow && secondsLeft > 0 ? (
          <div className="flex items-center justify-between text-[10px] font-bold">
            <span className="font-mono text-primary flex items-center gap-1 truncate max-w-[125px]">
              <Clock size={10} className="shrink-0" />
              <span className="truncate">{formatCountdown(secondsLeft)}</span>
            </span>
            <span className="shrink-0" style={{ color: INK[state] }}>Review →</span>
          </div>
        ) : (
          <div
            className={cn("text-[10px] font-bold tracking-[0.03em]", state === "locked" && "flex items-center gap-1")}
            style={{ color: INK[state] }}
          >
            {isLiveGate ? "Review gate →" : actionLineText(state)}
          </div>
        )}
      </div>
    </>
  );

  if (isGateBeam) {
    return (
      <div
        ref={tileRef}
        role="button"
        tabIndex={0}
        title={isLocked && tile.lockHint ? tile.lockHint : undefined}
        onClick={onOpen}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
        className="relative z-[1] w-[200px] h-[104px] md:w-[158px] md:h-[136px] shrink-0 rounded-[10px] p-[2px] overflow-hidden transition-transform duration-150 ease-in-out cursor-pointer hover:-translate-y-1"
      >
        <div aria-hidden className="absolute -inset-[150%] board-gate-beam pointer-events-none" />
        <div aria-hidden className="absolute inset-0 rounded-[10px] bg-primary/10 pointer-events-none" />
        <div
          className="relative z-10 flex h-full w-full flex-col rounded-[8px] p-3 md:p-[13px] box-border"
          style={{
            backgroundColor: "var(--sp-canvas)",
            boxShadow: state === "locked" ? "none" : "inset 0 0 12px var(--board-live-glow)",
          }}
        >
          {content}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={tileRef}
      role="button"
      tabIndex={0}
      title={isLocked && tile.lockHint ? tile.lockHint : undefined}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
      className={cn(
        "relative z-[1] flex w-[200px] h-[104px] md:w-[158px] md:h-[136px] shrink-0 flex-col rounded-[10px] p-3 md:p-[13px] box-border bg-transparent transition-transform transition-shadow duration-150 ease-in-out cursor-pointer hover:-translate-y-1",
        isPulsing && "animate-board-pulse",
      )}
      style={TILE_STYLE[state]}
    >
      {content}
    </div>
  );
}
