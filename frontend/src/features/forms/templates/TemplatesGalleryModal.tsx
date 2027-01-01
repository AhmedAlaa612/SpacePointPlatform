import { useMemo, useState } from "react";
import {
  Eye,
  LayoutTemplate,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import {
  useCreateFormFromTemplate,
  useDeleteFormTemplate,
  useFormTemplates,
} from "../api/formsApi";
import { resolveText } from "../engine/bilingual";
import { TemplateEditorModal } from "./TemplateEditorModal";
import { TemplatePreviewModal, type TemplatePreviewData } from "./TemplatePreviewModal";
import type { FormTemplate, LanguageMode, PresentationStyle } from "../schema/types";

const ARABIC_FONT_STYLE = {
  fontFamily: '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
};

const INTERNAL_PRESET_CATEGORIES = new Set([
  "theme_preset",
  "logo_preset",
  "__deleted__",
]);

const SYSTEM_TEMPLATE_CREATOR = "00000000-0000-0000-0000-000000000000";

const CATEGORY_LABELS: Record<string, string> = {
  events: "Events",
  programs: "Programs",
  feedback: "Feedback",
  partners: "Partners",
  general: "General",
};

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category.charAt(0).toUpperCase() + category.slice(1);
}

function languageBadge(mode: LanguageMode): string {
  if (mode === "both") return "EN / AR";
  if (mode === "ar") return "AR";
  return "EN";
}

function styleBadge(style: PresentationStyle): string {
  return style === "focused" ? "Focused" : "Classic";
}

export function TemplatesGalleryModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (formId: string) => void;
}) {
  const toast = useToast();
  const [category, setCategory] = useState("all");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<FormTemplate | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<TemplatePreviewData | null>(null);

  const { data: rawTemplates = [], isLoading } = useFormTemplates();
  const createFromTemplate = useCreateFormFromTemplate();
  const deleteTemplate = useDeleteFormTemplate();

  const templates = useMemo(
    () =>
      rawTemplates.filter((tpl) => !INTERNAL_PRESET_CATEGORIES.has(tpl.category)),
    [rawTemplates]
  );

  const categoryFilters = useMemo(() => {
    const present = new Set(templates.map((tpl) => tpl.category));
    const preferred = ["events", "programs", "feedback", "partners", "general"];
    const ordered = preferred.filter((item) => present.has(item));
    const extras = Array.from(present)
      .filter((item) => !preferred.includes(item))
      .sort();
    return [
      { id: "all", label: "All" },
      ...ordered.concat(extras).map((id) => ({ id, label: categoryLabel(id) })),
    ];
  }, [templates]);

  const visibleTemplates = useMemo(() => {
    if (category === "all") return templates;
    return templates.filter((tpl) => tpl.category === category);
  }, [templates, category]);

  if (!open) return null;

  const isBusy = activeKey !== null;

  const handleUseTemplate = (tpl: FormTemplate) => {
    const key = `template:${tpl.id}`;
    setActiveKey(key);
    createFromTemplate.mutate(tpl.id, {
      onSuccess: (created) => {
        setActiveKey(null);
        toast.success("Form created from template");
        onCreated(created.id);
      },
      onError: () => {
        setActiveKey(null);
        toast.error("Could not create form from template");
      },
    });
  };

  const handleDeleteTemplate = (tpl: FormTemplate) => {
    const label = resolveText(tpl.name, "en") || "this template";
    if (!window.confirm(`Delete "${label}"? This cannot be undone.`)) return;
    setDeletingId(tpl.id);
    deleteTemplate.mutate(tpl.id, {
      onSuccess: () => {
        setDeletingId(null);
        toast.success("Template deleted");
      },
      onError: () => {
        setDeletingId(null);
        toast.error("Could not delete template");
      },
    });
  };

  const openCreate = () => {
    setEditingTemplate(null);
    setEditorOpen(true);
  };

  const openEdit = (tpl: FormTemplate) => {
    setEditingTemplate(tpl);
    setEditorOpen(true);
  };

  const openPreview = (tpl: FormTemplate | TemplatePreviewData) => {
    setPreviewTemplate({
      name: tpl.name,
      description: tpl.description,
      presentation_style: tpl.presentation_style,
      language_mode: tpl.language_mode,
      default_language: tpl.default_language,
      schema_snapshot: tpl.schema_snapshot,
      theme: tpl.theme,
      settings: tpl.settings,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-[10px] border border-border bg-background">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <LayoutTemplate className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-bold text-foreground">Templates Gallery</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Template</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border text-foreground hover:border-foreground/30"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Category pills */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-3">
          {categoryFilters.map((item) => {
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                aria-pressed={active}
                style={{
                  borderWidth: "1px",
                  borderStyle: "solid",
                  borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
                }}
                className={`h-8 rounded-[10px] px-3 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-primary/10 text-primary"
                    : "bg-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {isLoading && templates.length === 0 ? (
            <div className="flex items-center justify-center py-16">
              <Spinner />
            </div>
          ) : visibleTemplates.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[10px] border border-border bg-card px-6 py-16 text-center">
              <LayoutTemplate className="mb-3 h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                No templates in this category
              </p>
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Template</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visibleTemplates.map((tpl) => {
                const key = `template:${tpl.id}`;
                const blockCount = tpl.schema_snapshot?.blocks?.length ?? 0;
                const titleEn = resolveText(tpl.name, "en");
                const titleAr =
                  typeof tpl.name === "object" && tpl.name?.ar
                    ? tpl.name.ar.trim()
                    : "";
                const descEn = resolveText(tpl.description, "en");
                const isBuiltin = tpl.created_by_id === SYSTEM_TEMPLATE_CREATOR;

                return (
                  <div
                    key={key}
                    className="flex flex-col justify-between gap-4 rounded-[10px] border border-border bg-card p-5"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-[10px] border px-2 py-0.5 text-[11px] font-semibold ${
                            isBuiltin
                              ? "border-border bg-secondary text-foreground"
                              : "border-primary/40 bg-primary/10 text-primary"
                          }`}
                        >
                          {isBuiltin ? "Built-in" : "Custom"}
                        </span>
                        {tpl.is_featured && (
                          <span className="rounded-[10px] border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            Featured
                          </span>
                        )}
                        <span className="rounded-[10px] border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {styleBadge(tpl.presentation_style)}
                        </span>
                        <span className="rounded-[10px] border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {languageBadge(tpl.language_mode)}
                        </span>
                        <span className="rounded-[10px] border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                          {blockCount} {blockCount === 1 ? "block" : "blocks"}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <h3 className="text-base font-semibold text-foreground">
                          {titleEn || resolveText(tpl.name, "ar")}
                        </h3>
                        {titleAr && titleAr !== titleEn && (
                          <p
                            dir="rtl"
                            style={ARABIC_FONT_STYLE}
                            className="text-sm font-medium text-muted-foreground"
                          >
                            {titleAr}
                          </p>
                        )}
                      </div>

                      {descEn && (
                        <p className="text-sm text-muted-foreground">{descEn}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUseTemplate(tpl)}
                        className="inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-2 rounded-[10px] bg-primary px-3 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        {activeKey === key ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : null}
                        <span>Use Template</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openPreview(tpl)}
                        aria-label={`Preview ${titleEn}`}
                        title="Preview template"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEdit(tpl)}
                        aria-label={`Edit ${titleEn}`}
                        title="Edit template"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === tpl.id || isBusy}
                        onClick={() => handleDeleteTemplate(tpl)}
                        aria-label={`Delete ${titleEn}`}
                        title="Delete template"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-border text-muted-foreground hover:border-rose-500/50 hover:text-rose-600 disabled:opacity-50 dark:hover:text-rose-400"
                      >
                        {deletingId === tpl.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <TemplateEditorModal
        open={editorOpen}
        template={editingTemplate}
        onClose={() => setEditorOpen(false)}
        onSaved={() => setEditorOpen(false)}
        onPreview={openPreview}
      />

      <TemplatePreviewModal
        open={previewTemplate !== null}
        onClose={() => setPreviewTemplate(null)}
        template={previewTemplate}
      />
    </div>
  );
}
