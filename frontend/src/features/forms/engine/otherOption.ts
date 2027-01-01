import type { FormLang } from "../schema/types";

export const OTHER_OPTION_ID = "__other__";
const OTHER_PREFIX = "__other__:";

export function isOtherValue(val: string): boolean {
  return val === OTHER_OPTION_ID || val.startsWith(OTHER_PREFIX);
}

export function getOtherText(val: string): string {
  if (val.startsWith(OTHER_PREFIX)) return val.slice(OTHER_PREFIX.length);
  return "";
}

export function encodeOtherValue(text: string): string {
  return `${OTHER_PREFIX}${text}`;
}

export function formatOptionValue(
  val: string,
  labelMap: Map<string, string>,
  lang: FormLang
): string {
  if (isOtherValue(val)) {
    const custom = getOtherText(val).trim();
    const otherLabel = lang === "ar" ? "أخرى" : "Other";
    return custom ? `${otherLabel}: ${custom}` : otherLabel;
  }
  return labelMap.get(val) ?? val;
}
