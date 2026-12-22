import { useEffect, useState } from "react";
import { Plus, Trash2, Trophy, X } from "lucide-react";
import { createGameApi, createGameQuestionApi } from "@/api/games_admin";
import { createNebulaLiveGameRunApi } from "@/api/nebula";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/utils";
import type {
  NebulaEmbedGameRun,
  NebulaEmbedGameTemplate,
  NebulaEmbedSession,
} from "@/types/nebula";

interface DraftQuestion {
  prompt: string;
  options: Array<{ text: string; is_correct: boolean }>;
}

interface Props {
  open: boolean;
  deckId: string;
  templates: NebulaEmbedGameTemplate[];
  runs: NebulaEmbedGameRun[];
  sessions: NebulaEmbedSession[];
  onClose: () => void;
  onAttachRun: (run: NebulaEmbedGameRun) => void;
  onTemplateCreated?: () => void;
}

const EMPTY_QUESTION = (): DraftQuestion => ({
  prompt: "",
  options: [
    { text: "", is_correct: true },
    { text: "", is_correct: false },
    { text: "", is_correct: false },
    { text: "", is_correct: false },
  ],
});

export function LiveGamePickerModal({
  open,
  deckId,
  templates,
  runs: _runs,
  sessions,
  onClose,
  onAttachRun,
  onTemplateCreated,
}: Props) {
  const toast = useToast();
  const [tab, setTab] = useState<"pick" | "create">("pick");
  const [sessionId, setSessionId] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create new quiz template state
  const [newTitle, setNewTitle] = useState("");
  const [questions, setQuestions] = useState<DraftQuestion[]>([EMPTY_QUESTION()]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSessionId((prev) => prev || sessions[0]?.id || "");
  }, [open, sessions]);

  if (!open) return null;

  const handleCreateRunFromTemplate = async (tpl: NebulaEmbedGameTemplate) => {
    setBusyId(tpl.id);
    try {
      const run = await createNebulaLiveGameRunApi({
        game_id: tpl.id,
        session_id: sessionId || undefined,
        deck_id: deckId,
      });
      toast.success(`Created live run for "${tpl.title}"`);
      onAttachRun(run);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateNewQuiz = async () => {
    const title = newTitle.trim();
    if (!title) {
      toast.error("Enter a quiz title");
      return;
    }
    const validQs = questions.filter(
      (q) => q.prompt.trim() && q.options.filter((o) => o.text.trim()).length >= 2,
    );
    if (validQs.length === 0) {
      toast.error("Add at least 1 question with 2 options");
      return;
    }
    setCreating(true);
    try {
      const game = await createGameApi({ title });
      for (let i = 0; i < validQs.length; i++) {
        const q = validQs[i];
        const filledOpts = q.options.filter((o) => o.text.trim());
        const hasCorrect = filledOpts.some((o) => o.is_correct);
        await createGameQuestionApi(game.id, {
          prompt: q.prompt.trim(),
          position: i + 1,
          options: filledOpts.map((o, idx) => ({
            text: o.text.trim(),
            is_correct: hasCorrect ? o.is_correct : idx === 0,
          })),
        });
      }
      onTemplateCreated?.();
      const run = await createNebulaLiveGameRunApi({
        game_id: game.id,
        session_id: sessionId || undefined,
        deck_id: deckId,
      });
      setNewTitle("");
      setQuestions([EMPTY_QUESTION()]);
      toast.success(`Created "${title}" and opened live run`);
      onAttachRun(run);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[84vh] rounded-[10px] bg-card border border-border flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 px-5 border-b border-border flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-semibold">Live Quiz Game</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs + Session Selector */}
        <div className="px-5 py-3 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-secondary/30 shrink-0">
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setTab("pick")}
              className={`h-8 px-3 rounded-[10px] font-medium ${
                tab === "pick" ? "bg-affair text-white" : "bg-background border border-border"
              }`}
            >
              Pick Template ({templates.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("create")}
              className={`h-8 px-3 rounded-[10px] font-medium ${
                tab === "create" ? "bg-affair text-white" : "bg-background border border-border"
              }`}
            >
              + Create New Quiz
            </button>
          </div>

          {sessions.length > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Session:</span>
              <select
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="h-8 px-2 rounded-[10px] border border-border bg-background text-xs max-w-[220px]"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === "pick" ? (
            <>
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Quiz Templates — creates a live run you can test &amp; present inside the slide
                </div>
                {templates.length === 0 ? (
                  <div className="p-6 rounded-[10px] border border-border text-center text-xs text-muted-foreground">
                    No quiz templates yet. Switch to <strong>+ Create New Quiz</strong> to build one.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {templates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="p-3.5 rounded-[10px] border border-border bg-background flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold text-foreground">{tpl.title}</span>
                            <span className="px-2 py-0.5 rounded-[10px] bg-secondary text-[11px] font-mono tabular-nums text-muted-foreground shrink-0">
                              {tpl.question_count} Qs
                            </span>
                          </div>
                          {tpl.description && (
                            <p className="text-xs text-muted-foreground">{tpl.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === tpl.id}
                          onClick={() => void handleCreateRunFromTemplate(tpl)}
                          className="h-8 px-3 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          {busyId === tpl.id ? "Creating run..." : "Create Run & Attach"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground font-medium">Quiz Title</span>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. CubeSat Orbit Check"
                  className="w-full h-9 px-3 text-sm"
                />
              </label>

              <div className="space-y-3">
                {questions.map((q, qi) => (
                  <div
                    key={qi}
                    className="p-3.5 rounded-[10px] border border-border bg-background space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Question {qi + 1}</span>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuestions((prev) => prev.filter((_, idx) => idx !== qi))}
                          className="p-1 text-rose-500 hover:bg-rose-500/10 rounded-[10px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, idx) => (idx === qi ? { ...item, prompt: e.target.value } : item)),
                        )
                      }
                      placeholder="Question prompt..."
                      className="w-full h-9 px-3 text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oi) => (
                        <div key={oi} className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={`correct-${qi}`}
                            checked={opt.is_correct}
                            onChange={() =>
                              setQuestions((prev) =>
                                prev.map((item, idx) =>
                                  idx === qi
                                    ? {
                                        ...item,
                                        options: item.options.map((o, k) => ({ ...o, is_correct: k === oi })),
                                      }
                                    : item,
                                ),
                              )
                            }
                            title="Mark as correct answer"
                          />
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, idx) =>
                                  idx === qi
                                    ? {
                                        ...item,
                                        options: item.options.map((o, k) =>
                                          k === oi ? { ...o, text: e.target.value } : o,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                            placeholder={`Option ${String.fromCharCode(65 + oi)}`}
                            className="flex-1 h-8 px-2.5 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuestions((prev) => [...prev, EMPTY_QUESTION()])}
                  className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-medium inline-flex items-center gap-1.5 hover:border-primary"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Question
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void handleCreateNewQuiz()}
                  className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create Quiz & Attach Run"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
