import { useState } from "react";
import { CheckCircle2, CreditCard, Lock, Tag, X, XCircle } from "lucide-react";
import { formatCurrencyAmount, type ComputedFormPayment } from "../engine/payment";
import type { FormLang } from "../schema/types";

export interface PreviewCheckoutModalProps {
  open: boolean;
  onClose: () => void;
  formTitle: string;
  summary: ComputedFormPayment;
  allowPromoCodes?: boolean;
  lang: FormLang;
  onSimulateSuccess: () => void;
  onSimulateCancel: () => void;
}

export function PreviewCheckoutModal({
  open,
  onClose,
  formTitle,
  summary,
  allowPromoCodes,
  lang,
  onSimulateSuccess,
  onSimulateCancel,
}: PreviewCheckoutModalProps) {
  const [promoCode, setPromoCode] = useState("");
  if (!open) return null;

  const isAr = lang === "ar";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? "معاينة Stripe Checkout" : "Stripe Checkout Preview"}
        dir={isAr ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-[10px] border border-border bg-card text-foreground"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <CreditCard className="h-4 w-4 text-primary" />
            <span className="text-sm font-bold">Stripe Checkout</span>
            <span className="inline-flex rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              {isAr ? "معاينة تجريبية" : "Test Preview"}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? "إغلاق" : "Close"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 bg-transparent px-5 py-5">
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {formTitle || (isAr ? "دفع النموذج" : "Form Payment")}
            </div>
            <div className="text-3xl font-bold tracking-tight tabular-nums">
              {formatCurrencyAmount(summary.totalAmount, summary.currency)}
            </div>
          </div>

          <div className="space-y-2 rounded-[10px] border border-border bg-transparent px-4 py-3.5">
            {summary.lineItems.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className="flex items-start justify-between gap-4 text-sm"
              >
                <span className="break-words text-foreground">{item.label}</span>
                <span className="shrink-0 font-medium tabular-nums text-foreground">
                  {formatCurrencyAmount(item.amount, summary.currency)}
                </span>
              </div>
            ))}

            {summary.taxMode === "exclusive" && summary.taxAmount > 0 && (
              <div className="space-y-1.5 border-t border-border pt-2.5 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">
                    {isAr ? "المجموع الفرعي" : "Subtotal"}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatCurrencyAmount(summary.subtotal, summary.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-muted-foreground">
                    {summary.taxLabel || (isAr ? "ضريبة القيمة المضافة" : "VAT")}{" "}
                    <span className="tabular-nums">({summary.taxRate ?? 0}%)</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatCurrencyAmount(summary.taxAmount, summary.currency)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-4 border-t border-border pt-2.5 text-sm font-bold">
              <span>{isAr ? "الإجمالي" : "Total"}</span>
              <span className="shrink-0 tabular-nums">
                {formatCurrencyAmount(summary.totalAmount, summary.currency)}
              </span>
            </div>

            {summary.taxMode === "inclusive" && summary.taxAmount > 0 && (
              <p className="text-end text-xs tabular-nums text-muted-foreground">
                {isAr
                  ? `شامل ${summary.taxLabel || "ضريبة القيمة المضافة"} (${summary.taxRate ?? 0}%): ${formatCurrencyAmount(summary.taxAmount, summary.currency)}`
                  : `Includes ${summary.taxLabel || "VAT"} (${summary.taxRate ?? 0}%): ${formatCurrencyAmount(summary.taxAmount, summary.currency)}`}
              </p>
            )}
            {summary.taxMode === "stripe_automatic" && (
              <p className="text-end text-xs text-muted-foreground">
                {isAr ? "تُحسب الضريبة تلقائيًا عبر Stripe" : "Tax calculated automatically by Stripe"}
              </p>
            )}
          </div>

          {allowPromoCodes && (
            <div className="space-y-1.5">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Tag className="h-3 w-3" />
                <span>{isAr ? "رمز الخصم" : "Promotion code"}</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value)}
                placeholder={isAr ? "أدخل رمز الخصم (معاينة)" : "Add promotion code (preview)"}
                className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-sm outline-none focus:border-primary"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-transparent px-4 py-3 text-sm">
            <div className="flex items-center gap-2.5">
              <CreditCard className="h-4 w-4 text-muted-foreground" />
              <span dir="ltr" className="font-mono text-xs tabular-nums text-foreground">
                4242 4242 4242 4242
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="h-3 w-3" />
              <span>12/30</span>
            </span>
          </div>
        </div>

        {/* Footer simulation actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border bg-transparent px-5 py-4">
          <button
            type="button"
            onClick={onSimulateCancel}
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/30"
          >
            <XCircle className="h-4 w-4 text-rose-500" />
            <span>{isAr ? "محاكاة الإلغاء" : "Simulate Cancelled"}</span>
          </button>
          <button
            type="button"
            onClick={onSimulateSuccess}
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-affair px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{isAr ? "محاكاة نجاح الدفع" : "Simulate Payment Succeeded"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
