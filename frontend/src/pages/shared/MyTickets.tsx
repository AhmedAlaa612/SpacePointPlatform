import { useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, MessageSquare, Paperclip, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { Spinner } from "@/components/ui/primitives";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { getMyDevTicketsApi } from "@/api/devTickets";
import type { DevTicketCard, TicketStatus } from "@/types/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_STATUS_LABEL,
  TICKET_TYPE_LABEL,
} from "@/types/devTickets";
import {
  formatTicketDate,
  formatTicketDateTime,
  LABEL_PILL_CLASS,
  PRIORITY_PILL_CLASS,
  STATUS_PILL_CLASS,
} from "@/components/dev/ticketUtils";
import { ReporterTicketDetailDrawer } from "@/pages/shared/ReporterTicketDetailDrawer";
import { CreateTicketModal } from "@/components/dev/CreateTicketModal";

type GeneralTab = "all" | "mine" | "action" | "resolved";
type PersonalTab = "all" | "needs_clarification" | "open" | "resolved";

export default function MyTickets() {
  const { user, roles } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const search = useSearch({ strict: false }) as { ticket?: string };
  const canSeeGeneral = roles.some(
    (r) => r === "operations" || r === "developer" || r === "admin",
  );
  const canRequestFeature = roles.some((r) => r === "operations" || r === "admin");

  const [generalTab, setGeneralTab] = useState<GeneralTab>("all");
  const [personalTab, setPersonalTab] = useState<PersonalTab>("all");
  const [createOpen, setCreateOpen] = useState(false);

  const selectedTicketId = search.ticket ?? null;
  const setSelectedTicket = (id: string | null) => {
    void navigate({
      to: "/my-tickets",
      search: (id ? { ticket: id } : {}) as never,
      replace: true,
    });
  };

  const { data: tickets = [], isLoading, isError } = useQuery({
    queryKey: ["dev-tickets", "mine", canSeeGeneral ? "general" : "mine"],
    queryFn: () =>
      getMyDevTicketsApi({ scope: canSeeGeneral ? "general" : "mine" }),
    staleTime: 15_000,
  });

  const filtered = useMemo(() => {
    if (canSeeGeneral) {
      if (generalTab === "all") return tickets;
      if (generalTab === "mine") {
        return tickets.filter((t) => t.reporter_user_id === user?.id);
      }
      if (generalTab === "action") {
        return tickets.filter(
          (t) =>
            t.status !== "resolved" &&
            (t.needs_clarification || t.status === "under_review"),
        );
      }
      return tickets.filter((t) => t.status === "resolved");
    }

    if (personalTab === "all") return tickets;
    if (personalTab === "needs_clarification") {
      return tickets.filter((t) => t.needs_clarification);
    }
    if (personalTab === "resolved") {
      return tickets.filter((t) => t.status === "resolved");
    }
    return tickets.filter((t) => t.status !== "resolved");
  }, [tickets, canSeeGeneral, generalTab, personalTab, user?.id]);

  const generalCounts = useMemo(
    () => ({
      all: tickets.length,
      mine: tickets.filter((t) => t.reporter_user_id === user?.id).length,
      action: tickets.filter(
        (t) =>
          t.status !== "resolved" &&
          (t.needs_clarification || t.status === "under_review"),
      ).length,
      resolved: tickets.filter((t) => t.status === "resolved").length,
    }),
    [tickets, user?.id],
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
          {canSeeGeneral ? "Portal Requests & Updates" : "My Tickets"}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/docs"
            search={{} as never}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary"
          >
            Documentation
          </Link>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus size={14} />
            {canRequestFeature ? "New Request" : "New Ticket"}
          </button>
        </div>
      </div>

      {canSeeGeneral ? (
        <SubNavTabs
          tabs={[
            { key: "all" as const, label: `All General (${generalCounts.all})` },
            { key: "mine" as const, label: `My Requests (${generalCounts.mine})` },
            { key: "action" as const, label: `Needs Action (${generalCounts.action})` },
            { key: "resolved" as const, label: `Resolved (${generalCounts.resolved})` },
          ]}
          active={generalTab}
          onChange={setGeneralTab}
        />
      ) : (
        <SubNavTabs
          tabs={[
            { key: "all" as const, label: "All" },
            { key: "needs_clarification" as const, label: "Needs Clarification" },
            { key: "open" as const, label: "Open" },
            { key: "resolved" as const, label: "Resolved" },
          ]}
          active={personalTab}
          onChange={setPersonalTab}
        />
      )}

      {isLoading && <Spinner className="py-16" />}
      {isError && (
        <p className="rounded-[10px] border border-rose-500/50 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">
          Could not load tickets.
        </p>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <div className="rounded-[10px] border border-border bg-[var(--sp-card-bg)] px-4 py-12 text-center text-sm text-muted-foreground">
          No tickets here yet.
        </div>
      )}

      {!isLoading && !isError && filtered.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {filtered.map((t) => (
            <MyTicketRow
              key={t.id}
              ticket={t}
              isMine={t.reporter_user_id === user?.id}
              onOpen={() => setSelectedTicket(t.id)}
            />
          ))}
        </div>
      )}

      <CreateTicketModal
        open={createOpen}
        defaultType={canRequestFeature ? "feature" : "problem"}
        onClose={() => setCreateOpen(false)}
        onCreated={(ticket) => {
          void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
          setSelectedTicket(ticket.id);
        }}
      />

      <ReporterTicketDetailDrawer
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicket(null)}
        onDeleted={() => {
          void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
          setSelectedTicket(null);
        }}
      />
    </div>
  );
}

function MyTicketRow({
  ticket,
  isMine,
  onOpen,
}: {
  ticket: DevTicketCard;
  isMine: boolean;
  onOpen: () => void;
}) {
  const hasUnread = ticket.unread_comment_count > 0;
  const stroke =
    ticket.status === "under_review" && ticket.review_state === "changes_required"
      ? "border-rose-500 ring-1 ring-rose-500/30"
      : ticket.status === "under_review" && ticket.review_state === "approved"
        ? "border-green-600 ring-1 ring-green-600/30"
        : ticket.status === "under_review"
          ? "border-affair ring-1 ring-affair/30"
          : "border-[var(--sp-control-border-color)] hover:border-primary";

  const actionLabel =
    ticket.status === "under_review"
      ? "Ready for review"
      : ticket.needs_clarification && ticket.status !== "resolved"
        ? "Clarification requested"
        : null;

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
        "relative flex cursor-pointer flex-col gap-2 overflow-hidden rounded-[10px] border-2 bg-[var(--sp-card-bg)] p-4 text-left transition-colors",
        stroke,
      )}
    >
      {hasUnread && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
            {ticket.ticket_number}
          </span>
          <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {TICKET_TYPE_LABEL[ticket.type]}
          </span>
          <span
            className={cn(
              "rounded-[10px] border px-2 py-0.5 text-xs font-semibold",
              STATUS_PILL_CLASS[ticket.status as TicketStatus],
            )}
          >
            {TICKET_STATUS_LABEL[ticket.status]}
          </span>
          <span
            className={cn(
              "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide",
              PRIORITY_PILL_CLASS[ticket.priority],
            )}
          >
            {TICKET_PRIORITY_LABEL[ticket.priority]}
          </span>
          {actionLabel && (
            <span className="rounded-[10px] border border-affair px-2 py-0.5 text-xs font-semibold text-affair dark:border-primary dark:text-primary">
              {actionLabel}
            </span>
          )}
        </div>
        {ticket.expected_date && (
          <span className="text-xs font-bold tabular-nums text-affair dark:text-primary">
            Expected by {formatTicketDate(ticket.expected_date)}
          </span>
        )}
      </div>

      <p className="text-sm font-bold text-foreground">{ticket.title}</p>

      {ticket.labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {ticket.labels.map((label) => (
            <span key={label} className={LABEL_PILL_CLASS}>
              {label}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Requested by {isMine ? "You" : ticket.reporter_name}
          </span>
          <span>Updated {formatTicketDateTime(ticket.last_activity_at)}</span>
          {ticket.needed_by_date && (
            <span>Needed by {formatTicketDate(ticket.needed_by_date)}</span>
          )}
          <span className="inline-flex items-center gap-1">
            <MessageSquare size={12} /> {ticket.comment_count}
            {hasUnread && (
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-[10px] bg-primary px-1 text-xs font-bold text-primary-foreground">
                {ticket.unread_comment_count > 99 ? "99+" : ticket.unread_comment_count}
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1">
            <Paperclip size={12} /> {ticket.attachment_count}
          </span>
        </div>

        {ticket.linked_articles.length > 0 && (
          <span className="inline-flex items-center gap-1.5 font-semibold text-affair dark:text-primary">
            <FileText size={13} />
            {ticket.linked_articles[0].title}
            {ticket.linked_articles.length > 1
              ? ` (+${ticket.linked_articles.length - 1})`
              : ""}
          </span>
        )}
      </div>
    </div>
  );
}
