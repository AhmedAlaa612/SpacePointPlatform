import { useMemo, useState } from "react";
import { Languages, Search } from "lucide-react";
import { BLOCK_REGISTRY } from "../../schema/registry";
import { setLocalizedText } from "../../engine/bilingual";
import type { FormBlock, FormLang, FormRecord, LocalizedText } from "../../schema/types";

const ARABIC_FONT_STYLE = {
  fontFamily: '"ThmanyahSans", "Inter Variable", system-ui, sans-serif',
};

const NO_PLACEHOLDER_TYPES = new Set([
  "single_choice",
  "multi_select",
  "picture_choice",
  "dropdown",
  "toggle",
  "rating",
  "scale",
  "date",
  "file_upload",
  "signature",
  "hidden",
]);

interface TranslationRow {
  id: string;
  groupId: string;
  fieldLabel: string;
  multiline: boolean;
  required: boolean;
  en: string;
  ar: string;
  apply: (prev: FormRecord, lang: FormLang, text: string) => FormRecord;
}

interface TranslationGroup {
  id: string;
  kind: "meta" | "block";
  index?: number;
  title: string;
  subtitle?: string;
  rows: TranslationRow[];
}

function readLocalized(val: LocalizedText | null | undefined): { en: string; ar: string } {
  if (!val) return { en: "", ar: "" };
  if (typeof val === "string") return { en: val, ar: "" };
  return { en: val.en ?? "", ar: val.ar ?? "" };
}

function optionLetter(idx: number): string {
  if (idx >= 0 && idx < 26) {
    return String.fromCharCode(65 + idx);
  }
  return String(idx + 1);
}

function updateBlock(
  prev: FormRecord,
  blockId: string,
  updater: (block: FormBlock) => FormBlock
): FormRecord {
  return {
    ...prev,
    draft_schema: {
      ...prev.draft_schema,
      blocks: prev.draft_schema.blocks.map((b) => (b.id === blockId ? updater(b) : b)),
    },
  };
}

function updateBlockConfigText(
  prev: FormRecord,
  blockId: string,
  key: string,
  lang: FormLang,
  text: string
): FormRecord {
  return updateBlock(prev, blockId, (b) => ({
    ...b,
    config: {
      ...b.config,
      [key]: setLocalizedText(b.config?.[key] as LocalizedText | undefined, lang, text),
    },
  }));
}

function buildGroups(form: FormRecord): TranslationGroup[] {
  const groups: TranslationGroup[] = [];

  const title = readLocalized(form.title);
  const description = readLocalized(form.description);
  const submitLabel = readLocalized(form.settings.submit_label);
  const thankYouTitle = readLocalized(form.settings.thank_you_title);
  const thankYouMessage = readLocalized(form.settings.thank_you_message);
  const closedMessage = readLocalized(form.settings.closed_message);

  groups.push({
    id: "meta",
    kind: "meta",
    title: "Form Meta",
    rows: [
      {
        id: "meta:title",
        groupId: "meta",
        fieldLabel: "Title",
        multiline: false,
        required: true,
        en: title.en,
        ar: title.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          title: setLocalizedText(prev.title, lang, text),
        }),
      },
      {
        id: "meta:description",
        groupId: "meta",
        fieldLabel: "Description",
        multiline: true,
        required: false,
        en: description.en,
        ar: description.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          description: setLocalizedText(prev.description, lang, text),
        }),
      },
      {
        id: "meta:submit_label",
        groupId: "meta",
        fieldLabel: "Submit Button",
        multiline: false,
        required: false,
        en: submitLabel.en,
        ar: submitLabel.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          settings: {
            ...prev.settings,
            submit_label: setLocalizedText(prev.settings.submit_label, lang, text),
          },
        }),
      },
      {
        id: "meta:thank_you_title",
        groupId: "meta",
        fieldLabel: "Thank-You Title",
        multiline: false,
        required: false,
        en: thankYouTitle.en,
        ar: thankYouTitle.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          settings: {
            ...prev.settings,
            thank_you_title: setLocalizedText(prev.settings.thank_you_title, lang, text),
          },
        }),
      },
      {
        id: "meta:thank_you_message",
        groupId: "meta",
        fieldLabel: "Thank-You Message",
        multiline: true,
        required: false,
        en: thankYouMessage.en,
        ar: thankYouMessage.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          settings: {
            ...prev.settings,
            thank_you_message: setLocalizedText(prev.settings.thank_you_message, lang, text),
          },
        }),
      },
      {
        id: "meta:closed_message",
        groupId: "meta",
        fieldLabel: "Closed Message",
        multiline: true,
        required: false,
        en: closedMessage.en,
        ar: closedMessage.ar,
        apply: (prev, lang, text) => ({
          ...prev,
          settings: {
            ...prev.settings,
            closed_message: setLocalizedText(prev.settings.closed_message, lang, text),
          },
        }),
      },
    ],
  });

  form.draft_schema.blocks.forEach((block, idx) => {
    const meta = BLOCK_REGISTRY[block.type];
    const isInput = Boolean(meta?.isInput);
    const labelText = readLocalized(block.label);
    const descText = readLocalized(block.description);
    const placeholderText = readLocalized(block.placeholder);

    const rows: TranslationRow[] = [
      {
        id: `${block.id}:label`,
        groupId: block.id,
        fieldLabel: "Label",
        multiline: block.type === "heading_text",
        required: true,
        en: labelText.en,
        ar: labelText.ar,
        apply: (prev, lang, text) =>
          updateBlock(prev, block.id, (b) => ({
            ...b,
            label: setLocalizedText(b.label, lang, text),
          })),
      },
    ];

    if (isInput || descText.en.trim() || descText.ar.trim()) {
      rows.push({
        id: `${block.id}:description`,
        groupId: block.id,
        fieldLabel: "Description",
        multiline: true,
        required: false,
        en: descText.en,
        ar: descText.ar,
        apply: (prev, lang, text) =>
          updateBlock(prev, block.id, (b) => ({
            ...b,
            description: setLocalizedText(b.description, lang, text),
          })),
      });
    }

    if (isInput && meta?.category !== "choice" && !NO_PLACEHOLDER_TYPES.has(block.type)) {
      rows.push({
        id: `${block.id}:placeholder`,
        groupId: block.id,
        fieldLabel: "Placeholder",
        multiline: false,
        required: false,
        en: placeholderText.en,
        ar: placeholderText.ar,
        apply: (prev, lang, text) =>
          updateBlock(prev, block.id, (b) => ({
            ...b,
            placeholder: setLocalizedText(b.placeholder, lang, text),
          })),
      });
    }

    block.options.forEach((opt, optIdx) => {
      const optText = readLocalized(opt.label);
      rows.push({
        id: `${block.id}:opt:${opt.id}`,
        groupId: block.id,
        fieldLabel: `Option ${optionLetter(optIdx)}`,
        multiline: false,
        required: false,
        en: optText.en,
        ar: optText.ar,
        apply: (prev, lang, text) =>
          updateBlock(prev, block.id, (b) => ({
            ...b,
            options: b.options.map((o) =>
              o.id === opt.id ? { ...o, label: setLocalizedText(o.label, lang, text) } : o
            ),
          })),
      });
    });

    if (block.type === "scale") {
      const minLabel = readLocalized(block.config?.min_label as LocalizedText | undefined);
      const maxLabel = readLocalized(block.config?.max_label as LocalizedText | undefined);
      rows.push(
        {
          id: `${block.id}:config:min_label`,
          groupId: block.id,
          fieldLabel: "Min Label",
          multiline: false,
          required: false,
          en: minLabel.en,
          ar: minLabel.ar,
          apply: (prev, lang, text) => updateBlockConfigText(prev, block.id, "min_label", lang, text),
        },
        {
          id: `${block.id}:config:max_label`,
          groupId: block.id,
          fieldLabel: "Max Label",
          multiline: false,
          required: false,
          en: maxLabel.en,
          ar: maxLabel.ar,
          apply: (prev, lang, text) => updateBlockConfigText(prev, block.id, "max_label", lang, text),
        }
      );
    }

    if (block.type === "page_break") {
      const nextLabel = readLocalized(block.config?.next_label as LocalizedText | undefined);
      rows.push({
        id: `${block.id}:config:next_label`,
        groupId: block.id,
        fieldLabel: "Next Button",
        multiline: false,
        required: false,
        en: nextLabel.en,
        ar: nextLabel.ar,
        apply: (prev, lang, text) => updateBlockConfigText(prev, block.id, "next_label", lang, text),
      });
    }

    if (block.type === "image" || block.type === "video") {
      const caption = readLocalized(block.config?.caption as LocalizedText | undefined);
      rows.push({
        id: `${block.id}:config:caption`,
        groupId: block.id,
        fieldLabel: "Caption",
        multiline: false,
        required: false,
        en: caption.en,
        ar: caption.ar,
        apply: (prev, lang, text) => updateBlockConfigText(prev, block.id, "caption", lang, text),
      });
    }

    if (block.type === "pdf") {
      const pdfTitle = readLocalized(block.config?.title as LocalizedText | undefined);
      rows.push({
        id: `${block.id}:config:title`,
        groupId: block.id,
        fieldLabel: "Document Title",
        multiline: false,
        required: false,
        en: pdfTitle.en,
        ar: pdfTitle.ar,
        apply: (prev, lang, text) => updateBlockConfigText(prev, block.id, "title", lang, text),
      });
    }

    groups.push({
      id: block.id,
      kind: "block",
      index: idx + 1,
      title: meta?.label ?? block.type,
      subtitle: labelText.en.trim() || undefined,
      rows,
    });
  });

  return groups;
}

function isRowCountable(row: TranslationRow): boolean {
  return row.required || row.en.trim().length > 0 || row.ar.trim().length > 0;
}

function isRowTranslated(row: TranslationRow): boolean {
  return row.en.trim().length > 0 && row.ar.trim().length > 0;
}

function isRowMissing(row: TranslationRow): boolean {
  return isRowCountable(row) && !isRowTranslated(row);
}

export function TranslatorTab({
  form,
  onUpdateForm,
}: {
  form: FormRecord;
  onUpdateForm: (updater: (prev: FormRecord) => FormRecord) => void;
}) {
  const [search, setSearch] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);

  const groups = useMemo(() => buildGroups(form), [form]);

  const stats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const g of groups) {
      for (const row of g.rows) {
        if (!isRowCountable(row)) continue;
        total += 1;
        if (isRowTranslated(row)) done += 1;
      }
    }
    const pct = total === 0 ? 100 : Math.round((done / total) * 100);
    return { total, done, pct, missing: total - done };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups
      .map((group) => {
        const rows = group.rows.filter((row) => {
          if (missingOnly && !isRowMissing(row)) return false;
          if (!q) return true;
          return (
            row.fieldLabel.toLowerCase().includes(q) ||
            row.en.toLowerCase().includes(q) ||
            row.ar.toLowerCase().includes(q) ||
            group.title.toLowerCase().includes(q) ||
            (group.subtitle ? group.subtitle.toLowerCase().includes(q) : false)
          );
        });
        return { ...group, rows };
      })
      .filter((group) => group.rows.length > 0);
  }, [groups, search, missingOnly]);

  const handleCellChange = (row: TranslationRow, lang: FormLang, text: string) => {
    onUpdateForm((prev) => row.apply(prev, lang, text));
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 md:p-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-4 rounded-[10px] border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Languages className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold text-foreground">EN / AR Translator</span>
            <span className="rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {stats.done} / {stats.total} translated
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-foreground tabular-nums">
              {stats.pct}%
            </span>
            <div className="h-2 w-36 overflow-hidden rounded-[10px] bg-secondary sm:w-48">
              <div
                className="h-full rounded-[10px] bg-primary transition-all"
                style={{ width: `${stats.pct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search field, English, or Arabic..."
              className="h-10 w-full rounded-[10px] border border-border bg-transparent ps-9 pe-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>

          <button
            type="button"
            onClick={() => setMissingOnly((v) => !v)}
            aria-pressed={missingOnly}
            style={{
              borderWidth: "1px",
              borderStyle: "solid",
              borderColor: missingOnly ? "hsl(var(--primary))" : "hsl(var(--border))",
            }}
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] px-4 text-sm font-medium transition-colors ${
              missingOnly
                ? "bg-primary/10 text-primary"
                : "bg-transparent text-foreground hover:bg-secondary/60"
            }`}
          >
            <span>Missing only</span>
            <span className="text-xs text-muted-foreground tabular-nums">{stats.missing}</span>
          </button>
        </div>
      </div>

      {/* Side-by-side table */}
      {filteredGroups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[10px] border border-border bg-card px-6 py-16 text-center">
          <Languages className="mb-3 h-6 w-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">
            {missingOnly && stats.missing === 0
              ? "All translations complete"
              : "No matching fields"}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
          <table className="w-full min-w-[720px] border-collapse">
            <thead>
              <tr className="border-b border-border text-xs font-semibold text-muted-foreground">
                <th className="w-48 px-4 py-3 text-start font-semibold">Field</th>
                <th className="px-4 py-3 text-start font-semibold">English (LTR)</th>
                <th
                  className="px-4 py-3 text-start font-semibold"
                  dir="rtl"
                  style={ARABIC_FONT_STYLE}
                >
                  العربية (RTL)
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredGroups.map((group) => (
                <GroupRows
                  key={group.id}
                  group={group}
                  onCellChange={handleCellChange}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function GroupRows({
  group,
  onCellChange,
}: {
  group: TranslationGroup;
  onCellChange: (row: TranslationRow, lang: FormLang, text: string) => void;
}) {
  return (
    <>
      <tr className="border-b border-border bg-secondary/40">
        <td colSpan={3} className="px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {group.kind === "block" && (
              <span className="rounded-[10px] border border-border px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">
                #{group.index}
              </span>
            )}
            <span className="text-xs font-semibold text-foreground">{group.title}</span>
            {group.subtitle && (
              <span className="text-xs text-muted-foreground">{group.subtitle}</span>
            )}
          </div>
        </td>
      </tr>

      {group.rows.map((row) => {
        const missing = isRowMissing(row);
        const enMissing = missing && !row.en.trim();
        const arMissing = missing && !row.ar.trim();

        const baseInputClass =
          "w-full rounded-[10px] border bg-transparent px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary";
        const enClass = `${baseInputClass} ${enMissing ? "border-rose-500/60" : "border-border"}`;
        const arClass = `${baseInputClass} ${arMissing ? "border-rose-500/60" : "border-border"}`;

        return (
          <tr key={row.id} className="border-b border-border last:border-b-0 align-top">
            <td className="px-4 py-3">
              <div className="flex flex-col items-start gap-1.5">
                <span className="text-xs font-medium text-foreground">{row.fieldLabel}</span>
                {missing && (
                  <span className="rounded-[10px] border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    Missing
                  </span>
                )}
              </div>
            </td>

            <td className="px-4 py-2.5">
              {row.multiline ? (
                <textarea
                  rows={2}
                  dir="ltr"
                  value={row.en}
                  onChange={(e) => onCellChange(row, "en", e.target.value)}
                  placeholder="English text"
                  className={`${enClass} resize-y py-2`}
                />
              ) : (
                <input
                  type="text"
                  dir="ltr"
                  value={row.en}
                  onChange={(e) => onCellChange(row, "en", e.target.value)}
                  placeholder="English text"
                  className={`${enClass} h-9`}
                />
              )}
            </td>

            <td className="px-4 py-2.5">
              {row.multiline ? (
                <textarea
                  rows={2}
                  dir="rtl"
                  style={ARABIC_FONT_STYLE}
                  value={row.ar}
                  onChange={(e) => onCellChange(row, "ar", e.target.value)}
                  placeholder="النص العربي"
                  className={`${arClass} resize-y py-2`}
                />
              ) : (
                <input
                  type="text"
                  dir="rtl"
                  style={ARABIC_FONT_STYLE}
                  value={row.ar}
                  onChange={(e) => onCellChange(row, "ar", e.target.value)}
                  placeholder="النص العربي"
                  className={`${arClass} h-9`}
                />
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}
