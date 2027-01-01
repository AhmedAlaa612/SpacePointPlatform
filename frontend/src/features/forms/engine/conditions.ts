import { INPUT_BLOCK_TYPES } from "../schema/registry";
import type { ConditionGroup, ConditionRule, FormBlock } from "../schema/types";

function isEmpty(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === "object") return Object.keys(val as Record<string, unknown>).length === 0;
  return false;
}

function toNumber(val: unknown): number | null {
  if (typeof val === "boolean" || val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function evaluateRule(rule: ConditionRule, answers: Record<string, unknown>): boolean {
  const actual = answers[rule.field_id];
  const target = rule.value;

  switch (rule.operator) {
    case "is_empty":
      return isEmpty(actual);
    case "is_not_empty":
      return !isEmpty(actual);
    case "eq":
      if (Array.isArray(actual)) return actual.includes(target);
      if (typeof target === "boolean") {
        return typeof actual === "boolean"
          ? actual === target
          : String(actual ?? "").toLowerCase() === String(target).toLowerCase();
      }
      return String(actual ?? "") === String(target ?? "");
    case "neq":
      return !evaluateRule({ ...rule, operator: "eq" }, answers);
    case "contains":
      if (Array.isArray(actual)) {
        return actual.some((item) => String(item) === String(target ?? ""));
      }
      if (actual === null || actual === undefined || target === null || target === undefined) {
        return false;
      }
      return String(actual).toLowerCase().includes(String(target).toLowerCase());
    case "not_contains":
      return !evaluateRule({ ...rule, operator: "contains" }, answers);
    case "in":
      if (!Array.isArray(target)) return false;
      if (Array.isArray(actual)) return actual.some((a) => target.includes(a));
      return target.map(String).includes(String(actual ?? ""));
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const a = toNumber(actual);
      const b = toNumber(target);
      if (a === null || b === null) return false;
      if (rule.operator === "gt") return a > b;
      if (rule.operator === "gte") return a >= b;
      if (rule.operator === "lt") return a < b;
      return a <= b;
    }
    default:
      return false;
  }
}

export function evaluateCondition(
  group: ConditionGroup | null | undefined,
  answers: Record<string, unknown>
): boolean {
  if (!group || !group.rules || group.rules.length === 0) return true;
  const results = group.rules.map((r) => evaluateRule(r, answers));
  return group.match === "any" ? results.some(Boolean) : results.every(Boolean);
}

export function getVisibleBlocks(
  blocks: FormBlock[],
  answers: Record<string, unknown>
): FormBlock[] {
  return blocks.filter((b) => evaluateCondition(b.show_if, answers));
}

export function isBlockRequired(
  block: FormBlock,
  answers: Record<string, unknown>
): boolean {
  if (!INPUT_BLOCK_TYPES.has(block.type)) return false;
  if (block.required) return true;
  if (block.require_if?.rules?.length) {
    return evaluateCondition(block.require_if, answers);
  }
  return false;
}

export interface FormPageChunk {
  blocks: FormBlock[];
  nextLabel?: FormBlock["label"];
}

export function splitBlocksIntoPages(
  blocks: FormBlock[],
  includeEmptyTrailing = false
): FormPageChunk[] {
  const pages: FormPageChunk[] = [];
  let current: FormBlock[] = [];
  let sawTrailingBreak = false;

  for (const block of blocks) {
    if (block.type === "page_break") {
      if (current.length > 0) {
        pages.push({
          blocks: current,
          nextLabel: (block.config?.next_label as FormBlock["label"]) ?? undefined,
        });
        current = [];
        sawTrailingBreak = true;
      }
      continue;
    }
    current.push(block);
    sawTrailingBreak = false;
  }

  if (
    current.length > 0 ||
    pages.length === 0 ||
    (includeEmptyTrailing && sawTrailingBreak)
  ) {
    pages.push({ blocks: current });
  }
  return pages;
}
