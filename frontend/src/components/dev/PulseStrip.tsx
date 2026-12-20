import { useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { getDevPulseApi } from "@/api/devTickets";
import type { DevPulseCounts } from "@/types/devTickets";
import { formatDurationMinutes } from "@/components/dev/ticketUtils";

const BAR_SEGMENT_CLASSES = [
  "bg-affair dark:bg-primary",
  "bg-primary dark:bg-affair",
  "bg-foreground/75 dark:bg-snuff",
  "bg-muted-foreground/60 dark:bg-muted-foreground/50",
];

function CountsLine({ label, counts }: { label: string; counts: DevPulseCounts }) {
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-4 py-3">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <span className="font-display text-2xl font-bold tabular-nums text-foreground">
        {counts.total}
      </span>
      <span className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums text-muted-foreground">
        <span>Problems {counts.problem}</span>
        <span>Features {counts.feature}</span>
        <span>Tasks {counts.task}</span>
      </span>
    </div>
  );
}

/**
 * Top pulse strip: Resolved Today / This Week / This Month (P/F/T split),
 * Under Dev count, and Resolved-This-Month Time Breakdown bar (when logged).
 */
export function PulseStrip({
  developerId,
  onUnderDevClick,
}: {
  developerId: string | undefined;
  onUnderDevClick?: () => void;
}) {
  const { data: pulse, isLoading } = useQuery({
    queryKey: ["dev-tickets", "pulse", developerId ?? "all"],
    queryFn: () => getDevPulseApi(developerId),
    staleTime: 30_000,
  });

  const breakdown = pulse?.time_breakdown_this_month ?? [];
  const totalMinutes = pulse?.time_total_minutes_this_month ?? 0;
  const loggedTickets = pulse?.time_logged_tickets_this_month ?? 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CountsLine
          label="Resolved Today"
          counts={pulse?.today ?? { problem: 0, feature: 0, task: 0, total: 0 }}
        />
        <CountsLine
          label="Resolved This Week"
          counts={pulse?.this_week ?? { problem: 0, feature: 0, task: 0, total: 0 }}
        />
        <CountsLine
          label="Resolved This Month"
          counts={pulse?.this_month ?? { problem: 0, feature: 0, task: 0, total: 0 }}
        />
        <button
          type="button"
          onClick={onUnderDevClick}
          className="flex flex-col gap-1 rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-4 py-3 text-left transition-colors hover:border-primary"
        >
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Under Dev
          </span>
          <span className="font-display text-2xl font-bold tabular-nums text-foreground">
            {isLoading ? "-" : (pulse?.under_dev_count ?? 0)}
          </span>
          <span className="text-xs text-muted-foreground">Active in progress</span>
        </button>
      </div>

      {breakdown.length > 0 && totalMinutes > 0 && (
        <div className="flex flex-col gap-3 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Clock size={13} />
              Time Breakdown (Resolved This Month)
            </span>
            <span className="text-xs font-bold tabular-nums text-foreground">
              {formatDurationMinutes(totalMinutes)} across {loggedTickets} ticket
              {loggedTickets === 1 ? "" : "s"}
            </span>
          </div>
          <div className="flex h-3 w-full overflow-hidden rounded-[10px] bg-muted">
            {breakdown.map((item, idx) => {
              const pct = Math.max(0, (item.minutes / totalMinutes) * 100);
              return (
                <div
                  key={item.category_label}
                  className={BAR_SEGMENT_CLASSES[idx % BAR_SEGMENT_CLASSES.length]}
                  style={{ width: `${pct}%` }}
                  title={`${item.category_label}: ${formatDurationMinutes(item.minutes)} (${Math.round(pct)}%)`}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums">
            {breakdown.map((item, idx) => {
              const pct = Math.round((item.minutes / totalMinutes) * 100);
              return (
                <span key={item.category_label} className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2.5 w-3 rounded-[10px] ${BAR_SEGMENT_CLASSES[idx % BAR_SEGMENT_CLASSES.length]}`}
                  />
                  <strong className="text-foreground">{item.category_label}</strong>
                  <span className="text-muted-foreground">
                    {formatDurationMinutes(item.minutes)} ({pct}%)
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
