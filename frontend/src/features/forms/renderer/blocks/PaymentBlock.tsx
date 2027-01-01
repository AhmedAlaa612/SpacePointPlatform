import { Lock, Tag } from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import { formatCurrencyAmount, type ComputedFormPayment } from "../../engine/payment";
import type { FormLang } from "../../schema/types";
import type { BlockRenderProps } from "./types";

export interface PaymentSummaryCardProps {
  summary: ComputedFormPayment | null | undefined;
  lang: FormLang;
  allowPromoCodes?: boolean;
  previewMode?: boolean;
}

export function PaymentSummaryCard({
  summary,
  lang,
  allowPromoCodes,
  previewMode,
}: PaymentSummaryCardProps) {
  const isAr = lang === "ar";
  const currency = summary?.currency ?? "AED";
  const hasAmount = Boolean(summary && summary.totalAmount > 0);

  return (
    <div
      style={{
        border: "1px solid var(--sp-form-border)",
        backgroundColor: "var(--sp-form-surface)",
        borderRadius: "var(--sp-form-radius, 10px)",
      }}
      className="px-5 py-4"
    >
      {allowPromoCodes && (
        <div className="mb-3 flex items-center justify-end">
          <span
            style={{
              border: "1px solid var(--sp-form-border)",
              color: "var(--sp-form-muted)",
              borderRadius: "var(--sp-form-radius, 10px)",
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium"
          >
            <Tag className="h-3 w-3 shrink-0" />
            <span>{isAr ? "أكواد الخصم متاحة" : "Promo codes accepted"}</span>
          </span>
        </div>
      )}

      {hasAmount && summary ? (
        <>
          <div className="space-y-2">
            {summary.lineItems.map((item, idx) => (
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
                  {formatCurrencyAmount(item.amount, summary.currency)}
                </span>
              </div>
            ))}
          </div>

          {summary.taxMode === "exclusive" && summary.taxAmount > 0 && (
            <div
              style={{ borderColor: "var(--sp-form-border)" }}
              className="mt-3 space-y-1.5 border-t pt-3 text-sm"
            >
              <div className="flex items-center justify-between gap-4">
                <span style={{ color: "var(--sp-form-muted)" }}>
                  {isAr ? "المجموع الفرعي" : "Subtotal"}
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: "var(--sp-form-text)" }}>
                  {formatCurrencyAmount(summary.subtotal, summary.currency)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span style={{ color: "var(--sp-form-muted)" }}>
                  {summary.taxLabel || (isAr ? "ضريبة القيمة المضافة" : "VAT")}{" "}
                  <span className="tabular-nums">({summary.taxRate ?? 0}%)</span>
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: "var(--sp-form-text)" }}>
                  {formatCurrencyAmount(summary.taxAmount, summary.currency)}
                </span>
              </div>
            </div>
          )}

          <div
            style={{ borderColor: "var(--sp-form-border)" }}
            className="mt-3 flex items-center justify-between gap-4 border-t pt-3 text-sm font-bold"
          >
            <span style={{ color: "var(--sp-form-text)" }}>
              {isAr ? "الإجمالي" : "Total"}
            </span>
            <span
              className="shrink-0 tabular-nums"
              style={{ color: "var(--sp-form-text)" }}
            >
              {formatCurrencyAmount(summary.totalAmount, summary.currency)}
            </span>
          </div>

          {summary.taxMode === "inclusive" && summary.taxAmount > 0 && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="mt-1.5 text-end text-xs tabular-nums"
            >
              {isAr
                ? `شامل ${summary.taxLabel || "ضريبة القيمة المضافة"} (${summary.taxRate ?? 0}%): ${formatCurrencyAmount(summary.taxAmount, summary.currency)}`
                : `Includes ${summary.taxLabel || "VAT"} (${summary.taxRate ?? 0}%): ${formatCurrencyAmount(summary.taxAmount, summary.currency)}`}
            </p>
          )}
          {summary.taxMode === "stripe_automatic" && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="mt-1.5 text-end text-xs"
            >
              {isAr ? "تُحسب الضريبة عند الدفع" : "Tax calculated at checkout"}
            </p>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-4 py-1 text-sm">
          <span style={{ color: "var(--sp-form-muted)" }}>
            {previewMode
              ? isAr
                ? "حدد مبلغًا أساسيًا أو أسعار خيارات"
                : "Set a base amount or option prices"
              : isAr
                ? "لا يوجد مبلغ مستحق"
                : "No payment due"}
          </span>
          <span
            className="shrink-0 font-semibold tabular-nums"
            style={{ color: "var(--sp-form-text)" }}
          >
            {formatCurrencyAmount(0, currency)}
          </span>
        </div>
      )}

      <div
        style={{ borderColor: "var(--sp-form-border)", color: "var(--sp-form-muted)" }}
        className="mt-3 flex items-center gap-1.5 border-t pt-2.5 text-[11px] font-medium"
      >
        <Lock className="h-3 w-3 shrink-0" />
        <span>{isAr ? "دفع آمن عبر Stripe" : "Secured by Stripe"}</span>
      </div>
    </div>
  );
}

export function PaymentBlock({
  block,
  lang,
  mode,
  paymentSummary,
  allowPromoCodes,
  previewMode,
}: BlockRenderProps) {
  const label = resolveText(block.label, lang);
  const desc = resolveText(block.description, lang);

  return (
    <div className="space-y-3">
      {mode === "classic" && (label || desc) && (
        <div className="space-y-1">
          {label && <div className="break-words text-sm font-semibold">{label}</div>}
          {desc && (
            <p
              style={{ color: "var(--sp-form-muted)" }}
              className="break-words text-xs leading-relaxed"
            >
              {desc}
            </p>
          )}
        </div>
      )}
      <PaymentSummaryCard
        summary={paymentSummary}
        lang={lang}
        allowPromoCodes={allowPromoCodes}
        previewMode={previewMode}
      />
    </div>
  );
}
