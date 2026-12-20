import {
  ArrowDown,
  ArrowUp,
  FileText,
  Lock,
  MessageSquare,
  Paperclip,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DevTicketCard } from "@/types/devTickets";
import { TICKET_PRIORITY_LABEL, TICKET_TYPE_LABEL } from "@/types/devTickets";
import {
  formatTicketDate,
  formatTicketDateTime,
  PRIORITY_PILL_CLASS,
} from "@/components/dev/ticketUtils";

/**
 * Backlog card. Stroke precedence (docs/DESIGN_SYSTEM.md §Dev Ticketing):
 *   changes_required → rose stroke
 *   approved         → green stroke
 *   under_review / pending → affair stroke
 *   unread comments  → primary left accent bar + primary count badge (does not consume the border)
 *   default          → border-border, hover:border-primary
 */
export function TicketCard({
  ticket,
  onOpen,
  queueIndex,
  queueLength,
  onMoveQueue,
  moving = false,
}: {
  ticket: DevTicketCard;
  onOpen: () => void;
  queueIndex?: number;
  queueLength?: number;
  onMoveQueue?: (direction: -1 | 1) => void;
  moving?: boolean;
}) {
  const hasUnread = ticket.unread_comment_count > 0;
  const strokeClass =
    ticket.status === "under_review" && ticket.review_state === "changes_required"
      ? "border-rose-500 ring-1 ring-rose-500/30"
      : ticket.status === "under_review" && ticket.review_state === "approved"
        ? "border-green-600 ring-1 ring-green-600/30"
        : ticket.status === "under_review"
          ? "border-affair ring-1 ring-affair/30"
          : "border-[var(--sp-control-border-color)] hover:border-primary";

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "relative flex w-full cursor-pointer flex-col gap-2 overflow-hidden rounded-[10px] border-2 bg-transparent p-3 text-left transition-colors",
        strokeClass,
      )}
    >
      {hasUnread && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px] bg-primary"
        />
      )}

      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
            {ticket.ticket_number}
          </span>
          <span className="rounded-[10px] border border-border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {TICKET_TYPE_LABEL[ticket.type]}
          </span>
          <span
            className={cn(
              "rounded-[10px] border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
              PRIORITY_PILL_CLASS[ticket.priority],
            )}
          >
            {TICKET_PRIORITY_LABEL[ticket.priority]}
          </span>
          {ticket.visibility === "private" && (
            <span title="Private ticket" className="text-muted-foreground">
              <Lock size={12} />
            </span>
          )}
        </div>
        {onMoveQueue && queueIndex !== undefined && queueLength !== undefined && (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              disabled={moving || queueIndex <= 0}
              onClick={() => onMoveQueue(-1)}
              aria-label="Move up in queue"
              className="rounded-[10px] border border-border p-1 text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-30"
            >
              <ArrowUp size={12} />
            </button>
            <button
              type="button"
              disabled={moving || queueIndex >= queueLength - 1}
              onClick={() => onMoveQueue(1)}
              aria-label="Move down in queue"
              className="rounded-[10px] border border-border p-1 text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-30"
            >
              <ArrowDown size={12} />
            </button>
          </div>
        )}
      </div>

      <p className="text-sm font-medium leading-snug text-foreground">{ticket.title}</p>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
        <span>{ticket.reporter_name}</span>
        <span className="tabular-nums">{formatTicketDateTime(ticket.created_at)}</span>
      </div>

      {(ticket.needed_by_date || ticket.expected_date) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] tabular-nums">
          {ticket.needed_by_date && <span>Needed by {formatTicketDate(ticket.needed_by_date)}</span>}
          {ticket.expected_date && (
            <span className="font-semibold text-primary">
              Expected by {formatTicketDate(ticket.expected_date)}
            </span>
          )}
        </div>
      )}

      {ticket.labels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {ticket.labels.map((label) => (
            <span
              key={label}
              className="rounded-[10px] border border-primary/40 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            >
              {label}
            </span>
          ))}
        </div>
      )}

      {ticket.assignees.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {ticket.assignees.map((a) => a.full_name).join(", ")}
        </p>
      )}

      <div className="mt-0.5 flex items-center gap-3 border-t border-border pt-2 text-[11px] text-muted-foreground tabular-nums">
        <span className="inline-flex items-center gap-1">
          <MessageSquare size={12} />
          {ticket.comment_count}
          {hasUnread && (
            <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
              {ticket.unread_comment_count > 99 ? "99+" : ticket.unread_comment_count}
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-1">
          <Paperclip size={12} />
          {ticket.attachment_count}
        </span>
        <span className="inline-flex items-center gap-1">
          <FileText size={12} />
          {ticket.doc_link_count}
        </span>
      </div>
    </div>
  );
}
