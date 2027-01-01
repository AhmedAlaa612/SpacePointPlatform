import { useEffect, useState } from "react";
import { Monitor, Smartphone, X } from "lucide-react";
import { normalizeRedirectUrl } from "../engine/redirect";
import { ClassicFormRenderer } from "../renderer/ClassicFormRenderer";
import { FocusedFormRenderer } from "../renderer/FocusedFormRenderer";
import { FormThemeProvider } from "../renderer/FormThemeProvider";
import type {
  FormLang,
  FormRecord,
  PresentationStyle,
  PublicSubmitResponse,
} from "../schema/types";

export interface FormPreviewModalProps {
  open: boolean;
  onClose: () => void;
  form: FormRecord;
  lang: FormLang;
  onLangChange: (lang: FormLang) => void;
  answers: Record<string, unknown>;
  onAnswerChange: (blockId: string, val: unknown) => void;
  submitted: PublicSubmitResponse | null;
  previewThankYou: boolean;
  onToggleThankYou: () => void;
  onResetPreview: () => void;
  paymentCancelledBanner: boolean;
  onDismissCancelledBanner: () => void;
  onSubmitAttempt: () => void;
}

export function FormPreviewModal({
  open,
  onClose,
  form,
  lang,
  onLangChange,
  answers,
  onAnswerChange,
  submitted,
  previewThankYou,
  onToggleThankYou,
  onResetPreview,
  paymentCancelledBanner,
  onDismissCancelledBanner,
  onSubmitAttempt,
}: FormPreviewModalProps) {
  const [previewLayout, setPreviewLayout] = useState<PresentationStyle>(form.presentation_style);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");

  useEffect(() => {
    if (open) {
      setPreviewLayout(form.presentation_style);
    }
  }, [open, form.presentation_style]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const effectiveSubmitted: PublicSubmitResponse | null =
    submitted ??
    (previewThankYou
      ? {
          submission_id: "preview",
          submitted_at: new Date().toISOString(),
          submitted_language: lang,
          thank_you_title: form.settings?.thank_you_title ?? {
            en: "Thank you",
            ar: "شكرًا لك",
          },
          thank_you_message: form.settings?.thank_you_message ?? {
            en: "Your response has been recorded.",
            ar: "تم تسجيل إجابتك بنجاح.",
          },
          redirect_url: normalizeRedirectUrl(form.settings?.redirect_url),
        }
      : null);

  const rendererProps = {
    title: form.title,
    description: form.description,
    schema: form.draft_schema,
    theme: form.theme,
    settings: form.settings,
    languageMode: form.language_mode,
    lang,
    onLanguageChange: onLangChange,
    answers,
    onAnswerChange,
    onSubmit: onSubmitAttempt,
    submitted: effectiveSubmitted,
    previewMode: true,
    slug: form.slug,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Form preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
    >
      <div className="flex h-full max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[10px] border border-border bg-card text-foreground">
        {/* Top Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-transparent px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2 bg-transparent">
            {/* Layout Toggle */}
            <div className="flex items-center gap-1 rounded-[10px] border border-border bg-transparent p-0.5">
              {(["classic", "focused"] as const).map((style) => {
                const active = previewLayout === style;
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setPreviewLayout(style)}
                    className={`h-7 cursor-pointer rounded-[10px] px-3 text-xs font-semibold capitalize transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {style}
                  </button>
                );
              })}
            </div>

            {/* Device Toggle */}
            <div className="flex items-center gap-1 rounded-[10px] border border-border bg-transparent p-0.5">
              <button
                type="button"
                aria-label="Desktop preview"
                onClick={() => setDevice("desktop")}
                className={`inline-flex h-7 w-8 cursor-pointer items-center justify-center rounded-[10px] transition-colors ${
                  device === "desktop"
                    ? "bg-primary text-primary-foreground"
                    : "bg-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Mobile preview"
                onClick={() => setDevice("mobile")}
                className={`inline-flex h-7 w-8 cursor-pointer items-center justify-center rounded-[10px] transition-colors ${
                  device === "mobile"
                    ? "bg-primary text-primary-foreground"
                    : "bg-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-transparent">
            {/* Language Toggle (bilingual only) */}
            {form.language_mode === "both" && (
              <div className="flex items-center gap-1 rounded-[10px] border border-border bg-transparent p-0.5">
                {(["en", "ar"] as const).map((code) => {
                  const active = lang === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => onLangChange(code)}
                      className={`h-7 cursor-pointer rounded-[10px] px-2.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-affair text-white"
                          : "bg-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {code === "en" ? "EN" : "العربية"}
                    </button>
                  );
                })}
              </div>
            )}

            {submitted && (
              <button
                type="button"
                onClick={onResetPreview}
                style={{ borderWidth: "1px", borderStyle: "solid" }}
                className="h-8 cursor-pointer rounded-[10px] border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-600 transition-opacity hover:opacity-85 dark:text-emerald-400"
              >
                Reset Preview
              </button>
            )}

            <button
              type="button"
              onClick={onToggleThankYou}
              style={{
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: previewThankYou ? "hsl(var(--primary))" : "hsl(var(--border))",
              }}
              className={`h-8 cursor-pointer rounded-[10px] px-3 text-xs font-semibold transition-colors ${
                previewThankYou
                  ? "bg-primary/10 text-primary"
                  : "bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              }`}
            >
              {previewThankYou ? "Form View" : "Thank-You"}
            </button>

            <button
              type="button"
              aria-label="Close preview"
              onClick={onClose}
              style={{
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: "hsl(var(--border))",
              }}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[10px] bg-transparent text-foreground transition-colors hover:border-foreground/30 hover:bg-secondary/40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Preview Stage */}
        <div className="flex-1 overflow-y-auto bg-background p-4 sm:p-6">
          {paymentCancelledBanner && !submitted && (
            <div className="mx-auto mb-4 flex max-w-4xl items-center justify-between gap-3 rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-700 dark:text-amber-300">
              <span>
                {lang === "ar"
                  ? "تم إلغاء الدفع التجريبي. إجاباتك لا تزال محفوظة."
                  : "Test payment cancelled. Your preview answers are still here."}
              </span>
              <button
                type="button"
                onClick={onDismissCancelledBanner}
                aria-label="Dismiss"
                className="shrink-0 cursor-pointer opacity-75 transition-opacity hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            className={`mx-auto w-full overflow-hidden rounded-[10px] border border-border transition-all ${
              device === "mobile" ? "max-w-[390px]" : "max-w-4xl"
            }`}
          >
            <FormThemeProvider theme={form.theme} lang={lang}>
              {previewLayout === "focused" ? (
                <FocusedFormRenderer {...rendererProps} />
              ) : (
                <ClassicFormRenderer {...rendererProps} />
              )}
            </FormThemeProvider>
          </div>
        </div>
      </div>
    </div>
  );
}
