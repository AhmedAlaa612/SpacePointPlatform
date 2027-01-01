import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useToast } from "@/components/ui/toast";
import { useCreateFormTemplate, useUpdateFormTemplate } from "../api/formsApi";
import { DEFAULT_SPACEPOINT_LOGO_URL } from "../builder/branding/themePresets";
import { LocalizedSettingFields } from "../components/LocalizedSettingFields";
import { getAllowedLanguages, resolveText, setLocalizedText } from "../engine/bilingual";
import {
  BLOCK_LIST,
  BLOCK_REGISTRY,
  createDefaultBlock,
  makeBlockId,
} from "../schema/registry";
import type {
  BlockType,
  FormBlock,
  FormLang,
  FormSchemaDoc,
  FormSettings,
  FormTemplate,
  FormTheme,
  LanguageMode,
  LocalizedText,
  PresentationStyle,
} from "../schema/types";
import type { TemplatePreviewData } from "./TemplatePreviewModal";

const CATEGORY_OPTIONS = [
  { value: "general", label: "General" },
  { value: "events", label: "Events" },
  { value: "programs", label: "Programs" },
  { value: "feedback", label: "Feedback" },
  { value: "partners", label: "Partners" },
] as const;

const DEFAULT_THEME: FormTheme = {
  logo_url: DEFAULT_SPACEPOINT_LOGO_URL,
  arabic_font_family: "thmanyah",
};

const DEFAULT_SETTINGS: FormSettings = {
  show_progress_bar: true,
  submit_label: { en: "Submit", ar: "إرسال" },
  thank_you_title: { en: "Thank you", ar: "شكرًا لك" },
  thank_you_message: {
    en: "Your response has been recorded.",
    ar: "تم تسجيل إجابتك بنجاح.",
  },
};

function readLocalizedPair(value: LocalizedText | null | undefined): {
  en: string;
  ar: string;
} {
  if (!value) return { en: "", ar: "" };
  if (typeof value === "string") return { en: value, ar: "" };
  return { en: value.en ?? "", ar: value.ar ?? "" };
}

function makeLocalizedPayload(
  en: string,
  ar: string,
  mode: LanguageMode
): LocalizedText {
  const result: { en?: string; ar?: string } = {};
  if (mode !== "ar" && en.trim()) result.en = en.trim();
  if (mode !== "en" && ar.trim()) result.ar = ar.trim();
  return result;
}

function cloneBlocks(blocks: FormBlock[] | undefined): FormBlock[] {
  if (!blocks?.length) return [];
  return JSON.parse(JSON.stringify(blocks)) as FormBlock[];
}

export interface TemplateEditorModalProps {
  open: boolean;
  onClose: () => void;
  template: FormTemplate | null;
  onSaved: (template: FormTemplate) => void;
  onPreview: (draft: TemplatePreviewData) => void;
}

export function TemplateEditorModal({
  open,
  onClose,
  template,
  onSaved,
  onPreview,
}: TemplateEditorModalProps) {
  const toast = useToast();
  const createTemplate = useCreateFormTemplate();
  const updateTemplate = useUpdateFormTemplate();

  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descAr, setDescAr] = useState("");
  const [category, setCategory] = useState("general");
  const [presentationStyle, setPresentationStyle] =
    useState<PresentationStyle>("classic");
  const [languageMode, setLanguageMode] = useState<LanguageMode>("both");
  const [defaultLanguage, setDefaultLanguage] = useState<FormLang>("en");
  const [isFeatured, setIsFeatured] = useState(false);
  const [blocks, setBlocks] = useState<FormBlock[]>([]);
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [addBlockType, setAddBlockType] = useState<BlockType>("short_text");
  const [theme, setTheme] = useState<FormTheme>(DEFAULT_THEME);
  const [settings, setSettings] = useState<FormSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    if (!open) return;
    const name = readLocalizedPair(template?.name);
    const description = readLocalizedPair(template?.description);
    setNameEn(name.en);
    setNameAr(name.ar);
    setDescEn(description.en);
    setDescAr(description.ar);
    setCategory(template?.category ?? "general");
    setPresentationStyle(template?.presentation_style ?? "classic");
    const mode = template?.language_mode ?? "both";
    setLanguageMode(mode);
    setDefaultLanguage(
      template?.default_language ?? (mode === "ar" ? "ar" : "en")
    );
    setIsFeatured(template?.is_featured ?? false);
    setBlocks(cloneBlocks(template?.schema_snapshot?.blocks));
    setExpandedBlockId(null);
    setTheme(template?.theme ?? DEFAULT_THEME);
    setSettings(template?.settings ?? DEFAULT_SETTINGS);
  }, [open, template?.id]);

  const allowedLanguages = useMemo(
    () => getAllowedLanguages(languageMode),
    [languageMode]
  );

  const availableBlockTypes = useMemo(
    () =>
      BLOCK_LIST.filter((entry) =>
        entry.availableIn.includes(presentationStyle)
      ),
    [presentationStyle]
  );

  useEffect(() => {
    if (
      !availableBlockTypes.some((entry) => entry.type === addBlockType) &&
      availableBlockTypes[0]
    ) {
      setAddBlockType(availableBlockTypes[0].type);
    }
  }, [availableBlockTypes, addBlockType]);

  if (!open) return null;

  const isSaving = createTemplate.isPending || updateTemplate.isPending;
  const categoryOptions =
    category &&
    !CATEGORY_OPTIONS.some((option) => option.value === category)
      ? [
          ...CATEGORY_OPTIONS,
          {
            value: category,
            label: category.charAt(0).toUpperCase() + category.slice(1),
          },
        ]
      : CATEGORY_OPTIONS;
  const effectiveDefaultLanguage: FormLang =
    languageMode === "en"
      ? "en"
      : languageMode === "ar"
        ? "ar"
        : defaultLanguage;

  const updateBlock = (blockId: string, updater: (block: FormBlock) => FormBlock) => {
    setBlocks((prev) =>
      prev.map((block) => (block.id === blockId ? updater(block) : block))
    );
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    setBlocks((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const deleteBlock = (blockId: string) => {
    setBlocks((prev) => prev.filter((block) => block.id !== blockId));
    setExpandedBlockId((prev) => (prev === blockId ? null : prev));
  };

  const addBlock = () => {
    const entry = BLOCK_REGISTRY[addBlockType];
    if (!entry) return;
    const block = createDefaultBlock(addBlockType);
    setBlocks((prev) => [...prev, block]);
    setExpandedBlockId(block.id);
  };

  const handleStyleChange = (nextStyle: PresentationStyle) => {
    if (nextStyle === presentationStyle) return;
    const incompatible = blocks.filter(
      (block) =>
        !BLOCK_REGISTRY[block.type]?.availableIn.includes(nextStyle)
    );
    if (
      incompatible.length > 0 &&
      !window.confirm(
        `Switching to ${nextStyle} will remove ${incompatible.length} incompatible ${
          incompatible.length === 1 ? "block" : "blocks"
        }. Continue?`
      )
    ) {
      return;
    }
    if (incompatible.length > 0) {
      setBlocks((prev) =>
        prev.filter((block) =>
          BLOCK_REGISTRY[block.type]?.availableIn.includes(nextStyle)
        )
      );
    }
    setPresentationStyle(nextStyle);
  };

  const buildPreviewDraft = (): TemplatePreviewData => {
    const name = makeLocalizedPayload(nameEn, nameAr, languageMode);
    const description = makeLocalizedPayload(descEn, descAr, languageMode);
    const hasName =
      typeof name === "string"
        ? Boolean(name)
        : Boolean(name.en || name.ar);
    return {
      name: hasName ? name : { en: "Template Preview" },
      description,
      presentation_style: presentationStyle,
      language_mode: languageMode,
      default_language: effectiveDefaultLanguage,
      schema_snapshot: { schema_version: 1, blocks } satisfies FormSchemaDoc,
      theme,
      settings,
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = makeLocalizedPayload(nameEn, nameAr, languageMode);
    const hasName =
      typeof name === "string"
        ? Boolean(name.trim())
        : Boolean(name.en?.trim() || name.ar?.trim());
    if (!hasName) {
      toast.error("Enter a template name");
      return;
    }
    const description = makeLocalizedPayload(descEn, descAr, languageMode);
    const payload = {
      name,
      description,
      category: category || "general",
      presentation_style: presentationStyle,
      language_mode: languageMode,
      default_language: effectiveDefaultLanguage,
      schema_snapshot: { schema_version: 1, blocks } satisfies FormSchemaDoc,
      theme,
      settings,
      is_featured: isFeatured,
    };

    if (template) {
      updateTemplate.mutate(
        { templateId: template.id, ...payload },
        {
          onSuccess: (saved) => {
            toast.success("Template updated");
            onSaved(saved);
          },
          onError: () => toast.error("Could not update template"),
        }
      );
    } else {
      createTemplate.mutate(payload, {
        onSuccess: (saved) => {
          toast.success("Template created");
          onSaved(saved);
        },
        onError: () => toast.error("Could not create template"),
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={template ? "Edit template" : "Add template"}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[10px] border border-border bg-background text-foreground"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="text-lg font-bold">
              {template ? "Edit Template" : "Add Template"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Update template details and questions. Changes apply when the template is used next.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close template editor"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border text-foreground hover:border-foreground/30 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
            {/* Template details */}
            <section className="space-y-4">
              <h3 className="text-sm font-bold">Template Details</h3>

              {languageMode === "both" ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Name (English)
                    </label>
                    <input
                      type="text"
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder="Template name"
                      className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Name (Arabic)
                    </label>
                    <input
                      type="text"
                      dir="rtl"
                      style={{
                        fontFamily:
                          '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
                      }}
                      value={nameAr}
                      onChange={(e) => setNameAr(e.target.value)}
                      placeholder="اسم القالب"
                      className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Name
                  </label>
                  {languageMode === "en" ? (
                    <input
                      type="text"
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder="Template name"
                      className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  ) : (
                    <input
                      type="text"
                      dir="rtl"
                      style={{
                        fontFamily:
                          '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
                      }}
                      value={nameAr}
                      onChange={(e) => setNameAr(e.target.value)}
                      placeholder="اسم القالب"
                      className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
                    />
                  )}
                </div>
              )}

              {languageMode === "both" ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Description (English, optional)
                    </label>
                    <textarea
                      rows={2}
                      value={descEn}
                      onChange={(e) => setDescEn(e.target.value)}
                      placeholder="Short description"
                      className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Description (Arabic, optional)
                    </label>
                    <textarea
                      rows={2}
                      dir="rtl"
                      style={{
                        fontFamily:
                          '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
                      }}
                      value={descAr}
                      onChange={(e) => setDescAr(e.target.value)}
                      placeholder="وصف مختصر"
                      className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Description (optional)
                  </label>
                  {languageMode === "en" ? (
                    <textarea
                      rows={2}
                      value={descEn}
                      onChange={(e) => setDescEn(e.target.value)}
                      placeholder="Short description"
                      className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  ) : (
                    <textarea
                      rows={2}
                      dir="rtl"
                      style={{
                        fontFamily:
                          '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
                      }}
                      value={descAr}
                      onChange={(e) => setDescAr(e.target.value)}
                      placeholder="وصف مختصر"
                      className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                    />
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Category
                  </label>
                  <SearchableSelect
                    value={category}
                    onChange={setCategory}
                    options={categoryOptions}
                    className="w-full"
                    ariaLabel="Template category"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Presentation
                  </label>
                  <SearchableSelect
                    value={presentationStyle}
                    onChange={(value) =>
                      handleStyleChange(value as PresentationStyle)
                    }
                    options={[
                      { value: "classic", label: "Classic" },
                      { value: "focused", label: "Focused" },
                    ]}
                    className="w-full"
                    ariaLabel="Presentation style"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Languages
                  </label>
                  <SearchableSelect
                    value={languageMode}
                    onChange={(value) => {
                      const mode = value as LanguageMode;
                      setLanguageMode(mode);
                      if (mode === "en") setDefaultLanguage("en");
                      else if (mode === "ar") setDefaultLanguage("ar");
                    }}
                    options={[
                      { value: "both", label: "English & Arabic" },
                      { value: "en", label: "English only" },
                      { value: "ar", label: "Arabic only" },
                    ]}
                    className="w-full"
                    ariaLabel="Language mode"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Default language
                  </label>
                  <SearchableSelect
                    value={effectiveDefaultLanguage}
                    onChange={(value) => setDefaultLanguage(value as FormLang)}
                    options={[
                      { value: "en", label: "English" },
                      { value: "ar", label: "Arabic" },
                    ]}
                    disabled={languageMode !== "both"}
                    className="w-full"
                    ariaLabel="Default language"
                  />
                </div>
              </div>

              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="h-4 w-4 accent-[#653F84]"
                />
                <span>Feature this template at the top of the gallery</span>
              </label>
            </section>

            {/* Questions */}
            <section className="space-y-3 border-t border-border pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">Questions &amp; Content</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {blocks.length} {blocks.length === 1 ? "block" : "blocks"} in this template
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-48">
                    <SearchableSelect
                      value={addBlockType}
                      onChange={(value) => setAddBlockType(value as BlockType)}
                      options={availableBlockTypes.map((entry) => ({
                        value: entry.type,
                        label: entry.label,
                      }))}
                      size="sm"
                      className="w-full"
                      ariaLabel="Block type to add"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addBlock}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Block</span>
                  </button>
                </div>
              </div>

              {blocks.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  No blocks yet. Add a block above to build this template.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {blocks.map((block, index) => {
                    const meta = BLOCK_REGISTRY[block.type];
                    const expanded = expandedBlockId === block.id;
                    const previewLabel =
                      resolveText(block.label, "en", "ar") || meta?.label || block.type;
                    return (
                      <div
                        key={block.id}
                        className="overflow-hidden rounded-[10px] border border-border bg-card"
                      >
                        <div className="flex items-center gap-1.5 px-3 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBlockId(expanded ? null : block.id)
                            }
                            className="flex min-w-0 flex-1 items-center gap-2 text-start"
                          >
                            {expanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <span className="shrink-0 rounded-[8px] border border-border bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {meta?.label ?? block.type}
                            </span>
                            <span className="truncate text-sm font-medium text-foreground">
                              {previewLabel}
                            </span>
                            {block.required && (
                              <span className="shrink-0 text-[10px] font-semibold text-rose-500">
                                Required
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label="Move block up"
                            disabled={index === 0}
                            onClick={() => moveBlock(index, -1)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Move block down"
                            disabled={index === blocks.length - 1}
                            onClick={() => moveBlock(index, 1)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete block"
                            onClick={() => deleteBlock(block.id)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {expanded && (
                          <div className="space-y-4 border-t border-border px-3 py-4">
                            <LocalizedSettingFields
                              id={`tpl-block-${block.id}-label`}
                              label="Label"
                              value={block.label}
                              languages={allowedLanguages}
                              onChange={(lang, value) =>
                                updateBlock(block.id, (current) => ({
                                  ...current,
                                  label: setLocalizedText(current.label, lang, value),
                                }))
                              }
                              placeholder="Question or content label"
                            />

                            {block.type !== "divider" && block.type !== "page_break" && (
                              <LocalizedSettingFields
                                id={`tpl-block-${block.id}-description`}
                                label="Description"
                                value={block.description}
                                languages={allowedLanguages}
                                onChange={(lang, value) =>
                                  updateBlock(block.id, (current) => ({
                                    ...current,
                                    description: setLocalizedText(
                                      current.description,
                                      lang,
                                      value
                                    ),
                                  }))
                                }
                                placeholder="Optional helper text"
                                multiline
                                rows={2}
                              />
                            )}

                            {meta?.isInput && !meta.hasOptions && (
                              <LocalizedSettingFields
                                id={`tpl-block-${block.id}-placeholder`}
                                label="Placeholder"
                                value={block.placeholder}
                                languages={allowedLanguages}
                                onChange={(lang, value) =>
                                  updateBlock(block.id, (current) => ({
                                    ...current,
                                    placeholder: setLocalizedText(
                                      current.placeholder,
                                      lang,
                                      value
                                    ),
                                  }))
                                }
                                placeholder="Optional placeholder"
                              />
                            )}

                            {(block.type === "image" ||
                              block.type === "video" ||
                              block.type === "pdf") && (
                              <div>
                                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                  Media URL
                                </label>
                                <input
                                  type="text"
                                  value={String(block.config?.url ?? "")}
                                  onChange={(e) =>
                                    updateBlock(block.id, (current) => ({
                                      ...current,
                                      config: {
                                        ...current.config,
                                        url: e.target.value,
                                      },
                                    }))
                                  }
                                  placeholder="https://..."
                                  className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm text-foreground outline-none focus:border-primary"
                                />
                              </div>
                            )}

                            {meta?.isInput && (
                              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                                <input
                                  type="checkbox"
                                  checked={Boolean(block.required)}
                                  onChange={(e) =>
                                    updateBlock(block.id, (current) => ({
                                      ...current,
                                      required: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 accent-[#653F84]"
                                />
                                <span>Required</span>
                              </label>
                            )}

                            {meta?.hasOptions && (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                    Options
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateBlock(block.id, (current) => ({
                                        ...current,
                                        options: [
                                          ...current.options,
                                          {
                                            id: makeBlockId("opt"),
                                            label: {
                                              en: `Option ${current.options.length + 1}`,
                                              ar: `خيار ${current.options.length + 1}`,
                                            },
                                          },
                                        ],
                                      }))
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-border px-2 text-[11px] font-semibold text-foreground hover:border-foreground/30"
                                  >
                                    <Plus className="h-3 w-3" />
                                    <span>Add option</span>
                                  </button>
                                </div>
                                {block.options.length === 0 ? (
                                  <p className="text-xs text-muted-foreground">
                                    No options yet.
                                  </p>
                                ) : (
                                  <div className="space-y-2">
                                    {block.options.map((option, optionIndex) => (
                                      <div
                                        key={option.id}
                                        className="flex items-start gap-2 rounded-[10px] border border-border p-2.5"
                                      >
                                        <div className="min-w-0 flex-1">
                                          <LocalizedSettingFields
                                            id={`tpl-opt-${block.id}-${option.id}`}
                                            label={`Option ${optionIndex + 1}`}
                                            value={option.label}
                                            languages={allowedLanguages}
                                            onChange={(lang, value) =>
                                              updateBlock(block.id, (current) => ({
                                                ...current,
                                                options: current.options.map((item) =>
                                                  item.id === option.id
                                                    ? {
                                                        ...item,
                                                        label: setLocalizedText(
                                                          item.label,
                                                          lang,
                                                          value
                                                        ),
                                                      }
                                                    : item
                                                ),
                                              }))
                                            }
                                            placeholder="Option label"
                                          />
                                        </div>
                                        <button
                                          type="button"
                                          aria-label="Delete option"
                                          onClick={() =>
                                            updateBlock(block.id, (current) => ({
                                              ...current,
                                              options: current.options.filter(
                                                (item) => item.id !== option.id
                                              ),
                                            }))
                                          }
                                          className="mt-6 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Settings */}
            <section className="space-y-4 border-t border-border pt-5">
              <h3 className="text-sm font-bold">Template Texts</h3>
              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={settings.show_progress_bar !== false}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      show_progress_bar: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-[#653F84]"
                />
                <span>Show progress bar</span>
              </label>
              <LocalizedSettingFields
                id="tpl-setting-submit-label"
                label="Submit button label"
                value={settings.submit_label}
                languages={allowedLanguages}
                onChange={(lang, value) =>
                  setSettings((prev) => ({
                    ...prev,
                    submit_label: setLocalizedText(prev.submit_label, lang, value),
                  }))
                }
                placeholder="Submit"
              />
              <LocalizedSettingFields
                id="tpl-setting-thank-you-title"
                label="Thank-you title"
                value={settings.thank_you_title}
                languages={allowedLanguages}
                onChange={(lang, value) =>
                  setSettings((prev) => ({
                    ...prev,
                    thank_you_title: setLocalizedText(
                      prev.thank_you_title,
                      lang,
                      value
                    ),
                  }))
                }
                placeholder="Thank you"
              />
              <LocalizedSettingFields
                id="tpl-setting-thank-you-message"
                label="Thank-you message"
                value={settings.thank_you_message}
                languages={allowedLanguages}
                onChange={(lang, value) =>
                  setSettings((prev) => ({
                    ...prev,
                    thank_you_message: setLocalizedText(
                      prev.thank_you_message,
                      lang,
                      value
                    ),
                  }))
                }
                placeholder="Your response has been recorded."
                multiline
                rows={2}
              />
            </section>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-4">
            <button
              type="button"
              onClick={() => onPreview(buildPreviewDraft())}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-foreground/30"
            >
              <Eye className="h-4 w-4" />
              <span>Preview</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="h-10 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-foreground/30 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{template ? "Save Changes" : "Create Template"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
