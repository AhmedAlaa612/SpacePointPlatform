import { Link2, Mail, Minus, Phone, Plus } from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import type { BlockRenderProps } from "./types";

function baseInputStyle(error?: string) {
  return {
    borderRadius: "var(--sp-form-radius, 10px)",
    backgroundColor: "var(--sp-form-surface)",
    color: "var(--sp-form-text)",
    borderColor: error ? "#E11D48" : "var(--sp-form-border)",
    borderWidth: "1px",
    borderStyle: "solid" as const,
  };
}

function baseInputClass(isFocused: boolean, extra?: string) {
  const sizing = isFocused
    ? "w-full px-4 py-3.5 text-lg font-medium outline-none transition-colors focus:border-[var(--sp-form-accent)] focus:ring-2 focus:ring-[var(--sp-form-accent)]/20 placeholder:opacity-55"
    : "w-full px-3.5 py-2.5 text-sm font-medium outline-none transition-colors focus:border-[var(--sp-form-accent)] focus:ring-2 focus:ring-[var(--sp-form-accent)]/20 placeholder:opacity-55";
  return extra ? `${sizing} ${extra}` : sizing;
}

function getDecimalPlaces(step: number): number {
  if (!Number.isFinite(step) || Math.floor(step) === step) return 0;
  const s = String(step);
  const dot = s.indexOf(".");
  return dot >= 0 ? s.length - dot - 1 : 0;
}

function roundToPrecision(val: number, step: number): number {
  const places = getDecimalPlaces(step);
  if (places === 0) return Math.round(val);
  const factor = 10 ** places;
  return Math.round(val * factor) / factor;
}

export function LongTextBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  required,
  error,
  readOnly,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const currentValue = typeof value === "string" ? value : "";
  const rows = Math.max(2, Number(block.config?.rows) || 4);
  const minLength =
    typeof block.validation?.min_length === "number" ? block.validation.min_length : undefined;
  const maxLength =
    typeof block.validation?.max_length === "number"
      ? block.validation.max_length
      : typeof block.config?.max_length === "number"
        ? block.config.max_length
        : undefined;
  const placeholder =
    resolveText(block.placeholder, lang) ||
    (lang === "ar" ? "اكتب التفاصيل هنا..." : "Share details here...");
  const len = currentValue.length;
  const showCounter = minLength !== undefined || maxLength !== undefined;
  const belowMin = minLength !== undefined && len > 0 && len < minLength;
  const overMax = maxLength !== undefined && len > maxLength;
  const atLimit = maxLength !== undefined && len >= maxLength;
  const satisfied =
    minLength !== undefined && len >= minLength && (maxLength === undefined || len <= maxLength);
  const counterColor =
    overMax || belowMin || atLimit
      ? "#E11D48"
      : satisfied
        ? "#16A34A"
        : "var(--sp-form-muted)";
  const counterText =
    minLength !== undefined && maxLength !== undefined
      ? `${len} / ${minLength}–${maxLength}`
      : minLength !== undefined
        ? `${len} / ${minLength}+`
        : `${len} / ${maxLength}`;

  return (
    <div className="space-y-1.5">
      <textarea
        rows={rows}
        value={currentValue}
        readOnly={readOnly}
        required={required}
        maxLength={maxLength}
        autoFocus={isFocused && !readOnly}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        onChange={(e) => onChange(e.target.value)}
        style={baseInputStyle(error)}
        className={baseInputClass(isFocused, "resize-y leading-relaxed")}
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

interface LeadingIconFieldProps extends BlockRenderProps {
  inputType: "email" | "tel" | "url";
  inputMode: "email" | "tel" | "url";
  autoComplete: string;
  defaultPlaceholder: string;
  icon: "mail" | "phone" | "link";
}

function LeadingIconField({
  block,
  value,
  onChange,
  lang,
  mode,
  required,
  error,
  onEnter,
  readOnly,
  inputType,
  inputMode,
  autoComplete,
  defaultPlaceholder,
  icon,
}: LeadingIconFieldProps) {
  const isFocused = mode === "focused";
  const placeholder = resolveText(block.placeholder, lang) || defaultPlaceholder;
  const Icon = icon === "mail" ? Mail : icon === "phone" ? Phone : Link2;

  return (
    <div className="relative w-full" dir="ltr">
      <Icon
        aria-hidden="true"
        style={{ color: "var(--sp-form-muted)" }}
        className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
      />
      <input
        type={inputType}
        inputMode={inputMode}
        autoComplete={autoComplete}
        dir="ltr"
        value={typeof value === "string" ? value : ""}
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
        style={baseInputStyle(error)}
        className={baseInputClass(isFocused, "ps-10 text-start")}
      />
    </div>
  );
}

export function EmailBlock(props: BlockRenderProps) {
  return (
    <LeadingIconField
      {...props}
      inputType="email"
      inputMode="email"
      autoComplete="email"
      defaultPlaceholder="name@example.com"
      icon="mail"
    />
  );
}

export function PhoneBlock(props: BlockRenderProps) {
  return (
    <LeadingIconField
      {...props}
      inputType="tel"
      inputMode="tel"
      autoComplete="tel"
      defaultPlaceholder="+971 50 000 0000"
      icon="phone"
    />
  );
}

export function UrlBlock(props: BlockRenderProps) {
  return (
    <LeadingIconField
      {...props}
      inputType="url"
      inputMode="url"
      autoComplete="url"
      defaultPlaceholder="https://"
      icon="link"
    />
  );
}

export function NumberBlock({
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
  const isFocused = mode === "focused";
  const rawStep = Number(block.config?.step);
  const step = Number.isFinite(rawStep) && rawStep > 0 ? rawStep : 1;
  const min =
    typeof block.validation?.min === "number" ? block.validation.min : undefined;
  const max =
    typeof block.validation?.max === "number" ? block.validation.max : undefined;
  const placeholder = resolveText(block.placeholder, lang) || "0";

  const hasValue = value !== null && value !== undefined && value !== "";
  const numericValue = hasValue ? Number(value) : NaN;
  const isValidNum = Number.isFinite(numericValue);

  const canDecrement =
    !readOnly && (min === undefined || !isValidNum || numericValue > min);
  const canIncrement =
    !readOnly && (max === undefined || !isValidNum || numericValue < max);

  const adjust = (delta: number) => {
    if (readOnly) return;
    const base = isValidNum ? numericValue : min !== undefined ? min : 0;
    let next = roundToPrecision(base + delta, step);
    if (min !== undefined && next < min) next = min;
    if (max !== undefined && next > max) next = max;
    onChange(next);
  };

  const stepperSize = isFocused ? "h-[54px] w-12" : "h-[42px] w-10";

  return (
    <div className="flex w-full items-stretch gap-2">
      <button
        type="button"
        disabled={!canDecrement}
        aria-label={lang === "ar" ? "إنقاص" : "Decrease"}
        onClick={() => adjust(-step)}
        style={{
          borderRadius: "var(--sp-form-radius, 10px)",
          backgroundColor: "var(--sp-form-surface)",
          color: "var(--sp-form-text)",
          borderColor: error ? "#E11D48" : "var(--sp-form-border)",
          borderWidth: "1px",
          borderStyle: "solid",
        }}
        className={`${stepperSize} inline-flex shrink-0 items-center justify-center transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <Minus className="h-4 w-4" />
      </button>

      <input
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={hasValue ? String(value) : ""}
        readOnly={readOnly}
        required={required}
        autoFocus={isFocused && !readOnly}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        onChange={(e) =>
          onChange(e.target.value === "" ? "" : Number(e.target.value))
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
        style={baseInputStyle(error)}
        className={baseInputClass(isFocused, "text-center tabular-nums")}
      />

      <button
        type="button"
        disabled={!canIncrement}
        aria-label={lang === "ar" ? "زيادة" : "Increase"}
        onClick={() => adjust(step)}
        style={{
          borderRadius: "var(--sp-form-radius, 10px)",
          backgroundColor: "var(--sp-form-surface)",
          color: "var(--sp-form-text)",
          borderColor: error ? "#E11D48" : "var(--sp-form-border)",
          borderWidth: "1px",
          borderStyle: "solid",
        }}
        className={`${stepperSize} inline-flex shrink-0 items-center justify-center transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function DateBlock({
  block,
  value,
  onChange,
  mode,
  required,
  error,
  onEnter,
  readOnly,
}: BlockRenderProps) {
  const isFocused = mode === "focused";
  const includeTime = Boolean(block.config?.include_time);

  return (
    <input
      type={includeTime ? "datetime-local" : "date"}
      value={typeof value === "string" ? value : ""}
      readOnly={readOnly}
      required={required}
      autoFocus={isFocused && !readOnly}
      aria-invalid={Boolean(error)}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && onEnter) {
          e.preventDefault();
          onEnter();
        }
      }}
      style={baseInputStyle(error)}
      className={baseInputClass(isFocused, "tabular-nums")}
    />
  );
}
