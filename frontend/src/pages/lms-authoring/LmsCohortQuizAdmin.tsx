import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronUp, Clock, Download, Pencil, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react"
import { PageHeader, EmptyState, Spinner } from "@/components/ui/primitives"
import { Button } from "@/components/ui/button"
import { ConfirmDialog, Modal } from "@/pages/admin/components/common"
import {
  addCohortQuizTemplateQuestionApi, createCohortQuizQuestionApi, createCohortQuizTemplateApi,
  deleteCohortQuizTemplateApi, downloadCohortQuizQuestionTemplateApi, generateCohortQuizTemplateQuestionsApi,
  getCohortQuizTemplateApi, importCohortQuizQuestionsApi, listCohortQuizQuestionsApi, listCohortQuizTemplatesApi,
  removeCohortQuizTemplateQuestionApi, reorderCohortQuizTemplateQuestionsApi, retireCohortQuizQuestionApi,
  updateCohortQuizQuestionApi, updateCohortQuizTemplateApi, type CohortQuizQuestionInput,
} from "@/api/cohort_quiz"
import type { CohortQuizDifficulty, CohortQuizQuestion, CohortQuizTemplate } from "@/types/cohort_quiz"

function errorDetail(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") return err.response.data.detail
  return fallback
}

function formatDurationMinSec(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes === 0) return `${seconds}s`
  if (seconds === 0) return `${minutes}m`
  return `${minutes}m ${seconds}s`
}

const DIFFICULTIES: CohortQuizDifficulty[] = ["Easy", "Medium", "Hard"]

/** Facilitator authoring for the cohort knowledge quiz (2026-09) — the
 * question bank (topic/difficulty/per-question timer) and the fixed
 * templates a `quiz` checklist item points at
 * (`LmsProgramAdmin.tsx`'s `ItemForm`). Every student on a checklist gets
 * the exact same template, hand-picked here — not a random draw, unlike
 * the sibling instructor-assessment authoring screen this page's shape
 * otherwise borrows from. */
export default function LmsCohortQuizAdmin({
  embedded = false, onUseTemplate,
}: {
  embedded?: boolean
  /** When set, template detail shows a "Use this quiz" action — lets the
   *  checklist item form (program or cohort, ops or scoped instructor)
   *  pick the quiz it just built without hunting for it in this list. */
  onUseTemplate?: (templateId: string) => void
} = {}) {
  const [tab, setTab] = useState<"bank" | "templates">(onUseTemplate ? "templates" : "bank")
  return (
    <div className="flex flex-col gap-6">
      {!embedded && (
        <PageHeader
          title="Quiz Bank"
        />
      )}
      <div className="flex gap-1 border-b border-border overflow-x-auto scrollbar-none no-scrollbar">
        {(["bank", "templates"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer shrink-0 whitespace-nowrap ${tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
          >
            {t === "bank" ? "Question Bank" : "Templates"}
          </button>
        ))}
      </div>
      {tab === "bank" ? <QuestionBankTab /> : <TemplatesTab onUseTemplate={onUseTemplate} />}
    </div>
  )
}

function QuestionBankTab() {
  const queryClient = useQueryClient()
  const [topicFilter, setTopicFilter] = useState("")
  const [adding, setAdding] = useState(false)
  const [editingQuestion, setEditingQuestion] = useState<CohortQuizQuestion | null>(null)
  const [confirmRetireId, setConfirmRetireId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [importMessage, setImportMessage] = useState("")

  const { data: questions = [], isLoading } = useQuery({
    // "all" here (vs. TemplateDetail's "active" below) — two different
    // filters must not share a cache entry, or whichever view loads first
    // within the staleTime window silently serves the other its data.
    queryKey: ["cohort-quiz-questions", "all", topicFilter],
    queryFn: () => listCohortQuizQuestionsApi(topicFilter ? { topic: topicFilter } : undefined),
  })
  const topics = Array.from(new Set(questions.map((q) => q.topic))).sort()

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cohort-quiz-questions"] })

  const retireMutation = useMutation({
    mutationFn: (id: string) => retireCohortQuizQuestionApi(id),
    onSuccess: () => { invalidate(); setConfirmRetireId(null) },
  })

  const [importFailed, setImportFailed] = useState(false)
  const importMutation = useMutation({
    mutationFn: (file: File) => importCohortQuizQuestionsApi(file),
    onSuccess: (result) => {
      invalidate()
      const parts = [`Imported ${result.created}`]
      if (result.skipped_duplicates > 0) parts.push(`skipped ${result.skipped_duplicates} already in the bank`)
      if (result.errors.length > 0) parts.push(`skipped ${result.errors.length} row(s) with errors: ${result.errors.slice(0, 3).join("; ")}`)
      setImportFailed(false)
      setImportMessage(parts.join(", "))
    },
    onError: (err) => { setImportFailed(true); setImportMessage(errorDetail(err, "Import failed")) },
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <select
          value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)}
          className="h-9 px-3 border border-border bg-card text-foreground rounded-lg text-sm cursor-pointer"
        >
          <option value="">All topics</option>
          {topics.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => void downloadCohortQuizQuestionTemplateApi()}>
            <Download size={14} className="mr-1.5" /> Template
          </Button>
          <input
            ref={fileInputRef} type="file" accept=".xlsx" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importMutation.mutate(f); e.target.value = "" }}
          />
          <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={importMutation.isPending}>
            <Upload size={14} className="mr-1.5" /> {importMutation.isPending ? "Importing…" : "Import xlsx"}
          </Button>
          <Button onClick={() => setAdding(true)}><Plus size={14} className="mr-1.5" /> New question</Button>
        </div>
      </div>
      {importMessage && (
        <p className={`text-xs ${importFailed ? "text-destructive" : "text-muted-foreground"}`}>{importMessage}</p>
      )}

      {adding && <QuestionForm onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); invalidate() }} />}
      {editingQuestion && (
        <QuestionForm
          initial={editingQuestion}
          onCancel={() => setEditingQuestion(null)}
          onSaved={() => { setEditingQuestion(null); invalidate() }}
        />
      )}

      {isLoading ? <Spinner /> : questions.length === 0 ? (
        <EmptyState title="No questions yet" hint="Add one, or import the boss's xlsx bank." />
      ) : (
        <div className="flex flex-col gap-2">
          {questions.map((q) => (
            <div key={q.id} className={`flex items-start justify-between gap-3 p-3 bg-card border border-border rounded-xl ${!q.is_active ? "opacity-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-border text-muted-foreground">{q.topic}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-border text-muted-foreground">{q.difficulty}</span>
                  <span className="text-[10px] text-muted-foreground">{q.time_limit_seconds > 0 ? `${q.time_limit_seconds}s` : "Untimed"}</span>
                  {q.question_type === "textarea" ? (
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400">
                      Text Area
                    </span>
                  ) : (q.question_type === "multiselect" || q.question_type === "multiple_choice") ? (
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                      Multiple Choice{q.options.length > 0 && q.options.every((o) => !o.is_correct) ? " (Opinion)" : ""}
                    </span>
                  ) : q.options.length > 0 && q.options.every((o) => !o.is_correct) ? (
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      Opinion
                    </span>
                  ) : null}
                  {q.is_optional && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      Optional
                    </span>
                  )}
                  {!q.is_active && <span className="text-[10px] font-semibold uppercase text-amber-600">retired</span>}
                </div>
                <p className="text-sm text-foreground">{q.prompt}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => setEditingQuestion(q)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  title="Edit"
                >
                  <Pencil size={14} />
                </button>
                {q.is_active && (
                  <button
                    onClick={() => setConfirmRetireId(q.id)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors"
                    title="Retire"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmRetireId && (
        <ConfirmDialog
          title="Retire this question?"
          description="It stays visible in any past attempt's review, but won't be pickable for new templates."
          confirmLabel="Retire"
          destructive
          pending={retireMutation.isPending}
          onCancel={() => setConfirmRetireId(null)}
          onConfirm={() => retireMutation.mutate(confirmRetireId)}
        />
      )}
    </div>
  )
}

function QuestionForm({
  initial, onCancel, onSaved,
}: {
  initial?: CohortQuizQuestion
  onCancel: () => void
  onSaved: (createdQuestion?: CohortQuizQuestion) => void
}) {
  const { data: bankQuestions = [] } = useQuery({
    queryKey: ["cohort-quiz-questions", "all", ""],
    queryFn: () => listCohortQuizQuestionsApi(),
  })
  const existingTopics = Array.from(
    new Set(bankQuestions.map((q) => q.topic).filter((t): t is string => Boolean(t && t.trim()))),
  ).sort()

  const [questionType, setQuestionType] = useState<"mcq" | "multiselect" | "textarea">(() => {
    if (initial?.question_type === "textarea") return "textarea"
    if (initial?.question_type === "multiselect" || initial?.question_type === "multiple_choice") return "multiselect"
    return "mcq"
  })
  const [isOptional, setIsOptional] = useState<boolean>(initial?.is_optional ?? false)
  const [topic, setTopic] = useState(initial?.topic ?? "")
  const [isCustomTopic, setIsCustomTopic] = useState(() => {
    if (!initial?.topic) return false
    return existingTopics.length > 0 && !existingTopics.includes(initial.topic)
  })
  const [subtopic, setSubtopic] = useState(initial?.subtopic ?? "")
  const [difficulty, setDifficulty] = useState<CohortQuizDifficulty>(initial?.difficulty ?? "Easy")
  const [timeLimitSeconds, setTimeLimitSeconds] = useState(initial?.time_limit_seconds ?? 15)
  const [prompt, setPrompt] = useState(initial?.prompt ?? "")
  const [options, setOptions] = useState(
    initial?.options && initial.options.length > 0
      ? initial.options.map((o) => ({ text: o.text, is_correct: o.is_correct }))
      : [{ text: "", is_correct: true }, { text: "", is_correct: false }],
  )
  const [isOpinion, setIsOpinion] = useState<boolean>(() => {
    if (!initial) return false
    if (initial.question_type === "textarea") return false
    return initial.options.length > 0 && initial.options.every((o) => !o.is_correct)
  })
  const [explanation, setExplanation] = useState(initial?.explanation ?? "")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const handleToggleOpinion = (checked: boolean) => {
    setIsOpinion(checked)
    if (checked) {
      setOptions((prev) => prev.map((o) => ({ ...o, is_correct: false })))
    } else {
      setOptions((prev) => prev.map((o, idx) => ({ ...o, is_correct: idx === 0 })))
    }
  }

  const setOptionText = (i: number, text: string) =>
    setOptions((prev) => prev.map((o, idx) => (idx === i ? { ...o, text } : o)))

  const setCorrectSingle = (i: number) => {
    setIsOpinion(false)
    setOptions((prev) => prev.map((o, idx) => ({ ...o, is_correct: idx === i })))
  }

  const toggleCorrectMulti = (i: number) => {
    setIsOpinion(false)
    setOptions((prev) => prev.map((o, idx) => (idx === i ? { ...o, is_correct: !o.is_correct } : o)))
  }

  const save = async () => {
    setError("")
    if (!topic.trim()) { setError("Topic is required"); return }
    if (!prompt.trim()) { setError("Prompt is required"); return }
    if (questionType === "mcq" || questionType === "multiselect") {
      if (options.length < 2) { setError("Question requires at least 2 options"); return }
      if (options.some((o) => !o.text.trim())) { setError("Every option needs text"); return }
      if (!isOpinion && !options.some((o) => o.is_correct)) {
        setError("Please select at least one correct answer, or mark this question as opinion-based")
        return
      }
      if (questionType === "mcq" && !isOpinion && options.filter((o) => o.is_correct).length > 1) {
        setError("Single choice questions can only have one correct answer")
        return
      }
    }
    setSaving(true)
    try {
      const body: CohortQuizQuestionInput = {
        topic: topic.trim(),
        subtopic: subtopic.trim() || null,
        difficulty,
        time_limit_seconds: timeLimitSeconds,
        prompt: prompt.trim(),
        question_type: questionType,
        is_optional: isOptional,
        options: questionType === "textarea" ? [] : options.map((o) => ({ text: o.text.trim(), is_correct: isOpinion ? false : o.is_correct })),
        explanation: explanation.trim() || null,
      }
      if (initial) {
        await updateCohortQuizQuestionApi(initial.id, body)
        onSaved()
      } else {
        const created = await createCohortQuizQuestionApi(body)
        onSaved(created)
      }
    } catch (e) {
      setError(errorDetail(e, "Failed to save"))
    } finally {
      setSaving(false)
    }
  }

  const inputCls = "w-full h-10 px-3.5 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"

  return (
    <Modal
      title={initial ? "Edit Question" : "New Question"}
      onClose={onCancel}
      maxWidth="sm:max-w-xl max-w-xl"
    >
      <div className="flex flex-col gap-3.5 pt-1">
        {/* Question Format Toggle */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-foreground">Question Format</label>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-muted/40 border border-border">
            <button
              type="button"
              onClick={() => {
                setQuestionType("mcq")
                if (options.filter((o) => o.is_correct).length > 1) {
                  let found = false
                  setOptions((prev) =>
                    prev.map((o) => {
                      if (o.is_correct && !found) {
                        found = true
                        return o
                      }
                      return { ...o, is_correct: false }
                    }),
                  )
                }
              }}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center text-center ${questionType === "mcq"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Single Choice
            </button>
            <button
              type="button"
              onClick={() => setQuestionType("multiselect")}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center text-center ${questionType === "multiselect"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Multiple Choice
            </button>
            <button
              type="button"
              onClick={() => setQuestionType("textarea")}
              className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center text-center ${questionType === "textarea"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              Text Area
            </button>
          </div>
        </div>

        <div className="flex gap-2.5">
          <div className="flex-1 flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-foreground">Topic</label>
              {isCustomTopic && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomTopic(false)
                    setTopic(existingTopics[0] ?? "")
                  }}
                  className="text-[11px] text-primary hover:underline cursor-pointer"
                >
                  ← Select existing
                </button>
              )}
            </div>
            {isCustomTopic ? (
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Type new topic (e.g. EPS)"
                className={inputCls}
                autoFocus
              />
            ) : (
              <select
                value={topic}
                onChange={(e) => {
                  if (e.target.value === "__NEW__") {
                    setIsCustomTopic(true)
                    setTopic("")
                  } else {
                    setTopic(e.target.value)
                  }
                }}
                className={`${inputCls} cursor-pointer`}
              >
                <option value="">Select a topic…</option>
                {topic && !existingTopics.includes(topic) && (
                  <option value={topic}>{topic}</option>
                )}
                {existingTopics.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
                <option value="__NEW__">+ Add new topic…</option>
              </select>
            )}
          </div>
          <div className="flex-1 flex flex-col gap-1">
            <label className="text-xs font-semibold text-foreground">Subtopic (optional)</label>
            <input value={subtopic} onChange={(e) => setSubtopic(e.target.value)} placeholder="e.g. Solar panels" className={inputCls} />
          </div>
        </div>

        <div className="flex gap-2.5">
          <div className="flex-1 flex flex-col gap-1">
            <label className="text-xs font-semibold text-foreground">Difficulty</label>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as CohortQuizDifficulty)} className={`${inputCls} cursor-pointer`}>
              {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="flex-1 flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-foreground">Time limit</label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={timeLimitSeconds === 0}
                  onChange={(e) => setTimeLimitSeconds(e.target.checked ? 0 : 15)}
                  className="w-3.5 h-3.5 rounded text-primary border-border focus:ring-primary cursor-pointer"
                />
                <span className="text-[11px] font-medium text-muted-foreground hover:text-foreground">
                  Untimed
                </span>
              </label>
            </div>
            {timeLimitSeconds === 0 ? (
              <div className={`${inputCls} flex items-center text-muted-foreground text-xs italic bg-muted/40`}>
                Untimed (no countdown)
              </div>
            ) : (
              <input
                type="number" min={1} value={timeLimitSeconds} onChange={(e) => setTimeLimitSeconds(Math.max(0, Number(e.target.value) || 0))}
                placeholder="15" className={inputCls}
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold text-foreground">Question Prompt</label>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Type the question prompt here…" rows={3} className={`${inputCls} h-auto py-2.5 resize-none`} />
        </div>

        {/* Optional / Required Toggle */}
        <div className="p-3 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-foreground">Question Requirement</span>
            <span className="text-[11px] text-muted-foreground leading-normal">
              {questionType === "textarea"
                ? isOptional
                  ? "Optional: Students can skip without writing an answer."
                  : "Required: Students must write an answer before proceeding (no skip allowed)."
                : isOptional
                  ? "Optional: Students can proceed without making a selection."
                  : "Required: Students must answer this question to proceed."}
            </span>
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={isOptional}
              onChange={(e) => setIsOptional(e.target.checked)}
              className="w-4 h-4 rounded text-primary border-border focus:ring-primary cursor-pointer"
            />
            <span className="text-xs font-semibold text-foreground">
              {isOptional ? "Optional (Skip allowed)" : "Required"}
            </span>
          </label>
        </div>

        {questionType === "textarea" ? (
          <div className="p-3.5 rounded-xl border border-dashed border-border bg-muted/20 flex flex-col gap-1">
            <span className="text-xs font-semibold text-foreground">Open-Ended Written Response (Unscored)</span>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Students will be provided an open text box to write their response or thoughts. This question does not count towards the numerical quiz score.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="text-xs font-semibold text-foreground">
                {isOpinion
                  ? "Options (No correct answer required)"
                  : questionType === "multiselect"
                    ? "Options (Check all correct answers)"
                    : "Options (Select radio for the correct answer)"}
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isOpinion}
                  onChange={(e) => handleToggleOpinion(e.target.checked)}
                  className="w-4 h-4 rounded text-primary border-border focus:ring-primary cursor-pointer"
                />
                <span className="text-xs font-medium text-muted-foreground hover:text-foreground">
                  Opinion-based (no correct answer)
                </span>
              </label>
            </div>

            {isOpinion && (
              <p className="text-[11px] text-blue-500 bg-blue-500/10 border border-blue-500/20 px-2.5 py-1.5 rounded-lg">
                Opinion question: Students can choose any option without scoring penalty.
              </p>
            )}

            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                {!isOpinion ? (
                  questionType === "multiselect" ? (
                    <input
                      type="checkbox"
                      checked={o.is_correct}
                      onChange={() => toggleCorrectMulti(i)}
                      className="w-4 h-4 rounded text-primary border-border focus:ring-primary cursor-pointer shrink-0"
                      title="Mark as correct answer (multiple allowed)"
                    />
                  ) : (
                    <input
                      type="radio"
                      name="correct-option"
                      checked={o.is_correct}
                      onChange={() => setCorrectSingle(i)}
                      className="w-4 h-4 text-primary cursor-pointer shrink-0"
                      title="Mark as correct answer"
                    />
                  )
                ) : (
                  <span className="w-4 h-4 rounded-full border border-border bg-muted/50 shrink-0" title="Ungraded option" />
                )}
                <span className="text-xs font-bold text-muted-foreground w-4 shrink-0">{String.fromCharCode(65 + i)}</span>
                <input value={o.text} onChange={(e) => setOptionText(i, e.target.value)} placeholder={`Option ${String.fromCharCode(65 + i)} text`} className={inputCls} />
                {options.length > 2 && (
                  <button type="button" onClick={() => setOptions((prev) => prev.filter((_, idx) => idx !== i))} className="p-2 text-muted-foreground hover:text-red-600 rounded-lg hover:bg-muted transition-colors shrink-0">
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 26 && (
              <button
                type="button"
                onClick={() => setOptions((prev) => [...prev, { text: "", is_correct: false }])}
                className="text-xs font-semibold text-primary hover:underline w-fit mt-0.5 cursor-pointer"
              >
                + Add option
              </button>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label className="text-xs font-semibold text-foreground">Explanation (optional)</label>
          <textarea
            value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Explanation shown to students after submitting their answer…"
            rows={2} className={`${inputCls} h-auto py-2 resize-none`}
          />
        </div>

        {error && <p className="text-xs font-medium text-destructive">{error}</p>}

        <div className="flex justify-end gap-2 pt-3 border-t border-border mt-1">
          <Button variant="outline" onClick={onCancel}>Cancel</Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : initial ? "Save changes" : "Create question"}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function TemplatesTab({ onUseTemplate }: { onUseTemplate?: (templateId: string) => void }) {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [createCount, setCreateCount] = useState(10)
  const [createTopics, setCreateTopics] = useState<string[]>([])
  // Renaming and deleting a template, from the sidebar list — same shape as
  // AssessmentQuestions.tsx's config rename/delete pattern. Delete is a real
  // hard delete when nothing references the template yet; the server 409s
  // (naming what's blocking it) once a checklist item or a student attempt
  // does, at which point the same dialog offers "Retire instead"
  // (is_active=false) — that's the actual retire-never-delete boundary
  // this domain enforces (see cohort_quiz.py's docstring), not a blanket
  // "templates can never be removed".
  const [editingTemplate, setEditingTemplate] = useState<CohortQuizTemplate | null>(null)
  const [renameName, setRenameName] = useState("")
  const [renameDescription, setRenameDescription] = useState("")
  const [deletingTemplate, setDeletingTemplate] = useState<CohortQuizTemplate | null>(null)
  const [deleteError, setDeleteError] = useState("")

  const { data: templates = [], isLoading } = useQuery({ queryKey: ["cohort-quiz-templates"], queryFn: listCohortQuizTemplatesApi })
  // Same cache key `TemplateDetail` uses for its own topic list — sharing
  // it here means picking a topic during creation doesn't cost a second
  // fetch once the freshly-made template opens into that view.
  const { data: allActiveBank = [] } = useQuery({
    queryKey: ["cohort-quiz-questions", "active", ""],
    queryFn: () => listCohortQuizQuestionsApi({ is_active: true }),
  })
  const allTopics = Array.from(new Set(allActiveBank.map((q) => q.topic))).sort()
  const toggleCreateTopic = (topic: string) =>
    setCreateTopics((prev) => (prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]))

  const createMutation = useMutation({
    mutationFn: async () => {
      const template = await createCohortQuizTemplateApi({ name: name.trim(), description: description.trim() || null })
      if (allActiveBank.length > 0) {
        await generateCohortQuizTemplateQuestionsApi(template.id, {
          count: createCount, topics: createTopics.length > 0 ? createTopics : null,
        })
      }
      return template
    },
    onSuccess: (t) => {
      setCreating(false); setName(""); setDescription(""); setCreateTopics([])
      queryClient.invalidateQueries({ queryKey: ["cohort-quiz-templates"] })
      queryClient.invalidateQueries({ queryKey: ["cohort-quiz-template", t.id] })
      setSelectedId(t.id)
    },
  })

  const openRenameTemplate = (t: CohortQuizTemplate) => {
    setEditingTemplate(t); setRenameName(t.name); setRenameDescription(t.description ?? "")
  }

  const renameMutation = useMutation({
    mutationFn: () => updateCohortQuizTemplateApi(editingTemplate!.id, { name: renameName.trim(), description: renameDescription.trim() || null }),
    onSuccess: () => {
      setEditingTemplate(null); setRenameName(""); setRenameDescription("")
      queryClient.invalidateQueries({ queryKey: ["cohort-quiz-templates"] })
      queryClient.invalidateQueries({ queryKey: ["cohort-quiz-template", editingTemplate!.id] })
    },
  })

  const closeDeleteDialog = () => {
    if (selectedId === deletingTemplate?.id) setSelectedId(null)
    setDeletingTemplate(null); setDeleteError("")
    queryClient.invalidateQueries({ queryKey: ["cohort-quiz-templates"] })
  }

  const deleteMutation = useMutation({
    mutationFn: () => deleteCohortQuizTemplateApi(deletingTemplate!.id),
    onSuccess: closeDeleteDialog,
    // Blocked (409) once a checklist item or student attempt references
    // this template — the server's sentence names which, and the dialog
    // offers "Retire instead" right below it.
    onError: (err) => setDeleteError(errorDetail(err, "Couldn't delete this template.")),
  })

  const retireInsteadMutation = useMutation({
    mutationFn: () => updateCohortQuizTemplateApi(deletingTemplate!.id, { is_active: false }),
    onSuccess: closeDeleteDialog,
  })

  return (
    <div className="flex flex-col gap-4 md:flex-row">
      <div className="flex flex-col gap-2 md:w-72 shrink-0">
        {creating ? (
          <div className="flex flex-col gap-2 p-3 bg-card border border-border rounded-xl">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" className="h-9 px-3 border border-border bg-background rounded-lg text-sm" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className="h-9 px-3 border border-border bg-background rounded-lg text-sm" />
            {allTopics.length > 0 && (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min={1} max={200} value={createCount}
                    onChange={(e) => setCreateCount(Math.min(200, Math.max(1, Number(e.target.value) || 1)))}
                    className="w-16 h-9 px-3 border border-border bg-background text-foreground rounded-lg text-sm"
                  />
                  <span className="text-xs text-muted-foreground">questions, spread across:</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {allTopics.map((topic) => (
                    <button
                      key={topic}
                      onClick={() => toggleCreateTopic(topic)}
                      className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${createTopics.includes(topic)
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                        }`}
                    >
                      {topic}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {createTopics.length === 0 ? "No topics selected — draws from all of them." : "You can still edit or regenerate the picks after."}
                </span>
              </>
            )}
            {createMutation.isError && (
              <p className="text-xs text-destructive">{errorDetail(createMutation.error, "Failed to create template.")}</p>
            )}
            <div className="flex gap-2">
              <Button onClick={() => void createMutation.mutate()} disabled={!name.trim() || createMutation.isPending}>
                {createMutation.isPending ? "Creating…" : "Create"}
              </Button>
              <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <Button onClick={() => setCreating(true)}><Plus size={14} className="mr-1.5" /> New template</Button>
        )}
        {isLoading ? <Spinner /> : templates.length === 0 ? (
          <EmptyState title="No templates yet" />
        ) : (
          templates.map((t) => (
            <div
              key={t.id}
              className={`flex items-center gap-1 p-3 rounded-xl border transition-colors ${selectedId === t.id ? "border-primary bg-primary/5" : "border-border bg-card hover:border-primary/40"} ${!t.is_active ? "opacity-50" : ""}`}
            >
              <button onClick={() => setSelectedId(t.id)} className="text-left flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{t.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t.question_count} question{t.question_count === 1 ? "" : "s"}
                  {!t.is_active && <span className="ml-1.5 font-semibold uppercase text-amber-600">retired</span>}
                </p>
              </button>
              <button
                onClick={() => openRenameTemplate(t)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
                title="Rename"
              >
                <Pencil size={13} />
              </button>
              <button
                onClick={() => setDeletingTemplate(t)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors shrink-0"
                title="Delete"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))
        )}
      </div>
      <div className="flex-1 min-w-0">
        {selectedId ? <TemplateDetail templateId={selectedId} onUse={onUseTemplate} /> : <EmptyState title="Pick a template" hint="Or create a new one to start adding questions." />}
      </div>

      {editingTemplate && (
        <Modal title="Rename template" onClose={() => setEditingTemplate(null)}>
          <div className="flex flex-col gap-3">
            <input
              value={renameName} onChange={(e) => setRenameName(e.target.value)} autoFocus
              placeholder="Template name"
              className="h-10 px-3.5 border border-border bg-background text-foreground rounded-xl text-sm focus:outline-none focus:border-primary transition-colors"
            />
            <textarea
              value={renameDescription} onChange={(e) => setRenameDescription(e.target.value)} rows={2}
              placeholder="Description (optional)"
              className="px-3.5 py-2 border border-border bg-background text-foreground rounded-xl text-sm resize-none focus:outline-none focus:border-primary transition-colors"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setEditingTemplate(null)}>Cancel</Button>
              <Button onClick={() => renameName.trim() && renameMutation.mutate()} disabled={!renameName.trim() || renameMutation.isPending}>
                {renameMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {deletingTemplate && (
        <ConfirmDialog
          title={`Delete "${deletingTemplate.name}"?`}
          description="This permanently removes the template and its question picks — only possible if no checklist item points at it and no student has attempted it yet."
          confirmLabel="Delete"
          destructive
          pending={deleteMutation.isPending}
          error={deleteError}
          onCancel={() => { setDeletingTemplate(null); setDeleteError("") }}
          onConfirm={() => deleteMutation.mutate()}
        >
          {deleteError && (
            <button
              onClick={() => retireInsteadMutation.mutate()}
              disabled={retireInsteadMutation.isPending}
              className="text-xs font-medium text-primary hover:underline w-fit"
            >
              {retireInsteadMutation.isPending ? "Retiring…" : "Retire it instead →"}
            </button>
          )}
        </ConfirmDialog>
      )}
    </div>
  )
}

function OrderNumberInput({
  value, totalCount, disabled, onCommit,
}: {
  value: number
  totalCount: number
  disabled?: boolean
  onCommit: (pos: number) => void
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(String(value)) }, [value])
  const commit = () => {
    const parsed = Number.parseInt(text, 10)
    if (!Number.isFinite(parsed)) { setText(String(value)); return }
    if (parsed === value) { setText(String(value)); return }
    onCommit(parsed)
    setText(String(value))
  }
  return (
    <input
      type="number"
      aria-label="Question order number"
      title={`Question order (1–${totalCount}) — type a number to move this question`}
      value={text}
      min={1}
      max={totalCount}
      inputMode="numeric"
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        if (e.key === "Escape") { setText(String(value)); (e.target as HTMLInputElement).blur() }
      }}
      onClick={(e) => e.stopPropagation()}
      className="w-11 h-7 px-1 border border-border bg-background text-foreground rounded-lg text-xs font-mono font-bold text-center focus:outline-none focus:border-primary transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
    />
  )
}

function TemplateDetail({ templateId, onUse }: { templateId: string; onUse?: (templateId: string) => void }) {
  const queryClient = useQueryClient()
  const [topicFilter, setTopicFilter] = useState("")
  const [pickerQuestionId, setPickerQuestionId] = useState("")
  const [generateCount, setGenerateCount] = useState(10)
  const [generateTopics, setGenerateTopics] = useState<string[]>([])
  const [confirmGenerate, setConfirmGenerate] = useState(false)
  const [editingQuestion, setEditingQuestion] = useState<CohortQuizQuestion | null>(null)
  const [creatingNewQuestion, setCreatingNewQuestion] = useState(false)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set())

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const { data: template, isLoading } = useQuery({
    queryKey: ["cohort-quiz-template", templateId], queryFn: () => getCohortQuizTemplateApi(templateId),
  })
  const { data: allActiveBank = [] } = useQuery({
    queryKey: ["cohort-quiz-questions", "active", ""],
    queryFn: () => listCohortQuizQuestionsApi({ is_active: true }),
  })
  const bank = topicFilter ? allActiveBank.filter((q) => q.topic === topicFilter) : allActiveBank
  const allTopics = Array.from(new Set(allActiveBank.map((q) => q.topic))).sort()
  const alreadyOnTemplate = new Set((template?.questions ?? []).map((tq) => tq.question.id))
  const pickable = bank.filter((q) => !alreadyOnTemplate.has(q.id))

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["cohort-quiz-template", templateId] })

  const addMutation = useMutation({
    mutationFn: (questionId: string) => addCohortQuizTemplateQuestionApi(templateId, questionId),
    onSuccess: () => { invalidate(); setPickerQuestionId("") },
  })
  const removeMutation = useMutation({
    mutationFn: (templateQuestionId: string) => removeCohortQuizTemplateQuestionApi(templateId, templateQuestionId),
    onSuccess: invalidate,
  })
  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => reorderCohortQuizTemplateQuestionsApi(templateId, ids),
    onSuccess: invalidate,
  })
  const generateMutation = useMutation({
    mutationFn: () => generateCohortQuizTemplateQuestionsApi(templateId, {
      count: generateCount, topics: generateTopics.length > 0 ? generateTopics : null,
    }),
    onSuccess: () => { invalidate(); setConfirmGenerate(false) },
  })

  const move = (index: number, direction: -1 | 1) => {
    if (!template) return
    const ids = template.questions.map((tq) => tq.id)
    const target = index + direction
    if (target < 0 || target >= ids.length) return
      ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorderMutation.mutate(ids)
  }

  const moveToPosition = (fromIndex: number, targetPos: number) => {
    if (!template || !Number.isFinite(targetPos)) return
    const ids = template.questions.map((tq) => tq.id)
    const clamped = Math.min(Math.max(Math.round(targetPos), 1), ids.length)
    if (clamped - 1 === fromIndex) return
    ids.splice(clamped - 1, 0, ids.splice(fromIndex, 1)[0])
    reorderMutation.mutate(ids)
  }

  const toggleGenerateTopic = (topic: string) =>
    setGenerateTopics((prev) => (prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]))

  if (isLoading || !template) return <Spinner />

  const activeQuestions = template.questions.filter((tq) => tq.question.is_active)
  const timedQuestions = activeQuestions.filter((tq) => tq.question.time_limit_seconds > 0)
  const totalSeconds = timedQuestions.reduce((sum, tq) => sum + tq.question.time_limit_seconds, 0)
  const untimedCount = activeQuestions.length - timedQuestions.length
  const countBy = <K extends string>(pick: (tq: (typeof activeQuestions)[number]) => K) => {
    const counts = new Map<K, number>()
    for (const tq of activeQuestions) counts.set(pick(tq), (counts.get(pick(tq)) ?? 0) + 1)
    return counts
  }
  const topicCounts = countBy((tq) => tq.question.topic)
  const difficultyCounts = countBy((tq) => tq.question.difficulty as CohortQuizDifficulty)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-base font-bold text-foreground">{template.name}</h3>
          {template.description && <p className="text-xs text-muted-foreground mt-0.5">{template.description}</p>}
        </div>
        {onUse && (
          <div className="flex flex-col items-end gap-1 shrink-0">
            <Button onClick={() => onUse(templateId)} disabled={activeQuestions.length === 0}>
              <CheckCircle2 size={14} className="mr-1.5" /> Use this quiz
            </Button>
            {activeQuestions.length === 0 && (
              <span className="text-[11px] text-amber-600 text-right">Add at least one question first.</span>
            )}
          </div>
        )}
      </div>

      {editingQuestion && (
        <QuestionForm
          initial={editingQuestion}
          onCancel={() => setEditingQuestion(null)}
          onSaved={() => {
            setEditingQuestion(null)
            invalidate()
            queryClient.invalidateQueries({ queryKey: ["cohort-quiz-questions"] })
          }}
        />
      )}

      {creatingNewQuestion && (
        <QuestionForm
          onCancel={() => setCreatingNewQuestion(false)}
          onSaved={async (createdQuestion) => {
            if (createdQuestion) {
              try {
                await addCohortQuizTemplateQuestionApi(templateId, createdQuestion.id)
              } catch (e) {
                // handle if already on template
              }
            }
            setCreatingNewQuestion(false)
            invalidate()
            queryClient.invalidateQueries({ queryKey: ["cohort-quiz-questions"] })
          }}
        />
      )}

      {/* 1. Stats Overview Card */}
      {activeQuestions.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 flex flex-col gap-4 shadow-sm">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-border">
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Questions</span>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-extrabold font-display text-foreground">{activeQuestions.length}</span>
                <span className="text-xs text-muted-foreground font-medium">questions</span>
              </div>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Est. Duration</span>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-3xl font-extrabold font-display text-primary">~{formatDurationMinSec(totalSeconds)}</span>
                {untimedCount > 0 && (
                  <span className="text-xs text-muted-foreground font-medium">({untimedCount} untimed)</span>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-1.5 col-span-2 sm:col-span-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Difficulty Balance</span>
              <div className="flex items-center gap-2 flex-wrap">
                {DIFFICULTIES.map((d) => {
                  const count = difficultyCounts.get(d) ?? 0
                  const badgeColor =
                    d === "Easy"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                      : d === "Medium"
                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"
                  return (
                    <span key={d} className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-semibold ${badgeColor}`}>
                      {d}: <span className="font-bold text-sm">{count}</span>
                    </span>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Topic Coverage</span>
            <div className="flex items-center gap-2 flex-wrap">
              {Array.from(topicCounts.entries()).map(([topic, count]) => (
                <span key={topic} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border bg-background/80 text-foreground text-xs font-medium shadow-xs">
                  <span>{topic}</span>
                  <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold text-xs">{count}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Regenerate Whole Set Card (Placed directly under Stats) */}
      <div className="flex flex-col gap-3 p-4 bg-card border border-border rounded-2xl shadow-xs">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {template.questions.length > 0 ? "Regenerate whole set" : "Auto-generate starting question set"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {template.questions.length > 0
              ? "Replaces the template's current question list entirely with a new random selection."
              : "Automatically draws a balanced mix of active questions from the selected topics."}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground font-medium">Draw</span>
            <input
              type="number" min={1} max={200} value={generateCount}
              onChange={(e) => setGenerateCount(Math.min(200, Math.max(1, Number(e.target.value) || 1)))}
              className="w-20 h-10 px-3 border border-border bg-background text-foreground rounded-xl text-sm font-semibold tabular-nums text-center"
            />
            <span className="text-xs text-muted-foreground font-medium">questions across:</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {allTopics.length === 0 ? (
              <span className="text-xs text-muted-foreground italic">no active questions in the bank yet</span>
            ) : allTopics.map((topic) => (
              <button
                key={topic}
                onClick={() => toggleGenerateTopic(topic)}
                className={`text-xs font-semibold px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${generateTopics.includes(topic)
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40"
                  }`}
              >
                {topic}
              </button>
            ))}
          </div>
        </div>
        <span className="text-xs text-muted-foreground">
          {generateTopics.length === 0 ? "No topics selected — draws from all available topics." : null}
        </span>
        <Button
          variant="outline"
          onClick={() => (template.questions.length > 0 ? setConfirmGenerate(true) : generateMutation.mutate())}
          disabled={allTopics.length === 0 || generateMutation.isPending}
          className="w-fit h-10 px-4 rounded-xl text-sm font-medium gap-2"
        >
          <RefreshCw size={15} />
          {generateMutation.isPending ? "Generating…" : template.questions.length > 0 ? "Regenerate" : "Generate"}
        </Button>
        {generateMutation.isError && (
          <p className="text-xs text-destructive">{errorDetail(generateMutation.error, "Couldn't generate questions.")}</p>
        )}
      </div>

      {/* 3. Filter Topic, Add Question from Bank & Create New Question */}
      <div className="rounded-2xl border border-border bg-card p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3 shadow-xs">
        <div className="w-full sm:w-44 shrink-0 flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-foreground">Filter topic</label>
          <select
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="h-11 px-3 border border-border bg-background text-foreground rounded-xl text-sm font-medium focus:outline-none focus:border-primary transition-colors cursor-pointer"
          >
            <option value="">All topics ({allTopics.length})</option>
            {allTopics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        <div className="flex-1 flex flex-col gap-1.5 min-w-0">
          <label className="text-xs font-semibold text-foreground">Select question from bank</label>
          <select
            value={pickerQuestionId}
            onChange={(e) => setPickerQuestionId(e.target.value)}
            className="h-11 px-3.5 border border-border bg-background text-foreground rounded-xl text-sm font-medium focus:outline-none focus:border-primary transition-colors cursor-pointer truncate"
          >
            <option value="">Add from bank ({pickable.length} available)…</option>
            {pickable.map((q) => {
              const isTextarea = q.question_type === "textarea"
              const isMultiselect = q.question_type === "multiselect" || q.question_type === "multiple_choice"
              const isOpinion = !isTextarea && q.options.length > 0 && q.options.every((o) => !o.is_correct)
              const typeLabel = isTextarea
                ? " - Text"
                : isMultiselect
                  ? isOpinion
                    ? " - Multi-select (Opinion)"
                    : " - Multi-select"
                  : isOpinion
                    ? " - Opinion"
                    : ""
              return (
                <option key={q.id} value={q.id}>
                  [{q.topic} - {q.difficulty}{typeLabel}{q.is_optional ? " - Optional" : ""}] {q.prompt.length > 60 ? q.prompt.slice(0, 60) + "…" : q.prompt}
                </option>
              )
            })}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          <Button
            onClick={() => pickerQuestionId && addMutation.mutate(pickerQuestionId)}
            disabled={!pickerQuestionId || addMutation.isPending}
            className="h-11 px-4 rounded-xl font-semibold text-sm gap-1.5"
          >
            <Plus size={16} /> Add From Bank
          </Button>
          <Button
            variant="outline"
            onClick={() => setCreatingNewQuestion(true)}
            className="h-11 px-4 rounded-xl font-semibold text-sm gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
          >
            <Plus size={16} /> Create New Question
          </Button>
        </div>
      </div>

      {confirmGenerate && (
        <ConfirmDialog
          title="Replace this template's question set?"
          description={`This deletes all ${template.questions.length} current question(s) on this template and picks ${generateCount} new one(s) at random. Any student who already started this quiz keeps their own frozen set — this only affects new attempts.`}
          confirmLabel="Regenerate"
          destructive
          pending={generateMutation.isPending}
          onCancel={() => setConfirmGenerate(false)}
          onConfirm={() => generateMutation.mutate()}
        />
      )}

      {/* 4. Detailed & Expandable Question Cards List */}
      {template.questions.length === 0 ? (
        <EmptyState title="No questions yet" hint="Pick some from the bank above or auto-generate a set." />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Questions on this template ({template.questions.length})
            </span>
            <button
              onClick={() => {
                if (collapsedIds.size === template.questions.length) setCollapsedIds(new Set())
                else setCollapsedIds(new Set(template.questions.map((tq) => tq.id)))
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              {collapsedIds.size === template.questions.length ? "Expand all" : "Collapse all"}
            </button>
          </div>

          {template.questions.map((tq, i) => {
            const q = tq.question
            const isCollapsed = collapsedIds.has(tq.id)
            const difficultyColor =
              q.difficulty === "Easy"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : q.difficulty === "Medium"
                  ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                  : "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30"

            return (
              <div
                key={tq.id}
                className={`flex flex-col gap-3 p-4 bg-card border rounded-2xl transition-all shadow-xs ${!q.is_active ? "border-amber-500/40 opacity-70" : "border-border hover:border-primary/40"
                  }`}
              >
                {/* Header Bar */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <div className="flex flex-col shrink-0">
                        <button
                          onClick={() => move(i, -1)}
                          disabled={i === 0 || reorderMutation.isPending}
                          className="text-muted-foreground hover:text-foreground disabled:opacity-20 p-0.5 cursor-pointer disabled:cursor-not-allowed"
                          title="Move up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          onClick={() => move(i, 1)}
                          disabled={i === template.questions.length - 1 || reorderMutation.isPending}
                          className="text-muted-foreground hover:text-foreground disabled:opacity-20 p-0.5 cursor-pointer disabled:cursor-not-allowed"
                          title="Move down"
                        >
                          <ArrowDown size={12} />
                        </button>
                      </div>

                      <OrderNumberInput
                        value={i + 1}
                        totalCount={template.questions.length}
                        disabled={reorderMutation.isPending}
                        onCommit={(pos) => moveToPosition(i, pos)}
                      />
                    </div>

                    <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border border-border bg-muted/40 text-foreground">
                      {q.topic}
                    </span>

                    {q.subtopic && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                        {q.subtopic}
                      </span>
                    )}

                    <span className={`text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border ${difficultyColor}`}>
                      {q.difficulty}
                    </span>

                    {q.question_type === "textarea" ? (
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border border-purple-500/30 bg-purple-500/15 text-purple-600 dark:text-purple-400">
                        Text Area
                      </span>
                    ) : (q.question_type === "multiselect" || q.question_type === "multiple_choice") ? (
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                        Multiple Choice{q.options.length > 0 && q.options.every((o) => !o.is_correct) ? " (Opinion)" : ""}
                      </span>
                    ) : q.options.length > 0 && q.options.every((o) => !o.is_correct) ? (
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border border-blue-500/30 bg-blue-500/15 text-blue-600 dark:text-blue-400">
                        Opinion
                      </span>
                    ) : null}

                    {q.is_optional && (
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        Optional
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground px-2 py-0.5 rounded-md bg-muted/30">
                      <Clock size={12} /> {q.time_limit_seconds > 0 ? `${q.time_limit_seconds}s` : "Untimed"}
                    </span>

                    {!q.is_active && (
                      <span className="text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-500 border border-amber-500/30 rounded px-1.5 py-0.5">
                        retired
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => setEditingQuestion(q)}
                      className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                      title="Edit question & timing"
                    >
                      <Pencil size={13} /> Edit
                    </button>
                    <button
                      onClick={() => toggleCollapse(tq.id)}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      title={isCollapsed ? "Show options & details" : "Hide options"}
                    >
                      {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                    </button>
                    <button
                      onClick={() => removeMutation.mutate(tq.id)}
                      className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 transition-colors"
                      title="Remove from template"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </div>

                {/* Prompt */}
                <p className="text-sm font-semibold text-foreground leading-relaxed">
                  {q.prompt}
                </p>

                {/* Options & Answer key */}
                {!isCollapsed && (
                  <div className="flex flex-col gap-2 pt-1 border-t border-border/50 mt-1">
                    {q.question_type === "textarea" ? (
                      <>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Open-Ended Written Response</span>
                        <div className="p-3 rounded-xl border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
                          <span className="italic">Students type a free-text response. This question is unscored.</span>
                        </div>
                      </>
                    ) : q.options.length > 0 && q.options.every((o) => !o.is_correct) ? (
                      <>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Options (Opinion / Ungraded)</span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, optIdx) => (
                            <div
                              key={optIdx}
                              className="flex items-start gap-2.5 p-2.5 rounded-xl border text-xs leading-relaxed transition-all border-border bg-background/60 text-foreground/80"
                            >
                              <span className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 bg-muted text-muted-foreground">
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span className="flex-1 min-w-0">{opt.text}</span>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {q.question_type === "multiselect" || q.question_type === "multiple_choice"
                            ? "Options & Answer Key (Multiple Choice — select all that apply)"
                            : "Options & Answer Key"}
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, optIdx) => (
                            <div
                              key={optIdx}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs leading-relaxed transition-all ${opt.is_correct
                                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200 font-medium"
                                  : "border-border bg-background/60 text-foreground/80"
                                }`}
                            >
                              <span
                                className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 ${opt.is_correct
                                    ? "bg-emerald-500 text-white"
                                    : "bg-muted text-muted-foreground"
                                  }`}
                              >
                                {String.fromCharCode(65 + optIdx)}
                              </span>
                              <span className="flex-1 min-w-0">{opt.text}</span>
                              {opt.is_correct && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                                  <CheckCircle2 size={12} /> Correct
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {q.explanation && (
                      <div className="p-2.5 rounded-xl bg-muted/40 border border-border text-xs text-muted-foreground mt-1">
                        <span className="font-semibold text-foreground">Explanation: </span>
                        {q.explanation}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
