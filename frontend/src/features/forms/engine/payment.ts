import { OPTION_BLOCK_TYPES } from "../schema/registry";
import type {
  FormLang,
  FormSchemaDoc,
  FormSettings,
  LocalizedText,
  PaymentCurrency,
  PaymentLineItem,
  PaymentTaxMode,
} from "../schema/types";
import { resolveText } from "./bilingual";
import { getVisibleBlocks } from "./conditions";

export const PAYMENT_CURRENCIES: { value: PaymentCurrency; label: string }[] = [
  { value: "AED", label: "AED — UAE Dirham" },
  { value: "SAR", label: "SAR — Saudi Riyal" },
  { value: "EGP", label: "EGP — Egyptian Pound" },
  { value: "KWD", label: "KWD — Kuwaiti Dinar" },
  { value: "BHD", label: "BHD — Bahraini Dinar" },
  { value: "OMR", label: "OMR — Omani Rial" },
  { value: "USD", label: "USD — US Dollar" },
  { value: "EUR", label: "EUR — Euro" },
  { value: "NGN", label: "NGN — Nigerian Naira" },
];

export const PAYMENT_TAX_MODES: { value: PaymentTaxMode; label: string }[] = [
  { value: "none", label: "No VAT" },
  { value: "exclusive", label: "Add VAT % (Exclusive)" },
  { value: "inclusive", label: "Prices include VAT % (Inclusive)" },
  { value: "stripe_automatic", label: "Stripe Automatic Tax" },
];

const SUPPORTED = new Set<string>(["AED", "SAR", "EGP", "KWD", "BHD", "OMR", "USD", "EUR", "NGN"]);
const THREE_DECIMALS = new Set<string>(["KWD", "BHD", "OMR"]);

function toStripeMinorUnits(amount: number, currency: PaymentCurrency): number {
  if (THREE_DECIMALS.has(currency)) {
    return Math.round(amount * 100) * 10;
  }
  return Math.round(amount * 100);
}

function roundForCurrency(amount: number, currency: PaymentCurrency): number {
  const factor = THREE_DECIMALS.has(currency) ? 1000 : 100;
  return Math.round(amount * factor) / factor;
}

export function formatCurrencyAmount(amount: number, currency: string = "AED"): string {
  const cur = (currency || "AED").toUpperCase();
  const safe = Number.isFinite(amount) ? amount : 0;
  const decimals = THREE_DECIMALS.has(cur) ? 3 : 2;
  const formatted = Number.isInteger(safe) ? String(safe) : safe.toFixed(decimals);
  return `${formatted} ${cur}`;
}

export interface ComputedFormPayment {
  currency: PaymentCurrency;
  subtotal: number;
  taxMode: PaymentTaxMode;
  taxRate: number | null;
  taxLabel: string | null;
  taxAmount: number;
  totalAmount: number;
  totalMinor: number;
  automaticTax: boolean;
  lineItems: PaymentLineItem[];
}

export function computeFormPayment(
  schema: FormSchemaDoc | undefined,
  settings: FormSettings | undefined,
  answers: Record<string, unknown>,
  formTitle: LocalizedText | undefined,
  lang: FormLang = "en"
): ComputedFormPayment | null {
  if (!settings?.payment_enabled) return null;

  const rawCur = String(settings.payment_currency ?? "AED").toUpperCase().trim();
  const currency: PaymentCurrency = SUPPORTED.has(rawCur) ? (rawCur as PaymentCurrency) : "AED";
  const lineItems: PaymentLineItem[] = [];

  const rawBase = settings.payment_amount;
  if (rawBase !== null && rawBase !== undefined && Number.isFinite(Number(rawBase))) {
    const baseAmt = roundForCurrency(Number(rawBase), currency);
    if (baseAmt > 0) {
      const baseLabel =
        resolveText(settings.payment_label, lang) ||
        resolveText(formTitle, lang) ||
        (lang === "ar" ? "رسوم النموذج" : "Form Payment");
      lineItems.push({
        label: baseLabel,
        amount: baseAmt,
        unit_amount_minor: toStripeMinorUnits(baseAmt, currency),
        quantity: 1,
      });
    }
  }

  const blocks = schema?.blocks ?? [];
  const visibleBlocks = getVisibleBlocks(blocks, answers);
  const hasPaymentBlock = blocks.some((b) => b.type === "payment");
  if (hasPaymentBlock && !visibleBlocks.some((b) => b.type === "payment")) {
    return null;
  }
  for (const block of visibleBlocks) {
    if (!OPTION_BLOCK_TYPES.has(block.type)) continue;
    const rawAns = answers[block.id];
    if (rawAns === null || rawAns === undefined || rawAns === "") continue;
    const selectedIds = Array.isArray(rawAns)
      ? rawAns.filter((v) => v !== null && v !== undefined).map(String)
      : [String(rawAns)];
    if (selectedIds.length === 0) continue;

    const optMap = new Map(block.options.map((o) => [String(o.id), o]));
    const seen = new Set<string>();
    for (const oid of selectedIds) {
      if (seen.has(oid)) continue;
      seen.add(oid);
      const opt = optMap.get(oid);
      if (!opt || opt.price === null || opt.price === undefined) continue;
      const optAmt = roundForCurrency(Number(opt.price), currency);
      if (!Number.isFinite(optAmt) || optAmt <= 0) continue;
      const optLabel = resolveText(opt.label, lang) || oid;
      lineItems.push({
        label: optLabel,
        amount: optAmt,
        unit_amount_minor: toStripeMinorUnits(optAmt, currency),
        quantity: 1,
      });
    }
  }

  const subtotal = roundForCurrency(
    lineItems.reduce((acc, item) => acc + item.amount, 0),
    currency
  );
  const rawTaxMode = String(settings.payment_tax_mode ?? "none").toLowerCase().trim();
  const taxMode: PaymentTaxMode =
    rawTaxMode === "exclusive" || rawTaxMode === "inclusive" || rawTaxMode === "stripe_automatic"
      ? rawTaxMode
      : "none";
  const rawRate = settings.payment_tax_rate;
  const taxRate =
    rawRate !== null && rawRate !== undefined && Number.isFinite(Number(rawRate))
      ? Math.max(0, Math.min(100, Number(rawRate)))
      : 0;
  const taxLabel =
    resolveText(settings.payment_tax_label, lang) ||
    (lang === "ar" ? "ضريبة القيمة المضافة" : "VAT");

  let taxAmount = 0;
  let totalAmount = subtotal;
  let totalMinor = lineItems.reduce((acc, item) => acc + item.unit_amount_minor, 0);

  if (taxMode === "exclusive" && taxRate > 0 && subtotal > 0) {
    taxAmount = roundForCurrency(subtotal * (taxRate / 100), currency);
    totalAmount = roundForCurrency(subtotal + taxAmount, currency);
    totalMinor += toStripeMinorUnits(taxAmount, currency);
  } else if (taxMode === "inclusive" && taxRate > 0 && subtotal > 0) {
    totalAmount = subtotal;
    taxAmount = roundForCurrency(totalAmount - totalAmount / (1 + taxRate / 100), currency);
  }

  return {
    currency,
    subtotal,
    taxMode,
    taxRate: taxMode === "exclusive" || taxMode === "inclusive" ? taxRate : null,
    taxLabel: taxMode === "exclusive" || taxMode === "inclusive" ? taxLabel : null,
    taxAmount,
    totalAmount,
    totalMinor,
    automaticTax: taxMode === "stripe_automatic",
    lineItems,
  };
}
