import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Columns3,
  FileText,
  List,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/primitives";
import { SubNavTabs } from "@/components/ui/SubNavTabs";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";
import {
  createDevStickyNoteApi,
  getDevBoardApi,
  getDevTicketsPagedApi,
  reorderDevQueueApi,
} from "@/api/devTickets";
import type {
  DevBoardFilters,
  DevStickyNote,
  DevTicketCard,
  TicketStatus,
  TicketType,
} from "@/types/devTickets";
import {
  TICKET_STATUS_LABEL,
  TICKET_STATUS_ORDER,
  TICKET_TYPE_LABEL,
} from "@/types/devTickets";
import { TicketCard } from "@/components/dev/TicketCard";
import { AdminTrackerTab } from "@/components/dev/AdminTrackerTab";
import {
  DevStickyNotesStrip,
  STICKY_COLOR_ORDER,
} from "@/components/dev/DevStickyNotesStrip";
import { PulseStrip } from "@/components/dev/PulseStrip";
import { CreateTicketModal } from "@/components/dev/CreateTicketModal";
import { TicketDetailDrawer } from "@/pages/dev/TicketDetailDrawer";
import {
  formatTicketDate,
  formatTicketDateTime,
  LABEL_PILL_CLASS,
} from "@/components/dev/ticketUtils";

type Scope = "all" | "mine";

const SCOPE_LABEL: Record<Scope, string> = {
  all: "All tickets",
  mine: "Reported by me",
};

const COLUMN_INITIAL = 20;

export default function DevBacklog() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { ticket?: string };

  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [backlogSection, setBacklogSection] = useState<
    "submitted" | "work" | "admin-tracker"
  >("work");
  const [searchText, setSearchText] = useState("");
  const debouncedSearch = useDebouncedValue(searchText, 250);
  const [scope, setScope] = useState<Scope>("all");
  const [typeFilter, setTypeFilter] = useState<TicketType | "">("");
  const [statusFilter, setStatusFilter] = useState<TicketStatus | "">("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [createOpen, setCreateOpen] = useState(false);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);
  const [columnLimits, setColumnLimits] = useState<Record<TicketStatus, number>>(
    () =>
      TICKET_STATUS_ORDER.reduce(
        (acc, s) => ({ ...acc, [s]: COLUMN_INITIAL }),
        {} as Record<TicketStatus, number>,
      ),
  );
  const [movingQueue, setMovingQueue] = useState(false);

  const isAdmin = user?.roles.includes("admin") ?? false;
  const selectedTicketId = search.ticket ?? null;

  useEffect(() => {
    if (!isAdmin && backlogSection === "admin-tracker") {
      setBacklogSection("work");
    }
  }, [isAdmin, backlogSection]);

  const setSelectedTicket = (id: string | null) => {
    void navigate({
      to: "/dev/backlog",
      search: (id ? { ticket: id } : {}) as never,
      replace: true,
    });
  };

  const boardColumnLimit = useMemo(
    () => Math.max(...TICKET_STATUS_ORDER.map((s) => columnLimits[s])),
    [columnLimits],
  );

  const filters: DevBoardFilters = useMemo(
    () => ({
      scope,
      type: typeFilter || undefined,
      q: debouncedSearch.trim() || undefined,
    }),
    [scope, typeFilter, debouncedSearch],
  );

  const listFilters: DevBoardFilters = useMemo(
    () => ({
      ...filters,
      status:
        backlogSection === "submitted" ? "submitted" : statusFilter || undefined,
      exclude_status:
        backlogSection === "work" && !statusFilter ? "submitted" : undefined,
    }),
    [filters, statusFilter, backlogSection],
  );

  useEffect(() => {
    setPage(1);
  }, [scope, typeFilter, statusFilter, viewMode, debouncedSearch, backlogSection]);

  const boardQuery = useQuery({
    queryKey: ["dev-tickets", "board", filters, boardColumnLimit],
    queryFn: () => getDevBoardApi({ ...filters, column_limit: boardColumnLimit }),
    enabled: viewMode === "board" && backlogSection !== "admin-tracker",
  });

  const pagedQuery = useQuery({
    queryKey: ["dev-tickets", "paged", listFilters, page, pageSize],
    queryFn: () =>
      getDevTicketsPagedApi({ ...listFilters, page, page_size: pageSize }),
    enabled: viewMode === "list" && backlogSection !== "admin-tracker",
    placeholderData: keepPreviousData,
  });

  const reorderMut = useMutation({
    mutationFn: (ids: string[]) => reorderDevQueueApi(ids),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
    },
    onError: (e) => {
      toast.error(
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
          "Could not reorder the queue",
      );
    },
  });

  const addStickyMut = useMutation({
    mutationFn: () => {
      const existing =
        qc.getQueryData<DevStickyNote[]>(["dev-tickets", "sticky-notes"]) ?? [];
      const nextColor = STICKY_COLOR_ORDER[existing.length % STICKY_COLOR_ORDER.length];
      return createDevStickyNoteApi({ body: "", color: nextColor });
    },
    onSuccess: (created) => {
      qc.setQueryData<DevStickyNote[]>(["dev-tickets", "sticky-notes"], (prev = []) => [
        ...prev,
        created,
      ]);
      setFocusNoteId(created.id);
    },
    onError: (e) => {
      toast.error(
        (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
          "Could not attach sticky note",
      );
    },
  });

  const boardColumns = boardQuery.data?.columns ?? [];
  const queueColumn = boardColumns.find((c) => c.status === "queue");
  const queueItems = queueColumn?.items ?? [];

  const moveQueue = (ticketId: string, direction: -1 | 1) => {
    const loadedQueue = queueItems.map((t) => t.id);
    const idx = loadedQueue.indexOf(ticketId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= loadedQueue.length) return;
    const next = [...loadedQueue];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    setMovingQueue(true);
    reorderMut.mutate(next, {
      onSettled: () => setMovingQueue(false),
    });
  };

  const activeBoard = boardQuery.data;
  const isLoadingBoard = boardQuery.isLoading;
  const isLoadingList = pagedQuery.isLoading && !pagedQuery.data;

  const selectClass =
    "h-8 w-auto shrink-0 rounded-[10px] border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
          Dev Backlog
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={addStickyMut.isPending}
            onClick={() => addStickyMut.mutate()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary disabled:opacity-50"
          >
            <Plus size={14} /> Note
          </button>
          <Link
            to="/docs"
            search={{} as never}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary"
          >
            Documentation
          </Link>
          <Link
            to="/my-tickets"
            search={{} as never}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary"
          >
            My Tickets
          </Link>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <Plus size={14} /> New Ticket
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-0">
        <SubNavTabs
          tabs={
            isAdmin
              ? [
                  { key: "submitted" as const, label: "Submitted" },
                  { key: "work" as const, label: "Work Board" },
                  { key: "admin-tracker" as const, label: "Overview" },
                ]
              : [
                  { key: "submitted" as const, label: "Submitted" },
                  { key: "work" as const, label: "Work Board" },
                ]
          }
          active={backlogSection}
          onChange={(section) => {
            setBacklogSection(section);
            if (section === "work" && statusFilter === "submitted") {
              setStatusFilter("");
            }
          }}
        />
        <DevStickyNotesStrip
          focusNoteId={focusNoteId}
          onFocusedNote={() => setFocusNoteId(null)}
        />
      </div>

      {isAdmin && backlogSection === "admin-tracker" && <AdminTrackerTab />}
      {backlogSection !== "admin-tracker" && (
        <>
      <PulseStrip
        developerId={undefined}
        onUnderDevClick={() => {
          setBacklogSection("work");
          setStatusFilter("under_dev");
          setViewMode("list");
        }}
      />

      {/* Toolbar — one compact row */}
      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
        <div className="relative min-w-[150px] flex-1">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search ticket #, title, reporter"
            aria-label="Search tickets"
            className="h-8 w-full rounded-[10px] border border-border bg-background pl-7 pr-2.5 text-[11px] text-foreground outline-none focus:border-primary"
          />
        </div>

        <select
          value={scope}
          onChange={(e) => setScope(e.target.value as Scope)}
          aria-label="Ticket scope"
          className={selectClass}
        >
          {(Object.keys(SCOPE_LABEL) as Scope[]).map((s) => (
            <option key={s} value={s}>
              {SCOPE_LABEL[s]}
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as TicketType | "")}
          aria-label="Ticket type"
          className={selectClass}
        >
          <option value="">All types</option>
          <option value="problem">Problem</option>
          <option value="feature">Feature</option>
          <option value="task">Task</option>
        </select>

        {viewMode === "list" && backlogSection === "work" && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TicketStatus | "")}
            aria-label="Ticket status"
            className={selectClass}
          >
            <option value="">All statuses</option>
            {TICKET_STATUS_ORDER.filter((s) => s !== "submitted").map((s) => (
              <option key={s} value={s}>
                {TICKET_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        )}

        <div className="ml-auto inline-flex shrink-0 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("board")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold transition-colors",
              viewMode === "board"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Columns3 size={12} /> Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode("list")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2 text-[11px] font-semibold transition-colors",
              viewMode === "list"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <List size={12} /> List
          </button>
        </div>
      </div>

      {/* Board */}
      {viewMode === "board" && (
        <>
          {isLoadingBoard && <Spinner className="py-16" />}
          {boardQuery.isError && (
            <p className="rounded-[10px] border border-rose-500/50 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">
              Could not load the backlog board.
            </p>
          )}
          {activeBoard && (
            <div
              className={cn(
                "grid grid-cols-1 items-start gap-4",
                backlogSection === "submitted"
                  ? "xl:grid-cols-1"
                  : "md:grid-cols-2 xl:grid-cols-4",
              )}
            >
              {(backlogSection === "submitted"
                ? (["submitted"] as TicketStatus[])
                : TICKET_STATUS_ORDER.filter((status) => status !== "submitted")
              ).map((status) => {
                const col = activeBoard.columns.find((c) => c.status === status);
                const items = col?.items ?? [];
                const total = col?.total ?? 0;
                const visible = items.slice(0, columnLimits[status]);
                const hasMore =
                  items.length > visible.length || (col?.has_more ?? false);
                return (
                  <div
                    key={status}
                    className="flex min-h-[320px] flex-col gap-3 rounded-[10px] border border-border bg-[var(--sp-card-bg)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border px-1 pb-2">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
                        {TICKET_STATUS_LABEL[status]}
                      </h2>
                      <span className="rounded-[10px] border border-border px-2 py-0.5 text-[11px] font-bold tabular-nums text-muted-foreground">
                        {total}
                      </span>
                    </div>

                    {visible.length === 0 ? (
                      <div className="flex flex-1 items-center justify-center py-10 text-xs text-muted-foreground">
                        No tickets
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        {visible.map((ticket: DevTicketCard, idx: number) => (
                          <TicketCard
                            key={ticket.id}
                            ticket={ticket}
                            onOpen={() => setSelectedTicket(ticket.id)}
                            queueIndex={status === "queue" ? idx : undefined}
                            queueLength={status === "queue" ? visible.length : undefined}
                            onMoveQueue={
                              status === "queue"
                                ? (dir) => moveQueue(ticket.id, dir)
                                : undefined
                            }
                            moving={movingQueue || reorderMut.isPending}
                          />
                        ))}
                      </div>
                    )}

                    {hasMore && (
                      <button
                        type="button"
                        onClick={() =>
                          setColumnLimits((prev) => ({
                            ...prev,
                            [status]: prev[status] + COLUMN_INITIAL,
                          }))
                        }
                        className="h-8 rounded-[10px] border border-border text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                      >
                        Load more ({total - visible.length} remaining)
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* List */}
      {viewMode === "list" && (
        <>
          {isLoadingList && <Spinner className="py-16" />}
          {pagedQuery.isError && (
            <p className="rounded-[10px] border border-rose-500/50 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">
              Could not load tickets.
            </p>
          )}
          {pagedQuery.data && (
            <div className="flex flex-col gap-2">
              <div className="hidden grid-cols-[110px_90px_90px_1fr_160px_120px_140px] gap-3 border-b border-border px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground lg:grid">
                <span>Ticket</span>
                <span>Type</span>
                <span>Status</span>
                <span>Title</span>
                <span>Reporter</span>
                <span>Expected by</span>
                <span>Updated</span>
              </div>
              {pagedQuery.data.items.length === 0 ? (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  No tickets match these filters.
                </p>
              ) : (
                pagedQuery.data.items.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTicket(t.id)}
                    className={cn(
                      "grid grid-cols-1 gap-2 rounded-[10px] border-2 bg-transparent px-3 py-2.5 text-left text-xs transition-colors hover:border-primary lg:grid-cols-[110px_90px_90px_1fr_160px_120px_140px] lg:items-center lg:gap-3",
                      t.status === "under_review" && t.review_state === "changes_required"
                        ? "border-rose-500 ring-1 ring-rose-500/30"
                        : t.status === "under_review" && t.review_state === "approved"
                          ? "border-green-600 ring-1 ring-green-600/30"
                          : t.status === "under_review"
                            ? "border-affair ring-1 ring-affair/30"
                            : "border-[var(--sp-control-border-color)]",
                    )}
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-muted-foreground">
                      {t.ticket_number}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {TICKET_TYPE_LABEL[t.type]}
                    </span>
                    <span className="text-[11px] text-foreground">
                      {TICKET_STATUS_LABEL[t.status]}
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      {t.title}
                      {t.unread_comment_count > 0 && (
                        <span className="ml-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 align-middle text-[10px] font-bold tabular-nums text-primary-foreground">
                          {t.unread_comment_count > 99 ? "99+" : t.unread_comment_count}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>{t.reporter_name}</span>
                    </span>
                    <span
                      className={cn(
                        "text-[11px] tabular-nums",
                        t.expected_date
                          ? "font-semibold text-primary"
                          : "text-muted-foreground",
                      )}
                    >
                      <span className="lg:hidden">Expected by </span>
                      {t.expected_date ? formatTicketDate(t.expected_date) : "Not set"}
                    </span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {formatTicketDateTime(t.last_activity_at)}
                    </span>
                    <span className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground tabular-nums lg:col-span-7">
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare size={12} /> {t.comment_count}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Paperclip size={12} /> {t.attachment_count}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <FileText size={12} /> {t.doc_link_count}
                      </span>
                      {t.labels.map((l) => (
                        <span key={l} className={LABEL_PILL_CLASS}>
                          {l}
                        </span>
                      ))}
                      {t.needed_by_date && (
                        <span>Needed by {formatTicketDate(t.needed_by_date)}</span>
                      )}
                    </span>
                  </button>
                ))
              )}
              <PaginationBar
                page={page}
                pageSize={pageSize}
                total={pagedQuery.data.total}
                totalPages={pagedQuery.data.total_pages}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(1);
                }}
                itemLabel="tickets"
                isFetching={pagedQuery.isFetching}
              />
            </div>
          )}
        </>
      )}
        </>
      )}

      <CreateTicketModal
        open={createOpen}
        defaultType="task"
        onClose={() => setCreateOpen(false)}
        onCreated={(ticket) => {
          void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
          setSelectedTicket(ticket.id);
        }}
      />

      <TicketDetailDrawer
        ticketId={selectedTicketId}
        onClose={() => setSelectedTicket(null)}
        onDeleted={() => setSelectedTicket(null)}
      />
    </div>
  );
}
