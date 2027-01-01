export type LocalizedText = string | { en?: string; ar?: string };

export type LanguageMode = "en" | "ar" | "both";
export type FormLang = "en" | "ar";
export type PresentationStyle = "classic" | "focused";
export type FormStatus = "draft" | "published" | "closed" | "archived";
export type FormAvailability = "open" | "closed" | "not_open_yet" | "limit_reached";

export type BlockCategory = "input" | "choice" | "capture" | "media" | "layout";

export type BlockType =
  | "short_text"
  | "long_text"
  | "email"
  | "phone"
  | "number"
  | "url"
  | "date"
  | "rating"
  | "scale"
  | "toggle"
  | "hidden"
  | "dropdown"
  | "single_choice"
  | "multi_select"
  | "picture_choice"
  | "file_upload"
  | "signature"
  | "payment"
  | "image"
  | "video"
  | "pdf"
  | "heading_text"
  | "divider"
  | "page_break";

export type ConditionOperator =
  | "eq"
  | "neq"
  | "contains"
  | "not_contains"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "is_empty"
  | "is_not_empty"
  | "in";

export interface ConditionRule {
  field_id: string;
  operator: ConditionOperator;
  value?: unknown;
}

export interface ConditionGroup {
  match: "all" | "any";
  rules: ConditionRule[];
}

export interface BlockOption {
  id: string;
  label: LocalizedText;
  image_url?: string | null;
  max_capacity?: number | null;
  points?: number | null;
  is_correct?: boolean;
  price?: number | null;
}

export type PaymentCurrency =
  | "AED"
  | "SAR"
  | "EGP"
  | "KWD"
  | "BHD"
  | "OMR"
  | "USD"
  | "EUR"
  | "NGN";

export type PaymentTaxMode = "none" | "exclusive" | "inclusive" | "stripe_automatic";

export interface PaymentLineItem {
  label: string;
  amount: number;
  unit_amount_minor: number;
  quantity: number;
}

export interface PaymentComputedSummary {
  status: "pending" | "paid" | "expired" | "refunded" | string;
  subtotal?: number;
  tax_mode?: PaymentTaxMode | string;
  tax_rate?: number | null;
  tax_label?: string | null;
  tax_amount?: number;
  amount: number;
  amount_minor?: number;
  currency: PaymentCurrency | string;
  line_items?: PaymentLineItem[];
  checkout_session_id?: string | null;
  payment_intent_id?: string | null;
  paid_at?: string | null;
  refunded_at?: string | null;
}

export type MediaLayout =
  | "between"
  | "left-small"
  | "right-small"
  | "left-split"
  | "right-split"
  | "background";

export interface BlockMedia {
  url: string;
  layout: MediaLayout;
  fit?: "cover" | "contain";
  focal_x: number;
  focal_y: number;
  brightness: number;
  alt?: LocalizedText | null;
}

export interface FormBlockValidation {
  min_length?: number;
  max_length?: number;
  min?: number;
  max?: number;
  pattern?: string;
  pattern_message?: LocalizedText;
}

export interface FormBlock {
  id: string;
  type: BlockType;
  key?: string | null;
  label: LocalizedText;
  description?: LocalizedText | null;
  placeholder?: LocalizedText | null;
  required: boolean;
  options: BlockOption[];
  validation: FormBlockValidation;
  config: Record<string, unknown>;
  media?: BlockMedia | null;
  show_if?: ConditionGroup | null;
  require_if?: ConditionGroup | null;
  prefill_param?: string | null;
}

export interface FormSchemaDoc {
  schema_version: number;
  blocks: FormBlock[];
}

export interface FormTheme {
  accent_color?: string | null;
  bg_color?: string | null;
  surface_color?: string | null;
  text_color?: string | null;
  border_radius?: number;
  font_family?: "inter" | "outfit" | "thmanyah" | "thmanyah_serif" | "cairo" | "system";
  arabic_font_family?: "thmanyah" | "thmanyah_serif" | "cairo" | "inter" | "system";
  width?: "narrow" | "standard" | "wide";
  logo_url?: string | null;
  logo_position?: "start" | "center";
  logo_size?: "sm" | "md" | "lg";
  cover_url?: string | null;
  cover_height?: "sm" | "md" | "lg";
  cover_focal_x?: number;
  cover_focal_y?: number;
  button_style?: "solid" | "outline";
  dark_mode?: "auto" | "light" | "dark";
}

export interface FormSettings {
  open_at?: string | null;
  close_at?: string | null;
  max_submissions?: number | null;
  show_progress_bar?: boolean;
  submit_label?: LocalizedText;
  thank_you_title?: LocalizedText;
  thank_you_message?: LocalizedText;
  redirect_url?: string | null;
  allow_prefill?: boolean;
  allow_save_resume?: boolean;
  allow_edit_after_submit?: boolean;
  quiz_enabled?: boolean;
  pass_score?: number | null;
  show_score_on_thank_you?: boolean;
  pass_message?: LocalizedText | null;
  fail_message?: LocalizedText | null;
  enable_pdf_receipt?: boolean;
  notify_emails?: string[];
  send_respondent_confirmation?: boolean;
  respondent_email_block_id?: string | null;
  confirmation_subject?: LocalizedText | null;
  confirmation_body?: LocalizedText | null;
  webhook_url?: string | null;
  webhook_secret?: string | null;
  payment_enabled?: boolean;
  payment_currency?: PaymentCurrency;
  payment_amount?: number | null;
  payment_label?: LocalizedText | null;
  payment_allow_promo_codes?: boolean;
  payment_tax_mode?: PaymentTaxMode;
  payment_tax_rate?: number | null;
  payment_tax_label?: LocalizedText | null;
  seo_title?: LocalizedText | null;
  seo_description?: LocalizedText | null;
  closed_message?: LocalizedText;
}

export interface FormListItem {
  id: string;
  tenant_id: string | null;
  created_by_id: string;
  slug: string;
  title: LocalizedText;
  description: LocalizedText;
  status: FormStatus;
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  published_version_id: string | null;
  published_version_number: number | null;
  published_at: string | null;
  submission_count: number;
  view_count: number;
  block_count: number;
  created_at: string;
  updated_at: string;
}

export interface FormRecord {
  id: string;
  tenant_id: string | null;
  created_by_id: string;
  slug: string;
  title: LocalizedText;
  description: LocalizedText;
  status: FormStatus;
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  draft_schema: FormSchemaDoc;
  theme: FormTheme;
  settings: FormSettings;
  published_version_id: string | null;
  published_version_number: number | null;
  published_at: string | null;
  submission_count: number;
  created_at: string;
  updated_at: string;
}

export interface FormVersionSummary {
  id: string;
  form_id: string;
  version_number: number;
  published_by_id: string;
  published_at: string;
}

export interface FormTemplate {
  id: string;
  tenant_id: string | null;
  created_by_id: string;
  name: LocalizedText;
  description: LocalizedText;
  category: string;
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  schema_snapshot: FormSchemaDoc;
  theme: FormTheme;
  settings: FormSettings;
  is_featured: boolean;
  created_at: string;
}

export interface FormSubmission {
  id: string;
  form_id: string;
  form_version_id: string;
  tenant_id: string | null;
  respondent_user_id: string | null;
  status: string;
  submitted_language: FormLang;
  answers: Record<string, unknown>;
  computed: Record<string, unknown>;
  metadata: Record<string, unknown>;
  started_at: string | null;
  submitted_at: string;
  updated_at: string;
}

export interface LabelCountItem {
  key: string;
  count: number;
}

export interface DailyCountItem {
  date: string;
  count: number;
}

export interface BlockDropoffItem {
  block_id: string;
  label: LocalizedText;
  views: number;
  answered: number;
  drop_off_rate: number;
}

export interface ChoiceBreakdownOption {
  option_id: string;
  label: LocalizedText;
  count: number;
  percentage: number;
}

export interface ChoiceBreakdownItem {
  block_id: string;
  block_type: BlockType;
  label: LocalizedText;
  total_answers: number;
  options: ChoiceBreakdownOption[];
}

export interface FormAnalytics {
  total_views: number;
  total_starts: number;
  total_submissions: number;
  completion_rate: number;
  avg_duration_ms: number | null;
  by_language: LabelCountItem[];
  by_utm_source: LabelCountItem[];
  daily_submissions: DailyCountItem[];
  block_dropoffs: BlockDropoffItem[];
  choice_breakdowns: ChoiceBreakdownItem[];
}

export interface PublicFormPayload {
  id: string;
  slug: string;
  title: LocalizedText;
  description: LocalizedText;
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  effective_language: FormLang;
  availability: FormAvailability;
  version_number: number;
  schema_snapshot: FormSchemaDoc;
  theme: FormTheme;
  settings: FormSettings;
  submission_count: number;
  option_usage?: Record<string, Record<string, number>>;
}

export interface QuizComputedSummary {
  score: number;
  max_score: number;
  percentage: number;
  correct_count: number;
  graded_count: number;
  passed: boolean | null;
}

export interface FormDeliveryJob {
  id: string;
  form_id: string;
  submission_id: string;
  job_type: "email_staff" | "email_respondent" | "webhook" | string;
  status: "pending" | "sent" | "failed" | string;
  payload: Record<string, unknown>;
  attempts: number;
  last_error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface PublicSubmitResponse {
  submission_id: string;
  submitted_at: string;
  submitted_language: FormLang;
  thank_you_title: LocalizedText;
  thank_you_message: LocalizedText;
  redirect_url?: string | null;
  edit_token?: string | null;
  resume_token?: string | null;
  computed?: { quiz?: QuizComputedSummary; payment?: PaymentComputedSummary } & Record<string, unknown>;
  receipt_token?: string | null;
  checkout_url?: string | null;
  payment_status?: string | null;
}

export interface PublicDraftResponse {
  submission_id: string;
  resume_token: string;
  status: string;
  answers: Record<string, unknown>;
  submitted_language: FormLang;
  updated_at: string;
}

export interface UploadedFileRef {
  url: string;
  path: string;
  name: string;
  size: number;
}
