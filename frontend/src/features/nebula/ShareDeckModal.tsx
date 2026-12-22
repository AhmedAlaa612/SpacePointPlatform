import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { updateNebulaDeckShareApi } from "@/api/nebula";
import { useToast } from "@/components/ui/toast";
import type { NebulaDeckSummary } from "@/types/nebula";
import { getErrorMessage } from "@/lib/utils";

export function ShareDeckModal({
  deck,
  onClose,
  onUpdated,
}: {
  deck: NebulaDeckSummary | null;
  onClose: () => void;
  onUpdated: (updated: NebulaDeckSummary) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const copyLink = async (url: string, label: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        if (!ok) throw new Error("Copy failed");
      }
      toast.success(`Copied ${label}`);
    } catch {
      toast.error("Could not copy link — please copy it manually");
    }
  };

  const shareMut = useMutation({
    mutationFn: (payload: {
      deckId: string;
      team_access?: "org_members" | "managers_only" | "private";
      public_share_enabled?: boolean;
      student_access_enabled?: boolean;
      rotate_public_token?: boolean;
    }) =>
      updateNebulaDeckShareApi(payload.deckId, {
        team_access: payload.team_access,
        public_share_enabled: payload.public_share_enabled,
        student_access_enabled: payload.student_access_enabled,
        rotate_public_token: payload.rotate_public_token,
      }),
    onSuccess: (updated) => {
      onUpdated(updated);
      qc.invalidateQueries({ queryKey: ["nebula-decks"] });
      qc.invalidateQueries({ queryKey: ["nebula-deck", updated.id] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (!deck) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[10px] bg-card border border-border p-5 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Share — {deck.title}</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          <div className="p-3 rounded-[10px] border border-border bg-background space-y-2">
            <div className="font-semibold">Team Collaboration (Signed In)</div>
            <select
              value={deck.team_access}
              onChange={(e) =>
                shareMut.mutate({
                  deckId: deck.id,
                  team_access: e.target.value as "org_members" | "managers_only" | "private",
                })
              }
              className="w-full h-9 px-2.5"
            >
              <option value="private">Private (only me &amp; assigned sessions)</option>
              <option value="managers_only">Managers only</option>
              <option value="org_members">Shared with team (all workspace members can view)</option>
            </select>
          </div>

          <div className="p-3 rounded-[10px] border border-border bg-background flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold">Presenter View (Signed In)</div>
              <div className="font-mono text-muted-foreground mt-0.5 break-all">
                {origin}/nebula/{deck.id}/present
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                void copyLink(`${origin}/nebula/${deck.id}/present`, "presenter link");
              }}
              className="px-2.5 py-1.5 rounded-[10px] border border-border bg-card shrink-0"
            >
              Copy
            </button>
          </div>

          <div className="p-3 rounded-[10px] border border-border bg-background space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Public Read-Only Link (No Account)</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deck.public_share_enabled}
                  onChange={(e) =>
                    shareMut.mutate({
                      deckId: deck.id,
                      public_share_enabled: e.target.checked,
                    })
                  }
                  className="accent-primary"
                />
                <span>Enabled</span>
              </label>
            </div>
            {deck.public_share_enabled && deck.public_share_token && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-muted-foreground break-all">
                  {origin}/nebula/view/{deck.public_share_token}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void copyLink(
                      `${origin}/nebula/view/${deck.public_share_token}`,
                      "public link",
                    );
                  }}
                  className="px-2.5 py-1 rounded-[10px] border border-border bg-card shrink-0"
                >
                  Copy
                </button>
              </div>
            )}
          </div>

          <div className="p-3 rounded-[10px] border border-border bg-background space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Student Read-Only (/learn)</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deck.student_access_enabled}
                  onChange={(e) =>
                    shareMut.mutate({
                      deckId: deck.id,
                      student_access_enabled: e.target.checked,
                    })
                  }
                  className="accent-primary"
                />
                <span>Enabled</span>
              </label>
            </div>
            {deck.student_access_enabled && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-muted-foreground break-all">
                  {origin}/learn/decks/{deck.id}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void copyLink(`${origin}/learn/decks/${deck.id}`, "student link");
                  }}
                  className="px-2.5 py-1 rounded-[10px] border border-border bg-card shrink-0"
                >
                  Copy
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
