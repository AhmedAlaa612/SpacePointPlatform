import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Copy, Lock, Play, Plus, Presentation, Trash2, X } from "lucide-react";
import {
  attachNebulaDeckApi,
  deleteNebulaAttachmentApi,
  duplicateNebulaDeckApi,
  listNebulaDecksPagedApi,
  listSessionPresentationsApi,
} from "@/api/nebula";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";

export function SessionPresentationsPanel({
  sessionId,
  readOnly = false,
}: {
  sessionId: string;
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [attachOpen, setAttachOpen] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState("");

  const listQuery = useQuery({
    queryKey: ["session-presentations", sessionId],
    queryFn: () => listSessionPresentationsApi(sessionId),
  });

  const decksQuery = useQuery({
    queryKey: ["nebula-decks-picker"],
    queryFn: () => listNebulaDecksPagedApi({ page: 1, page_size: 100, scope: "all" }),
    enabled: attachOpen,
  });

  const attachMut = useMutation({
    mutationFn: () =>
      attachNebulaDeckApi({
        deck_id: selectedDeckId,
        scope_type: "session",
        session_id: sessionId,
        instructor_access: "editable",
      }),
    onSuccess: () => {
      setAttachOpen(false);
      setSelectedDeckId("");
      qc.invalidateQueries({ queryKey: ["session-presentations", sessionId] });
      toast.success("Presentation attached to session");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const dupMut = useMutation({
    mutationFn: (deckId: string) =>
      duplicateNebulaDeckApi(deckId, { attach_session_id: sessionId }),
    onSuccess: (copy) => {
      qc.invalidateQueries({ queryKey: ["session-presentations", sessionId] });
      toast.success("Created editable copy for this session");
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: copy.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const items = listQuery.data ?? [];

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Presentation className="w-4 h-4 text-primary" />
            <span className="tabular-nums">Presentations ({items.length})</span>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setAttachOpen(true)}
              className="h-8 px-3 inline-flex items-center gap-1 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
            >
              <Plus className="w-3.5 h-3.5" /> Attach
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">No presentations attached to this session yet.</p>
        ) : (
          <div className="space-y-2">
            {items.map((att) => (
              <div
                key={att.id}
                className="p-3 rounded-[10px] border border-border bg-background flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-medium text-foreground">{att.deck.title}</div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-[10px] border border-border bg-card text-muted-foreground">
                      {att.scope_label}
                    </span>
                    <span className="px-2 py-0.5 rounded-[10px] border border-border bg-card text-muted-foreground tabular-nums">
                      {att.deck.slide_count} slides
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border ${
                        att.can_edit_deck
                          ? "border-green-600/30 bg-green-500/15 text-green-600"
                          : "border-affair/40 bg-affair/15 text-primary"
                      }`}
                    >
                      {!att.can_edit_deck && <Lock className="w-3 h-3" />}
                      {att.can_edit_deck ? "Editable" : "Fixed"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ to: "/nebula/$deckId/present", params: { deckId: att.deck_id } })
                    }
                    className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-affair text-white text-xs font-medium"
                  >
                    <Play className="w-3.5 h-3.5" /> Present
                  </button>
                  {att.can_edit_deck ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ to: "/nebula/$deckId/edit", params: { deckId: att.deck_id } })
                      }
                      className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs font-medium hover:border-primary"
                    >
                      Edit
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => dupMut.mutate(att.deck_id)}
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] border border-border bg-card text-xs font-medium hover:border-primary"
                    >
                      <Copy className="w-3.5 h-3.5" /> Duplicate &amp; Edit
                    </button>
                  )}
                  {!readOnly && att.can_manage_attachment && att.scope_type === "session" && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteNebulaAttachmentApi(att.id);
                          qc.invalidateQueries({ queryKey: ["session-presentations", sessionId] });
                        } catch (err) {
                          toast.error(getErrorMessage(err));
                        }
                      }}
                      className="h-8 px-2 rounded-[10px] border border-border bg-card text-rose-500 hover:border-rose-500"
                      aria-label="Detach"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {attachOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={() => setAttachOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-[10px] bg-card border border-border p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">Attach Presentation</h3>
                <button type="button" onClick={() => setAttachOpen(false)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
              <select
                value={selectedDeckId}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                className="w-full h-9 px-3 rounded-[10px] border border-border bg-background text-xs"
              >
                <option value="">Select presentation</option>
                {(decksQuery.data?.items ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.title}</option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAttachOpen(false)}
                  className="h-9 px-3 rounded-[10px] border border-border text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedDeckId || attachMut.isPending}
                  onClick={() => attachMut.mutate()}
                  className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold disabled:opacity-40"
                >
                  Attach
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </Card>
  );
}
