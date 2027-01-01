import { resolveText } from "../../engine/bilingual";
import type { BlockRenderProps } from "./types";

/**
 * Gold-standard reference block: Short Text.
 * Demonstrates SpacePoint's calm editorial spacing, crisp 1px focus ring,
 * Classic vs Focused optical sizing, and seamless EN/AR RTL parity.
 */
export function ShortTextBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  required,
  error,
  onEnter,
  readOnly,
}: BlockRenderProps) {
  const placeholder = resolveText(block.placeholder, lang) || (lang === "ar" ? "اكتب إجابتك..." : "Type your answer...");
  const isFocused = mode === "focused";
  const currentValue = typeof value === "string" ? value : "";
  const minLen =
    typeof block.validation?.min_length === "number" ? block.validation.min_length : undefined;
  const maxLen =
    typeof block.validation?.max_length === "number" ? block.validation.max_length : undefined;
  const len = currentValue.length;
  const showCounter = minLen !== undefined || maxLen !== undefined;
  const belowMin = minLen !== undefined && len > 0 && len < minLen;
  const overMax = maxLen !== undefined && len > maxLen;
  const satisfied =
    minLen !== undefined && len >= minLen && (maxLen === undefined || len <= maxLen);
  const counterColor =
    overMax || belowMin
      ? "#E11D48"
      : satisfied
        ? "#16A34A"
        : "var(--sp-form-muted)";
  const counterText =
    minLen !== undefined && maxLen !== undefined
      ? `${len} / ${minLen}–${maxLen}`
      : minLen !== undefined
        ? `${len} / ${minLen}+`
        : `${len} / ${maxLen}`;

  return (
    <div className="space-y-1.5">
      <input
        type="text"
        value={currentValue}
        readOnly={readOnly}
        required={required}
        autoFocus={isFocused && !readOnly}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        style={{
          borderRadius: "var(--sp-form-radius, 10px)",
          backgroundColor: "var(--sp-form-surface)",
          color: "var(--sp-form-text)",
          borderColor: error ? "#E11D48" : "var(--sp-form-border)",
        }}
        className={
          isFocused
            ? "w-full border bg-transparent px-4 py-3.5 text-lg font-medium outline-none transition-colors focus:border-[var(--sp-form-accent)] focus:ring-2 focus:ring-[var(--sp-form-accent)]/20 placeholder:opacity-55"
            : "w-full border px-3.5 py-2.5 text-sm font-medium outline-none transition-colors focus:border-[var(--sp-form-accent)] focus:ring-2 focus:ring-[var(--sp-form-accent)]/20 placeholder:opacity-55"
        }
      />
      {showCounter && (
        <div
          style={{ color: counterColor }}
          className="flex justify-end text-xs font-medium tabular-nums"
        >
          {counterText}
        </div>
      )}
    </div>
  );
}
