import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, LifeBuoy, Lightbulb, MessageSquarePlus, Ticket } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { getDevUnreadSummaryApi } from "@/api/devTickets";
import { CreateTicketModal } from "@/components/dev/CreateTicketModal";
import type { TicketType } from "@/types/devTickets";

/**
 * Cross-shell technical ticketing launcher (one icon, next to
 * TutorialLauncherMenu): Report a Problem (all roles), Request a Feature
 * (operations + admin), My Tickets (all roles, with unread count).
 */
export function TicketLauncherMenu({
  compact = false,
  align = "right",
  side = "bottom",
}: {
  compact?: boolean;
  align?: "left" | "right";
  side?: "top" | "bottom";
}) {
  const { user, roles } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [modalType, setModalType] = useState<TicketType | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const canRequestFeature =
    roles.some((r) => r !== "student" && r !== "observer" && r !== "developer") ||
    roles.includes("admin") ||
    roles.includes("operations");

  const { data: unread } = useQuery({
    queryKey: ["dev-tickets", "unread-summary"],
    queryFn: getDevUnreadSummaryApi,
    enabled: !!user,
    staleTime: 20_000,
    refetchInterval: 60_000,
  });

  const unreadTotal = (unread?.my_tickets_unread ?? 0) + (unread?.board_unread ?? 0);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const openModal = (type: TicketType) => {
    setOpen(false);
    setModalType(type);
  };

  const goMyTickets = () => {
    setOpen(false);
    void navigate({ to: "/my-tickets", search: {} as never });
  };

  if (!user) return null;

  return (
    <div ref={ref} className="relative" data-tour="portal-ticket-launcher">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Support and tickets"
        title="Support & tickets"
        className={cn(
          "relative inline-flex items-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors",
          compact
            ? "px-2.5 py-2.5 text-sp-muted hover:bg-sp-high hover:text-sp-ink"
            : "border border-border/60 bg-background/40 px-3 py-2 text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
        )}
      >
        <LifeBuoy
          size={compact ? 19 : 15}
          className={compact ? "text-sp-cta dark:text-sp-accent" : "text-primary"}
        />
        {!compact && <span>Support</span>}
        {unreadTotal > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold tabular-nums text-primary-foreground">
            {unreadTotal > 9 ? "9+" : unreadTotal}
          </span>
        )}
      </button>

      {open && (
        <div
          className={cn(
            "z-50 overflow-hidden rounded-[10px] border border-border bg-popover text-popover-foreground shadow-2xl",
            "fixed inset-x-3 sm:absolute sm:inset-x-auto sm:w-72",
            align === "left" ? "sm:left-0" : "sm:right-0",
            side === "top"
              ? "bottom-24 sm:bottom-full sm:mb-2"
              : "top-16 sm:top-full sm:mt-2",
          )}
        >
          <div className="border-b border-border px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">Support</p>
          </div>
          <div className="p-2">
            <button
              type="button"
              onClick={() => openModal("problem")}
              className="flex w-full items-start justify-between gap-2 rounded-[10px] px-3 py-2.5 text-left transition-colors hover:bg-muted/70"
            >
              <div>
                <p className="text-xs font-semibold text-foreground">Report a Problem</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Something is broken or not working as expected.
                </p>
              </div>
              <MessageSquarePlus className="mt-0.5 size-4 shrink-0 text-primary" />
            </button>

            {canRequestFeature && (
              <button
                type="button"
                onClick={() => openModal("feature")}
                className="flex w-full items-start justify-between gap-2 rounded-[10px] px-3 py-2.5 text-left transition-colors hover:bg-muted/70"
              >
                <div>
                  <p className="text-xs font-semibold text-foreground">Request a Feature</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Ask for a new capability or improvement.
                  </p>
                </div>
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" />
              </button>
            )}

            <button
              type="button"
              onClick={goMyTickets}
              className="flex w-full items-center justify-between gap-2 rounded-[10px] px-3 py-2.5 text-left transition-colors hover:bg-muted/70"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <Ticket size={14} className="text-primary" />
                My Tickets
              </span>
              {(unread?.my_tickets_unread ?? 0) > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground">
                  {unread!.my_tickets_unread > 99 ? "99+" : unread!.my_tickets_unread}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void navigate({ to: "/docs", search: {} as never });
              }}
              className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-muted/70"
            >
              <BookOpen size={14} className="text-primary" />
              Documentation
            </button>
          </div>
        </div>
      )}

      <CreateTicketModal
        open={modalType !== null}
        defaultType={modalType ?? "problem"}
        onClose={() => setModalType(null)}
        onCreated={(ticket) => {
          void qc.invalidateQueries({ queryKey: ["dev-tickets"] });
          void navigate({
            to: "/my-tickets",
            search: { ticket: ticket.id } as never,
          });
        }}
      />
    </div>
  );
}
