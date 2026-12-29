import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, X } from "lucide-react";
import {
  decideAssignmentRequestApi,
  listCompetingRequestsApi,
  type CompetingRequest,
} from "@/api/sales";
import { UserProfileModal } from "@/components/UserProfileModal";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import { formatAed, formatShortDate } from "./common";

export function CompetingRequestsModal({
  leadId,
  orgName,
  onClose,
}: {
  leadId: string;
  orgName: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const reqsQuery = useQuery({
    queryKey: ["sales", "admin", "lead-requests", leadId],
    queryFn: () => listCompetingRequestsApi(leadId),
  });

  const decideMut = useMutation({
    mutationFn: ({ assignmentId, approve }: { assignmentId: string; approve: boolean }) =>
      decideAssignmentRequestApi(assignmentId, {
        approve,
        reason: notes[assignmentId]?.trim() || undefined,
      }),
    onSuccess: async (_, vars) => {
      await qc.invalidateQueries({ queryKey: ["sales"] });
      toast.success(
        vars.approve
          ? "Assigned to partner (email + notification sent)"
          : "Request declined (email + notification sent)",
      );
      if (vars.approve) {
        onClose();
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const items: CompetingRequest[] = reqsQuery.data ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-[10px] border border-border bg-card p-6 flex flex-col gap-5 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-display text-lg font-bold">Requests — {orgName}</h3>
            <span className="text-xs text-muted-foreground">
              Approving one partner sends email + notification and voids competing requests.
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-border cursor-pointer hover:bg-secondary"
          >
            <X size={15} />
          </button>
        </div>

        {reqsQuery.isLoading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <EmptyState title="No pending requests for this lead" />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {items.map((r) => (
              <div
                key={r.assignment_id}
                className="rounded-[10px] border border-border bg-background p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => setProfileUserId(r.partner_user_id)}
                      className="group inline-flex items-center gap-1.5 text-sm font-bold text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                    >
                      <span>{r.partner_name}</span>
                      <ExternalLink
                        size={12}
                        className="text-muted-foreground group-hover:text-primary shrink-0"
                      />
                    </button>
                    <span className="text-xs text-muted-foreground">
                      {r.partner_country || r.partner_email}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatShortDate(r.created_at)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border">
                  <div>
                    <span className="text-muted-foreground block">Track</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {r.track_label} ({r.commission_rate_pct}%)
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Active Cap</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {r.active_assignments} / {r.effective_cap}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Deals Won</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {r.won_count}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Commissions</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatAed(r.collected_commissions_aed)}
                    </span>
                  </div>
                </div>

                <div className="rounded-[10px] border border-border bg-card p-3 flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Request Note
                  </span>
                  <p className="text-xs text-foreground whitespace-pre-wrap">
                    {r.request_note || "No note provided."}
                  </p>
                </div>

                <input
                  type="text"
                  value={notes[r.assignment_id] ?? ""}
                  onChange={(e) =>
                    setNotes((prev) => ({ ...prev, [r.assignment_id]: e.target.value }))
                  }
                  placeholder="Optional message for partner..."
                  className="h-9 px-3 rounded-[10px] border border-border bg-card text-xs text-foreground placeholder:text-muted-foreground"
                />

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({ assignmentId: r.assignment_id, approve: false })
                    }
                    className="h-8 px-3 rounded-[10px] border border-rose-600/50 bg-transparent text-rose-700 dark:text-rose-400 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={decideMut.isPending}
                    onClick={() =>
                      decideMut.mutate({ assignmentId: r.assignment_id, approve: true })
                    }
                    className="h-8 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Assign
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {profileUserId && (
        <UserProfileModal userId={profileUserId} onClose={() => setProfileUserId(null)} />
      )}
    </div>
  );
}
