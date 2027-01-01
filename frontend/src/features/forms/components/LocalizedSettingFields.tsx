import type { CSSProperties } from "react";
import { getTextDir } from "../engine/bilingual";
import type { FormLang, LocalizedText } from "../schema/types";

const AR_FONT_STYLE: CSSProperties = {
  fontFamily: '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
};

export function readLocalizedSettingValue(
  value: LocalizedText | null | undefined,
  lang: FormLang
): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

export interface LocalizedSettingFieldsProps {
  id: string;
  label: string;
  value: LocalizedText | null | undefined;
  languages: FormLang[];
  onChange: (lang: FormLang, value: string) => void;
  placeholder?: string | ((lang: FormLang) => string);
  multiline?: boolean;
  rows?: number;
}

export function LocalizedSettingFields({
  id,
  label,
  value,
  languages,
  onChange,
  placeholder,
  multiline = false,
  rows = 3,
}: LocalizedSettingFieldsProps) {
  const gridClass =
    languages.length > 1 ? "grid grid-cols-1 gap-4 bg-transparent sm:grid-cols-2" : "";

  return (
    <div className={gridClass}>
      {languages.map((lang) => {
        const fieldId = `${id}-${lang}`;
        const fieldPlaceholder =
          typeof placeholder === "function" ? placeholder(lang) : placeholder;
        const dir = getTextDir(lang);
        const style = lang === "ar" ? AR_FONT_STYLE : undefined;
        const sharedClass =
          "w-full rounded-[10px] border border-border bg-transparent px-3.5 text-start text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary";
        const inputClass = `h-10 ${sharedClass}`;
        const textareaClass = `resize-y py-2.5 ${sharedClass}`;

        return (
          <div key={lang} className="min-w-0 bg-transparent">
            <label
              htmlFor={fieldId}
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              {label} ({lang.toUpperCase()})
            </label>
            {multiline ? (
              <textarea
                id={fieldId}
                rows={rows}
                dir={dir}
                style={style}
                value={readLocalizedSettingValue(value, lang)}
                onChange={(e) => onChange(lang, e.target.value)}
                placeholder={fieldPlaceholder}
                className={textareaClass}
              />
            ) : (
              <input
                id={fieldId}
                type="text"
                dir={dir}
                style={style}
                value={readLocalizedSettingValue(value, lang)}
                onChange={(e) => onChange(lang, e.target.value)}
                placeholder={fieldPlaceholder}
                className={inputClass}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
