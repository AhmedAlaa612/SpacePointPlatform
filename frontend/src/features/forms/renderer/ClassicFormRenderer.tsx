import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Check, CheckCircle2, Copy, CreditCard, Download, Globe, Pencil } from "lucide-react";
import { buildPublicReceiptUrl } from "../api/formsApi";
import { buildPublicFormPath, getAllowedLanguages, resolveText } from "../engine/bilingual";
import { getVisibleBlocks, isBlockRequired, splitBlocksIntoPages } from "../engine/conditions";
import { computeFormPayment, formatCurrencyAmount } from "../engine/payment";
import { normalizeRedirectUrl } from "../engine/redirect";
import { validateBlocks } from "../engine/validation";
import { INPUT_BLOCK_TYPES } from "../schema/registry";
import type {
  FormLang,
  FormSchemaDoc,
  FormSettings,
  FormTheme,
  LanguageMode,
  LocalizedText,
  PublicSubmitResponse,
} from "../schema/types";
import { BlockRenderer } from "./blocks/BlockRenderer";

export interface FormRendererProps {
  title: LocalizedText;
  description?: LocalizedText;
  schema: FormSchemaDoc;
  theme?: FormTheme;
  settings?: FormSettings;
  languageMode: LanguageMode;
  lang: FormLang;
  onLanguageChange?: (lang: FormLang) => void;
  answers: Record<string, unknown>;
  onAnswerChange: (blockId: string, value: unknown) => void;
  onSubmit?: () => void;
  onStepView?: (blockId: string) => void;
  isSubmitting?: boolean;
  serverErrors?: Record<string, string>;
  submitted?: PublicSubmitResponse | null;
  previewMode?: boolean;
  activeBlockId?: string | null;
  onUploadFile?: (file: File) => Promise<{ url: string; path: string; name: string; size: number }>;
  slug?: string;
  optionUsage?: Record<string, Record<string, number>>;
  canSaveResume?: boolean;
  onSaveDraft?: () => void;
  isSavingDraft?: boolean;
  resumeLinkUrl?: string | null;
}

const LOGO_SIZE_CLASS: Record<NonNullable<FormTheme["logo_size"]>, string> = {
  sm: "h-8",
  md: "h-11",
  lg: "h-14",
};

export function ClassicFormRenderer({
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
  const rootRef = useRef<HTMLDivElement>(null);
  const lastSyncedBlockIdRef = useRef<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [copiedEdit, setCopiedEdit] = useState(false);

  const visibleBlocks = useMemo(() => {
    const visible = getVisibleBlocks(schema.blocks ?? [], answers);
    const nonPayment = visible.filter((b) => b.type !== "payment");
    const payment = visible.filter((b) => b.type === "payment");
    return [...nonPayment, ...payment];
  }, [schema.blocks, answers]);
  const pages = useMemo(
    () => splitBlocksIntoPages(visibleBlocks, Boolean(previewMode)),
    [visibleBlocks, previewMode]
  );
  const safePageIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIndex] ?? { blocks: [] };
  const isLastPage = safePageIndex >= pages.length - 1;
  const progressPct = pages.length > 0 ? Math.round(((safePageIndex + 1) / pages.length) * 100) : 100;
  const allowedLangs = getAllowedLanguages(languageMode);
  const errors = { ...localErrors, ...(serverErrors ?? {}) };
  const maxWidthCls = "max-w-2xl";
  const paymentSummary = useMemo(
    () => computeFormPayment(schema, settings, answers, title, lang),
    [schema, settings, answers, title, lang]
  );
  const hasVisiblePaymentBlock = useMemo(
    () => visibleBlocks.some((b) => b.type === "payment"),
    [visibleBlocks]
  );

  useEffect(() => {
    if (!previewMode || !activeBlockId) return;
    if (activeBlockId === lastSyncedBlockIdRef.current) return;
    lastSyncedBlockIdRef.current = activeBlockId;
    const foundPageIdx = pages.findIndex((p) =>
      p.blocks.some((b) => b.id === activeBlockId)
    );
    if (foundPageIdx >= 0) {
      setPageIndex(foundPageIdx);
      return;
    }
    const breakIdx = visibleBlocks.findIndex(
      (b) => b.id === activeBlockId && b.type === "page_break"
    );
    if (breakIdx >= 0) {
      let pageCounter = 0;
      let hasContent = false;
      for (let i = 0; i <= breakIdx; i++) {
        if (visibleBlocks[i].type === "page_break") {
          if (hasContent) {
            pageCounter += 1;
            hasContent = false;
          }
        } else {
          hasContent = true;
        }
      }
      setPageIndex(Math.min(pageCounter, Math.max(0, pages.length - 1)));
    }
  }, [previewMode, activeBlockId, pages, visibleBlocks]);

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
      <div className={`mx-auto w-full ${maxWidthCls} px-5 py-16 text-center`}>
        <CheckCircle2
          className="mx-auto mb-5 h-12 w-12"
          style={{ color: "var(--sp-form-accent)" }}
        />
        <h2 className="text-3xl font-bold tracking-tight">
          {resolveText(submitted.thank_you_title, lang) || (lang === "ar" ? "شكرًا لك" : "Thank you")}
        </h2>
        <p
          style={{ color: "var(--sp-form-muted)" }}
          className="mx-auto mt-3 max-w-md text-base leading-relaxed"
        >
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
            className="mx-auto mt-8 max-w-sm px-6 py-5 text-center"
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
            className="mx-auto mt-8 inline-flex flex-wrap items-center justify-center gap-3 rounded-[10px] border px-4 py-2.5"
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

  const scrollToTop = () => {
    if (previewMode) {
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleNextOrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLastPage) {
      if (previewMode) {
        setLocalErrors({});
        setPageIndex(safePageIndex + 1);
        scrollToTop();
        return;
      }
      const errs = validateBlocks(currentPage.blocks, answers, lang);
      setLocalErrors(errs);
      if (Object.keys(errs).length > 0) return;
      setPageIndex(safePageIndex + 1);
      scrollToTop();
      return;
    }
    const errs = validateBlocks(currentPage.blocks, answers, lang);
    setLocalErrors(errs);
    if (Object.keys(errs).length > 0) return;
    onSubmit?.();
  };

  const isCenteredHeader = theme.logo_position === "center";
  const logoSizeCls = LOGO_SIZE_CLASS[theme.logo_size ?? "md"];

  return (
    <div ref={rootRef} className="w-full">
      {theme.cover_url && (
        <div className="h-48 w-full overflow-hidden rounded-none sm:h-56">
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

      <div className={`mx-auto w-full ${maxWidthCls} px-5 py-10 sm:py-14`}>
      <div
        className={`mb-8 flex flex-wrap gap-4 ${
          isCenteredHeader
            ? "flex-col items-center text-center"
            : "items-start justify-between"
        }`}
      >
        <div className={`space-y-2.5 ${isCenteredHeader ? "flex flex-col items-center" : ""}`}>
          {theme.logo_url && (
            <img
              src={theme.logo_url}
              alt=""
              className={`mb-3 w-auto object-contain ${logoSizeCls}`}
            />
          )}
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {resolveText(title, lang) || (lang === "ar" ? "نموذج بدون عنوان" : "Untitled Form")}
          </h1>
          {resolveText(description, lang) && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className={`max-w-xl text-base leading-relaxed whitespace-pre-line ${
                isCenteredHeader ? "mx-auto" : ""
              }`}
            >
              {resolveText(description, lang)}
            </p>
          )}
        </div>

        {allowedLangs.length > 1 && onLanguageChange && (
          <div
            style={{
              borderColor: "var(--sp-form-border)",
              backgroundColor: "var(--sp-form-surface)",
              borderRadius: "var(--sp-form-radius, 10px)",
            }}
            className="inline-flex shrink-0 items-center gap-1 border p-1"
          >
            <Globe className="mx-1.5 h-3.5 w-3.5" style={{ color: "var(--sp-form-muted)" }} />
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
                className="px-2.5 py-1 text-xs font-semibold transition-colors"
              >
                {code === "en" ? "EN" : "العربية"}
              </button>
            ))}
          </div>
        )}
      </div>

      {settings.show_progress_bar !== false && pages.length > 1 && (
        <div className="mb-8 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium tabular-nums" style={{ color: "var(--sp-form-muted)" }}>
            <span>
              {lang === "ar"
                ? `صفحة ${safePageIndex + 1} من ${pages.length}`
                : `Page ${safePageIndex + 1} of ${pages.length}`}
            </span>
            <span>{progressPct}%</span>
          </div>
          <div
            style={{ backgroundColor: "var(--sp-form-border)" }}
            className="h-1.5 w-full overflow-hidden rounded-[10px]"
          >
            <div
              style={{ width: `${progressPct}%`, backgroundColor: "var(--sp-form-accent)" }}
              className="h-full transition-all duration-300"
            />
          </div>
        </div>
      )}

      <form onSubmit={handleNextOrSubmit} noValidate className="space-y-7">
        {previewMode && currentPage.blocks.length === 0 && (
          <div
            style={{
              borderColor: "var(--sp-form-border)",
              color: "var(--sp-form-muted)",
              borderRadius: "var(--sp-form-radius, 10px)",
              borderWidth: "1px",
              borderStyle: "dashed",
            }}
            className="px-5 py-10 text-center text-xs font-medium"
          >
            {lang === "ar"
              ? `الصفحة ${safePageIndex + 1} فارغة`
              : `Page ${safePageIndex + 1} is empty`}
          </div>
        )}
        {currentPage.blocks.map((block) => {
          if (block.type === "hidden") return null;
          const isInput = INPUT_BLOCK_TYPES.has(block.type);
          const req = isBlockRequired(block, answers);
          const fieldErr = errors[block.id];
          const label = resolveText(block.label, lang);
          const desc = resolveText(block.description, lang);

          const media = block.media?.url ? block.media : null;
          const mediaLayout = media?.layout ?? "between";
          const mediaFit = media?.fit === "contain" ? "contain" : "cover";
          const isSideLeft = mediaLayout === "left-split" || mediaLayout === "left-small";
          const isSideRight = mediaLayout === "right-split" || mediaLayout === "right-small";
          const isSideSmall = Boolean(media && (isSideLeft || isSideRight));
          const blockEl = (
            <BlockRenderer
              block={block}
              value={answers[block.id]}
              onChange={(val) => {
                onAnswerChange(block.id, val);
                if (localErrors[block.id]) {
                  setLocalErrors((prev) => {
                    const next = { ...prev };
                    delete next[block.id];
                    return next;
                  });
                }
              }}
              lang={lang}
              mode="classic"
              required={req}
              error={fieldErr}
              readOnly={previewMode && false}
              onUploadFile={onUploadFile}
              optionUsage={optionUsage?.[block.id]}
              paymentSummary={block.type === "payment" ? paymentSummary : undefined}
              allowPromoCodes={Boolean(settings.payment_allow_promo_codes)}
              previewMode={previewMode}
            />
          );
          const mediaImg = media ? (
            <img
              src={media.url}
              alt={resolveText(media.alt, lang)}
              style={{
                borderRadius: "var(--sp-form-radius, 10px)",
                objectPosition: `${media.focal_x}% ${media.focal_y}%`,
                filter: `brightness(${media.brightness}%)`,
              }}
              className={
                isSideSmall
                  ? `h-24 w-28 shrink-0 border border-[var(--sp-form-border)] ${
                      mediaFit === "contain" ? "object-contain p-1.5" : "object-cover"
                    }`
                  : `max-h-72 w-full border border-[var(--sp-form-border)] ${
                      mediaFit === "contain" ? "object-contain p-2" : "object-cover"
                    }`
              }
            />
          ) : null;

          return (
            <div key={block.id} className="min-w-0 space-y-2">
              {isInput && (
                <div className="min-w-0 space-y-1">
                  <label className="block break-words text-sm font-semibold">
                    {label}
                    {req && <span className="ms-1 text-rose-500">*</span>}
                  </label>
                  {desc && (
                    <p style={{ color: "var(--sp-form-muted)" }} className="break-words text-xs leading-relaxed">
                      {desc}
                    </p>
                  )}
                </div>
              )}

              {isSideSmall ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                  {isSideLeft && mediaImg}
                  <div className="min-w-0 flex-1">{blockEl}</div>
                  {isSideRight && mediaImg}
                </div>
              ) : (
                <>
                  {media && mediaLayout !== "background" && mediaImg}
                  {blockEl}
                </>
              )}

              {fieldErr && (
                <p role="alert" className="text-xs font-medium text-rose-500">
                  {fieldErr}
                </p>
              )}
            </div>
          );
        })}

        {isLastPage && !hasVisiblePaymentBlock && paymentSummary && paymentSummary.totalAmount > 0 && (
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

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          {safePageIndex > 0 ? (
            <button
              type="button"
              onClick={() => setPageIndex(safePageIndex - 1)}
              style={{
                backgroundColor: "transparent",
                border: "none",
                color: "var(--sp-form-text)",
              }}
              className="inline-flex items-center gap-2 px-1 py-2.5 text-sm font-semibold transition-opacity hover:opacity-75"
            >
              {lang === "ar" ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
              <span>{lang === "ar" ? "السابق" : "Back"}</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex flex-wrap items-center gap-3">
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
                className="inline-flex items-center gap-1.5 px-1 py-2.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-50"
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

            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                backgroundColor: "var(--sp-form-accent)",
                color: "var(--sp-form-accent-fg)",
                borderRadius: "var(--sp-form-radius, 10px)",
              }}
              className="inline-flex items-center gap-2 px-7 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {!isSubmitting && isLastPage && paymentSummary && paymentSummary.totalAmount > 0 && (
                <CreditCard className="h-4 w-4 shrink-0" />
              )}
              <span className={isLastPage && paymentSummary && paymentSummary.totalAmount > 0 ? "tabular-nums" : undefined}>
                {isSubmitting
                  ? lang === "ar"
                    ? "جارٍ الإرسال..."
                    : "Submitting..."
                  : isLastPage
                    ? paymentSummary && paymentSummary.totalAmount > 0
                      ? `${lang === "ar" ? "ادفع" : "Pay"} ${formatCurrencyAmount(
                          paymentSummary.totalAmount,
                          paymentSummary.currency
                        )}`
                      : resolveText(settings.submit_label, lang) || (lang === "ar" ? "إرسال" : "Submit")
                    : resolveText(currentPage.nextLabel, lang) || (lang === "ar" ? "التالي" : "Next")}
              </span>
              {!isLastPage && (lang === "ar" ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />)}
            </button>
          </div>
        </div>
      </form>
      </div>
    </div>
  );
}
