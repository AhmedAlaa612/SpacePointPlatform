import { useEffect, useState } from "react";
import {
  Award,
  BookmarkPlus,
  CalendarClock,
  Download,
  Loader2,
  RotateCcw,
  Settings2,
} from "lucide-react";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { getAllowedLanguages, setLocalizedText } from "../engine/bilingual";
import {
  computeFormAvailability,
  type FormAvailabilityKey,
} from "../engine/availability";
import { normalizeRedirectUrl } from "../engine/redirect";
import { IntegrationsTab } from "../integrations/IntegrationsTab";
import { LocalizedSettingFields } from "./LocalizedSettingFields";
import type {
  FormLang,
  FormRecord,
  FormSettings,
  LanguageMode,
} from "../schema/types";

export interface StudioSettingsTabProps {
  form: FormRecord;
  previewLang: FormLang;
  onUpdateForm: (updater: (prev: FormRecord) => FormRecord) => void;
  onUpdateSettings: (patch: Partial<FormSettings>) => void;
  onOpenSaveTemplate: () => void;
  onExportJson: () => void;
  onReopen: () => Promise<void> | void;
  isReopening?: boolean;
}

const AVAILABILITY_STYLES: Record<
  FormAvailabilityKey,
  { container: string; dot: string }
> = {
  open: {
    container:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  scheduled: {
    container:
      "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  closed: {
    container: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
    dot: "bg-rose-500",
  },
  limit_reached: {
    container: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
    dot: "bg-rose-500",
  },
  unpublished: {
    container: "border-border bg-transparent text-muted-foreground",
    dot: "bg-muted-foreground",
  },
};

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function StudioSettingsTab({
  form,
  previewLang,
  onUpdateForm,
  onUpdateSettings,
  onOpenSaveTemplate,
  onExportJson,
  onReopen,
  isReopening = false,
}: StudioSettingsTabProps) {
  const settings = form.settings ?? {};
  const languages = getAllowedLanguages(form.language_mode);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const availability = computeFormAvailability(form, nowMs);
  const availabilityStyle = AVAILABILITY_STYLES[availability.key];

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="w-full pb-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 pt-6">
        {/* Section 1: General & Language */}
        <section className="overflow-hidden rounded-[10px] border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Settings2 className="h-4 w-4 text-primary" />
              <span>General &amp; Language</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 bg-transparent">
              <button
                type="button"
                onClick={onOpenSaveTemplate}
                style={{
                  borderWidth: "1px",
                  borderStyle: "solid",
                  borderColor: "hsl(var(--border))",
                }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Save as Template</span>
              </button>
              <button
                type="button"
                onClick={onExportJson}
                style={{
                  borderWidth: "1px",
                  borderStyle: "solid",
                  borderColor: "hsl(var(--border))",
                }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-5 bg-transparent px-5 py-5">
            <div className="grid grid-cols-1 gap-4 bg-transparent sm:grid-cols-2">
              <div>
                <label
                  htmlFor="sp-settings-lang-mode"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Language Mode
                </label>
                <SearchableSelect
                  id="sp-settings-lang-mode"
                  value={form.language_mode}
                  className="w-full"
                  onChange={(value) => {
                    const mode = value as LanguageMode;
                    onUpdateForm((prev) => ({
                      ...prev,
                      language_mode: mode,
                      default_language:
                        mode === "ar" ? "ar" : mode === "en" ? "en" : prev.default_language,
                    }));
                  }}
                  options={[
                    { value: "both", label: "English & Arabic" },
                    { value: "en", label: "English only" },
                    { value: "ar", label: "Arabic only" },
                  ]}
                />
              </div>

              {form.language_mode === "both" && (
                <div>
                  <label
                    htmlFor="sp-settings-default-lang"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    Default Language
                  </label>
                  <SearchableSelect
                    id="sp-settings-default-lang"
                    value={form.default_language}
                    className="w-full"
                    onChange={(value) =>
                      onUpdateForm((prev) => ({
                        ...prev,
                        default_language: value as FormLang,
                      }))
                    }
                    options={[
                      { value: "en", label: "English" },
                      { value: "ar", label: "Arabic" },
                    ]}
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="sp-settings-redirect-url"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                Redirect URL
              </label>
              <input
                id="sp-settings-redirect-url"
                type="url"
                dir="ltr"
                value={settings.redirect_url ?? ""}
                onChange={(e) => onUpdateSettings({ redirect_url: e.target.value || null })}
                onBlur={() => {
                  const normalized = normalizeRedirectUrl(settings.redirect_url);
                  if ((normalized ?? "") !== (settings.redirect_url ?? "")) {
                    onUpdateSettings({ redirect_url: normalized });
                  }
                }}
                placeholder="https://example.com"
                className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3.5 text-start text-sm text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-border bg-transparent pt-4 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
                <span>Show Progress Bar</span>
                <input
                  type="checkbox"
                  checked={settings.show_progress_bar !== false}
                  onChange={(e) => onUpdateSettings({ show_progress_bar: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
                <span>Allow URL Prefill</span>
                <input
                  type="checkbox"
                  checked={settings.allow_prefill !== false}
                  onChange={(e) => onUpdateSettings({ allow_prefill: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
                <span>Allow Save &amp; Resume</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings.allow_save_resume)}
                  onChange={(e) => onUpdateSettings({ allow_save_resume: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
                <span>Allow Edit After Submit</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings.allow_edit_after_submit)}
                  onChange={(e) =>
                    onUpdateSettings({ allow_edit_after_submit: e.target.checked })
                  }
                  className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                />
              </label>
            </div>
          </div>
        </section>

        {/* Section 2: Schedule & Messages */}
        <section className="overflow-hidden rounded-[10px] border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <CalendarClock className="h-4 w-4 text-primary" />
              <span>Schedule &amp; Messages</span>
            </div>
          </div>

          <div className="flex flex-col gap-5 bg-transparent px-5 py-5">
            <div
              role="status"
              aria-live="polite"
              className={`flex flex-wrap items-start justify-between gap-3 rounded-[10px] border px-4 py-3 ${availabilityStyle.container}`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-[10px] ${availabilityStyle.dot}`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold">
                    Form status: {availability.label}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed opacity-90">
                    {availability.description}
                  </p>
                </div>
              </div>

              {availability.key === "closed" && (
                <button
                  type="button"
                  disabled={isReopening}
                  onClick={() => void onReopen()}
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "currentColor",
                  }}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] bg-transparent px-3 text-xs font-semibold transition-colors hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isReopening ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>{isReopening ? "Reopening..." : "Reopen form"}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 bg-transparent sm:grid-cols-3">
              <div>
                <label
                  htmlFor="sp-settings-open-at"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Open At
                </label>
                <input
                  id="sp-settings-open-at"
                  type="datetime-local"
                  value={toDatetimeLocalValue(settings.open_at)}
                  onChange={(e) =>
                    onUpdateSettings({
                      open_at: e.target.value ? new Date(e.target.value).toISOString() : null,
                    })
                  }
                  className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm tabular-nums text-foreground outline-none transition-colors focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="sp-settings-close-at"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Close At
                </label>
                <input
                  id="sp-settings-close-at"
                  type="datetime-local"
                  value={toDatetimeLocalValue(settings.close_at)}
                  onChange={(e) =>
                    onUpdateSettings({
                      close_at: e.target.value ? new Date(e.target.value).toISOString() : null,
                    })
                  }
                  className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm tabular-nums text-foreground outline-none transition-colors focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="sp-settings-max-submissions"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Max Submissions
                </label>
                <input
                  id="sp-settings-max-submissions"
                  type="number"
                  min={1}
                  value={settings.max_submissions ?? ""}
                  onChange={(e) =>
                    onUpdateSettings({
                      max_submissions: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="Unlimited"
                  className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3.5 text-sm tabular-nums text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-5 border-t border-border bg-transparent pt-5">
              <LocalizedSettingFields
                id="sp-settings-submit-label"
                label="Submit Button Label"
                value={settings.submit_label}
                languages={languages}
                placeholder={(lang) => (lang === "ar" ? "إرسال" : "Submit")}
                onChange={(lang, value) =>
                  onUpdateSettings({
                    submit_label: setLocalizedText(settings.submit_label, lang, value),
                  })
                }
              />

              <LocalizedSettingFields
                id="sp-settings-thank-you-title"
                label="Thank-You Title"
                value={settings.thank_you_title}
                languages={languages}
                placeholder={(lang) => (lang === "ar" ? "شكرًا لك" : "Thank you")}
                onChange={(lang, value) =>
                  onUpdateSettings({
                    thank_you_title: setLocalizedText(settings.thank_you_title, lang, value),
                  })
                }
              />

              <LocalizedSettingFields
                id="sp-settings-thank-you-message"
                label="Thank-You Message"
                value={settings.thank_you_message}
                languages={languages}
                multiline
                rows={3}
                placeholder={(lang) =>
                  lang === "ar"
                    ? "تم تسجيل إجابتك بنجاح."
                    : "Your response has been recorded."
                }
                onChange={(lang, value) =>
                  onUpdateSettings({
                    thank_you_message: setLocalizedText(
                      settings.thank_you_message,
                      lang,
                      value
                    ),
                  })
                }
              />

              <LocalizedSettingFields
                id="sp-settings-closed-message"
                label="Closed Message"
                value={settings.closed_message}
                languages={languages}
                multiline
                rows={2}
                placeholder={(lang) =>
                  lang === "ar"
                    ? "هذا النموذج غير متاح حاليًا."
                    : "This form is no longer accepting responses."
                }
                onChange={(lang, value) =>
                  onUpdateSettings({
                    closed_message: setLocalizedText(settings.closed_message, lang, value),
                  })
                }
              />
            </div>
          </div>
        </section>

        {/* Section 3: Quiz & PDF Receipts */}
        <section className="overflow-hidden rounded-[10px] border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Award className="h-4 w-4 text-primary" />
              <span>Quiz &amp; PDF Receipts</span>
            </div>
          </div>

          <div className="flex flex-col gap-5 bg-transparent px-5 py-5">
            <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
              <span>Quiz / Scoring mode</span>
              <input
                type="checkbox"
                checked={Boolean(settings.quiz_enabled)}
                onChange={(e) => onUpdateSettings({ quiz_enabled: e.target.checked })}
                className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
              />
            </label>

            {settings.quiz_enabled && (
              <div className="flex flex-col gap-4 border-t border-border bg-transparent pt-4">
                <div className="grid grid-cols-1 gap-4 bg-transparent sm:grid-cols-2 sm:items-end">
                  <div>
                    <label
                      htmlFor="sp-settings-pass-score"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Pass Score
                    </label>
                    <input
                      id="sp-settings-pass-score"
                      type="number"
                      min={0}
                      step="any"
                      value={settings.pass_score ?? ""}
                      onChange={(e) =>
                        onUpdateSettings({
                          pass_score: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      placeholder="Optional"
                      className="h-10 w-full rounded-[10px] border border-border bg-transparent px-3.5 text-sm tabular-nums text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                    />
                  </div>

                  <label className="flex h-10 cursor-pointer items-center justify-between gap-3 text-sm font-medium text-foreground">
                    <span>Show score on Thank-You</span>
                    <input
                      type="checkbox"
                      checked={settings.show_score_on_thank_you !== false}
                      onChange={(e) =>
                        onUpdateSettings({ show_score_on_thank_you: e.target.checked })
                      }
                      className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-5 bg-transparent">
                  <LocalizedSettingFields
                    id="sp-settings-pass-message"
                    label="Pass Message"
                    value={settings.pass_message}
                    languages={languages}
                    placeholder={(lang) =>
                      lang === "ar" ? "مبروك!" : "Congratulations!"
                    }
                    onChange={(lang, value) =>
                      onUpdateSettings({
                        pass_message: setLocalizedText(settings.pass_message, lang, value),
                      })
                    }
                  />

                  <LocalizedSettingFields
                    id="sp-settings-fail-message"
                    label="Fail Message"
                    value={settings.fail_message}
                    languages={languages}
                    placeholder={(lang) =>
                      lang === "ar" ? "حاول مرة أخرى" : "Keep practicing"
                    }
                    onChange={(lang, value) =>
                      onUpdateSettings({
                        fail_message: setLocalizedText(settings.fail_message, lang, value),
                      })
                    }
                  />
                </div>
              </div>
            )}

            <div className="border-t border-border bg-transparent pt-4">
              <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm font-medium text-foreground">
                <span>PDF Submission Receipt</span>
                <input
                  type="checkbox"
                  checked={Boolean(settings.enable_pdf_receipt)}
                  onChange={(e) => onUpdateSettings({ enable_pdf_receipt: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded-[10px] accent-[#653F84]"
                />
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* Section 4: Notifications & Webhooks (IntegrationsTab includes its own max-w-5xl px-6 py-6 rhythm) */}
      <IntegrationsTab
        form={form}
        previewLang={previewLang}
        onUpdateSettings={onUpdateSettings}
      />
    </div>
  );
}
