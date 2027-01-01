import { useMemo, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  AlignLeft,
  Calendar,
  CheckSquare,
  ChevronDown,
  CircleDot,
  CreditCard,
  EyeOff,
  FileText,
  Gauge,
  Globe,
  Heading,
  Image as ImageIcon,
  Languages,
  LayoutGrid,
  Link2,
  Mail,
  Minus,
  Palette,
  Paperclip,
  PenTool,
  Phone,
  Plus,
  Scissors,
  Star,
  ToggleLeft,
  Type,
  Upload,
  Video,
  Hash,
  type LucideIcon,
} from "lucide-react";
import { getAllowedLanguages, setLocalizedText } from "../../engine/bilingual";
import type { ComputedFormPayment } from "../../engine/payment";
import { FormThemeProvider } from "../../renderer/FormThemeProvider";
import { BLOCK_LIST, BLOCK_REGISTRY } from "../../schema/registry";
import type {
  BlockCategory,
  BlockType,
  FormBlock,
  FormLang,
  FormRecord,
  FormSettings,
  FormTheme,
  LocalizedText,
} from "../../schema/types";
import { InlineQuestionCard } from "./InlineQuestionCard";

export interface InlineFormCanvasProps {
  draft: FormRecord;
  selectedBlockId: string | null;
  previewLang: FormLang;
  paymentSummary: ComputedFormPayment | null;
  onSelectBlock: (id: string | null) => void;
  onPreviewLangChange: (lang: FormLang) => void;
  onUpdateTitle: (title: LocalizedText) => void;
  onUpdateDescription: (description: LocalizedText) => void;
  onUpdateBlock: (id: string, patch: Partial<FormBlock>) => void;
  onAddBlock: (type: BlockType) => void;
  onDuplicateBlock: (block: FormBlock) => void;
  onDeleteBlock: (id: string) => void;
  onReorderBlocks: (fromIndex: number, toIndex: number) => void;
  onMoveBlockToPosition: (id: string, pos: number) => void;
  onUpdateSettings: (patch: Partial<FormSettings>) => void;
  onOpenBulkOptions: (blockId: string) => void;
  onOpenImportQuestions: () => void;
  onOpenTheme: () => void;
  onOpenTranslator: () => void;
  onOpenPreviewCheckout: () => void;
}

const LOGO_SIZE_CLASS: Record<NonNullable<FormTheme["logo_size"]>, string> = {
  sm: "h-8",
  md: "h-11",
  lg: "h-14",
};

const COVER_HEIGHT_CLASS: Record<
  NonNullable<FormTheme["cover_height"]>,
  string
> = {
  sm: "h-36 sm:h-40",
  md: "h-48 sm:h-56",
  lg: "h-60 sm:h-72",
};

const CATEGORY_ORDER: { key: BlockCategory; label: string; labelAr: string }[] =
  [
    { key: "input", label: "Input", labelAr: "إدخال" },
    { key: "choice", label: "Choice", labelAr: "اختيار" },
    { key: "capture", label: "Capture", labelAr: "جمع البيانات" },
    { key: "media", label: "Media", labelAr: "وسائط" },
    { key: "layout", label: "Layout", labelAr: "تخطيط" },
  ];

const BLOCK_ICONS: Record<BlockType, LucideIcon> = {
  short_text: Type,
  long_text: AlignLeft,
  email: Mail,
  phone: Phone,
  number: Hash,
  url: Link2,
  date: Calendar,
  rating: Star,
  scale: Gauge,
  toggle: ToggleLeft,
  hidden: EyeOff,
  dropdown: ChevronDown,
  single_choice: CircleDot,
  multi_select: CheckSquare,
  picture_choice: LayoutGrid,
  file_upload: Paperclip,
  signature: PenTool,
  payment: CreditCard,
  image: ImageIcon,
  video: Video,
  pdf: FileText,
  heading_text: Heading,
  divider: Minus,
  page_break: Scissors,
};

function getLocalizedDraft(
  value: LocalizedText | null | undefined,
  lang: FormLang
): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

function AddBlockPopoverContent({
  presentationStyle,
  hasPaymentBlock,
  previewLang,
  side = "right",
  onPick,
}: {
  presentationStyle: FormRecord["presentation_style"];
  hasPaymentBlock: boolean;
  previewLang: FormLang;
  side?: "left" | "right" | "top" | "bottom";
  onPick: (type: BlockType) => void;
}) {
  const isAr = previewLang === "ar";
  const groups = useMemo(
    () =>
      CATEGORY_ORDER.map((cat) => ({
        ...cat,
        items: BLOCK_LIST.filter(
          (entry) =>
            entry.category === cat.key &&
            entry.availableIn.includes(presentationStyle)
        ),
      })).filter((g) => g.items.length > 0),
    [presentationStyle]
  );

  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        side={side}
        align="start"
        sideOffset={8}
        collisionPadding={16}
        className="z-[100] max-h-[min(32rem,calc(100vh-3rem))] w-72 overflow-y-auto rounded-[10px] border border-border bg-card p-3 text-card-foreground shadow-xl outline-none"
      >
        <div className="space-y-3.5">
          {groups.map((group) => (
            <div key={group.key} className="space-y-1.5">
              <div className="px-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {isAr ? group.labelAr : group.label}
              </div>
              <div className="grid grid-cols-1 gap-1">
                {group.items.map((item) => {
                  const Icon = BLOCK_ICONS[item.type] ?? Type;
                  const alreadyAdded =
                    item.type === "payment" && hasPaymentBlock;
                  return (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => onPick(item.type)}
                      className="flex w-full items-center justify-between gap-2 rounded-[10px] bg-transparent px-2.5 py-2 text-start text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span>{item.label}</span>
                      </span>
                      {alreadyAdded && (
                        <span className="shrink-0 text-[10px] font-semibold text-primary">
                          Added
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

export function InlineFormCanvas({
  draft,
  selectedBlockId,
  previewLang,
  paymentSummary,
  onSelectBlock,
  onPreviewLangChange,
  onUpdateTitle,
  onUpdateDescription,
  onUpdateBlock,
  onAddBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onReorderBlocks,
  onMoveBlockToPosition,
  onUpdateSettings,
  onOpenBulkOptions,
  onOpenImportQuestions,
  onOpenTheme,
  onOpenTranslator,
  onOpenPreviewCheckout,
}: InlineFormCanvasProps) {
  const [railPopoverOpen, setRailPopoverOpen] = useState(false);
  const [bottomPopoverOpen, setBottomPopoverOpen] = useState(false);

  const isAr = previewLang === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const theme = draft.theme ?? {};
  const settings = draft.settings ?? {};
  const blocks = draft.draft_schema?.blocks ?? [];
  const allowedLangs = getAllowedLanguages(draft.language_mode);
  const isCenteredHeader = theme.logo_position === "center";
  const logoSizeCls = LOGO_SIZE_CLASS[theme.logo_size ?? "md"];
  const coverHeightCls = COVER_HEIGHT_CLASS[theme.cover_height ?? "md"];
  const hasPaymentBlock = useMemo(
    () => blocks.some((b) => b.type === "payment"),
    [blocks]
  );

  const displayNumbers = useMemo(() => {
    let counter = 0;
    return blocks.map((b) => {
      if (BLOCK_REGISTRY[b.type]?.isInput && b.type !== "hidden") {
        counter += 1;
        return counter;
      }
      return null;
    });
  }, [blocks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = blocks.findIndex((b) => b.id === active.id);
    const toIndex = blocks.findIndex((b) => b.id === over.id);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    // Enforce pinPaymentLast semantics: ignore drags onto/from payment blocks.
    if (
      blocks[fromIndex]?.type === "payment" ||
      blocks[toIndex]?.type === "payment"
    ) {
      return;
    }
    onReorderBlocks(fromIndex, toIndex);
  };

  const handlePickBlock = (type: BlockType) => {
    setRailPopoverOpen(false);
    setBottomPopoverOpen(false);
    onAddBlock(type);
  };

  const railButtonStyle = {
    borderColor: "transparent",
    color: "var(--sp-form-text)",
  };

  return (
    <FormThemeProvider
      theme={theme}
      lang={previewLang}
      className="min-h-full w-full"
    >
      {theme.cover_url && (
        <div className={`${coverHeightCls} w-full overflow-hidden rounded-none`}>
          <img
            src={theme.cover_url}
            alt=""
            style={{
              objectPosition: `${theme.cover_focal_x ?? 50}% ${theme.cover_focal_y ?? 50}%`,
            }}
            className="h-full w-full rounded-none object-cover"
          />
        </div>
      )}

      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 sm:flex-row sm:items-start sm:gap-5 sm:px-6">
        {/* Main inline canvas column */}
        <div className="min-w-0 flex-1 space-y-3.5">
          {/* Form Header Card */}
          <div
            style={{
              backgroundColor: "var(--sp-form-surface)",
              borderColor: "var(--sp-form-border)",
              borderTopColor: "var(--sp-form-accent)",
              borderRadius: "var(--sp-form-radius, 10px)",
              color: "var(--sp-form-text)",
            }}
            className="space-y-4 border border-t-4 p-5 sm:p-6"
          >
            <div
              className={`flex flex-wrap gap-3 ${
                isCenteredHeader
                  ? "flex-col items-center text-center"
                  : "items-start justify-between"
              }`}
            >
              <div
                className={`min-w-0 flex-1 space-y-2.5 ${
                  isCenteredHeader ? "flex w-full flex-col items-center" : ""
                }`}
              >
                {theme.logo_url && (
                  <img
                    src={theme.logo_url}
                    alt=""
                    className={`mb-1 w-auto object-contain ${logoSizeCls}`}
                  />
                )}

                <input
                  type="text"
                  dir={dir}
                  aria-label={isAr ? "عنوان النموذج" : "Form title"}
                  value={getLocalizedDraft(draft.title, previewLang)}
                  placeholder={
                    isAr ? "نموذج بدون عنوان" : "Untitled Form"
                  }
                  onChange={(e) =>
                    onUpdateTitle(
                      setLocalizedText(draft.title, previewLang, e.target.value)
                    )
                  }
                  style={{
                    borderBottomColor: "var(--sp-form-border)",
                    color: "var(--sp-form-text)",
                    backgroundColor: "transparent",
                  }}
                  className={`w-full rounded-none border-0 border-b px-3.5 py-2.5 text-2xl font-bold tracking-tight outline-none transition-colors placeholder:opacity-50 focus:border-[var(--sp-form-accent)] sm:text-3xl ${
                    isCenteredHeader ? "text-center" : "text-start"
                  }`}
                />

                <textarea
                  rows={2}
                  dir={dir}
                  aria-label={isAr ? "وصف النموذج" : "Form description"}
                  value={getLocalizedDraft(draft.description, previewLang)}
                  placeholder={
                    isAr
                      ? "أضف وصفًا للنموذج (اختياري)..."
                      : "Form description (optional)..."
                  }
                  onChange={(e) =>
                    onUpdateDescription(
                      setLocalizedText(
                        draft.description,
                        previewLang,
                        e.target.value
                      )
                    )
                  }
                  style={{
                    borderBottomColor: "var(--sp-form-border)",
                    color: "var(--sp-form-muted)",
                    backgroundColor: "transparent",
                  }}
                  className={`w-full resize-none rounded-none border-0 border-b px-3.5 py-2.5 text-sm leading-relaxed outline-none transition-colors placeholder:opacity-60 focus:border-[var(--sp-form-accent)] ${
                    isCenteredHeader ? "text-center" : "text-start"
                  }`}
                />
              </div>

              {allowedLangs.length > 1 && (
                <div
                  style={{
                    borderColor: "var(--sp-form-border)",
                    backgroundColor: "transparent",
                    borderRadius: "var(--sp-form-radius, 10px)",
                  }}
                  className="inline-flex shrink-0 items-center gap-1 border p-1"
                >
                  <Globe
                    className="mx-1 h-3.5 w-3.5 shrink-0"
                    style={{ color: "var(--sp-form-muted)" }}
                  />
                  {(["en", "ar"] as const).map((code) => {
                    const active = previewLang === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => onPreviewLangChange(code)}
                        style={{
                          borderRadius: "7px",
                          backgroundColor: active
                            ? "var(--sp-form-accent)"
                            : "transparent",
                          color: active
                            ? "var(--sp-form-accent-fg)"
                            : "var(--sp-form-text)",
                        }}
                        className="px-2.5 py-1 text-xs font-semibold transition-colors"
                      >
                        {code === "en" ? "EN" : "العربية"}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Question Cards List */}
          {blocks.length === 0 ? (
            <div
              style={{
                borderColor: "var(--sp-form-border)",
                backgroundColor: "var(--sp-form-surface)",
                borderRadius: "var(--sp-form-radius, 10px)",
                color: "var(--sp-form-muted)",
              }}
              className="flex flex-col items-center justify-center gap-4 border border-dashed px-6 py-14 text-center"
            >
              <p className="text-sm font-medium">
                {isAr ? "لا توجد أسئلة بعد" : "No questions yet"}
              </p>
              <button
                type="button"
                onClick={() => onAddBlock("short_text")}
                style={{
                  backgroundColor: "var(--sp-form-accent)",
                  color: "var(--sp-form-accent-fg)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="inline-flex h-10 items-center gap-2 px-5 text-sm font-semibold transition-opacity hover:opacity-90"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>
                  {isAr ? "إضافة أول سؤال" : "Add first question"}
                </span>
              </button>
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={blocks.map((b) => b.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-3.5">
                  {blocks.map((block, idx) => (
                    <InlineQuestionCard
                      key={block.id}
                      formId={draft.id}
                      block={block}
                      allBlocks={blocks}
                      index={idx}
                      totalCount={blocks.length}
                      displayNumber={displayNumbers[idx]}
                      active={block.id === selectedBlockId}
                      previewLang={previewLang}
                      settings={settings}
                      paymentSummary={paymentSummary}
                      onSelect={(id) => onSelectBlock(id)}
                      onUpdate={onUpdateBlock}
                      onDuplicate={onDuplicateBlock}
                      onDelete={onDeleteBlock}
                      onMoveToPosition={onMoveBlockToPosition}
                      onUpdateSettings={onUpdateSettings}
                      onOpenBulkOptions={onOpenBulkOptions}
                      onOpenPreviewCheckout={onOpenPreviewCheckout}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}

          {/* Bottom Add Question Trigger */}
          {blocks.length > 0 && (
            <PopoverPrimitive.Root
              open={bottomPopoverOpen}
              onOpenChange={setBottomPopoverOpen}
            >
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  style={{
                    borderColor: "var(--sp-form-border)",
                    backgroundColor: "var(--sp-form-surface)",
                    color: "var(--sp-form-text)",
                    borderRadius: "var(--sp-form-radius, 10px)",
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 border border-dashed text-sm font-semibold transition-opacity hover:opacity-85"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>{isAr ? "إضافة سؤال" : "Add Question"}</span>
                </button>
              </PopoverPrimitive.Trigger>
              <AddBlockPopoverContent
                presentationStyle={draft.presentation_style}
                hasPaymentBlock={hasPaymentBlock}
                previewLang={previewLang}
                side="top"
                onPick={handlePickBlock}
              />
            </PopoverPrimitive.Root>
          )}
        </div>

        {/* Floating Action Rail */}
        <aside
          aria-label="Form builder actions"
          style={{
            backgroundColor: "var(--sp-form-surface)",
            borderColor: "var(--sp-form-border)",
            borderRadius: "var(--sp-form-radius, 10px)",
            color: "var(--sp-form-text)",
          }}
          className="flex w-full shrink-0 items-center gap-1 overflow-x-auto border p-1.5 sm:sticky sm:top-4 sm:w-[72px] sm:flex-col sm:overflow-visible"
        >
          <PopoverPrimitive.Root
            open={railPopoverOpen}
            onOpenChange={setRailPopoverOpen}
          >
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                title={isAr ? "إضافة عنصر" : "Add block"}
                style={{
                  backgroundColor: "var(--sp-form-accent)",
                  color: "var(--sp-form-accent-fg)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="flex shrink-0 flex-col items-center justify-center gap-1 px-3 py-2 text-[11px] font-semibold transition-opacity hover:opacity-90 sm:w-full sm:px-2"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>{isAr ? "إضافة" : "Add"}</span>
              </button>
            </PopoverPrimitive.Trigger>
            <AddBlockPopoverContent
              presentationStyle={draft.presentation_style}
              hasPaymentBlock={hasPaymentBlock}
              previewLang={previewLang}
              side={isAr ? "right" : "left"}
              onPick={handlePickBlock}
            />
          </PopoverPrimitive.Root>

          <button
            type="button"
            onClick={onOpenImportQuestions}
            title={isAr ? "استيراد أسئلة" : "Import questions"}
            style={railButtonStyle}
            className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border bg-transparent px-3 py-2 text-[11px] font-medium transition-opacity hover:opacity-75 sm:w-full sm:px-2"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>{isAr ? "استيراد" : "Import"}</span>
          </button>

          <button
            type="button"
            onClick={() => onAddBlock("image")}
            title={isAr ? "إضافة صورة" : "Add image"}
            style={railButtonStyle}
            className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border bg-transparent px-3 py-2 text-[11px] font-medium transition-opacity hover:opacity-75 sm:w-full sm:px-2"
          >
            <ImageIcon className="h-4 w-4 shrink-0" />
            <span>{isAr ? "صورة" : "Image"}</span>
          </button>

          <button
            type="button"
            onClick={() => onAddBlock("payment")}
            title={
              hasPaymentBlock
                ? isAr
                  ? "الانتقال إلى الدفع"
                  : "Jump to payment block"
                : isAr
                  ? "إضافة دفع Stripe"
                  : "Add Stripe payment"
            }
            style={railButtonStyle}
            className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border bg-transparent px-3 py-2 text-[11px] font-medium transition-opacity hover:opacity-75 sm:w-full sm:px-2"
          >
            <CreditCard className="h-4 w-4 shrink-0" />
            <span>{isAr ? "دفع" : "Pay"}</span>
          </button>

          <div
            style={{ backgroundColor: "var(--sp-form-border)" }}
            className="mx-1 h-6 w-px shrink-0 sm:mx-0 sm:my-1 sm:h-px sm:w-10"
          />

          <button
            type="button"
            onClick={onOpenTheme}
            title={isAr ? "المظهر" : "Theme"}
            style={railButtonStyle}
            className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border bg-transparent px-3 py-2 text-[11px] font-medium transition-opacity hover:opacity-75 sm:w-full sm:px-2"
          >
            <Palette className="h-4 w-4 shrink-0" />
            <span>{isAr ? "المظهر" : "Theme"}</span>
          </button>

          {draft.language_mode === "both" && (
            <button
              type="button"
              onClick={onOpenTranslator}
              title={isAr ? "الترجمة" : "EN / AR Translator"}
              style={railButtonStyle}
              className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[10px] border bg-transparent px-3 py-2 text-[11px] font-medium transition-opacity hover:opacity-75 sm:w-full sm:px-2"
            >
              <Languages className="h-4 w-4 shrink-0" />
              <span>EN/AR</span>
            </button>
          )}
        </aside>
      </div>
    </FormThemeProvider>
  );
}
