import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, FileText, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getDevAdminTrackerApi,
  reorderDevQueueApi,
  updateDevTicketApi,
} from "@/api/devTickets";
import { PulseStrip } from "@/components/dev/PulseStrip";
import { TicketDetailDrawer } from "@/pages/dev/TicketDetailDrawer";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  formatTicketDate,
  LABEL_PILL_CLASS,
  PRIORITY_PILL_CLASS,
  ticketErrorDetail,
} from "@/components/dev/ticketUtils";
import type { TicketPriority } from "@/types/devTickets";
import {
  TICKET_PRIORITY_LABEL,
  TICKET_PRIORITY_ORDER,
  TICKET_TYPE_LABEL,
} from "@/types/devTickets";

const INITIAL_LIMIT = 20;
const MAX_LIMIT = 100;

/**
 * Boss "Now & Next" Overview (admin sub-tab inside /dev/backlog):
 *   - Pulse & Resolved Time Breakdown
 *   - Working On Right Now (under_dev with Expected by dates)
 *   - Up Next Queue (reorderable with click-to-cycle priority)
 *   - Pending Review & Clarification Needed
 *   - Recently Resolved
 */
export function AdminTrackerTab() {
  const qc = useQueryClient();
  const toast = useToast();
  const [limit, setLimit] = useState(INITIAL_LIMIT);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  const trackerQuery = useQuery({
    queryKey: ["dev-tickets", "admin-tracker", limit],
    queryFn: () => getDevAdminTrackerApi(limit),
    refetchInterval: 60_000,
  });

  const reorderMut = useMutation({
    mutationFn: (ids: string[]) => reorderDevQueueApi(ids),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["dev-tickets"] }),
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not reorder the queue")),
  });

  const priorityMut = useMutation({
    mutationFn: ({ id, priority }: { id: string; priority: TicketPriority }) =>
      updateDevTicketApi(id, { priority }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["dev-tickets"] }),
    onError: (e) => toast.error(ticketErrorDetail(e, "Could not update priority")),
  });

  const data = trackerQuery.data;
  const underDevItems = data?.under_dev?.items ?? [];
  const queueItems = data?.queue?.items ?? [];
  const reviewItems = data?.pending_review?.items ?? [];
  const clarificationItems = data?.clarification_needed?.items ?? [];
  const resolvedItems = data?.resolved?.items ?? [];

  const moveQueue = (index: number, delta: -1 | 1) => {
    const swap = index + delta;
    if (swap < 0 || swap >= queueItems.length) return;
    const ids = queueItems.map((q) => q.id);
    [ids[index], ids[swap]] = [ids[swap], ids[index]];
    reorderMut.mutate(ids);
  };

  const cyclePriority = (id: string, current: TicketPriority) => {
    const idx = TICKET_PRIORITY_ORDER.indexOf(current);
    const next = TICKET_PRIORITY_ORDER[(idx + 1) % TICKET_PRIORITY_ORDER.length];
    priorityMut.mutate({ id, priority: next });
  };

  const loadMore = () => setLimit((c) => Math.min(c + INITIAL_LIMIT, MAX_LIMIT));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-foreground">Overview</h2>
        <button
          type="button"
          onClick={() => void trackerQuery.refetch()}
          disabled={trackerQuery.isFetching}
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground hover:border-primary disabled:opacity-50"
        >
          <RefreshCw size={13} className={trackerQuery.isFetching ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <PulseStrip developerId={undefined} />

      {trackerQuery.isLoading && !data ? (
        <Spinner className="py-16" />
      ) : trackerQuery.isError ? (
        <div className="rounded-[10px] border border-rose-500/40 px-4 py-3 text-sm text-rose-600 dark:text-rose-400">
          <p>{ticketErrorDetail(trackerQuery.error, "Could not load overview.")}</p>
          <button
            type="button"
            onClick={() => void trackerQuery.refetch()}
            className="mt-2 text-xs font-semibold underline"
          >
            Try again
          </button>
        </div>
      ) : (
        <>
          {/* Working On Right Now */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Working On Right Now
              </h3>
              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                {data?.under_dev?.total ?? 0}
              </span>
            </div>
            {underDevItems.length === 0 ? (
              <p className="rounded-[10px] border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                Nothing currently in progress.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {underDevItems.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTicketId(t.id)}
                    className="flex flex-col gap-2 rounded-[10px] border-2 border-border bg-[var(--sp-card-bg)] p-4 text-left transition-colors hover:border-primary"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                          {t.ticket_number}
                        </span>
                        <span
                          className={cn(
                            "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide",
                            PRIORITY_PILL_CLASS[t.priority],
                          )}
                        >
                          {TICKET_PRIORITY_LABEL[t.priority]}
                        </span>
                      </div>
                      <span
                        className={cn(
                          "text-xs font-semibold tabular-nums",
                          t.expected_date ? "text-affair dark:text-primary" : "text-muted-foreground",
                        )}
                      >
                        {t.expected_date
                          ? `Expected by ${formatTicketDate(t.expected_date)}`
                          : "No ETA set"}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-foreground">{t.title}</p>
                    {t.labels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {t.labels.map((label) => (
                          <span key={label} className={LABEL_PILL_CLASS}>
                            {label}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{t.reporter_name}</span>
                      {t.doc_link_count > 0 && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <FileText size={12} /> {t.doc_link_count}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Up Next Queue + Needs Action */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="flex flex-col gap-3 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  Up Next Queue
                </h3>
                <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                  {data?.queue?.total ?? 0}
                </span>
              </div>
              {queueItems.length === 0 ? (
                <p className="rounded-[10px] border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                  Queue is empty.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {queueItems.map((q, idx) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-3 rounded-[10px] border-2 border-border bg-[var(--sp-card-bg)] p-3.5"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="pt-0.5 font-mono text-xs font-bold tabular-nums text-muted-foreground">
                          #{idx + 1}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                              {q.ticket_number}
                            </span>
                            <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold uppercase text-muted-foreground">
                              {TICKET_TYPE_LABEL[q.type]}
                            </span>
                            <button
                              type="button"
                              disabled={priorityMut.isPending}
                              onClick={() => cyclePriority(q.id, q.priority)}
                              title="Click to cycle priority"
                              className={cn(
                                "rounded-[10px] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide transition-opacity hover:opacity-80 disabled:opacity-50",
                                PRIORITY_PILL_CLASS[q.priority],
                              )}
                            >
                              {TICKET_PRIORITY_LABEL[q.priority]}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedTicketId(q.id)}
                            className="text-left text-sm font-semibold text-foreground hover:underline"
                          >
                            {q.title}
                          </button>
                          {q.labels.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {q.labels.map((label) => (
                                <span key={label} className={LABEL_PILL_CLASS}>
                                  {label}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
                            <span>{q.reporter_name}</span>
                            {q.expected_date && (
                              <span className="font-semibold text-affair dark:text-primary">
                                Expected by {formatTicketDate(q.expected_date)}
                              </span>
                            )}
                            {q.needed_by_date && (
                              <span>Needed by {formatTicketDate(q.needed_by_date)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={reorderMut.isPending || idx === 0}
                          onClick={() => moveQueue(idx, -1)}
                          aria-label="Move up in queue"
                          className="rounded-[10px] border border-border p-1.5 text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={reorderMut.isPending || idx === queueItems.length - 1}
                          onClick={() => moveQueue(idx, 1)}
                          aria-label="Move down in queue"
                          className="rounded-[10px] border border-border p-1.5 text-muted-foreground transition-colors hover:border-primary hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {data?.queue?.has_more && (
                    <button
                      type="button"
                      onClick={loadMore}
                      className="h-9 rounded-[10px] border border-border text-xs font-semibold text-foreground hover:border-primary"
                    >
                      Load more
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-5 lg:col-span-5">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Pending Review
                  </h3>
                  <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                    {data?.pending_review?.total ?? 0}
                  </span>
                </div>
                {reviewItems.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
                    No tickets waiting for review.
                  </p>
                ) : (
                  reviewItems.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      className="flex w-full flex-col gap-2 rounded-[10px] border-2 border-affair bg-[var(--sp-card-bg)] p-3.5 text-left transition-colors hover:border-primary"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                          {t.ticket_number}
                        </span>
                        <span className="rounded-[10px] border border-affair px-2 py-0.5 text-xs font-semibold text-affair dark:border-primary dark:text-primary">
                          Pending Review
                        </span>
                      </div>
                      <span className="text-sm font-semibold text-foreground">{t.title}</span>
                      {t.doc_link_count > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
                          <FileText size={12} /> {t.doc_link_count} linked doc
                          {t.doc_link_count === 1 ? "" : "s"}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Clarification Needed
                  </h3>
                  <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                    {data?.clarification_needed?.total ?? 0}
                  </span>
                </div>
                {clarificationItems.length === 0 ? (
                  <p className="rounded-[10px] border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">
                    No tickets waiting on clarification.
                  </p>
                ) : (
                  clarificationItems.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      className="flex w-full flex-col gap-2 rounded-[10px] border-2 border-border bg-[var(--sp-card-bg)] p-3.5 text-left transition-colors hover:border-primary"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                          {t.ticket_number}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {t.reporter_name}
                        </span>
                      </div>
                      <span className="text-sm font-semibold text-foreground">{t.title}</span>
                    </button>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Recently Resolved */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                Recently Resolved
              </h3>
              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                {data?.resolved?.total ?? 0}
              </span>
            </div>
            {resolvedItems.length === 0 ? (
              <p className="rounded-[10px] border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                No recently resolved tickets.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {resolvedItems.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTicketId(t.id)}
                    className="flex flex-col gap-1.5 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3.5 text-left transition-colors hover:border-primary"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                        {t.ticket_number}
                      </span>
                      {t.resolved_at && (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {formatTicketDate(t.resolved_at)}
                        </span>
                      )}
                    </div>
                    <span className="text-sm font-semibold text-foreground">{t.title}</span>
                    {t.doc_link_count > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-affair dark:text-primary">
                        <FileText size={12} /> {t.doc_link_count} doc
                        {t.doc_link_count === 1 ? "" : "s"}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            {data?.resolved?.has_more && (
              <button
                type="button"
                onClick={loadMore}
                className="h-9 self-start rounded-[10px] border border-border px-4 text-xs font-semibold text-foreground hover:border-primary"
              >
                Load more
              </button>
            )}
          </section>
        </>
      )}

      <TicketDetailDrawer
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onDeleted={() => setSelectedTicketId(null)}
      />
    </div>
  );
}
