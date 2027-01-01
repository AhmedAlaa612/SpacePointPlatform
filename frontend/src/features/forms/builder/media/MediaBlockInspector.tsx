import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { setLocalizedText } from "../../engine/bilingual";
import type { FormBlock, FormLang, LocalizedText } from "../../schema/types";
import { AssetUploadDropzone } from "../shared/AssetUploadDropzone";

export interface MediaBlockInspectorProps {
  formId: string;
  block: FormBlock;
  previewLang: FormLang;
  onChange: (patch: Partial<FormBlock>) => void;
}

const ASPECT_RATIO_OPTIONS = [
  { value: "auto", label: "Auto" },
  { value: "16:9", label: "16:9" },
  { value: "4:3", label: "4:3" },
  { value: "21:9", label: "21:9" },
] as const;

const OBJECT_FIT_OPTIONS = [
  { value: "cover", label: "Cover" },
  { value: "contain", label: "Contain" },
] as const;

function getLocalizedDraft(value: unknown, lang: FormLang): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  if (typeof value === "object") {
    const rec = value as { en?: string; ar?: string };
    return rec[lang] ?? "";
  }
  return "";
}

export function MediaBlockInspector({
  formId,
  block,
  previewLang,
  onChange,
}: MediaBlockInspectorProps) {
  const config = block.config ?? {};
  const dir = previewLang === "ar" ? "rtl" : "ltr";
  const url = typeof config.url === "string" ? config.url : "";

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ config: { ...config, ...patch } });
  };

  if (block.type === "image") {
    const aspectRatio =
      typeof config.aspect_ratio === "string" ? config.aspect_ratio : "auto";
    const objectFit =
      config.object_fit === "contain" ? "contain" : "cover";

    return (
      <div className="space-y-4">
        <AssetUploadDropzone
          formId={formId}
          kind="image"
          accept="image/*"
          label="Image"
          value={url || null}
          onChange={(nextUrl) => updateConfig({ url: nextUrl ?? "" })}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <label
              htmlFor={`sp-img-aspect-${block.id}`}
              className="block text-xs font-semibold text-muted-foreground"
            >
              Aspect ratio
            </label>
            <SearchableSelect
              id={`sp-img-aspect-${block.id}`}
              className="w-full"
              size="sm"
              value={aspectRatio}
              onChange={(val) => updateConfig({ aspect_ratio: val })}
              options={ASPECT_RATIO_OPTIONS}
              searchPlaceholder="Search ratio..."
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`sp-img-fit-${block.id}`}
              className="block text-xs font-semibold text-muted-foreground"
            >
              Object fit
            </label>
            <SearchableSelect
              id={`sp-img-fit-${block.id}`}
              className="w-full"
              size="sm"
              value={objectFit}
              onChange={(val) => updateConfig({ object_fit: val })}
              options={OBJECT_FIT_OPTIONS}
              searchPlaceholder="Search fit..."
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`sp-img-alt-${block.id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            Alt text
          </label>
          <input
            id={`sp-img-alt-${block.id}`}
            type="text"
            dir={dir}
            value={getLocalizedDraft(config.alt, previewLang)}
            placeholder={previewLang === "ar" ? "وصف الصورة..." : "Describe image..."}
            onChange={(e) =>
              updateConfig({
                alt: setLocalizedText(
                  config.alt as LocalizedText | null | undefined,
                  previewLang,
                  e.target.value
                ),
              })
            }
            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`sp-img-caption-${block.id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            Caption
          </label>
          <input
            id={`sp-img-caption-${block.id}`}
            type="text"
            dir={dir}
            value={getLocalizedDraft(config.caption, previewLang)}
            placeholder={previewLang === "ar" ? "تعليق أسفل الصورة..." : "Optional caption..."}
            onChange={(e) =>
              updateConfig({
                caption: setLocalizedText(
                  config.caption as LocalizedText | null | undefined,
                  previewLang,
                  e.target.value
                ),
              })
            }
            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>
      </div>
    );
  }

  if (block.type === "video") {
    return (
      <div className="space-y-4">
        <AssetUploadDropzone
          formId={formId}
          kind="video"
          accept="video/mp4,video/webm"
          label="Video"
          value={url || null}
          onChange={(nextUrl) => updateConfig({ url: nextUrl ?? "" })}
        />

        <div className="space-y-1.5">
          <label
            htmlFor={`sp-vid-url-${block.id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            YouTube, Vimeo, or MP4 URL
          </label>
          <input
            id={`sp-vid-url-${block.id}`}
            type="url"
            dir="ltr"
            value={url}
            placeholder="https://youtube.com/watch?v=..."
            onChange={(e) => updateConfig({ url: e.target.value })}
            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`sp-vid-caption-${block.id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            Caption
          </label>
          <input
            id={`sp-vid-caption-${block.id}`}
            type="text"
            dir={dir}
            value={getLocalizedDraft(config.caption, previewLang)}
            placeholder={previewLang === "ar" ? "تعليق أسفل الفيديو..." : "Optional caption..."}
            onChange={(e) =>
              updateConfig({
                caption: setLocalizedText(
                  config.caption as LocalizedText | null | undefined,
                  previewLang,
                  e.target.value
                ),
              })
            }
            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>
      </div>
    );
  }

  if (block.type === "pdf") {
    const embedPreview = config.embed_preview !== false;
    const allowDownload = Boolean(config.allow_download);

    return (
      <div className="space-y-4">
        <AssetUploadDropzone
          formId={formId}
          kind="pdf"
          accept="application/pdf"
          label="PDF document"
          value={url || null}
          onChange={(nextUrl) => updateConfig({ url: nextUrl ?? "" })}
        />

        <div className="space-y-1.5">
          <label
            htmlFor={`sp-pdf-title-${block.id}`}
            className="block text-xs font-semibold text-muted-foreground"
          >
            Document title
          </label>
          <input
            id={`sp-pdf-title-${block.id}`}
            type="text"
            dir={dir}
            value={getLocalizedDraft(config.title, previewLang)}
            placeholder={previewLang === "ar" ? "عنوان المستند..." : "Document title..."}
            onChange={(e) =>
              updateConfig({
                title: setLocalizedText(
                  config.title as LocalizedText | null | undefined,
                  previewLang,
                  e.target.value
                ),
              })
            }
            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>

        <div className="space-y-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={embedPreview}
              onChange={(e) => updateConfig({ embed_preview: e.target.checked })}
              className="h-4 w-4 rounded border-border accent-[#653F84]"
            />
            <span>Show inline preview</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={allowDownload}
              onChange={(e) => updateConfig({ allow_download: e.target.checked })}
              className="h-4 w-4 rounded border-border accent-[#653F84]"
            />
            <span>Allow download</span>
          </label>
        </div>
      </div>
    );
  }

  return null;
}
