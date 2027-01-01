import { Check } from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import {
  OTHER_OPTION_ID,
  encodeOtherValue,
  getOtherText,
  isOtherValue,
} from "../../engine/otherOption";
import type { BlockOption } from "../../schema/types";
import type { BlockRenderProps } from "./types";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function getOptionCapacity(
  opt: BlockOption,
  optionUsage?: Record<string, number>
): { remaining: number; isFull: boolean } | null {
  if (
    typeof opt.max_capacity !== "number" ||
    !Number.isFinite(opt.max_capacity) ||
    opt.max_capacity < 1
  ) {
    return null;
  }
  const used = optionUsage?.[opt.id] ?? 0;
  const remaining = Math.max(0, opt.max_capacity - used);
  return { remaining, isFull: remaining === 0 };
}

/**
 * Gold-standard reference block: Single Choice.
 * Renders tactile lettered keycaps in Focused mode and clean flat selection
 * rows in Classic mode, always storing stable option IDs regardless of EN/AR.
 */
export function SingleChoiceBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  error,
  onEnter,
  readOnly,
  optionUsage,
}: BlockRenderProps) {
  const selectedId = typeof value === "string" ? value : "";
  const isFocused = mode === "focused";
  const allowOther = Boolean(block.config?.allow_other);
  const otherSelected = allowOther && isOtherValue(selectedId);

  const handleSelect = (optId: string) => {
    if (readOnly) return;
    const opt = block.options.find((o) => o.id === optId);
    const cap = opt ? getOptionCapacity(opt, optionUsage) : null;
    if (cap?.isFull && selectedId !== optId) return;
    onChange(optId);
    if (isFocused && onEnter) {
      window.setTimeout(() => onEnter(), 180);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-invalid={Boolean(error)}
      className={isFocused ? "flex flex-col gap-2.5" : "flex flex-col gap-2"}
    >
      {block.options.map((opt, idx) => {
        const selected = selectedId === opt.id;
        const cap = getOptionCapacity(opt, optionUsage);
        const isFull = Boolean(cap?.isFull);
        const isDisabled = Boolean(readOnly || (isFull && !selected));
        const label = resolveText(opt.label, lang) || opt.id;
        const keycap = LETTERS[idx] ?? String(idx + 1);
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={isDisabled}
            onClick={() => handleSelect(opt.id)}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              border: error && !selected ? "1px solid #E11D48" : "none",
              backgroundColor: selected ? "var(--sp-form-accent)" : "var(--sp-form-surface)",
              color: selected ? "var(--sp-form-accent-fg)" : "var(--sp-form-text)",
            }}
            className={`${
              isFocused
                ? "group flex w-full flex-col gap-1.5 px-4 py-3.5 text-start text-base font-medium"
                : "group flex w-full flex-col gap-1 px-3.5 py-2.5 text-start text-sm font-medium"
            } ${
              readOnly
                ? "cursor-default"
                : "transition-opacity enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            }`}
          >
            <span className="flex w-full min-w-0 items-center gap-3">
              <span
                style={{
                  color: selected ? "var(--sp-form-accent-fg)" : "var(--sp-form-muted)",
                  opacity: selected ? 0.85 : 1,
                }}
                className="w-4 shrink-0 text-center text-xs font-semibold tabular-nums"
              >
                {keycap}
              </span>
              <span className="min-w-0 flex-1 break-words">{label}</span>
            </span>
            {cap ? (
              <span className="flex w-full items-center justify-end gap-1.5">
                <span
                  style={
                    selected
                      ? { color: "var(--sp-form-accent-fg)", opacity: 0.85 }
                      : cap.isFull
                        ? undefined
                        : { color: "var(--sp-form-muted)" }
                  }
                  className={
                    !selected && cap.isFull
                      ? "text-[11px] font-semibold leading-none tabular-nums text-rose-500"
                      : "text-[11px] font-medium leading-none tabular-nums"
                  }
                >
                  {cap.isFull
                    ? lang === "ar"
                      ? "مكتمل"
                      : "Full"
                    : lang === "ar"
                      ? `متبقي ${cap.remaining}`
                      : `${cap.remaining} left`}
                </span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
              </span>
            ) : (
              selected && <Check className="h-3.5 w-3.5 shrink-0 self-end" />
            )}
          </button>
        );
      })}

      {allowOther && (
        <div className="space-y-2">
          <button
            type="button"
            role="radio"
            aria-checked={otherSelected}
            disabled={readOnly}
            onClick={() => {
              if (!readOnly && !otherSelected) onChange(OTHER_OPTION_ID);
            }}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              border: error && !otherSelected ? "1px solid #E11D48" : "none",
              backgroundColor: otherSelected ? "var(--sp-form-accent)" : "var(--sp-form-surface)",
              color: otherSelected ? "var(--sp-form-accent-fg)" : "var(--sp-form-text)",
            }}
            className={
              isFocused
                ? "group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-start text-base font-medium transition-opacity hover:opacity-90"
                : "group flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-start text-sm font-medium transition-opacity hover:opacity-90"
            }
          >
            <span className="flex items-center gap-3">
              <span
                style={{
                  color: otherSelected ? "var(--sp-form-accent-fg)" : "var(--sp-form-muted)",
                  opacity: otherSelected ? 0.85 : 1,
                }}
                className="w-4 shrink-0 text-center text-xs font-semibold tabular-nums"
              >
                {LETTERS[block.options.length] ?? String(block.options.length + 1)}
              </span>
              <span className="break-words">{lang === "ar" ? "أخرى" : "Other"}</span>
            </span>
            {otherSelected && <Check className="h-4 w-4 shrink-0" />}
          </button>

          {otherSelected && (
            <input
              type="text"
              dir={lang === "ar" ? "rtl" : "ltr"}
              readOnly={readOnly}
              autoFocus
              value={getOtherText(selectedId)}
              onChange={(e) => {
                const text = e.target.value;
                onChange(text ? encodeOtherValue(text) : OTHER_OPTION_ID);
              }}
              onKeyDown={(e) => {
                if (isFocused && e.key === "Enter" && onEnter) {
                  e.preventDefault();
                  onEnter();
                }
              }}
              placeholder={lang === "ar" ? "يرجى التحديد..." : "Please specify..."}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                color: "var(--sp-form-text)",
              }}
              className="h-10 w-full px-3.5 text-sm outline-none transition-colors focus:border-[var(--sp-form-accent)]"
            />
          )}
        </div>
      )}
    </div>
  );
}
