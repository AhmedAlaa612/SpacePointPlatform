import { useEffect, useMemo, useState } from "react";
import { FormPreviewModal } from "../components/FormPreviewModal";
import type {
  FormLang,
  FormRecord,
  FormSchemaDoc,
  FormSettings,
  FormTheme,
  LanguageMode,
  LocalizedText,
  PresentationStyle,
} from "../schema/types";

export interface TemplatePreviewData {
  name: LocalizedText;
  description: LocalizedText;
  presentation_style: PresentationStyle;
  language_mode: LanguageMode;
  default_language: FormLang;
  schema_snapshot: FormSchemaDoc;
  theme: FormTheme;
  settings: FormSettings;
}

export function TemplatePreviewModal({
  open,
  onClose,
  template,
}: {
  open: boolean;
  onClose: () => void;
  template: TemplatePreviewData | null;
}) {
  const initialLang: FormLang = template
    ? template.language_mode === "ar"
      ? "ar"
      : template.language_mode === "en"
        ? "en"
        : template.default_language
    : "en";
  const [lang, setLang] = useState<FormLang>(initialLang);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [previewThankYou, setPreviewThankYou] = useState(false);

  useEffect(() => {
    if (!open || !template) return;
    setLang(
      template.language_mode === "ar"
        ? "ar"
        : template.language_mode === "en"
          ? "en"
          : template.default_language
    );
    setAnswers({});
    setPreviewThankYou(false);
  }, [open, template]);

  const previewForm = useMemo<FormRecord | null>(() => {
    if (!template) return null;
    return {
      id: "template-preview",
      tenant_id: null,
      created_by_id: "template-preview",
      slug: "template-preview",
      title: template.name,
      description: template.description,
      status: "draft",
      presentation_style: template.presentation_style,
      language_mode: template.language_mode,
      default_language: template.default_language,
      draft_schema: template.schema_snapshot,
      theme: template.theme,
      settings: template.settings,
      published_version_id: null,
      published_version_number: null,
      published_at: null,
      submission_count: 0,
      created_at: new Date(0).toISOString(),
      updated_at: new Date(0).toISOString(),
    };
  }, [template]);

  if (!open || !previewForm) return null;

  return (
    <div className="fixed inset-0 z-[80]">
      <FormPreviewModal
        open={open}
        onClose={onClose}
        form={previewForm}
        lang={lang}
        onLangChange={setLang}
        answers={answers}
        onAnswerChange={(blockId, value) =>
          setAnswers((prev) => ({ ...prev, [blockId]: value }))
        }
        submitted={null}
        previewThankYou={previewThankYou}
        onToggleThankYou={() => setPreviewThankYou((v) => !v)}
        onResetPreview={() => {
          setAnswers({});
          setPreviewThankYou(false);
        }}
        paymentCancelledBanner={false}
        onDismissCancelledBanner={() => undefined}
        onSubmitAttempt={() => setPreviewThankYou(true)}
      />
    </div>
  );
}
