import { useMemo } from "react";
import { Globe } from "lucide-react";
import {
  getAllowedLanguages,
  resolveText,
} from "../engine/bilingual";
import {
  getVisibleBlocks,
  isBlockRequired,
  splitBlocksIntoPages,
} from "../engine/conditions";
import { computeFormPayment } from "../engine/payment";
import { INPUT_BLOCK_TYPES } from "../schema/registry";
import type {
  FormLang,
  FormRecord,
  FormSubmission,
} from "../schema/types";
import { BlockRenderer } from "../renderer/blocks/BlockRenderer";
import { FormThemeProvider } from "../renderer/FormThemeProvider";

const LOGO_SIZE_CLASS: Record<"sm" | "md" | "lg", string> = {
  sm: "h-8",
  md: "h-12",
  lg: "h-16",
};

/**
 * Read-only rendering of the exact form (same theme, layout, blocks and labels)
 * with a submission's answers selected. Used by the response detail panel.
 */
export function SubmissionFormView({
  form,
  submission,
  lang,
  onLangChange,
}: {
  form: FormRecord;
  submission: FormSubmission;
  lang: FormLang;
  onLangChange?: (lang: FormLang) => void;
}) {
  const answers = submission.answers ?? {};
  const schema = form.draft_schema;
  const theme = form.theme ?? {};
  const settings = form.settings ?? {};
  const allowedLangs = getAllowedLanguages(form.language_mode);
  const noop = () => undefined;

  const paymentSummary = useMemo(
    () =>
      computeFormPayment(schema, settings, answers, form.title, lang),
    [schema, settings, answers, form.title, lang]
  );

  const pages = useMemo(() => {
    const visible = getVisibleBlocks(schema?.blocks ?? [], answers);
    const chunks = splitBlocksIntoPages(visible, true);
    return chunks
      .map((chunk) => ({
        ...chunk,
        blocks: chunk.blocks.filter(
          (block) => block.type !== "hidden" && block.type !== "page_break"
        ),
      }))
      .filter((chunk) => chunk.blocks.length > 0);
  }, [schema?.blocks, answers]);

  const isCenteredHeader = theme.logo_position === "center";
  const logoSizeCls = LOGO_SIZE_CLASS[theme.logo_size ?? "md"];
  const widthCls =
    theme.width === "narrow"
      ? "max-w-xl"
      : theme.width === "wide"
        ? "max-w-4xl"
        : "max-w-2xl";

  return (
    <FormThemeProvider theme={theme} lang={lang} className="w-full">
      <div className="w-full">
        {theme.cover_url && (
          <div className="h-40 w-full overflow-hidden sm:h-48">
            <img
              src={theme.cover_url}
              alt=""
              style={{
                objectPosition: `${theme.cover_focal_x ?? 50}% ${theme.cover_focal_y ?? 50}%`,
              }}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className={`mx-auto w-full ${widthCls} px-5 py-7 sm:px-6`}>
          <div
            className={`mb-7 flex flex-wrap gap-4 ${
              isCenteredHeader
                ? "flex-col items-center text-center"
                : "items-start justify-between"
            }`}
          >
            <div
              className={`space-y-2 ${
                isCenteredHeader ? "flex flex-col items-center" : ""
              }`}
            >
              {theme.logo_url && (
                <img
                  src={theme.logo_url}
                  alt=""
                  className={`mb-2 w-auto object-contain ${logoSizeCls}`}
                />
              )}
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                {resolveText(form.title, lang) ||
                  (lang === "ar" ? "نموذج بدون عنوان" : "Untitled Form")}
              </h1>
              {resolveText(form.description, lang) && (
                <p
                  style={{ color: "var(--sp-form-muted)" }}
                  className={`max-w-xl text-sm leading-relaxed whitespace-pre-line ${
                    isCenteredHeader ? "mx-auto" : ""
                  }`}
                >
                  {resolveText(form.description, lang)}
                </p>
              )}
            </div>

            {allowedLangs.length > 1 && onLangChange && (
              <div
                style={{
                  borderColor: "var(--sp-form-border)",
                  backgroundColor: "var(--sp-form-surface)",
                  borderRadius: "var(--sp-form-radius, 10px)",
                }}
                className="inline-flex shrink-0 items-center gap-1 border p-1"
              >
                <Globe
                  className="mx-1.5 h-3.5 w-3.5"
                  style={{ color: "var(--sp-form-muted)" }}
                />
                {(["en", "ar"] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onLangChange(code)}
                    style={{
                      borderRadius: "7px",
                      backgroundColor:
                        lang === code ? "var(--sp-form-accent)" : "transparent",
                      color:
                        lang === code
                          ? "var(--sp-form-accent-fg)"
                          : "var(--sp-form-text)",
                    }}
                    className="px-2.5 py-1 text-xs font-semibold transition-colors"
                  >
                    {code === "en" ? "EN" : "العربية"}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-7">
            {pages.map((chunk, pageIdx) => (
              <div key={pageIdx} className="space-y-7">
                {pages.length > 1 && (
                  <div
                    style={{
                      borderColor: "var(--sp-form-border)",
                      color: "var(--sp-form-muted)",
                    }}
                    className="flex items-center gap-3 border-b pb-2 text-[11px] font-semibold uppercase tracking-wider"
                  >
                    <span>
                      {lang === "ar"
                        ? `صفحة ${pageIdx + 1} من ${pages.length}`
                        : `Page ${pageIdx + 1} of ${pages.length}`}
                    </span>
                  </div>
                )}

                {chunk.blocks.map((block) => {
                  const isInput = INPUT_BLOCK_TYPES.has(block.type);
                  const req = isBlockRequired(block, answers);
                  const label = resolveText(block.label, lang);
                  const desc = resolveText(block.description, lang);
                  const blockEl = (
                    <BlockRenderer
                      block={block}
                      value={answers[block.id]}
                      onChange={noop}
                      lang={lang}
                      mode="classic"
                      required={req}
                      readOnly
                      paymentSummary={
                        block.type === "payment" ? paymentSummary : undefined
                      }
                      allowPromoCodes={Boolean(
                        settings.payment_allow_promo_codes
                      )}
                    />
                  );

                  const media = block.media?.url ? block.media : null;
                  const mediaLayout = media?.layout ?? "between";
                  const mediaFit =
                    media?.fit === "contain" ? "contain" : "cover";
                  const isSideLeft =
                    mediaLayout === "left-split" ||
                    mediaLayout === "left-small";
                  const isSideRight =
                    mediaLayout === "right-split" ||
                    mediaLayout === "right-small";
                  const isSideSmall = Boolean(
                    media && (isSideLeft || isSideRight)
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
                              mediaFit === "contain"
                                ? "object-contain p-1.5"
                                : "object-cover"
                            }`
                          : `max-h-72 w-full border border-[var(--sp-form-border)] ${
                              mediaFit === "contain"
                                ? "object-contain p-2"
                                : "object-cover"
                            }`
                      }
                    />
                  ) : null;

                  return (
                    <div key={block.id} className="min-w-0 space-y-2">
                      {isInput && (
                        <div className="min-w-0 space-y-1">
                          <div className="block break-words text-sm font-semibold">
                            {label}
                            {req && (
                              <span className="ms-1 text-rose-500">*</span>
                            )}
                          </div>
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
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </FormThemeProvider>
  );
}
