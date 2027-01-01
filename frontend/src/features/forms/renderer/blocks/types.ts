import type { ComputedFormPayment } from "../../engine/payment";
import type { FormBlock, FormLang, PresentationStyle } from "../../schema/types";

export interface BlockRenderProps {
  block: FormBlock;
  value: unknown;
  onChange: (value: unknown) => void;
  lang: FormLang;
  mode: PresentationStyle;
  required: boolean;
  error?: string;
  onEnter?: () => void;
  readOnly?: boolean;
  onUploadFile?: (file: File) => Promise<{ url: string; path: string; name: string; size: number }>;
  optionUsage?: Record<string, number>;
  paymentSummary?: ComputedFormPayment | null;
  allowPromoCodes?: boolean;
  previewMode?: boolean;
}
