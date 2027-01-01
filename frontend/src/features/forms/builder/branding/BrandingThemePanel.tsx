import { useEffect, useState } from "react";
import { AlignCenter, AlignLeft, Ban, Check, Eye, RotateCcw, Trash2, Upload } from "lucide-react";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useToast } from "@/components/ui/toast";
import {
  useCreateFormTemplate,
  useDeleteFormTemplate,
  useFormTemplates,
} from "../../api/formsApi";
import { resolveText, setLocalizedText } from "../../engine/bilingual";
import { FONT_STACKS } from "../../renderer/FormThemeProvider";
import type { FormLang, FormSettings, FormTheme, LocalizedText } from "../../schema/types";
import { AssetUploadDropzone } from "../shared/AssetUploadDropzone";
import {
  BUILTIN_LOGOS,
  FONT_OPTIONS_AR,
  FONT_OPTIONS_EN,
  SPACEPOINT_SWATCHES,
  THEME_PRESETS,
} from "./themePresets";

export interface BrandingThemePanelProps {
  formId: string;
  theme: FormTheme;
  settings: FormSettings;
  previewLang: FormLang;
  onThemeChange: (patch: Partial<FormTheme>) => void;
  onSettingsChange: (patch: Partial<FormSettings>) => void;
  previewThankYou: boolean;
  onTogglePreviewThankYou: () => void;
}

const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function getEditableLangText(value: LocalizedText | null | undefined, lang: FormLang): string {
  if (!value) return "";
  if (typeof value === "string") return lang === "en" ? value : "";
  return value[lang] ?? "";
}

function ColorRow({
  label,
  value,
  fallback,
  onChange,
  onReset,
}: {
  label: string;
  value?: string | null;
  fallback: string;
  onChange: (hex: string) => void;
  onReset: () => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => {
    setDraft(value ?? "");
  }, [value]);

  const pickerValue = value && HEX_COLOR_RE.test(value) ? value : fallback;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label className="block text-[11px] font-semibold text-muted-foreground">{label}</label>
        {value && (
          <button
            type="button"
            onClick={onReset}
            aria-label={`Reset ${label}`}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={pickerValue}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-10 shrink-0 cursor-pointer rounded-[10px] border border-border bg-transparent p-0.5"
        />
        <input
          type="text"
          value={draft}
          placeholder={fallback}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            if (HEX_COLOR_RE.test(next.trim())) onChange(next.trim());
          }}
          onBlur={() => {
            if (draft.trim() === "") onReset();
            else if (!HEX_COLOR_RE.test(draft.trim())) setDraft(value ?? "");
          }}
          className="h-8 min-w-0 flex-1 rounded-[10px] border border-border bg-transparent px-2.5 font-mono text-xs text-foreground outline-none focus:border-primary"
        />
      </div>
    </div>
  );
}

const SIZE_DOTS: readonly { key: NonNullable<FormTheme["logo_size"]>; dotClass: string; label: string }[] = [
  { key: "sm", dotClass: "h-1.5 w-1.5", label: "Small logo" },
  { key: "md", dotClass: "h-2.5 w-2.5", label: "Medium logo" },
  { key: "lg", dotClass: "h-3.5 w-3.5", label: "Large logo" },
];

export function BrandingThemePanel({
  formId,
  theme,
  settings,
  previewLang,
  onThemeChange,
  onSettingsChange,
  previewThankYou,
  onTogglePreviewThankYou,
}: BrandingThemePanelProps) {
  const toast = useToast();
  const [themeTab, setThemeTab] = useState<"presets" | "custom">("presets");
  const [saveThemeChecked, setSaveThemeChecked] = useState(false);
  const [themePresetName, setThemePresetName] = useState("");

  const [customLogoMode, setCustomLogoMode] = useState(false);
  const [saveLogoChecked, setSaveLogoChecked] = useState(false);
  const [logoPresetName, setLogoPresetName] = useState("");

  const { data: savedThemes = [] } = useFormTemplates("theme_preset");
  const { data: savedLogos = [] } = useFormTemplates("logo_preset");
  const createTemplateMutation = useCreateFormTemplate();
  const deleteTemplateMutation = useDeleteFormTemplate();

  const enFontKey = theme.font_family ?? "inter";
  const arFontKey = theme.arabic_font_family ?? "thmanyah";
  const logoUrl = theme.logo_url ?? null;
  const logoSize = theme.logo_size ?? "md";
  const logoPos = theme.logo_position ?? "start";
  const dir = previewLang === "ar" ? "rtl" : "ltr";
  const otherLang: FormLang = previewLang === "en" ? "ar" : "en";

  const isBuiltinPresetActive = (p: (typeof THEME_PRESETS)[number]) =>
    theme.dark_mode === p.theme.dark_mode &&
    (theme.bg_color ?? "").toLowerCase() === (p.theme.bg_color ?? "").toLowerCase() &&
    (theme.surface_color ?? "").toLowerCase() === (p.theme.surface_color ?? "").toLowerCase() &&
    (theme.accent_color ?? "").toLowerCase() === (p.theme.accent_color ?? "").toLowerCase();

  const isBuiltinLogoActive = (url: string | null) =>
    !customLogoMode && (logoUrl ?? null) === (url ?? null);

  const handleSaveThemePreset = () => {
    const name = themePresetName.trim();
    if (!name) {
      toast.error("Enter a preset name");
      return;
    }
    createTemplateMutation.mutate(
      {
        name: { en: name },
        category: "theme_preset",
        theme: {
          dark_mode: theme.dark_mode ?? "auto",
          bg_color: theme.bg_color ?? null,
          surface_color: theme.surface_color ?? null,
          accent_color: theme.accent_color ?? null,
          text_color: theme.text_color ?? null,
        },
        schema_snapshot: { schema_version: 1, blocks: [] },
      },
      {
        onSuccess: () => {
          toast.success("Theme preset saved");
          setThemePresetName("");
          setSaveThemeChecked(false);
          setThemeTab("presets");
        },
        onError: () => toast.error("Could not save preset"),
      }
    );
  };

  const handleSaveLogoPreset = () => {
    const name = logoPresetName.trim();
    if (!logoUrl) {
      toast.error("Upload a logo first");
      return;
    }
    if (!name) {
      toast.error("Enter a logo name");
      return;
    }
    createTemplateMutation.mutate(
      {
        name: { en: name },
        category: "logo_preset",
        theme: { logo_url: logoUrl },
        schema_snapshot: { schema_version: 1, blocks: [] },
      },
      {
        onSuccess: () => {
          toast.success("Logo saved");
          setLogoPresetName("");
          setSaveLogoChecked(false);
          setCustomLogoMode(false);
        },
        onError: () => toast.error("Could not save logo"),
      }
    );
  };

  const segmentedBtnStyle = (active: boolean): React.CSSProperties => ({
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
    backgroundColor: active ? "hsl(var(--primary) / 0.12)" : "transparent",
  });

  return (
    <div className="space-y-5">
      {/* 1. Theme: Presets | Custom */}
      <section className="space-y-3">
        <label className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Theme
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          {(["presets", "custom"] as const).map((mode) => {
            const active = themeTab === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setThemeTab(mode)}
                style={segmentedBtnStyle(active)}
                className={`h-8 rounded-[10px] text-xs font-semibold capitalize transition-colors ${
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {mode}
              </button>
            );
          })}
        </div>

        {themeTab === "presets" ? (
          <div className="space-y-1.5">
            {THEME_PRESETS.map((preset) => {
              const active = isBuiltinPresetActive(preset);
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onThemeChange({ ...preset.theme })}
                  style={segmentedBtnStyle(active)}
                  className="flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-start text-xs font-semibold text-foreground transition-colors"
                >
                  <span className="flex shrink-0 items-center -space-x-1">
                    {preset.swatches.map((hex, idx) => (
                      <span
                        key={`${preset.id}-${idx}`}
                        style={{ backgroundColor: hex }}
                        className="h-3.5 w-3.5 rounded-full border border-border"
                      />
                    ))}
                  </span>
                  <span className="flex-1 break-words">{preset.name}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </button>
              );
            })}

            {savedThemes.map((tpl) => {
              const t = tpl.theme ?? {};
              const swatches = [
                t.bg_color || "#EDEAE6",
                t.surface_color || "#F6F4F0",
                t.accent_color || "#653F84",
              ];
              const label = resolveText(tpl.name, "en", "ar") || "Saved preset";
              const active =
                (theme.bg_color ?? "").toLowerCase() === (t.bg_color ?? "").toLowerCase() &&
                (theme.accent_color ?? "").toLowerCase() === (t.accent_color ?? "").toLowerCase() &&
                (theme.surface_color ?? "").toLowerCase() === (t.surface_color ?? "").toLowerCase();
              return (
                <div
                  key={tpl.id}
                  style={segmentedBtnStyle(active)}
                  className="flex items-center gap-2 rounded-[10px] px-3 py-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onThemeChange({
                        dark_mode: t.dark_mode ?? "auto",
                        bg_color: t.bg_color ?? null,
                        surface_color: t.surface_color ?? null,
                        accent_color: t.accent_color ?? null,
                        text_color: t.text_color ?? null,
                      })
                    }
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-start text-xs font-semibold text-foreground"
                  >
                    <span className="flex shrink-0 items-center -space-x-1">
                      {swatches.map((hex, idx) => (
                        <span
                          key={`${tpl.id}-${idx}`}
                          style={{ backgroundColor: hex }}
                          className="h-3.5 w-3.5 rounded-full border border-border"
                        />
                      ))}
                    </span>
                    <span className="flex-1 break-words">{label}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${label}`}
                    onClick={() =>
                      deleteTemplateMutation.mutate(tpl.id, {
                        onSuccess: () => toast.success("Preset deleted"),
                      })
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground transition-colors hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-muted-foreground">
                Color Mode
              </label>
              <SearchableSelect
                value={theme.dark_mode ?? "auto"}
                className="w-full"
                onChange={(v) =>
                  onThemeChange({ dark_mode: v as NonNullable<FormTheme["dark_mode"]> })
                }
                options={[
                  { value: "auto", label: "Auto" },
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
              />
            </div>

            <div className="space-y-2.5">
              <ColorRow
                label="Accent"
                value={theme.accent_color}
                fallback="#653F84"
                onChange={(hex) => onThemeChange({ accent_color: hex })}
                onReset={() => onThemeChange({ accent_color: null })}
              />
              <div className="flex flex-wrap gap-1.5">
                {SPACEPOINT_SWATCHES.map((hex) => {
                  const active = (theme.accent_color ?? "").toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Set accent ${hex}`}
                      title={hex}
                      onClick={() => onThemeChange({ accent_color: hex })}
                      style={{ backgroundColor: hex }}
                      className={`h-5 w-5 rounded-full border ${
                        active ? "border-primary ring-2 ring-primary/30" : "border-border"
                      }`}
                    />
                  );
                })}
              </div>
              <ColorRow
                label="Background"
                value={theme.bg_color}
                fallback="#EDEAE6"
                onChange={(hex) => onThemeChange({ bg_color: hex })}
                onReset={() => onThemeChange({ bg_color: null })}
              />
              <ColorRow
                label="Surface"
                value={theme.surface_color}
                fallback="#F6F4F0"
                onChange={(hex) => onThemeChange({ surface_color: hex })}
                onReset={() => onThemeChange({ surface_color: null })}
              />
              <ColorRow
                label="Text"
                value={theme.text_color}
                fallback="#1A1224"
                onChange={(hex) => onThemeChange({ text_color: hex })}
                onReset={() => onThemeChange({ text_color: null })}
              />
            </div>

            <div className="space-y-2 border-t border-border pt-2.5">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-foreground">
                <span>Save preset for later</span>
                <input
                  type="checkbox"
                  checked={saveThemeChecked}
                  onChange={(e) => setSaveThemeChecked(e.target.checked)}
                  className="h-4 w-4 accent-[#653F84]"
                />
              </label>
              {saveThemeChecked && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={themePresetName}
                    onChange={(e) => setThemePresetName(e.target.value)}
                    placeholder="Preset name"
                    className="h-8 min-w-0 flex-1 rounded-[10px] border border-border bg-transparent px-2.5 text-xs text-foreground outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={createTemplateMutation.isPending}
                    onClick={handleSaveThemePreset}
                    className="h-8 shrink-0 rounded-[10px] bg-affair px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Logo (Nebula-style SpacePoint presets + Custom + No logo) */}
      <section className="space-y-3 border-t border-border pt-4">
        <label className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Logo
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          {BUILTIN_LOGOS.map((opt) => {
            const active = isBuiltinLogoActive(opt.url);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCustomLogoMode(false);
                  onThemeChange({ logo_url: opt.url });
                }}
                style={segmentedBtnStyle(active)}
                className="flex flex-col items-center gap-1.5 rounded-[10px] p-2 text-center transition-colors"
              >
                <div
                  style={{ backgroundColor: opt.previewBg }}
                  className="flex h-8 w-full items-center justify-center rounded-[7px] border border-border/60 px-2"
                >
                  {opt.url ? (
                    <img src={opt.url} alt={opt.label} className="max-h-5 w-auto object-contain" />
                  ) : (
                    <Ban className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                </div>
                <span className="text-[11px] font-medium text-foreground">
                  {opt.id === "none"
                    ? "No logo"
                    : opt.id === "sp_original"
                      ? "Original"
                      : opt.id === "sp_light"
                        ? "Light"
                        : "Dark"}
                </span>
              </button>
            );
          })}

          {savedLogos.map((tpl) => {
            const url = tpl.theme?.logo_url ?? null;
            if (!url) return null;
            const name = resolveText(tpl.name, "en", "ar") || "Saved logo";
            const active = !customLogoMode && logoUrl === url;
            return (
              <div
                key={tpl.id}
                style={segmentedBtnStyle(active)}
                className="relative flex flex-col items-center gap-1.5 rounded-[10px] p-2 text-center"
              >
                <button
                  type="button"
                  aria-label={`Delete ${name}`}
                  onClick={() =>
                    deleteTemplateMutation.mutate(tpl.id, {
                      onSuccess: () => toast.success("Logo deleted"),
                    })
                  }
                  className="absolute end-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-[6px] text-muted-foreground hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomLogoMode(false);
                    onThemeChange({ logo_url: url });
                  }}
                  className="flex w-full flex-col items-center gap-1.5"
                >
                  <div className="flex h-8 w-full items-center justify-center rounded-[7px] border border-border/60 bg-secondary/40 px-2">
                    <img src={url} alt={name} className="max-h-5 w-auto object-contain" />
                  </div>
                  <span className="text-[11px] font-medium text-foreground break-words">{name}</span>
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setCustomLogoMode(true)}
            style={segmentedBtnStyle(customLogoMode)}
            className="flex flex-col items-center gap-1.5 rounded-[10px] p-2 text-center transition-colors"
          >
            <div className="flex h-8 w-full items-center justify-center rounded-[7px] border border-dashed border-border">
              <Upload className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            <span className="text-[11px] font-medium text-foreground">Custom</span>
          </button>
        </div>

        {customLogoMode && (
          <div className="space-y-2.5 pt-1">
            <AssetUploadDropzone
              formId={formId}
              value={logoUrl}
              onChange={(url) => onThemeChange({ logo_url: url })}
              kind="image"
              compact
            />
            {logoUrl && (
              <div className="space-y-2">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-foreground">
                  <span>Save logo for later</span>
                  <input
                    type="checkbox"
                    checked={saveLogoChecked}
                    onChange={(e) => setSaveLogoChecked(e.target.checked)}
                    className="h-4 w-4 accent-[#653F84]"
                  />
                </label>
                {saveLogoChecked && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={logoPresetName}
                      onChange={(e) => setLogoPresetName(e.target.value)}
                      placeholder="Logo name"
                      className="h-8 min-w-0 flex-1 rounded-[10px] border border-border bg-transparent px-2.5 text-xs text-foreground outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      disabled={createTemplateMutation.isPending}
                      onClick={handleSaveLogoPreset}
                      className="h-8 shrink-0 rounded-[10px] bg-affair px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Single compact row: dot size selector + alignment switcher */}
        {logoUrl && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1">
              {SIZE_DOTS.map((opt) => {
                const active = logoSize === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-label={opt.label}
                    title={opt.label}
                    onClick={() => onThemeChange({ logo_size: opt.key })}
                    style={segmentedBtnStyle(active)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] transition-colors"
                  >
                    <span
                      className={`rounded-full ${opt.dotClass} ${
                        active ? "bg-primary" : "bg-muted-foreground"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Align logo start"
                title="Align start"
                onClick={() => onThemeChange({ logo_position: "start" })}
                style={segmentedBtnStyle(logoPos === "start")}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] transition-colors ${
                  logoPos === "start" ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <AlignLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Align logo center"
                title="Align center"
                onClick={() => onThemeChange({ logo_position: "center" })}
                style={segmentedBtnStyle(logoPos === "center")}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] transition-colors ${
                  logoPos === "center" ? "text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <AlignCenter className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. Cover (Full-width, square edges — upload + focal point only) */}
      <section className="space-y-3 border-t border-border pt-4">
        <AssetUploadDropzone
          formId={formId}
          value={theme.cover_url}
          onChange={(url) => onThemeChange({ cover_url: url })}
          kind="image"
          label="Cover"
          focalPoint={{
            x: theme.cover_focal_x ?? 50,
            y: theme.cover_focal_y ?? 50,
          }}
          onFocalPointChange={(x, y) =>
            onThemeChange({ cover_focal_x: x, cover_focal_y: y })
          }
        />
      </section>

      {/* 4. Typography & Copy */}
      <section className="space-y-3 border-t border-border pt-4">
        <label className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Typography
        </label>

        <div className="space-y-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              English Font
            </label>
            <SearchableSelect
              value={enFontKey}
              className="w-full"
              onChange={(v) =>
                onThemeChange({ font_family: v as NonNullable<FormTheme["font_family"]> })
              }
              options={FONT_OPTIONS_EN.map((f) => ({ value: f.value, label: f.label }))}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Arabic Font
            </label>
            <SearchableSelect
              value={arFontKey}
              className="w-full"
              onChange={(v) =>
                onThemeChange({
                  arabic_font_family: v as NonNullable<FormTheme["arabic_font_family"]>,
                })
              }
              options={FONT_OPTIONS_AR.map((f) => ({ value: f.value, label: f.label }))}
            />
          </div>

          <div className="space-y-1.5 rounded-[10px] border border-border px-3 py-2.5">
            <div
              dir="ltr"
              style={{ fontFamily: FONT_STACKS[enFontKey] ?? FONT_STACKS.inter }}
              className="text-sm font-semibold text-foreground"
            >
              SpacePoint Forms
            </div>
            <div
              dir="rtl"
              style={{ fontFamily: FONT_STACKS[arFontKey] ?? FONT_STACKS.thmanyah }}
              className="text-sm font-semibold text-foreground"
            >
              سبيس بوينت — نموذج
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Submit &amp; Thank-You ({previewLang.toUpperCase()})
          </label>
          <button
            type="button"
            onClick={onTogglePreviewThankYou}
            style={segmentedBtnStyle(previewThankYou)}
            className={`inline-flex h-7 items-center gap-1 rounded-[10px] px-2.5 text-[11px] font-semibold transition-colors ${
              previewThankYou ? "text-primary" : "text-foreground"
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>{previewThankYou ? "Form" : "Preview"}</span>
          </button>
        </div>

        <div className="space-y-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Submit Label
            </label>
            <input
              type="text"
              dir={dir}
              value={getEditableLangText(settings.submit_label, previewLang)}
              placeholder={
                resolveText(settings.submit_label, otherLang) ||
                (previewLang === "ar" ? "إرسال" : "Submit")
              }
              onChange={(e) =>
                onSettingsChange({
                  submit_label: setLocalizedText(settings.submit_label, previewLang, e.target.value),
                })
              }
              className="h-8 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Thank-You Title
            </label>
            <input
              type="text"
              dir={dir}
              value={getEditableLangText(settings.thank_you_title, previewLang)}
              placeholder={
                resolveText(settings.thank_you_title, otherLang) ||
                (previewLang === "ar" ? "شكرًا لك" : "Thank you")
              }
              onChange={(e) =>
                onSettingsChange({
                  thank_you_title: setLocalizedText(
                    settings.thank_you_title,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              className="h-8 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Thank-You Message
            </label>
            <textarea
              rows={2}
              dir={dir}
              value={getEditableLangText(settings.thank_you_message, previewLang)}
              placeholder={
                resolveText(settings.thank_you_message, otherLang) ||
                (previewLang === "ar"
                  ? "تم تسجيل إجابتك بنجاح."
                  : "Your response has been recorded.")
              }
              onChange={(e) =>
                onSettingsChange({
                  thank_you_message: setLocalizedText(
                    settings.thank_you_message,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              className="w-full rounded-[10px] border border-border bg-transparent p-2.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-semibold text-muted-foreground">
              Closed Message
            </label>
            <textarea
              rows={2}
              dir={dir}
              value={getEditableLangText(settings.closed_message, previewLang)}
              placeholder={
                resolveText(settings.closed_message, otherLang) ||
                (previewLang === "ar"
                  ? "هذا النموذج لم يعد يستقبل إجابات جديدة."
                  : "This form is no longer accepting responses.")
              }
              onChange={(e) =>
                onSettingsChange({
                  closed_message: setLocalizedText(
                    settings.closed_message,
                    previewLang,
                    e.target.value
                  ),
                })
              }
              className="w-full rounded-[10px] border border-border bg-transparent p-2.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
