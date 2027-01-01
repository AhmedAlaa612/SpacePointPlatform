import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Check, CheckCircle2, Copy, CornerDownLeft, CreditCard, Download, Globe, Pencil } from "lucide-react";
import { buildPublicReceiptUrl } from "../api/formsApi";
import { buildPublicFormPath, getAllowedLanguages, resolveText } from "../engine/bilingual";
import { getVisibleBlocks, isBlockRequired } from "../engine/conditions";
import { computeFormPayment, formatCurrencyAmount } from "../engine/payment";
import { normalizeRedirectUrl } from "../engine/redirect";
import { validateBlockValue } from "../engine/validation";
import { INPUT_BLOCK_TYPES } from "../schema/registry";
import { BlockRenderer } from "./blocks/BlockRenderer";
import type { FormRendererProps } from "./ClassicFormRenderer";

/**
 * OpnForm/Typeform-style one-question-at-a-time renderer shell.
 * Supports keyboard navigation (Enter), progress tracking, EN/AR switcher,
 * and per-question media layout containers (between/split/background).
 */
export function FocusedFormRenderer({
  title,
  description,
  schema,
  theme = {},
  settings = {},
  languageMode,
  lang,
  onLanguageChange,
  answers,
  onAnswerChange,
  onSubmit,
  onStepView,
  isSubmitting,
  serverErrors,
  submitted,
  previewMode,
  activeBlockId,
  onUploadFile,
  slug,
  optionUsage,
  canSaveResume,
  onSaveDraft,
  isSavingDraft,
}: FormRendererProps) {
  const lastSyncedBlockIdRef = useRef<string | null>(null);
  const [step, setStep] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedEdit, setCopiedEdit] = useState(false);

  const steps = useMemo(() => {
    const filtered = getVisibleBlocks(schema.blocks ?? [], answers).filter(
      (b) => b.type !== "hidden" && b.type !== "divider" && b.type !== "page_break"
    );
    const nonPayment = filtered.filter((b) => b.type !== "payment");
    const payment = filtered.filter((b) => b.type === "payment");
    return [...nonPayment, ...payment];
  }, [schema.blocks, answers]);

  const safeStep = Math.min(step, Math.max(0, steps.length - 1));
  const activeBlock = steps[safeStep];
  const isLast = safeStep >= steps.length - 1;
  const progressPct = steps.length > 0 ? Math.round(((safeStep + 1) / steps.length) * 100) : 100;
  const allowedLangs = getAllowedLanguages(languageMode);
  const paymentSummary = useMemo(
    () => computeFormPayment(schema, settings, answers, title, lang),
    [schema, settings, answers, title, lang]
  );
  const hasVisiblePaymentBlock = useMemo(
    () => steps.some((b) => b.type === "payment"),
    [steps]
  );

  useEffect(() => {
    if (activeBlock && onStepView) {
      onStepView(activeBlock.id);
    }
  }, [activeBlock?.id]);

  useEffect(() => {
    if (!previewMode || !activeBlockId) return;
    if (activeBlockId === lastSyncedBlockIdRef.current) return;
    lastSyncedBlockIdRef.current = activeBlockId;
    const idx = steps.findIndex((b) => b.id === activeBlockId);
    if (idx >= 0) {
      setStep(idx);
      setLocalError(null);
    }
  }, [previewMode, activeBlockId, steps]);

  if (submitted) {
    const quiz = submitted.computed?.quiz;
    const paidInfo =
      submitted.computed?.payment?.status === "paid" ? submitted.computed.payment : null;
    const showQuizScore = Boolean(quiz && settings.show_score_on_thank_you !== false);
    const quizMessage =
      quiz && quiz.passed !== null
        ? quiz.passed
          ? resolveText(settings.pass_message, lang)
          : resolveText(settings.fail_message, lang)
        : "";
    const receiptUrl =
      submitted.receipt_token && slug
        ? buildPublicReceiptUrl(slug, submitted.submission_id, submitted.receipt_token, lang)
        : null;
    const redirectUrl = normalizeRedirectUrl(submitted.redirect_url);
    const editPath =
      submitted.edit_token && slug
        ? `${buildPublicFormPath(slug)}?edit=${encodeURIComponent(submitted.edit_token)}`
        : null;
    const editFullUrl =
      editPath && typeof window !== "undefined" ? `${window.location.origin}${editPath}` : editPath;

    const handleCopyEdit = async () => {
      if (!editFullUrl) return;
      try {
        await navigator.clipboard.writeText(editFullUrl);
        setCopiedEdit(true);
        window.setTimeout(() => setCopiedEdit(false), 2000);
      } catch {
        // Ignore clipboard failure in restricted iframes.
      }
    };

    return (
      <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
        <CheckCircle2
          className="mb-5 h-12 w-12"
          style={{ color: "var(--sp-form-accent)" }}
        />
        <h2 className="text-3xl font-bold tracking-tight">
          {resolveText(submitted.thank_you_title, lang) || (lang === "ar" ? "شكرًا لك" : "Thank you")}
        </h2>
        <p style={{ color: "var(--sp-form-muted)" }} className="mt-3 text-base leading-relaxed">
          {resolveText(submitted.thank_you_message, lang) ||
            (lang === "ar" ? "تم تسجيل إجابتك بنجاح." : "Your response has been recorded.")}
        </p>
        {paidInfo && (
          <div className="mt-5">
            <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-green-600/30 bg-green-500/10 px-3 py-1 text-xs font-semibold tabular-nums text-green-600">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>
                {lang === "ar" ? "مدفوع" : "Paid"}{" "}
                {formatCurrencyAmount(paidInfo.amount, paidInfo.currency)}
              </span>
            </span>
          </div>
        )}
        {showQuizScore && quiz && (
          <div
            style={{
              border: "1px solid var(--sp-form-border)",
              backgroundColor: "var(--sp-form-surface)",
              borderRadius: "var(--sp-form-radius, 10px)",
            }}
            className="mt-8 w-full max-w-sm px-6 py-5 text-center"
          >
            <div
              style={{ color: "var(--sp-form-muted)" }}
              className="text-xs font-semibold uppercase tracking-wider"
            >
              {lang === "ar" ? "نتيجتك" : "Your Score"}
            </div>
            <div className="mt-2 flex items-baseline justify-center gap-3 tabular-nums">
              <span className="text-3xl font-bold" style={{ color: "var(--sp-form-text)" }}>
                {quiz.score} / {quiz.max_score}
              </span>
              <span className="text-lg font-semibold" style={{ color: "var(--sp-form-accent)" }}>
                {quiz.percentage}%
              </span>
            </div>
            {quiz.passed !== null && (
              <div className="mt-3">
                <span
                  className={
                    quiz.passed
                      ? "inline-flex rounded-[10px] border border-green-600/30 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-600"
                      : "inline-flex rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-500"
                  }
                >
                  {quiz.passed
                    ? lang === "ar"
                      ? "ناجح"
                      : "Passed"
                    : lang === "ar"
                      ? "غير مجتاز"
                      : "Not Passed"}
                </span>
              </div>
            )}
            {quizMessage && (
              <p
                style={{ color: "var(--sp-form-muted)" }}
                className="mt-3 break-words text-sm leading-relaxed"
              >
                {quizMessage}
              </p>
            )}
          </div>
        )}
        {(redirectUrl || receiptUrl) && (
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            {redirectUrl && (
              <a
                href={redirectUrl}
                style={{
                  backgroundColor: "var(--sp-form-accent)",
                  color: "var(--sp-form-accent-fg)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold"
              >
                {lang === "ar" ? "متابعة" : "Continue"}
              </a>
            )}
            {receiptUrl && (
              <a
                href={receiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  border: "1px solid var(--sp-form-border)",
                  backgroundColor: "var(--sp-form-surface)",
                  color: "var(--sp-form-text)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold transition-opacity hover:opacity-85"
              >
                <Download className="h-4 w-4" style={{ color: "var(--sp-form-muted)" }} />
                <span>{lang === "ar" ? "تحميل إيصال PDF" : "Download PDF Receipt"}</span>
              </a>
            )}
          </div>
        )}
        {editPath && (
          <div
            style={{ borderColor: "var(--sp-form-border)" }}
            className="mt-8 inline-flex flex-wrap items-center justify-center gap-3 rounded-[10px] border px-4 py-2.5"
          >
            <a
              href={editPath}
              style={{ color: "var(--sp-form-text)" }}
              className="inline-flex items-center gap-1.5 text-sm font-medium transition-opacity hover:opacity-75"
            >
              <Pencil className="h-3.5 w-3.5" style={{ color: "var(--sp-form-muted)" }} />
              <span>{lang === "ar" ? "تعديل إجابتك" : "Edit your response"}</span>
            </a>
            <button
              type="button"
              onClick={handleCopyEdit}
              style={{
                backgroundColor: "transparent",
                borderColor: "var(--sp-form-border)",
                color: "var(--sp-form-muted)",
              }}
              className="inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-80"
            >
              {copiedEdit ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>
                {copiedEdit
                  ? lang === "ar"
                    ? "تم النسخ"
                    : "Copied"
                  : lang === "ar"
                    ? "نسخ الرابط"
                    : "Copy link"}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  if (!activeBlock) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center px-6 py-12 text-center">
        <p style={{ color: "var(--sp-form-muted)" }} className="text-sm font-medium">
          {lang === "ar" ? "لا توجد أسئلة في هذا النموذج بعد." : "No questions in this form yet."}
        </p>
      </div>
    );
  }

  const isInput = INPUT_BLOCK_TYPES.has(activeBlock.type);
  const req = isBlockRequired(activeBlock, answers);
  const err = localError || serverErrors?.[activeBlock.id] || undefined;

  const advance = () => {
    if (previewMode && !isLast) {
      setLocalError(null);
      setStep(safeStep + 1);
      return;
    }
    const validationErr = validateBlockValue(activeBlock, answers[activeBlock.id], answers, lang);
    setLocalError(validationErr);
    if (validationErr) return;
    if (isLast) {
      onSubmit?.();
    } else {
      setStep(safeStep + 1);
      setLocalError(null);
    }
  };

  const media = activeBlock.media?.url ? activeBlock.media : null;
  const mediaLayout = media?.layout ?? "between";
  const mediaFit = media?.fit === "contain" ? "contain" : "cover";
  const isSplit = media && (mediaLayout === "left-split" || mediaLayout === "right-split");
  const isSmallSide = media && (mediaLayout === "left-small" || mediaLayout === "right-small");
  const isCenteredLogo = theme.logo_position === "center";
  const logoHeightCls =
    theme.logo_size === "sm" ? "h-6" : theme.logo_size === "lg" ? "h-11" : "h-8";

  const questionContent = (
    <div className="w-full min-w-0 max-w-xl space-y-6">
      <div className="min-w-0 space-y-2.5">
        <div
          style={{ color: "var(--sp-form-accent)" }}
          className="text-xs font-semibold tabular-nums"
        >
          {safeStep + 1} / {steps.length}
        </div>
        {(isInput || activeBlock.type === "payment") && (
          <h2 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">
            {resolveText(activeBlock.label, lang)}
            {req && <span className="ms-1 text-rose-500">*</span>}
          </h2>
        )}
        {(isInput || activeBlock.type === "payment") &&
          resolveText(activeBlock.description, lang) && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="break-words text-sm leading-relaxed"
            >
              {resolveText(activeBlock.description, lang)}
            </p>
          )}
      </div>

      {media && mediaLayout === "between" && (
        <img
          src={media.url}
          alt={resolveText(media.alt, lang)}
          style={{
            borderRadius: "var(--sp-form-radius, 10px)",
            objectPosition: `${media.focal_x}% ${media.focal_y}%`,
            filter: `brightness(${media.brightness}%)`,
          }}
          className={`max-h-64 w-full ${mediaFit === "contain" ? "object-contain" : "object-cover"}`}
        />
      )}

      {isSmallSide ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {mediaLayout === "left-small" && (
            <img
              src={media.url}
              alt={resolveText(media.alt, lang)}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                filter: `brightness(${media.brightness}%)`,
              }}
              className="h-28 w-36 shrink-0 object-cover border border-[var(--sp-form-border)]"
            />
          )}
          <div className="min-w-0 flex-1">
            <BlockRenderer
              block={activeBlock}
              value={answers[activeBlock.id]}
              onChange={(val) => {
                onAnswerChange(activeBlock.id, val);
                setLocalError(null);
              }}
              lang={lang}
              mode="focused"
              required={req}
              error={err}
              onEnter={advance}
              onUploadFile={onUploadFile}
              optionUsage={optionUsage?.[activeBlock.id]}
              paymentSummary={activeBlock.type === "payment" ? paymentSummary : undefined}
              allowPromoCodes={Boolean(settings.payment_allow_promo_codes)}
              previewMode={previewMode}
            />
          </div>
          {mediaLayout === "right-small" && (
            <img
              src={media.url}
              alt={resolveText(media.alt, lang)}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                filter: `brightness(${media.brightness}%)`,
              }}
              className="h-28 w-36 shrink-0 object-cover border border-[var(--sp-form-border)]"
            />
          )}
        </div>
      ) : (
        <BlockRenderer
          block={activeBlock}
          value={answers[activeBlock.id]}
          onChange={(val) => {
            onAnswerChange(activeBlock.id, val);
            setLocalError(null);
          }}
          lang={lang}
          mode="focused"
          required={req}
          error={err}
          onEnter={advance}
          onUploadFile={onUploadFile}
          optionUsage={optionUsage?.[activeBlock.id]}
          paymentSummary={activeBlock.type === "payment" ? paymentSummary : undefined}
          allowPromoCodes={Boolean(settings.payment_allow_promo_codes)}
          previewMode={previewMode}
        />
      )}

      {err && (
        <p role="alert" className="text-sm font-medium text-rose-500">
          {err}
        </p>
      )}

      {isLast && !hasVisiblePaymentBlock && paymentSummary && paymentSummary.totalAmount > 0 && (
        <div
          style={{
            border: "1px solid var(--sp-form-border)",
            backgroundColor: "var(--sp-form-surface)",
            borderRadius: "var(--sp-form-radius, 10px)",
          }}
          className="px-5 py-4"
        >
          <div
            style={{ color: "var(--sp-form-muted)" }}
            className="mb-3 text-xs font-semibold uppercase tracking-wider"
          >
            {lang === "ar" ? "ملخص الطلب" : "Order Summary"}
          </div>
          <div className="space-y-2">
            {paymentSummary.lineItems.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className="flex items-start justify-between gap-4 text-sm"
              >
                <span className="break-words" style={{ color: "var(--sp-form-text)" }}>
                  {item.label}
                </span>
                <span
                  className="shrink-0 font-medium tabular-nums"
                  style={{ color: "var(--sp-form-text)" }}
                >
                  {formatCurrencyAmount(item.amount, paymentSummary.currency)}
                </span>
              </div>
            ))}
          </div>
          {paymentSummary.taxMode === "exclusive" && paymentSummary.taxAmount > 0 && (
            <div
              style={{ borderColor: "var(--sp-form-border)" }}
              className="mt-3 space-y-1.5 border-t pt-3 text-sm"
            >
              <div className="flex items-center justify-between gap-4">
                <span style={{ color: "var(--sp-form-muted)" }}>
                  {lang === "ar" ? "المجموع الفرعي" : "Subtotal"}
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: "var(--sp-form-text)" }}>
                  {formatCurrencyAmount(paymentSummary.subtotal, paymentSummary.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span style={{ color: "var(--sp-form-muted)" }}>
                  {paymentSummary.taxLabel || (lang === "ar" ? "ضريبة القيمة المضافة" : "VAT")}{" "}
                  <span className="tabular-nums">({paymentSummary.taxRate ?? 0}%)</span>
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: "var(--sp-form-text)" }}>
                  {formatCurrencyAmount(paymentSummary.taxAmount, paymentSummary.currency)}
                </span>
              </div>
            </div>
          )}
          <div
            style={{ borderColor: "var(--sp-form-border)" }}
            className="mt-3 flex items-center justify-between gap-4 border-t pt-3 text-sm font-bold"
          >
            <span style={{ color: "var(--sp-form-text)" }}>
              {lang === "ar" ? "الإجمالي" : "Total"}
            </span>
            <span
              className="shrink-0 tabular-nums"
              style={{ color: "var(--sp-form-text)" }}
            >
              {formatCurrencyAmount(paymentSummary.totalAmount, paymentSummary.currency)}
            </span>
          </div>
          {paymentSummary.taxMode === "inclusive" && paymentSummary.taxAmount > 0 && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="mt-1.5 text-end text-xs tabular-nums"
            >
              {lang === "ar"
                ? `شامل ${paymentSummary.taxLabel || "ضريبة القيمة المضافة"} (${paymentSummary.taxRate ?? 0}%): ${formatCurrencyAmount(paymentSummary.taxAmount, paymentSummary.currency)}`
                : `Includes ${paymentSummary.taxLabel || "VAT"} (${paymentSummary.taxRate ?? 0}%): ${formatCurrencyAmount(paymentSummary.taxAmount, paymentSummary.currency)}`}
            </p>
          )}
          {paymentSummary.taxMode === "stripe_automatic" && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="mt-1.5 text-end text-xs"
            >
              {lang === "ar" ? "تُحسب الضريبة عند الدفع" : "Tax calculated at checkout"}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        {safeStep > 0 && (
          <button
            type="button"
            onClick={() => {
              setStep(safeStep - 1);
              setLocalError(null);
            }}
            style={{
              backgroundColor: "transparent",
              border: "none",
              color: "var(--sp-form-text)",
            }}
            className="inline-flex items-center gap-1.5 px-1 py-3 text-sm font-medium transition-opacity hover:opacity-75"
          >
            {lang === "ar" ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
            <span>{lang === "ar" ? "السابق" : "Back"}</span>
          </button>
        )}

        <button
          type="button"
          disabled={isSubmitting}
          onClick={advance}
          style={{
            backgroundColor: "var(--sp-form-accent)",
            color: "var(--sp-form-accent-fg)",
            borderRadius: "var(--sp-form-radius, 10px)",
          }}
          className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {!isSubmitting && isLast && paymentSummary && paymentSummary.totalAmount > 0 && (
            <CreditCard className="h-4 w-4 shrink-0" />
          )}
          <span className={isLast && paymentSummary && paymentSummary.totalAmount > 0 ? "tabular-nums" : undefined}>
            {isSubmitting
              ? lang === "ar"
                ? "جارٍ الإرسال..."
                : "Submitting..."
              : isLast
                ? paymentSummary && paymentSummary.totalAmount > 0
                  ? `${lang === "ar" ? "ادفع" : "Pay"} ${formatCurrencyAmount(
                      paymentSummary.totalAmount,
                      paymentSummary.currency
                    )}`
                  : resolveText(settings.submit_label, lang) || (lang === "ar" ? "إرسال" : "Submit")
                : lang === "ar"
                  ? "موافق"
                  : "OK"}
          </span>
          {!isLast && <CornerDownLeft className="h-3.5 w-3.5 opacity-80" />}
        </button>

        {canSaveResume && onSaveDraft && !previewMode && (
          <button
            type="button"
            disabled={isSavingDraft || isSubmitting}
            onClick={onSaveDraft}
            style={{
              backgroundColor: "transparent",
              border: "none",
              color: "var(--sp-form-muted)",
            }}
            className="inline-flex items-center gap-1.5 px-1 py-3 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>
              {isSavingDraft
                ? lang === "ar"
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : lang === "ar"
                  ? "حفظ ومتابعة لاحقًا"
                  : "Save & continue later"}
            </span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-[72vh] flex-col">
      {settings.show_progress_bar !== false && (
        <div
          style={{ backgroundColor: "var(--sp-form-border)" }}
          className="h-1 w-full overflow-hidden"
        >
          <div
            style={{ width: `${progressPct}%`, backgroundColor: "var(--sp-form-accent)" }}
            className="h-full transition-all duration-300"
          />
        </div>
      )}

      {theme.cover_url && (
        <div className="h-40 w-full overflow-hidden rounded-none sm:h-52">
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

      <div
        className={`relative flex items-center gap-3 px-6 py-4 ${
          isCenteredLogo ? "flex-col justify-center text-center sm:flex-row" : "justify-between"
        }`}
      >
        <div
          className={`flex items-center gap-3 ${
            isCenteredLogo ? "mx-auto flex-col justify-center" : ""
          }`}
        >
          {theme.logo_url && (
            <img
              src={theme.logo_url}
              alt=""
              className={`w-auto object-contain ${logoHeightCls}`}
            />
          )}
          <div className={`min-w-0 space-y-0.5 ${isCenteredLogo ? "text-center" : ""}`}>
            <div style={{ color: "var(--sp-form-muted)" }} className="text-xs font-medium break-words">
              {resolveText(title, lang)}
            </div>
            {safeStep === 0 && resolveText(description, lang) && (
              <p
                style={{ color: "var(--sp-form-muted)" }}
                className="max-w-xl whitespace-pre-line break-words text-xs leading-relaxed opacity-85"
              >
                {resolveText(description, lang)}
              </p>
            )}
          </div>
        </div>
        {allowedLangs.length > 1 && onLanguageChange && (
          <div
            style={{
              borderColor: "var(--sp-form-border)",
              backgroundColor: "var(--sp-form-surface)",
              borderRadius: "var(--sp-form-radius, 10px)",
            }}
            className="inline-flex items-center gap-1 border p-1"
          >
            <Globe className="mx-1 h-3.5 w-3.5" style={{ color: "var(--sp-form-muted)" }} />
            {(["en", "ar"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => onLanguageChange(code)}
                style={{
                  borderRadius: "7px",
                  backgroundColor: lang === code ? "var(--sp-form-accent)" : "transparent",
                  color: lang === code ? "var(--sp-form-accent-fg)" : "var(--sp-form-text)",
                }}
                className="px-2 py-0.5 text-xs font-semibold"
              >
                {code === "en" ? "EN" : "العربية"}
              </button>
            ))}
          </div>
        )}
      </div>

      {isSplit ? (
        <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-2">
          {mediaLayout === "left-split" && (
            <div className={`relative flex min-h-[240px] min-w-0 items-center justify-center overflow-hidden ${mediaFit === "contain" ? "p-6" : ""}`}>
              <img
                src={media.url}
                alt={resolveText(media.alt, lang)}
                style={{
                  objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                  filter: `brightness(${media.brightness}%)`,
                }}
                className={
                  mediaFit === "contain"
                    ? "max-h-[420px] w-full object-contain"
                    : "h-full w-full object-cover"
                }
              />
            </div>
          )}
          <div className="flex min-w-0 items-center justify-center px-6 py-12">
            {questionContent}
          </div>
          {mediaLayout === "right-split" && (
            <div className={`relative flex min-h-[240px] min-w-0 items-center justify-center overflow-hidden ${mediaFit === "contain" ? "p-6" : ""}`}>
              <img
                src={media.url}
                alt={resolveText(media.alt, lang)}
                style={{
                  objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                  filter: `brightness(${media.brightness}%)`,
                }}
                className={
                  mediaFit === "contain"
                    ? "max-h-[420px] w-full object-contain"
                    : "h-full w-full object-cover"
                }
              />
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex flex-1 items-center justify-center px-6 py-12">
          {media && mediaLayout === "background" && (
            <img
              src={media.url}
              alt=""
              style={{
                objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                filter: `brightness(${media.brightness}%)`,
              }}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
            />
          )}
          <div className="relative z-10 flex w-full justify-center">{questionContent}</div>
        </div>
      )}
    </div>
  );
}
