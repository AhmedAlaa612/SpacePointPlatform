import { useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import * as XLSX from "xlsx";
import { makeBlockId } from "../../schema/registry";
import type { BlockOption, FormLang, LanguageMode } from "../../schema/types";

export interface BulkOptionsModalProps {
  open: boolean;
  onClose: () => void;
  languageMode: LanguageMode;
  previewLang: FormLang;
  existingCount: number;
  onApply: (options: BlockOption[], mode: "append" | "replace") => void;
}

const HEADER_WORDS = new Set([
  "option",
  "options",
  "label",
  "name",
  "english",
  "en",
  "arabic",
  "ar",
  "title",
  "value",
  "item",
  "items",
  "choice",
  "choices",
]);

function looksLikeHeader(firstLine: string): boolean {
  const firstCell = firstLine.split(/[|,\t]/)[0]?.trim().replace(/^["']|["']$/g, "").toLowerCase();
  return Boolean(firstCell && HEADER_WORDS.has(firstCell));
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseLinesToOptions(
  rawText: string,
  languageMode: LanguageMode,
  previewLang: FormLang,
  skipFirst: boolean,
  dedupe: boolean
): BlockOption[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const sliced = skipFirst && lines.length > 0 ? lines.slice(1) : lines;
  const seen = new Set<string>();
  const result: BlockOption[] = [];

  for (const line of sliced) {
    let primary = "";
    let secondary = "";

    if (line.includes("|")) {
      const parts = line.split("|").map((p) => p.trim());
      primary = parts[0] ?? "";
      secondary = parts[1] ?? "";
    } else if (line.includes("\t")) {
      const parts = line.split("\t").map((p) => p.trim());
      primary = parts[0] ?? "";
      secondary = parts[1] ?? "";
    } else if (line.includes(",")) {
      const parts = splitCsvLine(line);
      primary = parts[0] ?? "";
      secondary = parts[1] ?? "";
    } else {
      primary = line.replace(/^["']|["']$/g, "").trim();
    }

    if (!primary && !secondary) continue;

    const dedupeKey = `${primary.toLowerCase()}::${secondary.toLowerCase()}`;
    if (dedupe && seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let label: { en?: string; ar?: string };
    if (languageMode === "both") {
      if (secondary) {
        label = { en: primary || secondary, ar: secondary || primary };
      } else if (previewLang === "ar") {
        label = { en: primary, ar: primary };
      } else {
        label = { en: primary, ar: primary };
      }
    } else if (languageMode === "ar") {
      label = { ar: primary || secondary, en: secondary || primary };
    } else {
      label = { en: primary || secondary, ar: secondary || "" };
    }

    result.push({
      id: makeBlockId("opt"),
      label,
    });
  }

  return result;
}

export function BulkOptionsModal({
  open,
  onClose,
  languageMode,
  previewLang,
  existingCount,
  onApply,
}: BulkOptionsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [rawText, setRawText] = useState("");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [skipFirst, setSkipFirst] = useState(false);
  const [dedupe, setDedupe] = useState(true);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const parsedOptions = useMemo(
    () => parseLinesToOptions(rawText, languageMode, previewLang, skipFirst, dedupe),
    [rawText, languageMode, previewLang, skipFirst, dedupe]
  );

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setParseError(null);
    setUploadedName(file.name);

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array" });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          setParseError("No worksheet found in this file.");
          return;
        }
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[firstSheet], {
          header: 1,
          defval: "",
        });
        const formatted = rows
          .map((row) => {
            const c1 = String(row?.[0] ?? "").trim();
            const c2 = String(row?.[1] ?? "").trim();
            if (!c1 && !c2) return "";
            return c2 ? `${c1} | ${c2}` : c1;
          })
          .filter(Boolean);
        setRawText(formatted.join("\n"));
        if (formatted.length > 0 && looksLikeHeader(formatted[0])) {
          setSkipFirst(true);
        }
      } else {
        const text = await file.text();
        setRawText(text);
        const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0);
        if (firstLine && looksLikeHeader(firstLine)) {
          setSkipFirst(true);
        }
      }
    } catch {
      setParseError("Could not read this file. Try a CSV, TXT, or XLSX file.");
    }
  };

  const handleApply = () => {
    if (parsedOptions.length === 0) return;
    onApply(parsedOptions, mode);
    setRawText("");
    setUploadedName(null);
    setSkipFirst(false);
    setParseError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bulk add options"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg space-y-4 rounded-[10px] border border-border bg-card p-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-foreground">Bulk / Upload Options</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt,.xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{ borderWidth: "1px", borderStyle: "solid", borderColor: "hsl(var(--border))" }}
            className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload CSV, TXT, or Excel</span>
          </button>

          {uploadedName && (
            <span className="max-w-[200px] break-all text-xs text-muted-foreground">
              {uploadedName}
            </span>
          )}
        </div>

        {parseError && (
          <p role="alert" className="text-xs font-medium text-rose-500">
            {parseError}
          </p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="sp-bulk-options-textarea"
              className="text-xs font-semibold text-muted-foreground"
            >
              {languageMode === "both"
                ? "One per line (use English | العربية for bilingual)"
                : "One option per line"}
            </label>
            <span className="text-xs font-semibold tabular-nums text-foreground">
              {parsedOptions.length} {parsedOptions.length === 1 ? "option" : "options"} ready
            </span>
          </div>
          <textarea
            id="sp-bulk-options-textarea"
            rows={8}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              languageMode === "both"
                ? "Abu Dhabi | أبوظبي\nDubai | دبي\nSharjah | الشارقة"
                : "Abu Dhabi\nDubai\nSharjah"
            }
            className="w-full rounded-[10px] border border-border bg-transparent p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={skipFirst}
                onChange={(e) => setSkipFirst(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-[#653F84]"
              />
              <span>Skip first row</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={dedupe}
                onChange={(e) => setDedupe(e.target.checked)}
                className="h-4 w-4 rounded border-border accent-[#653F84]"
              />
              <span>Remove duplicates</span>
            </label>
          </div>

          <div className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-transparent p-0.5">
            {(["append", "replace"] as const).map((optMode) => {
              const active = mode === optMode;
              return (
                <button
                  key={optMode}
                  type="button"
                  onClick={() => setMode(optMode)}
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: active ? "hsl(var(--primary))" : "transparent",
                  }}
                  className={`rounded-[8px] px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {optMode === "replace" ? `Replace (${existingCount})` : "Append"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <button
            type="button"
            onClick={onClose}
            style={{ borderWidth: "1px", borderStyle: "solid", borderColor: "hsl(var(--border))" }}
            className="h-9 rounded-[10px] bg-transparent px-4 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={parsedOptions.length === 0}
            onClick={handleApply}
            className="h-9 rounded-[10px] bg-affair px-4 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            Apply {parsedOptions.length} {parsedOptions.length === 1 ? "option" : "options"}
          </button>
        </div>
      </div>
    </div>
  );
}
