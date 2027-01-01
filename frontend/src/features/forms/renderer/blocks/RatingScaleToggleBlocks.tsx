import { useEffect, useRef, useState } from "react";
import { Check, Star, X } from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import {
  OTHER_OPTION_ID,
  encodeOtherValue,
  getOtherText,
  isOtherValue,
} from "../../engine/otherOption";
import type { BlockOption, LocalizedText } from "../../schema/types";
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

export function RatingBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  error,
  readOnly,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const maxStars = Math.max(1, Math.min(10, Number(block.config?.max_stars) || 5));
  const current =
    value === null || value === undefined || value === "" ? 0 : Number(value) || 0;
  const [hovered, setHovered] = useState<number | null>(null);
  const displayValue = hovered ?? current;

  return (
    <div
      className="flex flex-wrap items-center gap-3"
      onMouseLeave={() => setHovered(null)}
    >
      <div
        role="radiogroup"
        aria-invalid={Boolean(error)}
        className="flex flex-wrap items-center gap-2"
      >
        {Array.from({ length: maxStars }, (_, i) => {
          const n = i + 1;
          const isSelected = current === n;
          const isFilled = n <= displayValue;
          const isPreview = hovered !== null && n <= hovered && n > current;

          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={`${n} / ${maxStars}`}
              disabled={readOnly}
              onMouseEnter={() => {
                if (!readOnly) setHovered(n);
              }}
              onFocus={() => {
                if (!readOnly) setHovered(n);
              }}
              onBlur={() => setHovered(null)}
              onClick={() => {
                if (!readOnly) onChange(n);
              }}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                border: error && !isFilled ? "1px solid #E11D48" : "none",
                backgroundColor:
                  isFilled && !isPreview
                    ? "var(--sp-form-accent)"
                    : "var(--sp-form-surface)",
                color:
                  isFilled && !isPreview
                    ? "var(--sp-form-accent-fg)"
                    : isPreview
                      ? "var(--sp-form-accent)"
                      : "var(--sp-form-muted)",
              }}
              className={`inline-flex items-center justify-center transition-colors ${
                isFocused ? "h-12 w-12" : "h-10 w-10"
              } ${
                readOnly
                  ? "cursor-default"
                  : "disabled:cursor-not-allowed disabled:opacity-60"
              }`}
            >
              <Star
                className={isFocused ? "h-5 w-5" : "h-4 w-4"}
                fill={isFilled ? "currentColor" : "none"}
              />
            </button>
          );
        })}
      </div>

      <span
        aria-live="polite"
        style={{
          color: displayValue > 0 ? "var(--sp-form-text)" : "var(--sp-form-muted)",
        }}
        className="text-sm font-medium tabular-nums"
        title={lang === "ar" ? "التقييم" : "Rating"}
      >
        {displayValue} / {maxStars}
      </span>
    </div>
  );
}

export function ScaleBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  error,
  readOnly,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const min = typeof block.config?.min === "number" ? block.config.min : 1;
  const max = typeof block.config?.max === "number" ? block.config.max : 10;
  const count = Math.max(1, Math.min(21, max - min + 1));
  const current =
    value === null || value === undefined || value === "" ? null : Number(value);

  const minLabel = resolveText(
    block.config?.min_label as LocalizedText | undefined,
    lang
  );
  const maxLabel = resolveText(
    block.config?.max_label as LocalizedText | undefined,
    lang
  );

  return (
    <div className="w-full space-y-2">
      <div
        role="radiogroup"
        aria-invalid={Boolean(error)}
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        className="grid w-full gap-1 sm:gap-1.5"
      >
        {Array.from({ length: count }, (_, i) => {
          const n = min + i;
          const active = current === n;

          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={readOnly}
              onClick={() => {
                if (!readOnly) onChange(n);
              }}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                border: error && !active ? "1px solid #E11D48" : "none",
                backgroundColor: active
                  ? "var(--sp-form-accent)"
                  : "var(--sp-form-surface)",
                color: active
                  ? "var(--sp-form-accent-fg)"
                  : "var(--sp-form-text)",
              }}
              className={`inline-flex w-full min-w-0 items-center justify-center px-0.5 font-semibold tabular-nums ${
                isFocused ? "h-11 text-sm sm:text-base" : "h-10 text-xs sm:text-sm"
              } ${
                readOnly
                  ? "cursor-default"
                  : "transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-60"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>

      {(minLabel || maxLabel) && (
        <div
          style={{ color: "var(--sp-form-muted)" }}
          className="flex items-center justify-between gap-4 text-xs font-medium"
        >
          <span className="text-start">{minLabel}</span>
          <span className="text-end">{maxLabel}</span>
        </div>
      )}
    </div>
  );
}

export function ToggleBlock({
  value,
  onChange,
  lang,
  mode,
  error,
  onEnter,
  readOnly,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const boolVal = value === true ? true : value === false ? false : null;
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  const handleSelect = (next: boolean) => {
    if (readOnly) return;
    onChange(next);
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
    }
    if (isFocused && onEnter) {
      advanceTimerRef.current = window.setTimeout(() => {
        onEnter();
      }, 180);
    }
  };

  const options = [
    { v: true, label: lang === "ar" ? "نعم" : "Yes", Icon: Check },
    { v: false, label: lang === "ar" ? "لا" : "No", Icon: X },
  ];

  return (
    <div
      role="radiogroup"
      aria-invalid={Boolean(error)}
      className="flex flex-wrap items-center gap-2.5"
    >
      {options.map(({ v, label, Icon }) => {
        const active = boolVal === v;

        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={readOnly}
            onClick={() => handleSelect(v)}
            style={{
              borderRadius: "var(--sp-form-radius, 10px)",
              border: error && !active ? "1px solid #E11D48" : "none",
              backgroundColor: active
                ? "var(--sp-form-accent)"
                : "var(--sp-form-surface)",
              color: active
                ? "var(--sp-form-accent-fg)"
                : "var(--sp-form-text)",
            }}
            className={`inline-flex items-center justify-center gap-2 font-medium ${
              isFocused ? "px-6 py-3.5 text-base" : "px-5 py-2.5 text-sm"
            } ${
              readOnly
                ? "cursor-default"
                : "transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-60"
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function MultiSelectBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  error,
  readOnly,
  optionUsage,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const selected = Array.isArray(value) ? value.map(String) : [];
  const allowOther = Boolean(block.config?.allow_other);
  const otherEntry = selected.find(isOtherValue);
  const otherSelected = otherEntry !== undefined;
  const rawMax = Number(block.config?.max_selected);
  const maxSelected = Number.isFinite(rawMax) && rawMax > 0 ? Math.floor(rawMax) : null;
  const atLimit = maxSelected !== null && selected.length >= maxSelected;

  const toggleOpt = (optId: string) => {
    if (readOnly) return;
    if (selected.includes(optId)) {
      onChange(selected.filter((id) => id !== optId));
      return;
    }
    const opt = block.options.find((o) => o.id === optId);
    const cap = opt ? getOptionCapacity(opt, optionUsage) : null;
    if (cap?.isFull) return;
    if (maxSelected !== null && selected.length >= maxSelected) return;
    onChange([...selected, optId]);
  };

  const toggleOther = () => {
    if (readOnly) return;
    if (otherSelected) {
      onChange(selected.filter((id) => !isOtherValue(id)));
      return;
    }
    if (maxSelected !== null && selected.length >= maxSelected) return;
    onChange([...selected, OTHER_OPTION_ID]);
  };

  const updateOtherText = (text: string) => {
    if (readOnly) return;
    const encoded = text ? encodeOtherValue(text) : OTHER_OPTION_ID;
    onChange(selected.map((id) => (isOtherValue(id) ? encoded : id)));
  };

  return (
    <div className="space-y-2.5">
      <div
        role="group"
        aria-invalid={Boolean(error)}
        className={isFocused ? "flex flex-col gap-2.5" : "flex flex-col gap-2"}
      >
        {block.options.map((opt, idx) => {
          const isSelected = selected.includes(opt.id);
          const cap = getOptionCapacity(opt, optionUsage);
          const isFull = Boolean(cap?.isFull);
          const isBlocked = !isSelected && (atLimit || isFull);
          const label = resolveText(opt.label, lang) || opt.id;
          const keycap = LETTERS[idx] ?? String(idx + 1);

          return (
            <button
              key={opt.id}
              type="button"
              role="checkbox"
              aria-checked={isSelected}
              disabled={readOnly || isBlocked}
              onClick={() => toggleOpt(opt.id)}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                border: error && !isSelected ? "1px solid #E11D48" : "none",
                backgroundColor: isSelected
                  ? "var(--sp-form-accent)"
                  : "var(--sp-form-surface)",
                color: isSelected
                  ? "var(--sp-form-accent-fg)"
                  : "var(--sp-form-text)",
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
                    color: isSelected
                      ? "var(--sp-form-accent-fg)"
                      : "var(--sp-form-muted)",
                    opacity: isSelected ? 0.85 : 1,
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
                      isSelected
                        ? { color: "var(--sp-form-accent-fg)", opacity: 0.85 }
                        : cap.isFull
                          ? undefined
                          : { color: "var(--sp-form-muted)" }
                    }
                    className={
                      !isSelected && cap.isFull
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
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </span>
              ) : (
                isSelected && <Check className="h-3.5 w-3.5 shrink-0 self-end" />
              )}
            </button>
          );
        })}

        {allowOther && (
          <div className="space-y-2">
            <button
              type="button"
              role="checkbox"
              aria-checked={otherSelected}
              disabled={readOnly || (!otherSelected && atLimit)}
              onClick={toggleOther}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                border: error && !otherSelected ? "1px solid #E11D48" : "none",
                backgroundColor: otherSelected
                  ? "var(--sp-form-accent)"
                  : "var(--sp-form-surface)",
                color: otherSelected
                  ? "var(--sp-form-accent-fg)"
                  : "var(--sp-form-text)",
              }}
              className={`group flex w-full items-center justify-between gap-3 text-start font-medium ${
                isFocused ? "px-4 py-3.5 text-base" : "px-3.5 py-2.5 text-sm"
              } ${
                readOnly
                  ? "cursor-default"
                  : "transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              }`}
            >
              <span className="flex items-center gap-3">
                <span
                  style={{
                    color: otherSelected
                      ? "var(--sp-form-accent-fg)"
                      : "var(--sp-form-muted)",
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
                value={getOtherText(otherEntry ?? "")}
                onChange={(e) => updateOtherText(e.target.value)}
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

      <div
        style={{ color: "var(--sp-form-muted)" }}
        className="flex justify-end text-xs font-medium tabular-nums"
      >
        {maxSelected !== null
          ? lang === "ar"
            ? `${selected.length} / ${maxSelected} محدد`
            : `${selected.length} / ${maxSelected} selected`
          : lang === "ar"
            ? `${selected.length} محدد`
            : `${selected.length} selected`}
      </div>
    </div>
  );
}
