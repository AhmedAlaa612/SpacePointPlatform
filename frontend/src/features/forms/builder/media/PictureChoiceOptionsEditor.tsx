import { Plus, Trash2 } from "lucide-react";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { setLocalizedText } from "../../engine/bilingual";
import { makeBlockId } from "../../schema/registry";
import type { BlockOption, FormBlock, FormLang, LocalizedText } from "../../schema/types";
import { AssetUploadDropzone } from "../shared/AssetUploadDropzone";

export interface PictureChoiceOptionsEditorProps {
  formId: string;
  block: FormBlock;
  previewLang: FormLang;
  onChange: (patch: Partial<FormBlock>) => void;
  paymentEnabled?: boolean;
  paymentCurrency?: string;
}

const COLUMN_OPTIONS = [
  { value: "2", label: "2 columns" },
  { value: "3", label: "3 columns" },
] as const;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function getLocalizedDraft(value: LocalizedText | null | undefined, lang: FormLang): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

export function PictureChoiceOptionsEditor({
  formId,
  block,
  previewLang,
  onChange,
  paymentEnabled = false,
  paymentCurrency = "AED",
}: PictureChoiceOptionsEditorProps) {
  const config = block.config ?? {};
  const columns = Number(config.columns) === 3 ? "3" : "2";
  const allowMultiple = Boolean(config.multiple);
  const dir = previewLang === "ar" ? "rtl" : "ltr";

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ config: { ...config, ...patch } });
  };

  const updateOption = (optId: string, patch: Partial<BlockOption>) => {
    onChange({
      options: block.options.map((opt) =>
        opt.id === optId ? { ...opt, ...patch } : opt
      ),
    });
  };

  const removeOption = (optId: string) => {
    onChange({
      options: block.options.filter((opt) => opt.id !== optId),
    });
  };

  const addOption = () => {
    const nextNum = block.options.length + 1;
    const nextOpt: BlockOption = {
      id: makeBlockId("opt"),
      label: { en: `Option ${nextNum}`, ar: `خيار ${nextNum}` },
      image_url: null,
    };
    onChange({ options: [...block.options, nextOpt] });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor={`sp-pic-cols-${block.id}`}
          className="block text-xs font-semibold text-muted-foreground"
        >
          Grid columns
        </label>
        <SearchableSelect
          id={`sp-pic-cols-${block.id}`}
          className="w-full"
          size="sm"
          value={columns}
          onChange={(val) => updateConfig({ columns: Number(val) })}
          options={COLUMN_OPTIONS}
          searchPlaceholder="Search columns..."
        />
      </div>

      <div className="space-y-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={allowMultiple}
            onChange={(e) => updateConfig({ multiple: e.target.checked })}
            className="h-4 w-4 rounded border-border accent-[#653F84]"
          />
          <span>Allow multiple</span>
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={Boolean(config.allow_other)}
            onChange={(e) => updateConfig({ allow_other: e.target.checked })}
            className="h-4 w-4 rounded border-border accent-[#653F84]"
          />
          <span>Allow "Other" option</span>
        </label>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-xs font-semibold text-muted-foreground">
            Options
          </label>
          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
            {block.options.length}
          </span>
        </div>

        <div className="space-y-2.5">
          {block.options.map((opt, idx) => {
            const keycap = LETTERS[idx] ?? String(idx + 1);
            return (
              <div
                key={opt.id}
                className="space-y-2 rounded-[10px] border border-border bg-transparent p-2.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-4 shrink-0 text-center text-[11px] font-semibold tabular-nums text-muted-foreground">
                    {keycap}
                  </span>
                  <input
                    type="text"
                    dir={dir}
                    aria-label={`Option ${keycap} label`}
                    value={getLocalizedDraft(opt.label, previewLang)}
                    placeholder={previewLang === "ar" ? `خيار ${idx + 1}` : `Option ${idx + 1}`}
                    onChange={(e) =>
                      updateOption(opt.id, {
                        label: setLocalizedText(opt.label, previewLang, e.target.value),
                      })
                    }
                    className="h-8 min-w-[100px] flex-1 rounded-[10px] border border-border bg-transparent px-2.5 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="∞"
                    title="Max seats (optional)"
                    aria-label="Max seats"
                    value={opt.max_capacity ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        updateOption(opt.id, { max_capacity: undefined });
                        return;
                      }
                      const parsed = Math.floor(Number(raw));
                      updateOption(opt.id, {
                        max_capacity:
                          Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined,
                      });
                    }}
                    className="h-8 w-14 shrink-0 rounded-[10px] border border-border bg-transparent px-2 text-xs tabular-nums text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                  />
                  {paymentEnabled && (
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder={paymentCurrency}
                      title="Option price (optional)"
                      aria-label="Option price"
                      value={opt.price ?? ""}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw) {
                          updateOption(opt.id, { price: undefined });
                          return;
                        }
                        const parsed = Number(raw);
                        updateOption(opt.id, {
                          price: Number.isFinite(parsed) ? Math.max(0, parsed) : undefined,
                        });
                      }}
                      className="h-8 w-16 shrink-0 rounded-[10px] border border-border bg-transparent px-2 text-xs tabular-nums text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`Remove option ${keycap}`}
                    onClick={() => removeOption(opt.id)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <AssetUploadDropzone
                  formId={formId}
                  compact
                  kind="image"
                  accept="image/*"
                  value={opt.image_url ?? null}
                  onChange={(nextUrl) =>
                    updateOption(opt.id, { image_url: nextUrl })
                  }
                />
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={addOption}
          style={{ borderWidth: "1px", borderStyle: "dashed" }}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[10px] border-border bg-transparent px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add option</span>
        </button>
      </div>
    </div>
  );
}
