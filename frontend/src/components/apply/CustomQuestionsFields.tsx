import { Download, FileText, Upload, X } from "lucide-react"
import type { ApplyQuestion, FormFieldConfig } from "@/api/apply"

export function isFieldEnabled(fields: FormFieldConfig[] | undefined, key: string, fallback = true): boolean {
  const f = fields?.find((item) => item.key === key)
  return f ? f.enabled : fallback
}

export function isFieldRequired(fields: FormFieldConfig[] | undefined, key: string, fallback = false): boolean {
  const f = fields?.find((item) => item.key === key)
  return f ? (f.enabled && f.required) : fallback
}

export function validateCustomQuestionAnswers(
  questions: ApplyQuestion[],
  answers: Record<string, string>,
  questionFiles?: Record<string, File | null>,
  opts?: { ageRequired?: boolean; applicantAge?: number | null },
): string | null {
  if (opts?.ageRequired && opts.applicantAge == null) {
    return "Date of birth is required to determine eligibility for all form questions."
  }

  const missing = questions
    .filter((q) => {
      if (!q.required) return false
      if (q.question_type === "file_upload") {
        const hasFile = Boolean(questionFiles?.[q.id])
        const hasExisting = Boolean(answers[q.id] && answers[q.id].trim())
        return !hasFile && !hasExisting
      }
      const val = answers[q.id]
      return !val || !val.trim()
    })
    .map((q) => q.question_text)

  if (missing.length === 0) return null
  return `Please answer the required question(s): ${missing.join(", ")}`
}

interface CustomQuestionsFieldsProps {
  questions: ApplyQuestion[]
  answers: Record<string, string>
  onChange: (next: Record<string, string>) => void
  questionFiles?: Record<string, File | null>
  onFileChange?: (questionId: string, file: File | null) => void
  inputClassName?: string
  labelClassName?: string
  readOnly?: boolean
}

export function CustomQuestionsFields({
  questions,
  answers,
  onChange,
  questionFiles,
  onFileChange,
  inputClassName = "input",
  labelClassName = "text-xs font-medium text-muted-foreground uppercase tracking-wider",
  readOnly = false,
}: CustomQuestionsFieldsProps) {
  if (!questions || questions.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      {questions.map((q) => {
        const val = answers[q.id] ?? ""
        const setVal = (v: string) => onChange({ ...answers, [q.id]: v })
        const selectedMulti = val.split(",").filter(Boolean)

        if (q.question_type === "file_upload") {
          const cfg = q.config
          const accepted = cfg?.accepted_extensions ? cfg.accepted_extensions.join(",") : ".pdf"
          const templateUrl = cfg?.template_url
          const templateLabel = cfg?.template_button_label || "Download template"
          const uploadLabel = cfg?.upload_button_label || "Upload file"
          const maxSizeMb = cfg?.max_size_mb ?? 10
          const selectedFile = questionFiles?.[q.id] ?? null

          return (
            <div
              key={q.id}
              data-tour={`question-file-${q.id}`}
              className="flex flex-col gap-2 rounded-[10px] border border-border bg-background/60 p-3.5"
            >
              <label className={labelClassName}>
                {q.question_text}
                {q.required && <span className="text-rose-600 dark:text-rose-400 ml-0.5">*</span>}
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {templateUrl && (
                  <a
                    href={templateUrl}
                    target="_blank"
                    rel="noreferrer"
                    download={cfg?.template_filename || undefined}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                  >
                    <Download className="size-3.5 text-[#6D28D9]" />
                    <span>{templateLabel}</span>
                  </a>
                )}

                <label
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] bg-[#653F84] text-white text-xs font-semibold transition-opacity ${
                    readOnly ? "opacity-60 cursor-default" : "cursor-pointer hover:opacity-90"
                  }`}
                >
                  <Upload className="size-3.5" />
                  <span>{selectedFile ? "Replace file" : uploadLabel}</span>
                  {!readOnly && (
                    <input
                      type="file"
                      accept={accepted}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null
                        if (f && f.size > maxSizeMb * 1024 * 1024) {
                          return
                        }
                        onFileChange?.(q.id, f)
                      }}
                    />
                  )}
                </label>
              </div>

              {selectedFile ? (
                <div className="flex items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="size-3.5 shrink-0 text-[#6D28D9]" />
                    <span className="font-medium text-foreground break-all">{selectedFile.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-muted-foreground tabular-nums">
                      {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => onFileChange?.(q.id, null)}
                        className="p-0.5 text-muted-foreground hover:text-rose-600 cursor-pointer"
                        aria-label="Remove file"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-muted-foreground tabular-nums">
                  {accepted ? accepted.replaceAll(",", ", ") : "Any format"} (max {maxSizeMb} MB)
                </div>
              )}
            </div>
          )
        }

        return (
          <div key={q.id} className="flex flex-col gap-1.5">
            <label className={labelClassName}>
              {q.question_text}
              {q.required && <span className="text-rose-600 dark:text-rose-400 ml-0.5">*</span>}
            </label>

            {q.question_type === "radio" || q.question_type === "multiple_choice" ? (
              <div className="flex flex-col gap-2 pt-0.5">
                {q.options.map((opt) => (
                  <label key={opt} className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                    <input
                      type={q.question_type === "multiple_choice" ? "checkbox" : "radio"}
                      name={`custom-q-${q.id}`}
                      value={opt}
                      disabled={readOnly}
                      checked={q.question_type === "multiple_choice" ? selectedMulti.includes(opt) : val === opt}
                      onChange={(e) => {
                        if (q.question_type === "multiple_choice") {
                          const next = e.target.checked
                            ? [...selectedMulti, opt]
                            : selectedMulti.filter((item) => item !== opt)
                          setVal(next.join(","))
                        } else {
                          setVal(opt)
                        }
                      }}
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            ) : q.question_type === "textarea" ? (
              <textarea
                rows={3}
                readOnly={readOnly}
                className={`${inputClassName} min-h-[84px] py-2 rounded-[10px]`}
                value={val}
                onChange={(e) => setVal(e.target.value)}
              />
            ) : (
              <input
                readOnly={readOnly}
                className={`${inputClassName} rounded-[10px]`}
                type={
                  q.question_type === "number"
                    ? "number"
                    : q.question_type === "date"
                      ? "date"
                      : q.question_type === "url"
                        ? "url"
                        : "text"
                }
                placeholder={q.question_type === "url" ? "https://..." : undefined}
                value={val}
                onChange={(e) => setVal(e.target.value)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
