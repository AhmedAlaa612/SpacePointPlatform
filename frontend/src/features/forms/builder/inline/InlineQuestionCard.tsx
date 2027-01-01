import { useEffect, useMemo, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  Copy,
  CreditCard,
  EyeOff,
  GitBranch,
  GripVertical,
  Image as ImageIcon,
  Lock,
  Plus,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/SearchableSelect";
import { resolveText, setLocalizedText } from "../../engine/bilingual";
import {
  PAYMENT_CURRENCIES,
  PAYMENT_TAX_MODES,
  type ComputedFormPayment,
} from "../../engine/payment";
import { BlockRenderer } from "../../renderer/blocks/BlockRenderer";
import { PaymentSummaryCard } from "../../renderer/blocks/PaymentBlock";
import {
  BLOCK_LIST,
  BLOCK_REGISTRY,
  OPTION_BLOCK_TYPES,
  makeBlockId,
} from "../../schema/registry";
import type {
  BlockOption,
  BlockType,
  FormBlock,
  FormLang,
  FormSettings,
  LocalizedText,
  PaymentCurrency,
  PaymentTaxMode,
} from "../../schema/types";
import { ConditionGroupEditor } from "../logic/ConditionGroupEditor";
import { ValidationRulesEditor } from "../logic/ValidationRulesEditor";
import { BlockMediaEditor } from "../media/BlockMediaEditor";
import { MediaBlockInspector } from "../media/MediaBlockInspector";
import { PictureChoiceOptionsEditor } from "../media/PictureChoiceOptionsEditor";

export interface InlineQuestionCardProps {
  formId: string;
  block: FormBlock;
  allBlocks: FormBlock[];
  index: number;
  totalCount: number;
  displayNumber: number | null;
  active: boolean;
  previewLang: FormLang;
  settings: FormSettings;
  paymentSummary: ComputedFormPayment | null;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<FormBlock>) => void;
  onDuplicate: (block: FormBlock) => void;
  onDelete: (id: string) => void;
  onMoveToPosition: (id: string, pos: number) => void;
  onUpdateSettings: (patch: Partial<FormSettings>) => void;
  onOpenBulkOptions: (blockId: string) => void;
  onOpenPreviewCheckout: () => void;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const SELF_TITLED_TYPES = new Set<BlockType>([
  "heading_text",
  "divider",
  "page_break",
  "image",
  "video",
  "pdf",
  "payment",
]);

const CHOICE_LIST_TYPES = new Set<BlockType>([
  "single_choice",
  "multi_select",
  "dropdown",
]);

const NO_INLINE_PREVIEW_TYPES = new Set<BlockType>([
  "single_choice",
  "multi_select",
  "dropdown",
  "picture_choice",
  "payment",
  "page_break",
  "hidden",
]);

function getLocalizedDraft(
  value: LocalizedText | null | undefined,
  lang: FormLang
): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

function countAdvancedOptions(block: FormBlock): number {
  let count = 0;
  if (block.media?.url) count += 1;
  if (block.show_if?.rules?.length) count += block.show_if.rules.length;
  if (block.require_if?.rules?.length) count += block.require_if.rules.length;
  if (block.prefill_param?.trim()) count += 1;
  const v = block.validation;
  if (
    v &&
    (v.min_length !== undefined ||
      v.max_length !== undefined ||
      v.min !== undefined ||
      v.max !== undefined ||
      Boolean(v.pattern) ||
      Boolean(getLocalizedDraft(v.pattern_message, "en")) ||
      Boolean(getLocalizedDraft(v.pattern_message, "ar")))
  ) {
    count += 1;
  }
  return count;
}

function InlineOrderInput({
  value,
  totalCount,
  disabled,
  onCommit,
}: {
  value: number;
  totalCount: number;
  disabled?: boolean;
  onCommit: (pos: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    if (!Number.isFinite(parsed) || parsed === value) {
      setText(String(value));
      return;
    }
    onCommit(parsed);
    setText(String(value));
  };

  return (
    <input
      type="number"
      aria-label="Block order number"
      title={`Block order (1-${totalCount})`}
      value={text}
      min={1}
      max={totalCount}
      inputMode="numeric"
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setText(String(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        borderColor: "var(--sp-form-border)",
        color: "var(--sp-form-text)",
        backgroundColor: "transparent",
      }}
      className="h-8 w-11 shrink-0 rounded-[10px] border px-1 text-center text-xs font-semibold tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)] disabled:opacity-50"
    />
  );
}

export function InlineQuestionCard({
  formId,
  block,
  allBlocks,
  index,
  totalCount,
  displayNumber,
  active,
  previewLang,
  settings,
  paymentSummary,
  onSelect,
  onUpdate,
  onDuplicate,
  onDelete,
  onMoveToPosition,
  onUpdateSettings,
  onOpenBulkOptions,
  onOpenPreviewCheckout,
}: InlineQuestionCardProps) {
  const isAr = previewLang === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const isPayment = block.type === "payment";
  const meta = BLOCK_REGISTRY[block.type];
  const isInput = Boolean(meta?.isInput);
  const paymentEnabled = Boolean(settings.payment_enabled);
  const quizEnabled = Boolean(settings.quiz_enabled);
  const currency = settings.payment_currency ?? "AED";
  const [optionsOpen, setOptionsOpen] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: block.id,
    disabled: isPayment,
  });

  useEffect(() => {
    if (!active) setOptionsOpen(false);
  }, [active]);

  const typeSelectOptions: SearchableSelectOption[] = useMemo(
    () =>
      BLOCK_LIST.filter((entry) => entry.type !== "payment").map((entry) => ({
        value: entry.type,
        label: entry.label,
        sublabel: entry.category,
        keywords: `${entry.type} ${entry.category}`,
      })),
    []
  );

  const patchBlock = (patch: Partial<FormBlock>) => onUpdate(block.id, patch);

  const updateConfig = (patch: Record<string, unknown>) => {
    patchBlock({ config: { ...(block.config ?? {}), ...patch } });
  };

  const handleTypeSwitch = (nextValue: string) => {
    const nextType = nextValue as BlockType;
    if (!nextType || nextType === block.type || nextType === "payment") return;
    const nextMeta = BLOCK_REGISTRY[nextType];
    if (!nextMeta) return;

    const wasOption = OPTION_BLOCK_TYPES.has(block.type);
    const willBeOption = OPTION_BLOCK_TYPES.has(nextType);
    let nextOptions: BlockOption[] = [];
    if (willBeOption) {
      nextOptions =
        wasOption && block.options.length > 0
          ? block.options
          : [
              { id: makeBlockId("opt"), label: { en: "Option 1", ar: "خيار 1" } },
              { id: makeBlockId("opt"), label: { en: "Option 2", ar: "خيار 2" } },
            ];
    }

    patchBlock({
      type: nextType,
      required: nextMeta.isInput ? block.required : false,
      placeholder: nextMeta.isInput
        ? block.placeholder ??
          (nextMeta.defaultPlaceholder
            ? typeof nextMeta.defaultPlaceholder === "string"
              ? { en: nextMeta.defaultPlaceholder }
              : { ...nextMeta.defaultPlaceholder }
            : null)
        : null,
      options: nextOptions,
      config: { ...nextMeta.defaultConfig },
      validation: nextMeta.isInput ? block.validation : {},
    });
  };

  const updateOption = (optId: string, patch: Partial<BlockOption>) => {
    patchBlock({
      options: block.options.map((opt) =>
        opt.id === optId ? { ...opt, ...patch } : opt
      ),
    });
  };

  const addOption = () => {
    const nextNum = block.options.length + 1;
    patchBlock({
      options: [
        ...block.options,
        {
          id: makeBlockId("opt"),
          label: { en: `Option ${nextNum}`, ar: `خيار ${nextNum}` },
        },
      ],
    });
  };

  const removeOption = (optId: string) => {
    patchBlock({
      options: block.options.filter((opt) => opt.id !== optId),
    });
  };

  const hasLogic = Boolean(
    block.show_if?.rules?.length || block.require_if?.rules?.length
  );
  const hasMedia = Boolean(block.media?.url);
  const advancedCount = countAdvancedOptions(block);
  const displayLabel =
    resolveText(block.label, previewLang) || meta?.label || block.type;
  const displayDesc = resolveText(block.description, previewLang);
  const selfTitled = SELF_TITLED_TYPES.has(block.type);
  const allowOther = Boolean(block.config?.allow_other);

  const inlineInputStyle = {
    borderColor: "var(--sp-form-border)",
    color: "var(--sp-form-text)",
    backgroundColor: "transparent",
  };

  const pillStyle = (isSelected: boolean) => ({
    borderWidth: "1px",
    borderStyle: "solid" as const,
    borderColor: isSelected
      ? "var(--sp-form-accent)"
      : "var(--sp-form-border)",
    backgroundColor: isSelected
      ? "color-mix(in srgb, var(--sp-form-accent) 12%, transparent)"
      : "transparent",
    color: isSelected ? "var(--sp-form-accent)" : "var(--sp-form-muted)",
  });

  const renderPageBreakPreview = () => {
    const nextLabel =
      resolveText(
        block.config?.next_label as LocalizedText | undefined,
        previewLang
      ) || (isAr ? "متابعة" : "Continue");
    return (
      <div className="flex items-center gap-3 py-1">
        <div
          style={{ borderColor: "var(--sp-form-border)" }}
          className="flex-1 border-t border-dashed"
        />
        <span
          style={{ color: "var(--sp-form-muted)" }}
          className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide"
        >
          <Scissors className="h-3.5 w-3.5 shrink-0" />
          <span>{isAr ? "فاصل صفحة" : "Page Break"}</span>
        </span>
        <span
          style={{
            borderColor: "var(--sp-form-border)",
            color: "var(--sp-form-text)",
          }}
          className="inline-flex shrink-0 items-center rounded-[10px] border px-2.5 py-0.5 text-[11px] font-medium"
        >
          {nextLabel}
        </span>
        <div
          style={{ borderColor: "var(--sp-form-border)" }}
          className="flex-1 border-t border-dashed"
        />
      </div>
    );
  };

  const renderHiddenPreview = () => (
    <div
      style={{
        borderColor: "var(--sp-form-border)",
        color: "var(--sp-form-muted)",
      }}
      className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed px-3 py-2 text-xs"
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        <EyeOff className="h-3.5 w-3.5 shrink-0" />
        <span>{isAr ? "حقل مخفي" : "Hidden field"}</span>
      </span>
      {block.prefill_param && (
        <span
          dir="ltr"
          style={{ color: "var(--sp-form-text)" }}
          className="font-mono text-[11px]"
        >
          ?{block.prefill_param}=
        </span>
      )}
    </div>
  );

  const renderMediaAttachmentPreview = () => {
    if (!block.media?.url) return null;
    const fit = block.media.fit === "contain" ? "object-contain p-1" : "object-cover";
    return (
      <img
        src={block.media.url}
        alt={resolveText(block.media.alt, previewLang)}
        style={{
          borderColor: "var(--sp-form-border)",
          objectPosition: `${block.media.focal_x}% ${block.media.focal_y}%`,
          filter: `brightness(${block.media.brightness}%)`,
        }}
        className={`max-h-48 w-full rounded-[10px] border ${fit}`}
      />
    );
  };

  if (!active) {
    return (
      <div
        ref={setNodeRef}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(block.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(block.id);
          }
        }}
        style={{
          transform: CSS.Transform.toString(transform),
          transition,
          backgroundColor: "var(--sp-form-surface)",
          borderColor: "var(--sp-form-border)",
          borderWidth: "1px",
          borderStyle: "solid",
          borderRadius: "var(--sp-form-radius, 10px)",
          color: "var(--sp-form-text)",
          opacity: isDragging ? 0.65 : 1,
          zIndex: isDragging ? 20 : undefined,
        }}
        className="group cursor-pointer p-4 text-start transition-colors sm:p-5"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isPayment ? (
              <span
                style={{ color: "var(--sp-form-muted)" }}
                className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold"
                title="Always last step"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>{isAr ? "الأخير" : "Last"}</span>
              </span>
            ) : (
              <button
                type="button"
                {...attributes}
                {...listeners}
                onClick={(e) => e.stopPropagation()}
                aria-label="Drag to reorder"
                style={{ color: "var(--sp-form-muted)" }}
                className="inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded-[10px] opacity-60 transition-opacity hover:opacity-100 active:cursor-grabbing"
              >
                <GripVertical className="h-4 w-4" />
              </button>
            )}

            {displayNumber !== null && !isPayment && (
              <span
                style={{ color: "var(--sp-form-muted)" }}
                className="shrink-0 text-xs font-semibold tabular-nums"
              >
                {displayNumber}
              </span>
            )}

            {isPayment && (
              <span
                style={{ color: "var(--sp-form-muted)" }}
                className="text-[11px] font-semibold uppercase tracking-wide"
              >
                {meta?.label ?? "Stripe Payment"}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasLogic && (
              <span
                style={{
                  borderColor: "var(--sp-form-accent)",
                  color: "var(--sp-form-accent)",
                }}
                className="inline-flex items-center gap-1 rounded-[10px] border px-2 py-0.5 text-[11px] font-medium"
                aria-label="Has conditional logic"
              >
                <GitBranch className="h-3 w-3 shrink-0" />
                <span>{isAr ? "منطق" : "Logic"}</span>
              </span>
            )}
            {hasMedia && (
              <span
                style={{
                  borderColor: "var(--sp-form-border)",
                  color: "var(--sp-form-muted)",
                }}
                className="inline-flex items-center gap-1 rounded-[10px] border px-2 py-0.5 text-[11px] font-medium"
                aria-label="Has attached media"
              >
                <ImageIcon className="h-3 w-3 shrink-0" />
                <span>{isAr ? "وسائط" : "Media"}</span>
              </span>
            )}
          </div>
        </div>

        {!selfTitled && (
          <div className="mb-3 space-y-1">
            <div className="break-words text-sm font-semibold">
              {displayLabel}
              {block.required && <span className="ms-1 text-rose-500">*</span>}
            </div>
            {displayDesc && (
              <p
                style={{ color: "var(--sp-form-muted)" }}
                className="break-words text-xs leading-relaxed whitespace-pre-line"
              >
                {displayDesc}
              </p>
            )}
          </div>
        )}

        {hasMedia && isInput && block.type !== "hidden" && (
          <div className="mb-3">{renderMediaAttachmentPreview()}</div>
        )}

        {block.type === "page_break" ? (
          renderPageBreakPreview()
        ) : block.type === "hidden" ? (
          renderHiddenPreview()
        ) : (
          <div className="pointer-events-none select-none">
            <BlockRenderer
              block={block}
              value={undefined}
              onChange={() => {}}
              lang={previewLang}
              mode="classic"
              required={block.required}
              readOnly
              paymentSummary={isPayment ? paymentSummary : undefined}
              allowPromoCodes={Boolean(settings.payment_allow_promo_codes)}
              previewMode
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        backgroundColor: "var(--sp-form-surface)",
        borderColor: "var(--sp-form-accent)",
        borderWidth: "2px",
        borderStyle: "solid",
        borderRadius: "var(--sp-form-radius, 10px)",
        color: "var(--sp-form-text)",
        opacity: isDragging ? 0.75 : 1,
        zIndex: isDragging ? 20 : undefined,
      }}
      className="space-y-4 p-4 sm:p-5"
    >
      {/* Top row: handle/lock, order input (or Last badge), inline label input, type switcher */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2 sm:shrink-0">
          {isPayment ? (
            <span
              style={{
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-muted)",
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[10px] border px-2.5 text-[11px] font-semibold"
              title="Always last step"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>{isAr ? "الأخير" : "Last"}</span>
            </span>
          ) : (
            <>
              <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label="Drag to reorder"
                style={{ color: "var(--sp-form-muted)" }}
                className="inline-flex h-8 w-5 shrink-0 cursor-grab items-center justify-center rounded-[10px] hover:opacity-80 active:cursor-grabbing"
              >
                <GripVertical className="h-4 w-4" />
              </button>
              <InlineOrderInput
                value={index + 1}
                totalCount={totalCount}
                onCommit={(pos) => onMoveToPosition(block.id, pos)}
              />
            </>
          )}
        </div>

        <input
          type="text"
          dir={dir}
          aria-label={isAr ? "عنوان السؤال" : "Question label"}
          value={getLocalizedDraft(block.label, previewLang)}
          placeholder={
            isAr
              ? "اكتب السؤال هنا..."
              : resolveText(meta?.defaultLabel, "en") || "Question title..."
          }
          onChange={(e) =>
            patchBlock({
              label: setLocalizedText(block.label, previewLang, e.target.value),
            })
          }
          style={inlineInputStyle}
          className="h-10 min-w-0 flex-1 rounded-[10px] border px-3 text-sm font-semibold outline-none transition-colors placeholder:font-normal placeholder:opacity-60 focus:border-[var(--sp-form-accent)]"
        />

        {!isPayment && (
          <div className="w-full sm:w-48 sm:shrink-0">
            <SearchableSelect
              value={block.type}
              onChange={handleTypeSwitch}
              options={typeSelectOptions}
              placeholder="Block type"
              searchPlaceholder="Search types..."
              ariaLabel="Block type"
              className="w-full"
            />
          </div>
        )}
      </div>

      {/* Inline description & placeholder */}
      <div className="space-y-2.5">
        <input
          type="text"
          dir={dir}
          aria-label={isAr ? "وصف اختياري" : "Optional description"}
          value={getLocalizedDraft(block.description, previewLang)}
          placeholder={
            isAr ? "وصف اختياري..." : "Description (optional)..."
          }
          onChange={(e) =>
            patchBlock({
              description: setLocalizedText(
                block.description,
                previewLang,
                e.target.value
              ),
            })
          }
          style={{
            borderBottomColor: "var(--sp-form-border)",
            color: "var(--sp-form-muted)",
            backgroundColor: "transparent",
          }}
          className="h-8 w-full rounded-none border-0 border-b px-1 text-xs outline-none transition-colors placeholder:opacity-60 focus:border-[var(--sp-form-accent)]"
        />

        {isInput && block.type !== "hidden" && (
          <div className="space-y-1">
            <label
              htmlFor={`inl-ph-${block.id}`}
              style={{ color: "var(--sp-form-muted)" }}
              className="block text-[11px] font-semibold"
            >
              {isAr
                ? "النص الإرشادي (AR)"
                : `Placeholder (${previewLang.toUpperCase()})`}
            </label>
            <input
              id={`inl-ph-${block.id}`}
              type="text"
              dir={dir}
              value={getLocalizedDraft(block.placeholder, previewLang)}
              placeholder={
                isAr ? "نص إرشادي داخل الحقل..." : "Placeholder text..."
              }
              onChange={(e) =>
                patchBlock({
                  placeholder: setLocalizedText(
                    block.placeholder,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              style={inlineInputStyle}
              className="h-9 w-full rounded-[10px] border px-3 text-xs outline-none transition-colors placeholder:opacity-60 focus:border-[var(--sp-form-accent)]"
            />
          </div>
        )}
      </div>

      {/* Contextual inline body */}
      {CHOICE_LIST_TYPES.has(block.type) && (
        <div className="space-y-2.5">
          <div className="space-y-2">
            {block.options.map((opt, optIdx) => {
              const letter = LETTERS[optIdx] ?? String(optIdx + 1);
              return (
                <div
                  key={opt.id}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span
                    style={{ color: "var(--sp-form-muted)" }}
                    className="w-5 shrink-0 text-center text-xs font-semibold tabular-nums"
                  >
                    {letter}
                  </span>

                  <input
                    type="text"
                    dir={dir}
                    aria-label={`Option ${letter} label`}
                    value={getLocalizedDraft(opt.label, previewLang)}
                    placeholder={
                      isAr ? `خيار ${optIdx + 1}` : `Option ${optIdx + 1}`
                    }
                    onChange={(e) =>
                      updateOption(opt.id, {
                        label: setLocalizedText(
                          opt.label,
                          previewLang,
                          e.target.value
                        ),
                      })
                    }
                    style={inlineInputStyle}
                    className="h-9 min-w-[140px] flex-1 rounded-[10px] border px-3 text-sm outline-none transition-colors placeholder:opacity-60 focus:border-[var(--sp-form-accent)]"
                  />

                  <input
                    type="number"
                    min={1}
                    value={opt.max_capacity ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const parsed = raw
                        ? Math.max(1, Math.floor(Number(raw)))
                        : undefined;
                      updateOption(opt.id, {
                        max_capacity:
                          parsed && Number.isFinite(parsed) ? parsed : undefined,
                      });
                    }}
                    placeholder={isAr ? "مقاعد" : "Seats"}
                    title="Max seats (optional)"
                    aria-label="Max seats"
                    style={inlineInputStyle}
                    className="h-9 w-16 shrink-0 rounded-[10px] border px-2 text-center text-xs tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)]"
                  />

                  {paymentEnabled && (
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={opt.price ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        const parsed = raw === "" ? undefined : Number(raw);
                        updateOption(opt.id, {
                          price:
                            parsed !== undefined && Number.isFinite(parsed)
                              ? Math.max(0, parsed)
                              : undefined,
                        });
                      }}
                      placeholder={currency}
                      title="Option price (optional)"
                      aria-label="Option price"
                      style={inlineInputStyle}
                      className="h-9 w-20 shrink-0 rounded-[10px] border px-2 text-center text-xs tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)]"
                    />
                  )}

                  {quizEnabled && (
                    <>
                      <input
                        type="number"
                        step="any"
                        value={opt.points ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const parsed = raw === "" ? undefined : Number(raw);
                          updateOption(opt.id, {
                            points:
                              parsed !== undefined && Number.isFinite(parsed)
                                ? parsed
                                : undefined,
                          });
                        }}
                        placeholder="Pts"
                        title="Points"
                        aria-label="Option points"
                        style={inlineInputStyle}
                        className="h-9 w-14 shrink-0 rounded-[10px] border px-1.5 text-center text-xs tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)]"
                      />
                      <button
                        type="button"
                        aria-label={
                          opt.is_correct ? "Marked correct" : "Mark correct"
                        }
                        title={
                          opt.is_correct ? "Correct answer" : "Mark as correct"
                        }
                        onClick={() =>
                          updateOption(opt.id, { is_correct: !opt.is_correct })
                        }
                        style={{
                          borderWidth: "1px",
                          borderStyle: "solid",
                          borderColor: opt.is_correct
                            ? "#16A34A"
                            : "var(--sp-form-border)",
                        }}
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                          opt.is_correct
                            ? "bg-green-500/15 text-green-600"
                            : "bg-transparent hover:opacity-80"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    aria-label={`Remove option ${letter}`}
                    onClick={() => removeOption(opt.id)}
                    style={{ borderColor: "var(--sp-form-border)" }}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border bg-transparent text-rose-500 transition-colors hover:border-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={addOption}
              style={{
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-text)",
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-dashed bg-transparent px-3 text-xs font-semibold transition-opacity hover:opacity-80"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? "إضافة خيار" : "Add option"}</span>
            </button>

            <button
              type="button"
              aria-pressed={allowOther}
              onClick={() => updateConfig({ allow_other: !allowOther })}
              style={pillStyle(allowOther)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold transition-opacity hover:opacity-85"
            >
              <span>
                {allowOther
                  ? isAr
                    ? 'تم تفعيل "أخرى"'
                    : '"Other" enabled'
                  : isAr
                    ? '+ إضافة "أخرى"'
                    : '+ Add "Other"'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenBulkOptions(block.id)}
              style={{
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-muted)",
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border bg-transparent px-3 text-xs font-semibold transition-opacity hover:opacity-85"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Bulk / Upload</span>
            </button>
          </div>
        </div>
      )}

      {block.type === "picture_choice" && (
        <div style={{ color: "var(--sp-form-text)" }}>
          <PictureChoiceOptionsEditor
            formId={formId}
            block={block}
            previewLang={previewLang}
            onChange={patchBlock}
            paymentEnabled={paymentEnabled}
            paymentCurrency={currency}
          />
        </div>
      )}

      {(block.type === "image" ||
        block.type === "video" ||
        block.type === "pdf") && (
        <div style={{ color: "var(--sp-form-text)" }}>
          <MediaBlockInspector
            formId={formId}
            block={block}
            previewLang={previewLang}
            onChange={patchBlock}
          />
        </div>
      )}

      {isPayment && (
        <div
          style={{ borderColor: "var(--sp-form-border)" }}
          className="space-y-4 border-t pt-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                style={{ color: "var(--sp-form-muted)" }}
                className="block text-xs font-semibold"
              >
                Currency
              </label>
              <SearchableSelect
                value={settings.payment_currency ?? "AED"}
                onChange={(value) =>
                  onUpdateSettings({
                    payment_enabled: true,
                    payment_currency: (value || "AED") as PaymentCurrency,
                  })
                }
                options={PAYMENT_CURRENCIES}
                placeholder="Select currency"
                searchPlaceholder="Search currencies..."
                emptyText="No currencies found"
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`inl-pay-amt-${block.id}`}
                style={{ color: "var(--sp-form-muted)" }}
                className="block text-xs font-semibold"
              >
                Base Amount
              </label>
              <input
                id={`inl-pay-amt-${block.id}`}
                type="number"
                min={0}
                step="any"
                dir="ltr"
                value={settings.payment_amount ?? ""}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    onUpdateSettings({ payment_amount: null });
                    return;
                  }
                  const parsed = Number(raw);
                  onUpdateSettings({
                    payment_enabled: true,
                    payment_amount: Number.isFinite(parsed)
                      ? Math.max(0, parsed)
                      : null,
                  });
                }}
                placeholder="0 (optional)"
                style={inlineInputStyle}
                className="h-10 w-full rounded-[10px] border px-3 text-sm tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`inl-pay-label-${block.id}`}
              style={{ color: "var(--sp-form-muted)" }}
              className="block text-xs font-semibold"
            >
              Line Item Label ({previewLang.toUpperCase()})
            </label>
            <input
              id={`inl-pay-label-${block.id}`}
              type="text"
              dir={dir}
              value={getLocalizedDraft(settings.payment_label, previewLang)}
              onChange={(e) =>
                onUpdateSettings({
                  payment_label: setLocalizedText(
                    settings.payment_label,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              placeholder={isAr ? "رسوم النموذج" : "Form Payment"}
              style={inlineInputStyle}
              className="h-10 w-full rounded-[10px] border px-3 text-sm outline-none transition-colors focus:border-[var(--sp-form-accent)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-1">
              <label
                style={{ color: "var(--sp-form-muted)" }}
                className="block text-xs font-semibold"
              >
                VAT / Tax
              </label>
              <SearchableSelect
                value={settings.payment_tax_mode ?? "none"}
                onChange={(value) => {
                  const nextMode = (value || "none") as PaymentTaxMode;
                  const patch: Partial<FormSettings> = {
                    payment_tax_mode: nextMode,
                  };
                  if (
                    (nextMode === "exclusive" || nextMode === "inclusive") &&
                    (settings.payment_tax_rate === null ||
                      settings.payment_tax_rate === undefined)
                  ) {
                    patch.payment_tax_rate = 5;
                  }
                  onUpdateSettings(patch);
                }}
                options={PAYMENT_TAX_MODES}
                placeholder="No VAT"
                searchPlaceholder="Search tax modes..."
                emptyText="No tax modes found"
                className="w-full"
              />
            </div>

            {(settings.payment_tax_mode === "exclusive" ||
              settings.payment_tax_mode === "inclusive") && (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor={`inl-pay-rate-${block.id}`}
                    style={{ color: "var(--sp-form-muted)" }}
                    className="block text-xs font-semibold"
                  >
                    VAT Rate (%)
                  </label>
                  <input
                    id={`inl-pay-rate-${block.id}`}
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    dir="ltr"
                    value={settings.payment_tax_rate ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        onUpdateSettings({ payment_tax_rate: null });
                        return;
                      }
                      const parsed = Number(raw);
                      onUpdateSettings({
                        payment_tax_rate: Number.isFinite(parsed)
                          ? Math.max(0, Math.min(100, parsed))
                          : null,
                      });
                    }}
                    placeholder="5"
                    style={inlineInputStyle}
                    className="h-10 w-full rounded-[10px] border px-3 text-sm tabular-nums outline-none transition-colors focus:border-[var(--sp-form-accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`inl-pay-taxlbl-${block.id}`}
                    style={{ color: "var(--sp-form-muted)" }}
                    className="block text-xs font-semibold"
                  >
                    Tax Label ({previewLang.toUpperCase()})
                  </label>
                  <input
                    id={`inl-pay-taxlbl-${block.id}`}
                    type="text"
                    dir={dir}
                    value={getLocalizedDraft(
                      settings.payment_tax_label,
                      previewLang
                    )}
                    onChange={(e) =>
                      onUpdateSettings({
                        payment_tax_label: setLocalizedText(
                          settings.payment_tax_label,
                          previewLang,
                          e.target.value
                        ),
                      })
                    }
                    placeholder={isAr ? "ضريبة القيمة المضافة" : "VAT"}
                    style={inlineInputStyle}
                    className="h-10 w-full rounded-[10px] border px-3 text-sm outline-none transition-colors focus:border-[var(--sp-form-accent)]"
                  />
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={Boolean(settings.payment_allow_promo_codes)}
                onChange={(e) =>
                  onUpdateSettings({
                    payment_allow_promo_codes: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#653F84]"
              />
              <span>Allow promo codes</span>
            </label>

            <button
              type="button"
              disabled={!paymentSummary || paymentSummary.totalAmount <= 0}
              onClick={onOpenPreviewCheckout}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-[10px] bg-affair px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CreditCard className="h-3.5 w-3.5 shrink-0" />
              <span>Preview Stripe Checkout</span>
            </button>
          </div>

          <PaymentSummaryCard
            summary={paymentSummary}
            lang={previewLang}
            allowPromoCodes={Boolean(settings.payment_allow_promo_codes)}
            previewMode
          />
        </div>
      )}

      {/* Quick inline controls for non-choice, non-media, non-payment blocks */}
      {block.type === "rating" && (
        <div className="flex flex-wrap items-center gap-2">
          <span
            style={{ color: "var(--sp-form-muted)" }}
            className="text-xs font-semibold"
          >
            Max stars
          </span>
          {[3, 5, 7, 10].map((count) => {
            const current =
              typeof block.config?.max_stars === "number"
                ? block.config.max_stars
                : 5;
            return (
              <button
                key={count}
                type="button"
                aria-pressed={current === count}
                onClick={() => updateConfig({ max_stars: count })}
                style={pillStyle(current === count)}
                className="h-7 rounded-[10px] px-2.5 text-xs font-semibold tabular-nums transition-opacity hover:opacity-85"
              >
                {count}
              </button>
            );
          })}
        </div>
      )}

      {block.type === "scale" && (
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span
              style={{ color: "var(--sp-form-muted)" }}
              className="text-xs font-semibold"
            >
              Min
            </span>
            {[0, 1].map((minVal) => {
              const current =
                typeof block.config?.min === "number" ? block.config.min : 1;
              return (
                <button
                  key={minVal}
                  type="button"
                  aria-pressed={current === minVal}
                  onClick={() => updateConfig({ min: minVal })}
                  style={pillStyle(current === minVal)}
                  className="h-7 rounded-[10px] px-2.5 text-xs font-semibold tabular-nums transition-opacity hover:opacity-85"
                >
                  {minVal}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <span
              style={{ color: "var(--sp-form-muted)" }}
              className="text-xs font-semibold"
            >
              Max
            </span>
            {[5, 7, 10].map((maxVal) => {
              const current =
                typeof block.config?.max === "number" ? block.config.max : 10;
              return (
                <button
                  key={maxVal}
                  type="button"
                  aria-pressed={current === maxVal}
                  onClick={() => updateConfig({ max: maxVal })}
                  style={pillStyle(current === maxVal)}
                  className="h-7 rounded-[10px] px-2.5 text-xs font-semibold tabular-nums transition-opacity hover:opacity-85"
                >
                  {maxVal}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {block.type === "date" && (
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={Boolean(block.config?.include_time)}
            onChange={(e) => updateConfig({ include_time: e.target.checked })}
            className="h-4 w-4 accent-[#653F84]"
          />
          <span>Include time</span>
        </label>
      )}

      {block.type === "page_break" && (
        <div className="space-y-2.5">
          <div className="space-y-1">
            <label
              htmlFor={`inl-next-lbl-${block.id}`}
              style={{ color: "var(--sp-form-muted)" }}
              className="block text-xs font-semibold"
            >
              Next button label ({previewLang.toUpperCase()})
            </label>
            <input
              id={`inl-next-lbl-${block.id}`}
              type="text"
              dir={dir}
              value={getLocalizedDraft(
                block.config?.next_label as LocalizedText | undefined,
                previewLang
              )}
              onChange={(e) =>
                updateConfig({
                  next_label: setLocalizedText(
                    block.config?.next_label as LocalizedText | undefined,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              placeholder={isAr ? "متابعة" : "Continue"}
              style={inlineInputStyle}
              className="h-9 w-full rounded-[10px] border px-3 text-xs outline-none transition-colors focus:border-[var(--sp-form-accent)]"
            />
          </div>
          {renderPageBreakPreview()}
        </div>
      )}

      {block.type === "heading_text" && (
        <div className="flex flex-wrap items-center gap-2">
          <span
            style={{ color: "var(--sp-form-muted)" }}
            className="text-xs font-semibold"
          >
            Level
          </span>
          {(["h1", "h2", "h3"] as const).map((level) => {
            const current = String(block.config?.level ?? "h2");
            return (
              <button
                key={level}
                type="button"
                aria-pressed={current === level}
                onClick={() => updateConfig({ level })}
                style={pillStyle(current === level)}
                className="h-7 rounded-[10px] px-2.5 text-xs font-semibold uppercase transition-opacity hover:opacity-85"
              >
                {level}
              </button>
            );
          })}
        </div>
      )}

      {block.type === "hidden" && renderHiddenPreview()}

      {/* Live readOnly preview for compact input & layout blocks */}
      {!NO_INLINE_PREVIEW_TYPES.has(block.type) && (
        <div
          style={{ borderColor: "var(--sp-form-border)" }}
          className="pointer-events-none select-none border-t pt-3 opacity-85"
        >
          <BlockRenderer
            block={block}
            value={undefined}
            onChange={() => {}}
            lang={previewLang}
            mode="classic"
            required={block.required}
            readOnly
            previewMode
          />
        </div>
      )}

      {/* Footer toolbar */}
      <div
        style={{ borderColor: "var(--sp-form-border)" }}
        className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          {isInput && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={block.required}
                onChange={(e) => patchBlock({ required: e.target.checked })}
                className="h-4 w-4 accent-[#653F84]"
              />
              <span>{isAr ? "مطلوب" : "Required"}</span>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isPayment && (
            <button
              type="button"
              onClick={() => onDuplicate(block)}
              aria-label="Duplicate question"
              title="Duplicate"
              style={{
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-text)",
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border bg-transparent px-2.5 text-xs font-medium transition-opacity hover:opacity-80"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {isAr ? "تكرار" : "Duplicate"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onDelete(block.id)}
            aria-label="Delete question"
            title="Delete"
            style={{ borderColor: "var(--sp-form-border)" }}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border bg-transparent px-2.5 text-xs font-medium text-rose-500 transition-colors hover:border-rose-500"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{isAr ? "حذف" : "Delete"}</span>
          </button>

          <button
            type="button"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((prev) => !prev)}
            style={pillStyle(optionsOpen)}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-semibold transition-opacity hover:opacity-85"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{isAr ? "خيارات" : "Options"}</span>
            {advancedCount > 0 && (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-[10px] bg-primary/15 px-1 text-[10px] font-semibold tabular-nums text-primary">
                {advancedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Expandable advanced options panel */}
      {optionsOpen && (
        <div
          style={{
            borderColor: "var(--sp-form-border)",
            color: "var(--sp-form-text)",
          }}
          className="space-y-4 border-t pt-4"
        >
          {isInput && block.type !== "hidden" && (
            <BlockMediaEditor
              formId={formId}
              media={block.media}
              previewLang={previewLang}
              onChange={(media) => patchBlock({ media })}
            />
          )}

          <ValidationRulesEditor
            formId={formId}
            block={block}
            previewLang={previewLang}
            onChange={patchBlock}
          />

          {isInput && (
            <div
              style={{ borderColor: "var(--sp-form-border)" }}
              className="space-y-1.5 border-t pt-3"
            >
              <label
                htmlFor={`inl-prefill-${block.id}`}
                className="block text-xs font-semibold text-muted-foreground"
              >
                Prefill Query Param
              </label>
              <input
                id={`inl-prefill-${block.id}`}
                type="text"
                dir="ltr"
                value={block.prefill_param ?? ""}
                onChange={(e) =>
                  patchBlock({ prefill_param: e.target.value || null })
                }
                placeholder="e.g. ref_code"
                style={inlineInputStyle}
                className="h-9 w-full rounded-[10px] border px-3 font-mono text-xs outline-none transition-colors focus:border-[var(--sp-form-accent)]"
              />
            </div>
          )}

          <ConditionGroupEditor
            title="Show when"
            value={block.show_if}
            blocks={allBlocks}
            currentBlockId={block.id}
            previewLang={previewLang}
            onChange={(show_if) => patchBlock({ show_if })}
          />

          {isInput && (
            <ConditionGroupEditor
              title="Require when"
              value={block.require_if}
              blocks={allBlocks}
              currentBlockId={block.id}
              previewLang={previewLang}
              onChange={(require_if) => patchBlock({ require_if })}
            />
          )}
        </div>
      )}
    </div>
  );
}
