import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Lock, Play, Plus, Presentation, Trash2, X } from "lucide-react";
import {
  attachNebulaDeckApi,
  createNebulaDeckApi,
  deleteNebulaAttachmentApi,
  listCohortPresentationsApi,
  listNebulaDecksPagedApi,
  updateNebulaAttachmentApi,
} from "@/api/nebula";
import { Card, CardContent } from "@/components/ui/card";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useToast } from "@/components/ui/toast";
import type { InstructorAccess } from "@/types/nebula";
import type { Session } from "@/types/sessions";
import { getErrorMessage } from "@/lib/utils";

export function CohortPresentationsPanel({
  cohortId,
  sessions,
  readOnly = false,
}: {
  cohortId: string;
  sessions: Session[];
  readOnly?: boolean;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [attachOpen, setAttachOpen] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [scopeType, setScopeType] = useState<"cohort" | "session">("cohort");
  const [targetSessionId, setTargetSessionId] = useState("");
  const [instructorAccess, setInstructorAccess] = useState<InstructorAccess>("fixed");

  const listQuery = useQuery({
    queryKey: ["cohort-presentations", cohortId],
    queryFn: () => listCohortPresentationsApi(cohortId),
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
        scope_type: scopeType,
        cohort_id: scopeType === "cohort" ? cohortId : null,
        session_id: scopeType === "session" ? targetSessionId : null,
        instructor_access: instructorAccess,
      }),
    onSuccess: () => {
      setAttachOpen(false);
      setSelectedDeckId("");
      qc.invalidateQueries({ queryKey: ["cohort-presentations", cohortId] });
      toast.success("Presentation attached");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const createAndAttachMut = useMutation({
    mutationFn: async () => {
      const created = await createNebulaDeckApi({ title: "Cohort Presentation", format: "16:9" });
      await attachNebulaDeckApi({
        deck_id: created.id,
        scope_type: "cohort",
        cohort_id: cohortId,
        instructor_access: "fixed",
      });
      return created;
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["cohort-presentations", cohortId] });
      navigate({ to: "/nebula/$deckId/edit", params: { deckId: created.id } });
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => createAndAttachMut.mutate()}
                disabled={createAndAttachMut.isPending}
                className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-medium hover:border-primary"
              >
                New in Nebula
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetSessionId(sessions[0]?.id ?? "");
                  setAttachOpen(true);
                }}
                className="h-8 px-3 inline-flex items-center gap-1 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" /> Attach
              </button>
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">No Nebula presentations attached yet.</p>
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
                        att.instructor_access === "fixed"
                          ? "border-affair/40 bg-affair/15 text-primary"
                          : "border-green-600/30 bg-green-500/15 text-green-600"
                      }`}
                    >
                      {att.instructor_access === "fixed" && <Lock className="w-3 h-3" />}
                      {att.instructor_access === "fixed" ? "Fixed" : "Editable"}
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
                  <button
                    type="button"
                    onClick={() =>
                      navigate({ to: "/nebula/$deckId/edit", params: { deckId: att.deck_id } })
                    }
                    className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs font-medium hover:border-primary"
                  >
                    Edit
                  </button>
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await updateNebulaAttachmentApi(att.id, {
                              instructor_access:
                                att.instructor_access === "fixed" ? "editable" : "fixed",
                            });
                            qc.invalidateQueries({ queryKey: ["cohort-presentations", cohortId] });
                          } catch (err) {
                            toast.error(getErrorMessage(err));
                          }
                        }}
                        className="h-8 px-2.5 rounded-[10px] border border-border bg-card text-xs hover:border-primary"
                      >
                        {att.instructor_access === "fixed" ? "Make editable" : "Make fixed"}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteNebulaAttachmentApi(att.id);
                            qc.invalidateQueries({ queryKey: ["cohort-presentations", cohortId] });
                            toast.success("Detached presentation");
                          } catch (err) {
                            toast.error(getErrorMessage(err));
                          }
                        }}
                        className="h-8 px-2 rounded-[10px] border border-border bg-card text-rose-500 hover:border-rose-500"
                        aria-label="Detach"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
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
              <div className="space-y-1 text-xs">
                <span className="text-muted-foreground block">Presentation</span>
                <SearchableSelect
                  value={selectedDeckId}
                  onChange={setSelectedDeckId}
                  placeholder="Select presentation"
                  searchPlaceholder="Search presentation..."
                  size="sm"
                  className="w-full bg-background"
                  options={[
                    { value: "", label: "Select presentation" },
                    ...(decksQuery.data?.items ?? []).map((d) => ({ value: d.id, label: d.title })),
                  ]}
                />
              </div>
              <div className="space-y-1 text-xs">
                <span className="text-muted-foreground block">Applies to</span>
                <SearchableSelect
                  value={scopeType}
                  onChange={(val) => setScopeType(val as "cohort" | "session")}
                  size="sm"
                  className="w-full bg-background"
                  options={[
                    { value: "cohort", label: "Whole cohort (All sessions)" },
                    { value: "session", label: "Specific session" },
                  ]}
                />
              </div>
              {scopeType === "session" && (
                <div className="space-y-1 text-xs">
                  <span className="text-muted-foreground block">Session</span>
                  <SearchableSelect
                    value={targetSessionId}
                    onChange={setTargetSessionId}
                    searchPlaceholder="Search session..."
                    size="sm"
                    className="w-full bg-background"
                    options={sessions.map((s) => ({
                      value: s.id,
                      label: s.title || "Session",
                      sublabel: s.meeting_date,
                    }))}
                  />
                </div>
              )}
              <div className="space-y-1 text-xs">
                <span className="text-muted-foreground block">Instructor access</span>
                <SearchableSelect
                  value={instructorAccess}
                  onChange={(val) => setInstructorAccess(val as InstructorAccess)}
                  size="sm"
                  className="w-full bg-background"
                  options={[
                    { value: "fixed", label: "Fixed (present only, can duplicate)" },
                    { value: "editable", label: "Editable (direct edits allowed)" },
                  ]}
                />
              </div>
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
                  disabled={
                    !selectedDeckId ||
                    (scopeType === "session" && !targetSessionId) ||
                    attachMut.isPending
                  }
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
