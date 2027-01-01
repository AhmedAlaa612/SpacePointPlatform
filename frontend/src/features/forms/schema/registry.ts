import type {
  BlockCategory,
  BlockType,
  FormBlock,
  LocalizedText,
  PresentationStyle,
} from "./types";

export interface BlockRegistryEntry {
  type: BlockType;
  label: string;
  category: BlockCategory;
  availableIn: PresentationStyle[];
  isInput: boolean;
  hasOptions: boolean;
  defaultLabel: LocalizedText;
  defaultPlaceholder?: LocalizedText;
  defaultConfig: Record<string, unknown>;
}

export const BLOCK_REGISTRY: Record<BlockType, BlockRegistryEntry> = {
  // --- Inputs ---
  short_text: {
    type: "short_text",
    label: "Short Text",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Short answer", ar: "إجابة قصيرة" },
    defaultPlaceholder: { en: "Type your answer...", ar: "اكتب إجابتك..." },
    defaultConfig: { max_length: 255 },
  },
  long_text: {
    type: "long_text",
    label: "Long Text",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Long answer", ar: "إجابة مطولة" },
    defaultPlaceholder: { en: "Share details here...", ar: "شارك التفاصيل هنا..." },
    defaultConfig: { rows: 4, max_length: 4000 },
  },
  email: {
    type: "email",
    label: "Email",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Email address", ar: "البريد الإلكتروني" },
    defaultPlaceholder: { en: "name@example.com", ar: "name@example.com" },
    defaultConfig: {},
  },
  phone: {
    type: "phone",
    label: "Phone",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Phone number", ar: "رقم الهاتف" },
    defaultPlaceholder: { en: "+971 50 000 0000", ar: "+971 50 000 0000" },
    defaultConfig: {},
  },
  number: {
    type: "number",
    label: "Number",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Number", ar: "رقم" },
    defaultPlaceholder: { en: "0", ar: "0" },
    defaultConfig: { step: 1 },
  },
  url: {
    type: "url",
    label: "Website URL",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Website URL", ar: "رابط الموقع" },
    defaultPlaceholder: { en: "https://", ar: "https://" },
    defaultConfig: {},
  },
  date: {
    type: "date",
    label: "Date",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Date", ar: "التاريخ" },
    defaultConfig: { include_time: false },
  },
  rating: {
    type: "rating",
    label: "Rating",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "How would you rate this?", ar: "ما تقييمك؟" },
    defaultConfig: { max_stars: 5 },
  },
  scale: {
    type: "scale",
    label: "Scale",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "On a scale of 1 to 10", ar: "على مقياس من 1 إلى 10" },
    defaultConfig: { min: 1, max: 10 },
  },
  toggle: {
    type: "toggle",
    label: "Yes / No",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Do you agree?", ar: "هل توافق؟" },
    defaultConfig: {},
  },
  hidden: {
    type: "hidden",
    label: "Hidden Field",
    category: "input",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Hidden parameter", ar: "حقل مخفي" },
    defaultConfig: {},
  },
  // --- Choices ---
  dropdown: {
    type: "dropdown",
    label: "Dropdown",
    category: "choice",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: true,
    defaultLabel: { en: "Select an option", ar: "اختر خيارًا" },
    defaultPlaceholder: { en: "Choose...", ar: "اختر..." },
    defaultConfig: { searchable: true },
  },
  single_choice: {
    type: "single_choice",
    label: "Single Choice",
    category: "choice",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: true,
    defaultLabel: { en: "Choose one option", ar: "اختر خيارًا واحدًا" },
    defaultConfig: { layout: "stack" },
  },
  multi_select: {
    type: "multi_select",
    label: "Multi Select",
    category: "choice",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: true,
    defaultLabel: { en: "Select all that apply", ar: "اختر كل ما ينطبق" },
    defaultConfig: { min_selected: 0, max_selected: null },
  },
  picture_choice: {
    type: "picture_choice",
    label: "Picture Choice",
    category: "choice",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: true,
    defaultLabel: { en: "Pick an option", ar: "اختر صورة" },
    defaultConfig: { multiple: false, columns: 2 },
  },
  // --- Capture ---
  file_upload: {
    type: "file_upload",
    label: "File Upload",
    category: "capture",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Upload file", ar: "رفع ملف" },
    defaultConfig: {
      max_size_mb: 10,
      allowed_extensions: ["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "csv", "txt"],
      multiple: false,
    },
  },
  signature: {
    type: "signature",
    label: "Signature",
    category: "capture",
    availableIn: ["classic", "focused"],
    isInput: true,
    hasOptions: false,
    defaultLabel: { en: "Signature", ar: "التوقيع" },
    defaultConfig: {},
  },
  payment: {
    type: "payment",
    label: "Stripe Payment",
    category: "capture",
    availableIn: ["classic", "focused"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Payment", ar: "الدفع" },
    defaultConfig: {},
  },
  // --- Media ---
  image: {
    type: "image",
    label: "Image",
    category: "media",
    availableIn: ["classic", "focused"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Image", ar: "صورة" },
    defaultConfig: { url: "", alt: "", caption: "" },
  },
  video: {
    type: "video",
    label: "Video Embed",
    category: "media",
    availableIn: ["classic", "focused"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Video", ar: "فيديو" },
    defaultConfig: { url: "" },
  },
  pdf: {
    type: "pdf",
    label: "PDF Document",
    category: "media",
    availableIn: ["classic", "focused"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "PDF Document", ar: "مستند PDF" },
    defaultConfig: { url: "", title: "" },
  },
  // --- Layout ---
  heading_text: {
    type: "heading_text",
    label: "Heading & Text",
    category: "layout",
    availableIn: ["classic", "focused"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Section Heading", ar: "عنوان القسم" },
    defaultConfig: { level: "h2" },
  },
  divider: {
    type: "divider",
    label: "Divider",
    category: "layout",
    availableIn: ["classic"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Divider", ar: "فاصل" },
    defaultConfig: {},
  },
  page_break: {
    type: "page_break",
    label: "Page Break",
    category: "layout",
    availableIn: ["classic"],
    isInput: false,
    hasOptions: false,
    defaultLabel: { en: "Next Page", ar: "الصفحة التالية" },
    defaultConfig: { next_label: { en: "Continue", ar: "متابعة" } },
  },
};

export const BLOCK_LIST: BlockRegistryEntry[] = Object.values(BLOCK_REGISTRY);

export const INPUT_BLOCK_TYPES = new Set<BlockType>(
  BLOCK_LIST.filter((b) => b.isInput).map((b) => b.type)
);

export const OPTION_BLOCK_TYPES = new Set<BlockType>(
  BLOCK_LIST.filter((b) => b.hasOptions).map((b) => b.type)
);

export function makeBlockId(prefix = "blk"): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36).slice(-4);
  return `${prefix}_${ts}${rand}`;
}

export function createDefaultBlock(type: BlockType): FormBlock {
  const meta = BLOCK_REGISTRY[type];
  return {
    id: makeBlockId("blk"),
    type,
    key: null,
    label: typeof meta.defaultLabel === "string" ? { en: meta.defaultLabel } : { ...meta.defaultLabel },
    description: null,
    placeholder: meta.defaultPlaceholder
      ? typeof meta.defaultPlaceholder === "string"
        ? { en: meta.defaultPlaceholder }
        : { ...meta.defaultPlaceholder }
      : null,
    required: false,
    options: meta.hasOptions
      ? [
          { id: makeBlockId("opt"), label: { en: "Option 1", ar: "خيار 1" } },
          { id: makeBlockId("opt"), label: { en: "Option 2", ar: "خيار 2" } },
        ]
      : [],
    validation: {},
    config: { ...meta.defaultConfig },
    media: null,
    show_if: null,
    require_if: null,
    prefill_param: null,
  };
}

export function getIncompatibleBlocksForStyle(
  blocks: FormBlock[],
  targetStyle: PresentationStyle
): FormBlock[] {
  return blocks.filter((b) => !BLOCK_REGISTRY[b.type]?.availableIn.includes(targetStyle));
}

export function buildAiFormPrompt(): string {
  const types = BLOCK_LIST.map((b) => b.type).join(", ");
  return `Generate a valid JSON form definition using ONLY the following schema and block types.
Allowed block types: ${types}

Rules:
- Return raw JSON only (no markdown fences or commentary).
- Use bilingual objects { "en": "...", "ar": "..." } for all user-facing strings (title, description, label, placeholder, option label).
- Give every block a unique short "id" (e.g. "blk_name") and every option a unique "id" (e.g. "opt_1").
- presentation_style: "classic" | "focused"
- language_mode: "en" | "ar" | "both"
- default_language: "en" | "ar"
- Optional conditional logic uses "show_if": { "match": "all" | "any", "rules": [{ "field_id": "<block_id>", "operator": "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte" | "is_empty" | "is_not_empty" | "in", "value": "<option_id or value>" }] }.

Example structure:
{
  "title": { "en": "Workshop Registration", "ar": "التسجيل في الورشة" },
  "description": { "en": "Reserve your seat.", "ar": "احجز مقعدك الآن." },
  "presentation_style": "classic",
  "language_mode": "both",
  "default_language": "en",
  "blocks": [
    {
      "id": "blk_name",
      "type": "short_text",
      "label": { "en": "Full name", "ar": "الاسم الكامل" },
      "required": true
    },
    {
      "id": "blk_track",
      "type": "single_choice",
      "label": { "en": "Choose track", "ar": "اختر المسار" },
      "required": true,
      "options": [
        { "id": "opt_sat", "label": { "en": "CubeSat Engineering", "ar": "هندسة الأقمار الصناعية" } },
        { "id": "opt_drone", "label": { "en": "Drone Systems", "ar": "أنظمة الطائرات المسيرة" } }
      ]
    }
  ]
}`;
}
