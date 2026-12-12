import { X } from "lucide-react"
import type {
  ApplyQuestion,
  ConditionBuiltInSourceMeta,
  ConditionRule,
  QuestionCondition,
} from "@/api/apply"
import { CountrySelect } from "@/components/ui/CountrySelect"

interface ConditionBuilderProps {
  condition: QuestionCondition | null
  onChange: (next: QuestionCondition | null) => void
  /** Custom questions that may be referenced (the edited question already excluded). */
  questions: ApplyQuestion[]
  /** Built-in form fields that may be referenced (the edited field already excluded). */
  fieldSources: Array<{ key: string; label: string }>
  builtInSources: ConditionBuiltInSourceMeta[]
  operatorsByType: Record<string, Array<{ value: string; label: string }>>
  fieldOperators: Array<{ value: string; label: string }>
}

const SELECT_CLASS = "h-8 px-2 bg-card border border-border rounded-[10px] text-xs"

export function ConditionBuilder({
  condition,
  onChange,
  questions,
  fieldSources,
  builtInSources,
  operatorsByType,
  fieldOperators,
}: ConditionBuilderProps) {
  const enabled = Boolean(condition && condition.rules.length > 0)

  const firstOperator = (rule: Pick<ConditionRule, "source" | "question_id" | "field_key">): string => {
    if (rule.source === "applicant_age") return builtInSources[0]?.operators[0]?.value ?? "lt"
    if (rule.source === "field") return fieldOperators[0]?.value ?? "eq"
    const q = questions.find((x) => x.id === rule.question_id)
    return operatorsByType[q?.question_type ?? "text"]?.[0]?.value ?? "eq"
  }

  const defaultRule = (): ConditionRule => {
    if (builtInSources.length > 0) {
      return { source: "applicant_age", op: firstOperator({ source: "applicant_age" }), value: 18 }
    }
    if (fieldSources.length > 0) {
      const rule: ConditionRule = { source: "field", field_key: fieldSources[0].key, op: "eq", value: "" }
      return { ...rule, op: firstOperator(rule) }
    }
    const rule: ConditionRule = { source: "question", question_id: questions[0]?.id ?? "", op: "eq", value: "" }
    return { ...rule, op: firstOperator(rule) }
  }

  const setRules = (rules: ConditionRule[]) =>
    onChange(rules.length > 0 ? { match: condition?.match ?? "all", rules } : null)

  return (
    <div className="flex flex-col gap-2.5 pt-2 border-t border-border/60">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Condition</span>
        <label className="flex items-center gap-1.5 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onChange(e.target.checked ? { match: "all", rules: [defaultRule()] } : null)}
          />
          <span>Show conditionally</span>
        </label>
      </div>

      {condition && condition.rules.length > 0 && (
        <div className="flex flex-col gap-2">
          {condition.rules.length > 1 && (
            <select
              value={condition.match}
              onChange={(e) => onChange({ ...condition, match: e.target.value as "all" | "any" })}
              className={`${SELECT_CLASS} w-fit`}
            >
              <option value="all">Match ALL rules</option>
              <option value="any">Match ANY rule</option>
            </select>
          )}

          {condition.rules.map((rule, rIdx) => {
            const refQuestion =
              rule.source === "question" ? questions.find((x) => x.id === rule.question_id) : undefined
            const ops =
              rule.source === "applicant_age"
                ? (builtInSources[0]?.operators ?? [])
                : rule.source === "field"
                  ? fieldOperators
                  : (operatorsByType[refQuestion?.question_type ?? "text"] ?? [])
            const needsValue = rule.op !== "empty" && rule.op !== "not_empty"
            const selectValue =
              rule.source === "applicant_age"
                ? "applicant_age"
                : rule.source === "field"
                  ? `f:${rule.field_key ?? ""}`
                  : `q:${rule.question_id ?? ""}`

            const updateRule = (patch: Partial<ConditionRule>) =>
              setRules(condition.rules.map((r, idx) => (idx === rIdx ? { ...r, ...patch } : r)))

            const onSourceChange = (v: string) => {
              if (v === "applicant_age") {
                updateRule({ source: "applicant_age", question_id: undefined, field_key: undefined, op: firstOperator({ source: "applicant_age" }), value: 18 })
              } else if (v.startsWith("f:")) {
                const next = { source: "field" as const, field_key: v.slice(2) }
                updateRule({ ...next, question_id: undefined, op: firstOperator(next), value: "" })
              } else {
                const next = { source: "question" as const, question_id: v.slice(2) }
                updateRule({ ...next, field_key: undefined, op: firstOperator(next), value: "" })
              }
            }

            return (
              <div
                key={rIdx}
                className="flex flex-wrap items-center gap-2 rounded-[10px] border border-border bg-background p-2"
              >
                <select
                  aria-label="Condition source"
                  value={selectValue}
                  onChange={(e) => onSourceChange(e.target.value)}
                  className={`${SELECT_CLASS} flex-1 min-w-[160px]`}
                >
                  {builtInSources.length > 0 && (
                    <optgroup label="Applicant">
                      {builtInSources.map((b) => (
                        <option key={b.key} value={b.key}>{b.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {fieldSources.length > 0 && (
                    <optgroup label="Form fields">
                      {fieldSources.map((f) => (
                        <option key={f.key} value={`f:${f.key}`}>{f.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {questions.length > 0 && (
                    <optgroup label="Custom questions">
                      {questions.map((q) => (
                        <option key={q.id} value={`q:${q.id}`}>{q.question_text}</option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <select
                  aria-label="Condition operator"
                  value={rule.op}
                  onChange={(e) => updateRule({ op: e.target.value })}
                  className={SELECT_CLASS}
                >
                  {ops.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>

                {needsValue &&
                  (refQuestion &&
                  (refQuestion.question_type === "radio" || refQuestion.question_type === "multiple_choice") &&
                  refQuestion.options.length > 0 ? (
                    <select
                      aria-label="Condition value"
                      value={String(rule.value ?? "")}
                      onChange={(e) => updateRule({ value: e.target.value })}
                      className={`${SELECT_CLASS} flex-1 min-w-[100px]`}
                    >
                      <option value="">Select…</option>
                      {refQuestion.options.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : rule.source === "field" && rule.field_key === "country" ? (
                    <CountrySelect
                      ariaLabel="Condition value"
                      value={String(rule.value ?? "")}
                      onChange={(value) => updateRule({ value })}
                      valueType="name"
                      placeholder="Select country..."
                      className={`${SELECT_CLASS} min-w-[180px]`}
                    />
                  ) : (
                    <input
                      aria-label="Condition value"
                      type={rule.source === "applicant_age" || refQuestion?.question_type === "number" ? "number" : "text"}
                      value={rule.value ?? ""}
                      onChange={(e) => updateRule({ value: e.target.value })}
                      placeholder="Value"
                      className="h-8 px-2.5 bg-card border border-border rounded-[10px] text-xs w-28 tabular-nums"
                    />
                  ))}

                <button
                  type="button"
                  aria-label="Remove rule"
                  onClick={() => setRules(condition.rules.filter((_, idx) => idx !== rIdx))}
                  className="p-1 text-muted-foreground hover:text-rose-600 cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            )
          })}

          <button
            type="button"
            onClick={() => setRules([...condition.rules, defaultRule()])}
            className="text-xs text-primary hover:underline text-left cursor-pointer"
          >
            + Add rule
          </button>
        </div>
      )}
    </div>
  )
}
