import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/SearchableSelect";
import { resolveText } from "../../engine/bilingual";
import {
  OTHER_OPTION_ID,
  encodeOtherValue,
  getOtherText,
  isOtherValue,
} from "../../engine/otherOption";
import type { BlockOption } from "../../schema/types";
import type { BlockRenderProps } from "./types";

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
 * Gold-standard reference block: Dropdown.
 * Reuses SpacePoint's canonical Radix-portal SearchableSelect so every dropdown
 * across both the studio and public renderer stays searchable with zero truncation.
 */
export function DropdownBlock({
  block,
  value,
  onChange,
  lang,
  mode,
  onEnter,
  readOnly,
  optionUsage,
}: BlockRenderProps) {
  const allowOther = Boolean(block.config?.allow_other);
  const strVal = typeof value === "string" ? value : "";
  const otherSelected = allowOther && isOtherValue(strVal);

  const options: SearchableSelectOption[] = block.options.map((opt) => {
    const cap = getOptionCapacity(opt, optionUsage);
    const isFull = Boolean(cap?.isFull);
    const sublabel = cap
      ? isFull
        ? lang === "ar"
          ? "مكتمل"
          : "Full"
        : lang === "ar"
          ? `متبقي ${cap.remaining}`
          : `${cap.remaining} left`
      : undefined;

    return {
      value: opt.id,
      label: resolveText(opt.label, lang) || opt.id,
      sublabel,
      disabled: isFull && strVal !== opt.id,
      keywords:
        typeof opt.label === "object"
          ? `${opt.label.en ?? ""} ${opt.label.ar ?? ""}`
          : String(opt.label ?? ""),
    };
  });

  if (allowOther) {
    options.push({
      value: OTHER_OPTION_ID,
      label: lang === "ar" ? "أخرى" : "Other",
      keywords: "other أخرى",
    });
  }

  const placeholder =
    resolveText(block.placeholder, lang) ||
    (lang === "ar" ? "اختر خيارًا..." : "Choose an option...");

  return (
    <div className="space-y-2.5">
      <SearchableSelect
        value={otherSelected ? OTHER_OPTION_ID : strVal}
        onChange={(val) => {
          const opt = block.options.find((o) => o.id === val);
          const cap = opt ? getOptionCapacity(opt, optionUsage) : null;
          if (cap?.isFull && strVal !== val) return;
          onChange(val);
        }}
        options={options}
        placeholder={placeholder}
        searchPlaceholder={lang === "ar" ? "ابحث..." : "Search options..."}
        emptyText={lang === "ar" ? "لا توجد نتائج" : "No matching options"}
        disabled={readOnly}
        className={mode === "focused" ? "h-12 w-full text-base" : "h-10 w-full text-sm"}
      />

      {otherSelected && (
        <input
          type="text"
          dir={lang === "ar" ? "rtl" : "ltr"}
          readOnly={readOnly}
          autoFocus
          value={getOtherText(strVal)}
          onChange={(e) => {
            const text = e.target.value;
            onChange(text ? encodeOtherValue(text) : OTHER_OPTION_ID);
          }}
          onKeyDown={(e) => {
            if (mode === "focused" && e.key === "Enter" && onEnter) {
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
  );
}
