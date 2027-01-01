import type { FormLang, LanguageMode, LocalizedText } from "../schema/types";

export function resolveText(
  value: LocalizedText | null | undefined,
  lang: FormLang,
  fallback: FormLang = "en"
): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const primary = value[lang];
  if (primary && primary.trim()) return primary;
  const secondary = value[fallback];
  if (secondary && secondary.trim()) return secondary;
  const other: FormLang = lang === "en" ? "ar" : "en";
  return value[other] ?? "";
}

export function setLocalizedText(
  current: LocalizedText | null | undefined,
  lang: FormLang,
  text: string
): { en?: string; ar?: string } {
  const base =
    !current
      ? {}
      : typeof current === "string"
        ? { en: current }
        : { ...current };
  return { ...base, [lang]: text };
}

export function getTextDir(lang: FormLang): "ltr" | "rtl" {
  return lang === "ar" ? "rtl" : "ltr";
}

export function getAllowedLanguages(mode: LanguageMode): FormLang[] {
  if (mode === "en") return ["en"];
  if (mode === "ar") return ["ar"];
  return ["en", "ar"];
}

export function resolveEffectiveLanguage(
  mode: LanguageMode,
  defaultLang: FormLang,
  requested?: string | null
): FormLang {
  if (mode === "en") return "en";
  if (mode === "ar") return "ar";
  if (requested === "ar" || requested === "en") return requested;
  return defaultLang;
}

export function buildPublicFormPath(
  slug: string,
  target: "default" | "ar" | "en" = "default"
): string {
  const safeSlug = encodeURIComponent(slug);
  if (target === "ar") return `/f/${safeSlug}/ar`;
  if (target === "en") return `/f/${safeSlug}/en`;
  return `/f/${safeSlug}`;
}
