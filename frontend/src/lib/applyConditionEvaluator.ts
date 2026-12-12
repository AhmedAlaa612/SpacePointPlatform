import type { ApplyQuestion, ConditionRule, FormFieldConfig, QuestionCondition } from "@/api/apply"
import { getCountries } from "@/lib/countries"

function normalizeCountryValue(value: unknown): string {
  const text = String(value ?? "").trim()
  const lower = text.toLowerCase()
  const country = getCountries().find(
    (item) => item.code.toLowerCase() === lower || item.name.toLowerCase() === lower,
  )
  return country?.code ?? lower
}

export function computeAgeYears(birthdate?: string | null): number | null {
  if (!birthdate) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthdate.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!year || !month || !day) return null
  const today = new Date()
  let age = today.getFullYear() - year
  const mDiff = today.getMonth() + 1 - month
  if (mDiff < 0 || (mDiff === 0 && today.getDate() < day)) {
    age -= 1
  }
  return age >= 0 ? age : null
}

function isValuePresent(val: unknown): boolean {
  if (val == null) return false
  if (typeof val === "boolean") return true
  if (typeof val === "string") return val.trim().length > 0
  if (Array.isArray(val)) return val.length > 0
  if (typeof val === "object") return Object.keys(val as Record<string, unknown>).length > 0
  return true
}

function compareNumeric(actual: number, op: string, expected: unknown): boolean {
  const target = Number(expected)
  if (Number.isNaN(target)) return false
  switch (op) {
    case "lt":
      return actual < target
    case "lte":
      return actual <= target
    case "gt":
      return actual > target
    case "gte":
      return actual >= target
    case "eq":
      return actual === target
    case "neq":
      return actual !== target
    default:
      return false
  }
}

function evaluateRule(
  rule: ConditionRule,
  applicantAge: number | null,
  visibleAnswers: Record<string, unknown>,
  fieldValues: Record<string, unknown> = {},
): boolean {
  const op = rule.op || "eq"
  if (rule.source === "applicant_age") {
    if (applicantAge == null) return false
    return compareNumeric(applicantAge, op, rule.value)
  }

  if (rule.source === "question" || rule.source === "field") {
    const refId = rule.source === "question" ? rule.question_id || "" : rule.field_key || ""
    if (!refId) return false
    const actual = rule.source === "question" ? visibleAnswers[refId] : fieldValues[refId]
    const isCountryField = rule.source === "field" && refId === "country"

    if (op === "empty") return !isValuePresent(actual)
    if (op === "not_empty") return isValuePresent(actual)
    if (!isValuePresent(actual)) return false

    if (op === "lt" || op === "lte" || op === "gt" || op === "gte") {
      const n = Number(actual)
      if (Number.isNaN(n)) return false
      return compareNumeric(n, op, rule.value)
    }

    if (op === "includes" || op === "not_includes") {
      const items = Array.isArray(actual)
        ? actual.map((x) => String(x).trim()).filter(Boolean)
        : String(actual)
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)
      const target = String(rule.value ?? "").trim()
      const has = isCountryField
        ? items.some((item) => normalizeCountryValue(item) === normalizeCountryValue(target))
        : items.includes(target)
      return op === "includes" ? has : !has
    }

    const actualStr = String(actual).trim()
    const expectedStr = String(rule.value ?? "").trim()
    const comparedActual = isCountryField ? normalizeCountryValue(actualStr) : actualStr
    const comparedExpected = isCountryField ? normalizeCountryValue(expectedStr) : expectedStr
    if (op === "eq") return comparedActual === comparedExpected
    if (op === "neq") return comparedActual !== comparedExpected
    if (op === "contains") return actualStr.toLowerCase().includes(expectedStr.toLowerCase())
  }

  return false
}

export interface EvaluateQuestionsResult {
  visibleQuestions: ApplyQuestion[]
  prunedAnswers: Record<string, string>
  ageRequired: boolean
}

export function evaluateCondition(
  cond: QuestionCondition,
  ctx: { applicantAge: number | null; answers: Record<string, unknown>; fieldValues?: Record<string, unknown> },
): boolean {
  const results = cond.rules.map((r) => evaluateRule(r, ctx.applicantAge, ctx.answers, ctx.fieldValues ?? {}))
  if (results.length === 0) return true
  return cond.match === "any" ? results.some(Boolean) : results.every(Boolean)
}

/**
 * Mirrors the backend rule for built-in fields: a field whose condition is not met is
 * hidden and not required. `fields` must already be resolved for the applicant source.
 */
export function resolveFieldConfig(
  fields: FormFieldConfig[] | undefined,
  ctx: { applicantAge: number | null; answers: Record<string, unknown>; fieldValues: Record<string, unknown> },
): FormFieldConfig[] | undefined {
  if (!fields) return fields
  return fields.map((f) => {
    if (!f.condition || f.condition.rules.length === 0 || !f.enabled) return f
    return evaluateCondition(f.condition, ctx) ? f : { ...f, enabled: false, required: false }
  })
}

/**
 * Shared client-side evaluator mirroring `evaluate_questions_for_source` on the backend.
 * Evaluates per-source visibility, `applicant_age` & question conditions, and prunes
 * answers from hidden/unmet questions so they cannot trigger downstream dependents.
 */
export function evaluateQuestionsForSource(
  questions: ApplyQuestion[],
  opts: {
    source: string
    applicantAge: number | null
    answers: Record<string, string>
    questionFiles?: Record<string, File | null>
    fieldValues?: Record<string, unknown>
  },
): EvaluateQuestionsResult {
  const { source, applicantAge, answers, questionFiles, fieldValues } = opts
  const byId = new Map<string, ApplyQuestion>()
  for (const q of questions) byId.set(q.id, q)

  const memoVisible = new Map<string, boolean>()
  const visiting = new Set<string>()
  let ageRequired = false

  const effectiveAnswerFor = (qid: string): unknown => {
    const file = questionFiles?.[qid]
    if (file) return { filename: file.name, size: file.size }
    return answers[qid]
  }

  const isVisible = (qid: string): boolean => {
    const cached = memoVisible.get(qid)
    if (cached !== undefined) return cached
    if (visiting.has(qid)) return false

    const q = byId.get(qid)
    if (!q) return false
    visiting.add(qid)

    const ruleState = q.source_rules?.[source] ?? (q.enabled === false ? "hidden" : q.required ? "required" : "optional")
    if (ruleState === "hidden") {
      visiting.delete(qid)
      memoVisible.set(qid, false)
      return false
    }

    const cond = q.condition
    if (!cond || !Array.isArray(cond.rules) || cond.rules.length === 0) {
      visiting.delete(qid)
      memoVisible.set(qid, true)
      return true
    }

    for (const r of cond.rules) {
      if (r.source === "applicant_age") ageRequired = true
    }

    const parentAnswers: Record<string, unknown> = {}
    for (const r of cond.rules) {
      if (r.source === "question" && r.question_id) {
        if (isVisible(r.question_id)) {
          const val = effectiveAnswerFor(r.question_id)
          if (val !== undefined) parentAnswers[r.question_id] = val
        }
      }
    }

    const results = cond.rules.map((r) => evaluateRule(r, applicantAge, parentAnswers, fieldValues ?? {}))
    const passed = cond.match === "any" ? results.some(Boolean) : results.every(Boolean)

    visiting.delete(qid)
    memoVisible.set(qid, passed)
    return passed
  }

  const visibleQuestions: ApplyQuestion[] = []
  const prunedAnswers: Record<string, string> = {}

  for (const q of questions) {
    if (!isVisible(q.id)) continue
    const ruleState = q.source_rules?.[source] ?? (q.required ? "required" : "optional")
    visibleQuestions.push({
      ...q,
      required: ruleState === "required",
    })
    if (answers[q.id] !== undefined) {
      prunedAnswers[q.id] = answers[q.id]
    }
  }

  return { visibleQuestions, prunedAnswers, ageRequired }
}

export function appendQuestionFilesToFormData(
  form: FormData,
  visibleQuestions: ApplyQuestion[],
  questionFiles: Record<string, File | null>,
): void {
  const visibleIds = new Set(visibleQuestions.map((q) => q.id))
  for (const [qid, file] of Object.entries(questionFiles)) {
    if (file && visibleIds.has(qid)) {
      form.append(`file_${qid}`, file)
    }
  }
}
