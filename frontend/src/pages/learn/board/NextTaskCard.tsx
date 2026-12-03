import { Target } from "lucide-react";
import type { LmsProgramChecklistItem } from "@/api/lms";
import { stepLabelForAnyKind } from "@/api/lms_admin";
import { Button } from "@/components/ui/button";
import { iconForItem } from "./roadmap";

function metaFields(item: LmsProgramChecklistItem): string[] {
  const parts: string[] = [];
  if (item.checkpoint_label) parts.push(item.checkpoint_label);
  if (item.item_type === "mission_run" && item.mission_step_key) {
    parts.push(stepLabelForAnyKind(item.mission_step_key, item.mission_kind));
  }
  if (item.deadline_at) {
    parts.push(`Due ${new Date(item.deadline_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`);
  }
  return parts;
}

/** Design spec §"Next-task card" — mirrors the single live tile. */
export function NextTaskCard({ item, onStart }: { item: LmsProgramChecklistItem | null; onStart: () => void }) {
  if (!item) return null;
  const Icon = iconForItem(item);
  const meta = metaFields(item);

  return (
    <div
      className="flex flex-col md:flex-row md:items-center gap-4 rounded-[10px] p-4 md:py-4 md:px-[18px]"
      style={{
        background: "var(--board-next-bg)",
        boxShadow: "inset 0 0 0 1.5px var(--board-live-ring)",
      }}
    >
      <div className="flex items-center gap-3 md:gap-4 min-w-0 flex-1">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-primary/15" style={{ color: "var(--board-live-ink)" }}>
          <Target size={20} />
        </div>
        <div className="min-w-0 flex flex-col gap-1">
          <div className="text-[10px] font-bold uppercase tracking-[0.08em]" style={{ color: "var(--board-live-ink)" }}>
            Your next task
          </div>
          <div className="font-display text-[19px] font-bold tracking-tight text-foreground">{item.title}</div>
          {meta.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {meta.map((m, idx) => (
                <span key={idx} className="px-2 py-0.5 rounded-[10px] bg-muted border border-border">
                  {m}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col items-stretch md:items-end gap-1 shrink-0">
        <Button
          onClick={onStart}
          className="h-10 md:h-[42px] w-full md:w-auto rounded-[10px] font-display text-[13px] font-bold"
        >
          <span className="flex items-center gap-1.5">
            {/* eslint-disable-next-line react-hooks/static-components -- iconForItem is a fixed-lookup, not a per-render component construction */}
            <Icon size={14} /> Start task
          </span>
        </Button>
      </div>
    </div>
  );
}
