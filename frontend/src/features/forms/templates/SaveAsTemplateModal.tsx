import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useToast } from "@/components/ui/toast";
import { useCreateFormTemplate } from "../api/formsApi";
import type { FormRecord, LocalizedText } from "../schema/types";

const ARABIC_FONT_STYLE = {
  fontFamily: '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
};

const CATEGORY_OPTIONS = [
  { value: "general", label: "General" },
  { value: "events", label: "Events" },
  { value: "programs", label: "Programs" },
  { value: "feedback", label: "Feedback" },
  { value: "partners", label: "Partners" },
] as const;

function readLocalized(val: LocalizedText | null | undefined): { en: string; ar: string } {
  if (!val) return { en: "", ar: "" };
  if (typeof val === "string") return { en: val, ar: "" };
  return { en: val.en ?? "", ar: val.ar ?? "" };
}

export function SaveAsTemplateModal({
  open,
  onClose,
  form,
  onBeforeSave,
}: {
  open: boolean;
  onClose: () => void;
  form: FormRecord;
  onBeforeSave?: () => Promise<boolean>;
}) {
  const toast = useToast();
  const createTemplate = useCreateFormTemplate();

  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descAr, setDescAr] = useState("");
  const [category, setCategory] = useState("general");
  const [isPreparing, setIsPreparing] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = readLocalized(form.title);
    const d = readLocalized(form.description);
    setNameEn(t.en);
    setNameAr(t.ar);
    setDescEn(d.en);
    setDescAr(d.ar);
    setCategory("general");
    setIsPreparing(false);
  }, [open, form.id]);

  if (!open) return null;

  const isSaving = isPreparing || createTemplate.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const en = form.language_mode !== "ar" ? nameEn.trim() : "";
    const ar = form.language_mode !== "en" ? nameAr.trim() : "";
    if (!en && !ar) {
      toast.error("Enter a template name");
      return;
    }

    const dEn = form.language_mode !== "ar" ? descEn.trim() : "";
    const dAr = form.language_mode !== "en" ? descAr.trim() : "";

    if (onBeforeSave) {
      setIsPreparing(true);
      try {
        const ok = await onBeforeSave();
        if (!ok) {
          setIsPreparing(false);
          return;
        }
      } catch {
        setIsPreparing(false);
        return;
      }
      setIsPreparing(false);
    }

    const descriptionPayload: LocalizedText | undefined =
      dEn || dAr ? { ...(dEn ? { en: dEn } : {}), ...(dAr ? { ar: dAr } : {}) } : undefined;

    createTemplate.mutate(
      {
        source_form_id: form.id,
        name: { ...(en ? { en } : {}), ...(ar ? { ar } : {}) },
        description: descriptionPayload,
        category,
      },
      {
        onSuccess: () => {
          toast.success("Template saved");
          onClose();
        },
        onError: () => {
          toast.error("Could not save template");
        },
      }
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-lg rounded-[10px] border border-border bg-background p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-foreground">Save as Template</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border text-foreground hover:border-foreground/30"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {form.language_mode !== "ar" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                {form.language_mode === "both" ? "Name (English)" : "Name"}
              </label>
              <input
                type="text"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="Template name"
                className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
          )}

          {form.language_mode !== "en" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                {form.language_mode === "both" ? "Name (Arabic)" : "Name"}
              </label>
              <input
                type="text"
                dir="rtl"
                style={ARABIC_FONT_STYLE}
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder="اسم القالب"
                className="h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
          )}

          {form.language_mode !== "ar" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                {form.language_mode === "both"
                  ? "Description (English, optional)"
                  : "Description (optional)"}
              </label>
              <textarea
                rows={2}
                value={descEn}
                onChange={(e) => setDescEn(e.target.value)}
                placeholder="Short description"
                className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
          )}

          {form.language_mode !== "en" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                {form.language_mode === "both"
                  ? "Description (Arabic, optional)"
                  : "Description (optional)"}
              </label>
              <textarea
                rows={2}
                dir="rtl"
                style={ARABIC_FONT_STYLE}
                value={descAr}
                onChange={(e) => setDescAr(e.target.value)}
                placeholder="وصف مختصر"
                className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-muted-foreground">Category</label>
            <SearchableSelect
              value={category}
              onChange={setCategory}
              options={CATEGORY_OPTIONS}
              className="w-full"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-foreground/30"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>Save Template</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
