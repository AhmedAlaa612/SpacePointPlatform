import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/SearchableSelect";
import { setLocalizedText } from "../../engine/bilingual";
import type {
  BlockType,
  FormBlock,
  FormLang,
  LocalizedText,
} from "../../schema/types";
import { AssetUploadDropzone } from "../shared/AssetUploadDropzone";

export interface ValidationRulesEditorProps {
  formId: string;
  block: FormBlock;
  previewLang: FormLang;
  onChange: (patch: Partial<FormBlock>) => void;
}

const HIDDEN_VALIDATION_TYPES = new Set<BlockType>([
  "divider",
  "hidden",
  "image",
  "video",
  "pdf",
  "picture_choice",
  "email",
  "url",
  "signature",
  "toggle",
  "single_choice",
  "dropdown",
]);

interface PatternPreset {
  value: string;
  label: string;
  pattern: string;
}

const PATTERN_PRESETS: PatternPreset[] = [
  { value: "none", label: "None", pattern: "" },
  {
    value: "uae_phone",
    label: "UAE Phone",
    pattern: "^(\\+971|0)?5[0-9]{8}$",
  },
  {
    value: "alphanumeric_id",
    label: "Alphanumeric ID",
    pattern: "^[A-Za-z0-9_-]+$",
  },
  {
    value: "letters_only",
    label: "Letters only",
    pattern: "^[A-Za-z\\u0600-\\u06FF\\s]+$",
  },
  { value: "custom", label: "Custom Regex", pattern: "" },
];

const PATTERN_PRESET_OPTIONS: SearchableSelectOption[] = PATTERN_PRESETS.map(
  (p) => ({
    value: p.value,
    label: p.label,
    sublabel: p.pattern || undefined,
  }),
);

interface FileTypeGroup {
  id: string;
  label: string;
  extensions: string[];
}

const FILE_TYPE_GROUPS: FileTypeGroup[] = [
  { id: "pdf", label: "PDF", extensions: ["pdf"] },
  { id: "images", label: "Images", extensions: ["png", "jpg", "jpeg", "webp"] },
  { id: "docs", label: "Docs", extensions: ["doc", "docx"] },
  { id: "sheets", label: "Sheets", extensions: ["xls", "xlsx", "csv"] },
  { id: "text", label: "Text", extensions: ["txt"] },
];

const DEFAULT_FILE_EXTENSIONS = [
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "docx",
  "xlsx",
  "csv",
  "txt",
];

function getLocalizedDraft(
  value: LocalizedText | null | undefined,
  lang: FormLang,
): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

function parseOptionalNumber(raw: string): number | undefined {
  if (raw.trim() === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function resolvePatternPreset(pattern: string | undefined): string {
  if (!pattern) return "none";
  const matched = PATTERN_PRESETS.find(
    (p) => p.pattern && p.pattern === pattern,
  );
  return matched ? matched.value : "custom";
}

function isValidRegex(pattern: string): boolean {
  if (!pattern) return true;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

function hasCustomRules(block: FormBlock): boolean {
  const v = block.validation ?? {};
  const c = block.config ?? {};
  switch (block.type) {
    case "short_text":
    case "long_text":
    case "phone": {
      const hasMsg =
        Boolean(getLocalizedDraft(v.pattern_message, "en")) ||
        Boolean(getLocalizedDraft(v.pattern_message, "ar"));
      const hasCustomRows =
        block.type === "long_text" &&
        c.rows !== undefined &&
        Number(c.rows) !== 4;
      return (
        v.min_length !== undefined ||
        v.max_length !== undefined ||
        Boolean(v.pattern) ||
        hasMsg ||
        hasCustomRows
      );
    }
    case "number":
      return (
        v.min !== undefined ||
        v.max !== undefined ||
        (c.step !== undefined && Number(c.step) !== 1)
      );
    case "rating":
      return c.max_stars !== undefined && Number(c.max_stars) !== 5;
    case "scale":
      return (
        (c.min !== undefined && Number(c.min) !== 1) ||
        (c.max !== undefined && Number(c.max) !== 10) ||
        Boolean(getLocalizedDraft(c.min_label as LocalizedText, "en")) ||
        Boolean(getLocalizedDraft(c.min_label as LocalizedText, "ar")) ||
        Boolean(getLocalizedDraft(c.max_label as LocalizedText, "en")) ||
        Boolean(getLocalizedDraft(c.max_label as LocalizedText, "ar"))
      );
    case "date":
      return Boolean(c.include_time);
    case "multi_select":
      return (
        (c.min_selected !== undefined && Number(c.min_selected) > 0) ||
        (c.max_selected !== undefined && c.max_selected !== null)
      );
    case "file_upload": {
      const exts = Array.isArray(c.allowed_extensions)
        ? (c.allowed_extensions as string[])
        : null;
      const customExts =
        exts !== null &&
        (exts.length !== DEFAULT_FILE_EXTENSIONS.length ||
          DEFAULT_FILE_EXTENSIONS.some((e) => !exts.includes(e)));
      return (
        (c.max_size_mb !== undefined && Number(c.max_size_mb) !== 10) ||
        Boolean(c.template_url) ||
        customExts
      );
    }
    case "heading_text":
      return Boolean(c.level && c.level !== "h2");
    case "page_break": {
      const en = getLocalizedDraft(c.next_label as LocalizedText, "en");
      const ar = getLocalizedDraft(c.next_label as LocalizedText, "ar");
      return (
        (en !== "" && en !== "Continue") || (ar !== "" && ar !== "متابعة")
      );
    }
    default:
      return false;
  }
}

export function ValidationRulesEditor({
  formId,
  block,
  previewLang,
  onChange,
}: ValidationRulesEditorProps) {
  const [expanded, setExpanded] = useState<boolean>(() =>
    hasCustomRules(block),
  );
  const [customPatternMode, setCustomPatternMode] = useState<boolean>(
    () => resolvePatternPreset(block.validation?.pattern) === "custom",
  );

  useEffect(() => {
    setExpanded(hasCustomRules(block));
    setCustomPatternMode(
      resolvePatternPreset(block.validation?.pattern) === "custom",
    );
  }, [block.id]);

  const pattern = block.validation?.pattern ?? "";
  const detectedPreset = useMemo(
    () => resolvePatternPreset(pattern),
    [pattern],
  );
  const activePreset =
    customPatternMode && detectedPreset === "none" ? "custom" : detectedPreset;
  const regexValid = useMemo(() => isValidRegex(pattern), [pattern]);

  if (HIDDEN_VALIDATION_TYPES.has(block.type)) {
    return null;
  }

  const dir = previewLang === "ar" ? "rtl" : "ltr";
  const validation = block.validation ?? {};
  const config = block.config ?? {};

  const updateValidation = (patch: Partial<FormBlock["validation"]>) => {
    const next: FormBlock["validation"] = { ...validation, ...patch };
    for (const key of Object.keys(next) as Array<keyof typeof next>) {
      if (next[key] === undefined) {
        delete next[key];
      }
    }
    onChange({ validation: next });
  };

  const updateConfig = (patch: Record<string, unknown>) => {
    onChange({ config: { ...config, ...patch } });
  };

  const handlePresetChange = (presetValue: string) => {
    if (presetValue === "none") {
      setCustomPatternMode(false);
      updateValidation({ pattern: undefined });
      return;
    }
    if (presetValue === "custom") {
      setCustomPatternMode(true);
      return;
    }
    const found = PATTERN_PRESETS.find((p) => p.value === presetValue);
    if (found) {
      setCustomPatternMode(false);
      updateValidation({ pattern: found.pattern });
    }
  };

  const pillStyle = (active: boolean) => ({
    borderWidth: "1px",
    borderStyle: "solid" as const,
    borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
    backgroundColor: active ? "hsl(var(--primary) / 0.12)" : "transparent",
  });

  const inputClass =
    "h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary";

  const allowedExtensions = Array.isArray(config.allowed_extensions)
    ? (config.allowed_extensions as string[]).map((ext) => ext.toLowerCase())
    : DEFAULT_FILE_EXTENSIONS;

  const toggleFileGroup = (group: FileTypeGroup) => {
    const isActive = group.extensions.some((ext) =>
      allowedExtensions.includes(ext),
    );
    const next = new Set(allowedExtensions);
    if (isActive) {
      for (const ext of group.extensions) next.delete(ext);
    } else {
      for (const ext of group.extensions) next.add(ext);
    }
    updateConfig({ allowed_extensions: Array.from(next) });
  };

  return (
    <div className="border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-start text-xs font-semibold text-foreground transition-colors hover:text-primary"
      >
        <span>Validation &amp; Rules</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-3 space-y-3">
          {(block.type === "short_text" ||
            block.type === "long_text" ||
            block.type === "phone") && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor={`val-min-len-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Min Length
                  </label>
                  <input
                    id={`val-min-len-${block.id}`}
                    type="number"
                    min={0}
                    value={validation.min_length ?? ""}
                    onChange={(e) =>
                      updateValidation({
                        min_length: parseOptionalNumber(e.target.value),
                      })
                    }
                    placeholder="0"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`val-max-len-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Max Length
                  </label>
                  <input
                    id={`val-max-len-${block.id}`}
                    type="number"
                    min={0}
                    value={validation.max_length ?? ""}
                    onChange={(e) =>
                      updateValidation({
                        max_length: parseOptionalNumber(e.target.value),
                      })
                    }
                    placeholder="255"
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>

              {block.type === "long_text" && (
                <div className="space-y-1">
                  <label
                    htmlFor={`val-rows-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Rows
                  </label>
                  <input
                    id={`val-rows-${block.id}`}
                    type="number"
                    min={2}
                    max={10}
                    value={
                      typeof config.rows === "number" ? config.rows : 4
                    }
                    onChange={(e) => {
                      const next = parseOptionalNumber(e.target.value);
                      updateConfig({
                        rows:
                          next === undefined
                            ? 4
                            : Math.max(2, Math.min(10, Math.round(next))),
                      });
                    }}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-muted-foreground">
                  Pattern Preset
                </label>
                <SearchableSelect
                  value={activePreset}
                  onChange={handlePresetChange}
                  options={PATTERN_PRESET_OPTIONS}
                  size="sm"
                  className="w-full"
                />
              </div>

              {(activePreset === "custom" || Boolean(pattern)) && (
                <div className="space-y-1">
                  <label
                    htmlFor={`val-regex-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Regex Pattern
                  </label>
                  <input
                    id={`val-regex-${block.id}`}
                    type="text"
                    dir="ltr"
                    value={pattern}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCustomPatternMode(true);
                      updateValidation({
                        pattern: next === "" ? undefined : next,
                      });
                    }}
                    placeholder="^[A-Za-z0-9]+$"
                    className={`${inputClass} font-mono`}
                  />
                  {!regexValid && (
                    <p className="text-[11px] font-medium text-rose-500">
                      Invalid regular expression
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor={`val-msg-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Error Message ({previewLang.toUpperCase()})
                </label>
                <input
                  id={`val-msg-${block.id}`}
                  type="text"
                  dir={dir}
                  value={getLocalizedDraft(
                    validation.pattern_message,
                    previewLang,
                  )}
                  onChange={(e) =>
                    updateValidation({
                      pattern_message: setLocalizedText(
                        validation.pattern_message,
                        previewLang,
                        e.target.value,
                      ),
                    })
                  }
                  placeholder={
                    previewLang === "ar"
                      ? "صيغة غير صالحة"
                      : "Invalid format"
                  }
                  className={inputClass}
                />
              </div>
            </>
          )}

          {block.type === "number" && (
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor={`val-num-min-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Min
                </label>
                <input
                  id={`val-num-min-${block.id}`}
                  type="number"
                  step="any"
                  value={validation.min ?? ""}
                  onChange={(e) =>
                    updateValidation({
                      min: parseOptionalNumber(e.target.value),
                    })
                  }
                  placeholder="Any"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`val-num-max-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Max
                </label>
                <input
                  id={`val-num-max-${block.id}`}
                  type="number"
                  step="any"
                  value={validation.max ?? ""}
                  onChange={(e) =>
                    updateValidation({
                      max: parseOptionalNumber(e.target.value),
                    })
                  }
                  placeholder="Any"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`val-num-step-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Step
                </label>
                <input
                  id={`val-num-step-${block.id}`}
                  type="number"
                  step="any"
                  min={0}
                  value={typeof config.step === "number" ? config.step : ""}
                  onChange={(e) =>
                    updateConfig({
                      step: parseOptionalNumber(e.target.value) ?? 1,
                    })
                  }
                  placeholder="1"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            </div>
          )}

          {block.type === "rating" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                Max Stars
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[3, 5, 7, 10].map((count) => {
                  const active =
                    (typeof config.max_stars === "number"
                      ? config.max_stars
                      : 5) === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateConfig({ max_stars: count })}
                      style={pillStyle(active)}
                      className={`h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors ${
                        active
                          ? "text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {block.type === "scale" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-muted-foreground">
                    Min
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[0, 1].map((minVal) => {
                      const active =
                        (typeof config.min === "number" ? config.min : 1) ===
                        minVal;
                      return (
                        <button
                          key={minVal}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateConfig({ min: minVal })}
                          style={pillStyle(active)}
                          className={`h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? "text-primary"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {minVal}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-muted-foreground">
                    Max
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[5, 7, 10].map((maxVal) => {
                      const active =
                        (typeof config.max === "number" ? config.max : 10) ===
                        maxVal;
                      return (
                        <button
                          key={maxVal}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateConfig({ max: maxVal })}
                          style={pillStyle(active)}
                          className={`h-8 rounded-[10px] text-xs font-semibold tabular-nums transition-colors ${
                            active
                              ? "text-primary"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {maxVal}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor={`val-scale-low-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Low Label
                  </label>
                  <input
                    id={`val-scale-low-${block.id}`}
                    type="text"
                    dir={dir}
                    value={getLocalizedDraft(
                      config.min_label as LocalizedText | undefined,
                      previewLang,
                    )}
                    onChange={(e) =>
                      updateConfig({
                        min_label: setLocalizedText(
                          config.min_label as LocalizedText | undefined,
                          previewLang,
                          e.target.value,
                        ),
                      })
                    }
                    placeholder={
                      previewLang === "ar" ? "منخفض" : "Not likely"
                    }
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor={`val-scale-high-${block.id}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    High Label
                  </label>
                  <input
                    id={`val-scale-high-${block.id}`}
                    type="text"
                    dir={dir}
                    value={getLocalizedDraft(
                      config.max_label as LocalizedText | undefined,
                      previewLang,
                    )}
                    onChange={(e) =>
                      updateConfig({
                        max_label: setLocalizedText(
                          config.max_label as LocalizedText | undefined,
                          previewLang,
                          e.target.value,
                        ),
                      })
                    }
                    placeholder={
                      previewLang === "ar" ? "مرتفع" : "Very likely"
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            </>
          )}

          {block.type === "date" && (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={Boolean(config.include_time)}
                onChange={(e) =>
                  updateConfig({ include_time: e.target.checked })
                }
                className="h-4 w-4 rounded border-border bg-transparent accent-primary"
              />
              <span>Include time</span>
            </label>
          )}

          {block.type === "multi_select" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label
                  htmlFor={`val-ms-min-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Min Selected
                </label>
                <input
                  id={`val-ms-min-${block.id}`}
                  type="number"
                  min={0}
                  value={
                    typeof config.min_selected === "number"
                      ? config.min_selected
                      : ""
                  }
                  onChange={(e) => {
                    const parsed = parseOptionalNumber(e.target.value);
                    updateConfig({
                      min_selected: parsed === undefined ? 0 : Math.max(0, Math.round(parsed)),
                    });
                  }}
                  placeholder="0"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`val-ms-max-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Max Selected
                </label>
                <input
                  id={`val-ms-max-${block.id}`}
                  type="number"
                  min={0}
                  value={
                    typeof config.max_selected === "number"
                      ? config.max_selected
                      : ""
                  }
                  onChange={(e) => {
                    const parsed = parseOptionalNumber(e.target.value);
                    updateConfig({
                      max_selected:
                        parsed === undefined ? null : Math.max(0, Math.round(parsed)),
                    });
                  }}
                  placeholder="Any"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            </div>
          )}

          {block.type === "file_upload" && (
            <>
              <div className="space-y-1">
                <label
                  htmlFor={`val-file-size-${block.id}`}
                  className="block text-xs font-semibold text-muted-foreground"
                >
                  Max Size (MB)
                </label>
                <input
                  id={`val-file-size-${block.id}`}
                  type="number"
                  min={1}
                  max={10}
                  value={
                    typeof config.max_size_mb === "number"
                      ? config.max_size_mb
                      : 10
                  }
                  onChange={(e) => {
                    const parsed = parseOptionalNumber(e.target.value);
                    updateConfig({
                      max_size_mb:
                        parsed === undefined
                          ? 10
                          : Math.max(1, Math.min(10, Math.round(parsed))),
                    });
                  }}
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-muted-foreground">
                  Allowed Types
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FILE_TYPE_GROUPS.map((group) => {
                    const active = group.extensions.some((ext) =>
                      allowedExtensions.includes(ext),
                    );
                    return (
                      <button
                        key={group.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleFileGroup(group)}
                        style={pillStyle(active)}
                        className={`h-7 rounded-[10px] px-2.5 text-[11px] font-semibold transition-colors ${
                          active
                            ? "text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {group.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <AssetUploadDropzone
                formId={formId}
                compact
                kind="pdf"
                accept=".pdf,.doc,.docx,.xlsx,.csv,.txt,.png,.jpg"
                label="Template File"
                value={
                  typeof config.template_url === "string"
                    ? config.template_url
                    : null
                }
                onChange={(url) => updateConfig({ template_url: url })}
              />
            </>
          )}

          {block.type === "heading_text" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-muted-foreground">
                Level
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["h1", "h2", "h3"] as const).map((level) => {
                  const active = (config.level ?? "h2") === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateConfig({ level })}
                      style={pillStyle(active)}
                      className={`h-8 rounded-[10px] text-xs font-semibold transition-colors ${
                        active
                          ? "text-primary"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {level.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {block.type === "page_break" && (
            <div className="space-y-1">
              <label
                htmlFor={`val-next-label-${block.id}`}
                className="block text-xs font-semibold text-muted-foreground"
              >
                Next Button Label
              </label>
              <input
                id={`val-next-label-${block.id}`}
                type="text"
                dir={dir}
                value={getLocalizedDraft(
                  config.next_label as LocalizedText | undefined,
                  previewLang,
                )}
                onChange={(e) =>
                  updateConfig({
                    next_label: setLocalizedText(
                      config.next_label as LocalizedText | undefined,
                      previewLang,
                      e.target.value,
                    ),
                  })
                }
                placeholder={previewLang === "ar" ? "متابعة" : "Continue"}
                className={inputClass}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
