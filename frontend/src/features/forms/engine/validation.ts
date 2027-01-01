import { INPUT_BLOCK_TYPES, OPTION_BLOCK_TYPES } from "../schema/registry";
import type { FormBlock, FormLang } from "../schema/types";
import { resolveText } from "./bilingual";
import { isBlockRequired } from "./conditions";
import { getOtherText, isOtherValue } from "./otherOption";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function isEmpty(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

function msg(lang: FormLang, en: string, ar: string): string {
  return lang === "ar" ? ar : en;
}

export function validateBlockValue(
  block: FormBlock,
  value: unknown,
  allAnswers: Record<string, unknown>,
  lang: FormLang
): string | null {
  if (!INPUT_BLOCK_TYPES.has(block.type) || block.type === "hidden") return null;

  const required = isBlockRequired(block, allAnswers);
  if (isEmpty(value)) {
    return required ? msg(lang, "This field is required.", "هذا الحقل مطلوب.") : null;
  }

  const rules = block.validation ?? {};
  const config = block.config ?? {};

  if (block.type === "short_text" || block.type === "long_text" || block.type === "phone") {
    const s = String(value);
    const minLen = rules.min_length;
    const maxLen = rules.max_length ?? (typeof config.max_length === "number" ? config.max_length : undefined);
    if (minLen !== undefined && s.trim().length < minLen) {
      return msg(lang, `Must be at least ${minLen} characters.`, `يجب ألا يقل عن ${minLen} أحرف.`);
    }
    if (maxLen !== undefined && s.length > maxLen) {
      return msg(lang, `Must be at most ${maxLen} characters.`, `يجب ألا يتجاوز ${maxLen} حرفًا.`);
    }
    if (rules.pattern) {
      try {
        const re = new RegExp(rules.pattern);
        if (!re.test(s)) {
          return (
            resolveText(rules.pattern_message, lang) ||
            msg(lang, "Invalid format.", "صيغة الإدخال غير صحيحة.")
          );
        }
      } catch {
        // Ignore invalid author regex on client; server enforces.
      }
    }
  }

  if (block.type === "email") {
    if (!EMAIL_RE.test(String(value).trim())) {
      return msg(lang, "Enter a valid email address.", "أدخل بريدًا إلكترونيًا صحيحًا.");
    }
  }

  if (block.type === "url") {
    if (!/^https?:\/\//i.test(String(value).trim())) {
      return msg(
        lang,
        "Enter a valid URL starting with https:// or http://.",
        "أدخل رابطًا صحيحًا يبدأ بـ https:// أو http://."
      );
    }
  }

  if (block.type === "number" || block.type === "rating" || block.type === "scale") {
    const n = Number(value);
    if (!Number.isFinite(n)) {
      return msg(lang, "Enter a valid number.", "أدخل رقمًا صحيحًا.");
    }
    if (rules.min !== undefined && n < rules.min) {
      return msg(lang, `Must be at least ${rules.min}.`, `يجب أن تكون القيمة ${rules.min} على الأقل.`);
    }
    if (rules.max !== undefined && n > rules.max) {
      return msg(lang, `Must be at most ${rules.max}.`, `يجب ألا تتجاوز القيمة ${rules.max}.`);
    }
  }

  if (OPTION_BLOCK_TYPES.has(block.type) && Boolean(config.allow_other)) {
    const checkOther = (item: unknown) =>
      typeof item === "string" && isOtherValue(item) && getOtherText(item).trim() === "";
    if (Array.isArray(value) ? value.some(checkOther) : checkOther(value)) {
      return msg(lang, "Please specify your answer.", "يرجى تحديد إجابتك.");
    }
  }

  return null;
}

export function validateBlocks(
  blocks: FormBlock[],
  answers: Record<string, unknown>,
  lang: FormLang
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const block of blocks) {
    const err = validateBlockValue(block, answers[block.id], answers, lang);
    if (err) errors[block.id] = err;
  }
  return errors;
}
