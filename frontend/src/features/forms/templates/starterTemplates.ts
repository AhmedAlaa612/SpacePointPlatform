import { DEFAULT_SPACEPOINT_LOGO_URL } from "../builder/branding/themePresets";
import { makeBlockId } from "../schema/registry";
import type {
  ConditionGroup,
  FormBlock,
  FormLang,
  FormSchemaDoc,
  FormSettings,
  FormTheme,
  LanguageMode,
  PresentationStyle,
} from "../schema/types";

export interface StarterTemplate {
  id: string;
  category: "events" | "programs" | "feedback" | "partners";
  name: { en: string; ar: string };
  description: { en: string; ar: string };
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  theme: FormTheme;
  settings: FormSettings;
  schema_snapshot: FormSchemaDoc;
}

const DEFAULT_THEME: FormTheme = {
  logo_url: DEFAULT_SPACEPOINT_LOGO_URL,
  arabic_font_family: "thmanyah",
};

function makeEmptyBlock(overrides: Partial<FormBlock> & Pick<FormBlock, "id" | "type" | "label">): FormBlock {
  return {
    key: null,
    description: null,
    placeholder: null,
    required: false,
    options: [],
    validation: {},
    config: {},
    media: null,
    show_if: null,
    require_if: null,
    prefill_param: null,
    ...overrides,
  };
}

function remapConditionGroup(
  group: ConditionGroup | null | undefined,
  blockIdMap: Map<string, string>,
  optionIdMap: Map<string, string>
): ConditionGroup | null | undefined {
  if (!group) return group;
  return {
    ...group,
    rules: group.rules.map((rule) => {
      const nextFieldId = blockIdMap.get(rule.field_id) ?? rule.field_id;
      let nextValue = rule.value;
      if (typeof rule.value === "string" && optionIdMap.has(rule.value)) {
        nextValue = optionIdMap.get(rule.value);
      } else if (Array.isArray(rule.value)) {
        nextValue = rule.value.map((item) =>
          typeof item === "string" && optionIdMap.has(item) ? optionIdMap.get(item) : item
        );
      }
      return {
        ...rule,
        field_id: nextFieldId,
        value: nextValue,
      };
    }),
  };
}

export function cloneTemplateSchema(schema: FormSchemaDoc): FormSchemaDoc {
  const blockIdMap = new Map<string, string>();
  const optionIdMap = new Map<string, string>();

  for (const block of schema.blocks) {
    blockIdMap.set(block.id, makeBlockId("blk"));
    for (const opt of block.options) {
      optionIdMap.set(opt.id, makeBlockId("opt"));
    }
  }

  return {
    schema_version: schema.schema_version ?? 1,
    blocks: schema.blocks.map((block) => ({
      ...block,
      id: blockIdMap.get(block.id) ?? makeBlockId("blk"),
      label: typeof block.label === "string" ? block.label : { ...block.label },
      description:
        block.description && typeof block.description === "object"
          ? { ...block.description }
          : block.description,
      placeholder:
        block.placeholder && typeof block.placeholder === "object"
          ? { ...block.placeholder }
          : block.placeholder,
      options: block.options.map((opt) => ({
        ...opt,
        id: optionIdMap.get(opt.id) ?? makeBlockId("opt"),
        label: typeof opt.label === "string" ? opt.label : { ...opt.label },
      })),
      validation: { ...block.validation },
      config: { ...block.config },
      media: block.media ? { ...block.media } : null,
      show_if: remapConditionGroup(block.show_if, blockIdMap, optionIdMap) ?? null,
      require_if: remapConditionGroup(block.require_if, blockIdMap, optionIdMap) ?? null,
    })),
  };
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "starter_workshop_registration",
    category: "events",
    name: { en: "Workshop Registration", ar: "التسجيل في الورشة" },
    description: {
      en: "Collect attendee details, preferred session, experience level, and accessibility notes.",
      ar: "جمع بيانات المشاركين والجلسة المفضلة ومستوى الخبرة وملاحظات إمكانية الوصول.",
    },
    presentation_style: "classic",
    language_mode: "both",
    default_language: "en",
    theme: { ...DEFAULT_THEME },
    settings: {
      show_progress_bar: true,
      submit_label: { en: "Register", ar: "تأكيد التسجيل" },
      thank_you_title: { en: "Registration received", ar: "تم استلام تسجيلك" },
      thank_you_message: {
        en: "We have saved your seat and will share joining details soon.",
        ar: "تم حفظ مقعدك وسنشارك معك تفاصيل الحضور قريبًا.",
      },
    },
    schema_snapshot: {
      schema_version: 1,
      blocks: [
        makeEmptyBlock({
          id: "ws_name",
          type: "short_text",
          label: { en: "Full Name", ar: "الاسم الكامل" },
          placeholder: { en: "Enter your full name", ar: "أدخل اسمك الكامل" },
          required: true,
        }),
        makeEmptyBlock({
          id: "ws_email",
          type: "email",
          label: { en: "Email Address", ar: "البريد الإلكتروني" },
          placeholder: { en: "name@example.com", ar: "name@example.com" },
          required: true,
        }),
        makeEmptyBlock({
          id: "ws_phone",
          type: "phone",
          label: { en: "Phone Number", ar: "رقم الهاتف" },
          placeholder: { en: "+971 50 000 0000", ar: "+971 50 000 0000" },
          required: true,
        }),
        makeEmptyBlock({
          id: "ws_org",
          type: "short_text",
          label: { en: "Organization / School", ar: "الجهة / المدرسة" },
          placeholder: { en: "Company, university, or school", ar: "الشركة أو الجامعة أو المدرسة" },
          required: false,
        }),
        makeEmptyBlock({
          id: "ws_session",
          type: "single_choice",
          label: { en: "Preferred Session", ar: "الجلسة المفضلة" },
          required: true,
          options: [
            { id: "ws_opt_morning", label: { en: "Morning", ar: "صباحية" } },
            { id: "ws_opt_evening", label: { en: "Evening", ar: "مسائية" } },
          ],
          config: { layout: "stack" },
        }),
        makeEmptyBlock({
          id: "ws_experience",
          type: "dropdown",
          label: { en: "Experience Level", ar: "مستوى الخبرة" },
          placeholder: { en: "Select your level", ar: "اختر مستواك" },
          required: true,
          options: [
            { id: "ws_exp_beg", label: { en: "Beginner", ar: "مبتدئ" } },
            { id: "ws_exp_int", label: { en: "Intermediate", ar: "متوسط" } },
            { id: "ws_exp_adv", label: { en: "Advanced", ar: "متقدم" } },
          ],
          config: { searchable: false },
        }),
        makeEmptyBlock({
          id: "ws_notes",
          type: "long_text",
          label: { en: "Dietary / Accessibility Notes", ar: "ملاحظات غذائية أو لإمكانية الوصول" },
          placeholder: { en: "Share any requirements...", ar: "شارك أي متطلبات خاصة..." },
          required: false,
          config: { rows: 3, max_length: 1000 },
        }),
        makeEmptyBlock({
          id: "ws_consent",
          type: "toggle",
          label: {
            en: "I consent to receive workshop updates and event communications.",
            ar: "أوافق على استلام تحديثات الورشة والرسائل المتعلقة بالفعالية.",
          },
          required: true,
        }),
      ],
    },
  },
  {
    id: "starter_cohort_application",
    category: "programs",
    name: { en: "Cohort Application", ar: "طلب الانضمام للدفعة" },
    description: {
      en: "Focused application flow with track selection, conditional portfolio field, CV upload, and signature.",
      ar: "نموذج تقديم مركّز مع اختيار المسار، رابط أعمال شرطي، رفع السيرة الذاتية، والتوقيع.",
    },
    presentation_style: "focused",
    language_mode: "both",
    default_language: "en",
    theme: { ...DEFAULT_THEME },
    settings: {
      show_progress_bar: true,
      submit_label: { en: "Submit Application", ar: "إرسال الطلب" },
      thank_you_title: { en: "Application submitted", ar: "تم إرسال طلبك" },
      thank_you_message: {
        en: "Thank you for applying. Our program team will review your submission and follow up.",
        ar: "شكرًا لتقديمك. سيقوم فريق البرنامج بمراجعة طلبك والتواصل معك.",
      },
    },
    schema_snapshot: {
      schema_version: 1,
      blocks: [
        makeEmptyBlock({
          id: "co_name",
          type: "short_text",
          label: { en: "Full Name", ar: "الاسم الكامل" },
          placeholder: { en: "Enter your full name", ar: "أدخل اسمك الكامل" },
          required: true,
        }),
        makeEmptyBlock({
          id: "co_email",
          type: "email",
          label: { en: "Email Address", ar: "البريد الإلكتروني" },
          placeholder: { en: "name@example.com", ar: "name@example.com" },
          required: true,
        }),
        makeEmptyBlock({
          id: "co_phone",
          type: "phone",
          label: { en: "Phone Number", ar: "رقم الهاتف" },
          placeholder: { en: "+971 50 000 0000", ar: "+971 50 000 0000" },
          required: true,
        }),
        makeEmptyBlock({
          id: "co_track",
          type: "single_choice",
          label: { en: "Preferred Track", ar: "المسار المفضل" },
          required: true,
          options: [
            { id: "co_opt_eng", label: { en: "Engineering", ar: "الهندسة" } },
            { id: "co_opt_prod", label: { en: "Product", ar: "المنتجات" } },
            { id: "co_opt_ops", label: { en: "Operations", ar: "العمليات" } },
          ],
          config: { layout: "stack" },
        }),
        makeEmptyBlock({
          id: "co_portfolio",
          type: "url",
          label: { en: "Portfolio / LinkedIn", ar: "معرض الأعمال / لينكدإن" },
          placeholder: { en: "https://", ar: "https://" },
          required: false,
          show_if: {
            match: "any",
            rules: [
              { field_id: "co_track", operator: "eq", value: "co_opt_eng" },
              { field_id: "co_track", operator: "eq", value: "co_opt_prod" },
            ],
          },
        }),
        makeEmptyBlock({
          id: "co_motivation",
          type: "long_text",
          label: { en: "Motivation", ar: "الدافع للانضمام" },
          description: {
            en: "Briefly explain why you want to join this cohort (minimum 30 characters).",
            ar: "اشرح باختصار سبب رغبتك في الانضمام إلى هذه الدفعة (30 حرفًا على الأقل).",
          },
          placeholder: { en: "Share your goals and background...", ar: "شارك أهدافك وخلفيتك..." },
          required: true,
          validation: { min_length: 30 },
          config: { rows: 4, max_length: 3000 },
        }),
        makeEmptyBlock({
          id: "co_availability",
          type: "scale",
          label: { en: "Weekly Availability", ar: "التفرغ الأسبوعي" },
          required: true,
          config: {
            min: 1,
            max: 5,
            min_label: { en: "Less than 5 hrs", ar: "أقل من 5 ساعات" },
            max_label: { en: "20+ hrs / week", ar: "20+ ساعة أسبوعيًا" },
          },
        }),
        makeEmptyBlock({
          id: "co_cv",
          type: "file_upload",
          label: { en: "CV Upload", ar: "رفع السيرة الذاتية" },
          required: true,
          config: {
            max_size_mb: 10,
            allowed_extensions: ["pdf", "docx"],
            multiple: false,
          },
        }),
        makeEmptyBlock({
          id: "co_declaration",
          type: "signature",
          label: { en: "Declaration", ar: "الإقرار والتوقيع" },
          description: {
            en: "I confirm that the information provided in this application is accurate.",
            ar: "أقر بأن جميع المعلومات المقدمة في هذا الطلب صحيحة ودقيقة.",
          },
          required: true,
        }),
      ],
    },
  },
  {
    id: "starter_event_feedback",
    category: "feedback",
    name: { en: "Event Feedback Survey", ar: "استبيان تقييم الفعالية" },
    description: {
      en: "Measure attendee satisfaction, recommendation score, favorite sessions, and improvement ideas.",
      ar: "قياس رضا الحضور ومعدل التوصية والجلسات المفضلة ومقترحات التحسين.",
    },
    presentation_style: "classic",
    language_mode: "both",
    default_language: "en",
    theme: { ...DEFAULT_THEME },
    settings: {
      show_progress_bar: true,
      submit_label: { en: "Send Feedback", ar: "إرسال التقييم" },
      thank_you_title: { en: "Thank you for your feedback", ar: "شكرًا لمشاركتك رأيك" },
      thank_you_message: {
        en: "Your responses help us improve future SpacePoint programs and events.",
        ar: "تساعدنا إجاباتك في تطوير برامج وفعاليات SpacePoint القادمة.",
      },
    },
    schema_snapshot: {
      schema_version: 1,
      blocks: [
        makeEmptyBlock({
          id: "fb_rating",
          type: "rating",
          label: { en: "Overall Rating", ar: "التقييم العام" },
          required: true,
          config: { max_stars: 5 },
        }),
        makeEmptyBlock({
          id: "fb_nps",
          type: "scale",
          label: {
            en: "How likely are you to recommend this event?",
            ar: "ما مدى احتمال توصيتك بهذه الفعالية؟",
          },
          required: true,
          config: {
            min: 1,
            max: 10,
            min_label: { en: "Not likely", ar: "غير محتمل" },
            max_label: { en: "Very likely", ar: "محتمل جدًا" },
          },
        }),
        makeEmptyBlock({
          id: "fb_sessions",
          type: "multi_select",
          label: { en: "Favorite Sessions", ar: "الجلسات المفضلة" },
          required: false,
          options: [
            { id: "fb_opt_keynote", label: { en: "Opening Keynote", ar: "الكلمة الافتتاحية" } },
            { id: "fb_opt_workshop", label: { en: "Hands-on Workshop", ar: "الورشة التطبيقية" } },
            { id: "fb_opt_panel", label: { en: "Panel Discussion", ar: "الجلسة الحوارية" } },
            { id: "fb_opt_network", label: { en: "Networking", ar: "التواصل" } },
          ],
          config: { min_selected: 0, max_selected: null },
        }),
        makeEmptyBlock({
          id: "fb_well",
          type: "long_text",
          label: { en: "What went well?", ar: "ما الذي أعجبك؟" },
          placeholder: { en: "Tell us what stood out...", ar: "أخبرنا بأبرز الإيجابيات..." },
          required: false,
          config: { rows: 3, max_length: 2000 },
        }),
        makeEmptyBlock({
          id: "fb_improve",
          type: "long_text",
          label: { en: "What could we improve?", ar: "ما الذي يمكننا تحسينه؟" },
          placeholder: { en: "Share suggestions for next time...", ar: "شارك مقترحاتك للمرة القادمة..." },
          required: false,
          config: { rows: 3, max_length: 2000 },
        }),
        makeEmptyBlock({
          id: "fb_again",
          type: "toggle",
          label: { en: "Would you attend again?", ar: "هل ترغب في الحضور مرة أخرى؟" },
          required: true,
        }),
      ],
    },
  },
  {
    id: "starter_partner_inquiry",
    category: "partners",
    name: { en: "Partner Inquiry", ar: "طلب شراكة" },
    description: {
      en: "Capture partnership requests across sponsorships, cohort co-delivery, venues, and mentorship.",
      ar: "استقبال طلبات الشراكة في الرعاية والتنفيذ المشترك للدفعات والمقرات والإرشاد.",
    },
    presentation_style: "classic",
    language_mode: "both",
    default_language: "en",
    theme: { ...DEFAULT_THEME },
    settings: {
      show_progress_bar: true,
      submit_label: { en: "Submit Inquiry", ar: "إرسال الطلب" },
      thank_you_title: { en: "Inquiry received", ar: "تم استلام طلب الشراكة" },
      thank_you_message: {
        en: "Our partnerships team will review your brief and respond shortly.",
        ar: "سيقوم فريق الشراكات بمراجعة التفاصيل والتواصل معك قريبًا.",
      },
    },
    schema_snapshot: {
      schema_version: 1,
      blocks: [
        makeEmptyBlock({
          id: "pt_org",
          type: "short_text",
          label: { en: "Organization Name", ar: "اسم الجهة" },
          placeholder: { en: "Organization or company name", ar: "اسم الجهة أو الشركة" },
          required: true,
        }),
        makeEmptyBlock({
          id: "pt_contact",
          type: "short_text",
          label: { en: "Contact Person", ar: "اسم مسؤول التواصل" },
          placeholder: { en: "Full name", ar: "الاسم الكامل" },
          required: true,
        }),
        makeEmptyBlock({
          id: "pt_email",
          type: "email",
          label: { en: "Work Email", ar: "البريد الإلكتروني للعمل" },
          placeholder: { en: "name@company.com", ar: "name@company.com" },
          required: true,
        }),
        makeEmptyBlock({
          id: "pt_phone",
          type: "phone",
          label: { en: "Phone Number", ar: "رقم الهاتف" },
          placeholder: { en: "+971 50 000 0000", ar: "+971 50 000 0000" },
          required: false,
        }),
        makeEmptyBlock({
          id: "pt_type",
          type: "dropdown",
          label: { en: "Partnership Type", ar: "نوع الشراكة" },
          placeholder: { en: "Select type", ar: "اختر نوع الشراكة" },
          required: true,
          options: [
            { id: "pt_opt_spon", label: { en: "Sponsorship", ar: "رعاية" } },
            { id: "pt_opt_cohort", label: { en: "Cohort Co-delivery", ar: "تنفيذ مشترك للدفعة" } },
            { id: "pt_opt_venue", label: { en: "Venue", ar: "استضافة ومقر" } },
            { id: "pt_opt_mentor", label: { en: "Mentorship", ar: "إرشاد وتوجيه" } },
          ],
          config: { searchable: false },
        }),
        makeEmptyBlock({
          id: "pt_reach",
          type: "number",
          label: { en: "Expected Reach", ar: "الوصول المتوقع" },
          placeholder: { en: "Estimated participants", ar: "العدد التقديري للمشاركين" },
          required: false,
          config: { step: 1 },
        }),
        makeEmptyBlock({
          id: "pt_brief",
          type: "long_text",
          label: { en: "Partnership Brief", ar: "نبذة عن الشراكة" },
          placeholder: {
            en: "Outline your goals and proposed collaboration...",
            ar: "اشرح أهدافك وصيغة التعاون المقترحة...",
          },
          required: true,
          config: { rows: 4, max_length: 3000 },
        }),
        makeEmptyBlock({
          id: "pt_date",
          type: "date",
          label: { en: "Target Launch Date", ar: "تاريخ الإطلاق المستهدف" },
          required: false,
          config: { include_time: false },
        }),
      ],
    },
  },
];
