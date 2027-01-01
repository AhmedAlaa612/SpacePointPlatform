import { useEffect, useMemo, useState } from "react";
import { Download, Search, X } from "lucide-react";
import { Spinner } from "@/components/ui/primitives";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useFormDetail, useFormsPaged } from "../../api/formsApi";
import { resolveText } from "../../engine/bilingual";
import { BLOCK_REGISTRY, makeBlockId } from "../../schema/registry";
import type {
  ConditionGroup,
  FormBlock,
  FormLang,
  PresentationStyle,
} from "../../schema/types";

export interface ImportQuestionsModalProps {
  open: boolean;
  onClose: () => void;
  currentFormId: string;
  currentStyle: PresentationStyle;
  previewLang: FormLang;
  onImport: (blocks: FormBlock[]) => void;
}

function deepClone<T>(value: T): T {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function remapImportedConditionGroup(
  group: ConditionGroup | null | undefined,
  blockIdMap: Map<string, string>,
  optionIdMap: Map<string, string>
): ConditionGroup | null {
  if (!group || !Array.isArray(group.rules) || group.rules.length === 0) return null;
  const kept = group.rules
    .filter((rule) => blockIdMap.has(rule.field_id))
    .map((rule) => {
      const nextFieldId = blockIdMap.get(rule.field_id)!;
      let nextValue = deepClone(rule.value);
      if (typeof nextValue === "string" && optionIdMap.has(nextValue)) {
        nextValue = optionIdMap.get(nextValue);
      } else if (Array.isArray(nextValue)) {
        nextValue = nextValue.map((item) =>
          typeof item === "string" && optionIdMap.has(item) ? optionIdMap.get(item) : item
        );
      }
      return {
        ...rule,
        field_id: nextFieldId,
        value: nextValue,
      };
    });
  if (kept.length === 0) return null;
  return {
    match: group.match,
    rules: kept,
  };
}

function cloneSelectedBlocks(selectedBlocks: FormBlock[]): FormBlock[] {
  const blockIdMap = new Map<string, string>();
  const optionIdMap = new Map<string, string>();

  for (const block of selectedBlocks) {
    blockIdMap.set(block.id, makeBlockId("blk"));
    for (const opt of block.options ?? []) {
      optionIdMap.set(opt.id, makeBlockId("opt"));
    }
  }

  return selectedBlocks.map((block) => ({
    id: blockIdMap.get(block.id)!,
    type: block.type,
    key: block.key ?? null,
    label: deepClone(block.label),
    description: block.description !== undefined ? deepClone(block.description) : null,
    placeholder: block.placeholder !== undefined ? deepClone(block.placeholder) : null,
    required: Boolean(block.required),
    options: (block.options ?? []).map((opt) => ({
      ...deepClone(opt),
      id: optionIdMap.get(opt.id)!,
    })),
    validation: deepClone(block.validation ?? {}),
    config: deepClone(block.config ?? {}),
    media: block.media ? deepClone(block.media) : null,
    show_if: remapImportedConditionGroup(block.show_if, blockIdMap, optionIdMap),
    require_if: remapImportedConditionGroup(block.require_if, blockIdMap, optionIdMap),
    prefill_param: block.prefill_param ?? null,
  }));
}

export function ImportQuestionsModal({
  open,
  onClose,
  currentFormId,
  currentStyle,
  previewLang,
  onImport,
}: ImportQuestionsModalProps) {
  const [formSearch, setFormSearch] = useState("");
  const [blockSearch, setBlockSearch] = useState("");
  const [sourceFormId, setSourceFormId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const debouncedFormSearch = useDebouncedValue(formSearch, 200);

  const { data: formsPage, isLoading: formsLoading } = useFormsPaged({
    page: 1,
    page_size: 50,
    search: debouncedFormSearch || undefined,
  });

  const availableForms = useMemo(
    () => (formsPage?.items ?? []).filter((f) => f.id !== currentFormId),
    [formsPage?.items, currentFormId]
  );

  useEffect(() => {
    if (!open) {
      setFormSearch("");
      setBlockSearch("");
      setSourceFormId(null);
      setSelectedIds(new Set());
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    if (sourceFormId && availableForms.some((f) => f.id === sourceFormId)) return;
    const firstWithBlocks = availableForms.find((f) => f.block_count > 0) ?? availableForms[0];
    if (firstWithBlocks) {
      setSourceFormId(firstWithBlocks.id);
      setSelectedIds(new Set());
    } else {
      setSourceFormId(null);
      setSelectedIds(new Set());
    }
  }, [open, availableForms, sourceFormId]);

  const { data: sourceForm, isLoading: detailLoading } = useFormDetail(
    open && sourceFormId ? sourceFormId : undefined
  );

  const sourceBlocks = sourceForm?.draft_schema?.blocks ?? [];

  const filteredBlocks = useMemo(() => {
    const q = blockSearch.trim().toLowerCase();
    if (!q) return sourceBlocks;
    return sourceBlocks.filter((block) => {
      const labelEn = resolveText(block.label, "en", "ar").toLowerCase();
      const labelAr = resolveText(block.label, "ar", "en").toLowerCase();
      const typeLabel = (BLOCK_REGISTRY[block.type]?.label ?? block.type).toLowerCase();
      return labelEn.includes(q) || labelAr.includes(q) || typeLabel.includes(q);
    });
  }, [sourceBlocks, blockSearch]);

  const isBlockCompatible = (block: FormBlock) =>
    BLOCK_REGISTRY[block.type]?.availableIn.includes(currentStyle) ?? true;

  const selectableFilteredIds = useMemo(
    () => filteredBlocks.filter(isBlockCompatible).map((b) => b.id),
    [filteredBlocks, currentStyle]
  );

  if (!open) return null;

  const handleSelectForm = (id: string) => {
    if (id === sourceFormId) return;
    setSourceFormId(id);
    setBlockSearch("");
    setSelectedIds(new Set());
  };

  const toggleBlock = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of selectableFilteredIds) next.add(id);
      return next;
    });
  };

  const handleClear = () => {
    setSelectedIds(new Set());
  };

  const handleImport = () => {
    const orderedSelected = sourceBlocks.filter(
      (b) => selectedIds.has(b.id) && isBlockCompatible(b)
    );
    if (orderedSelected.length === 0) return;
    onImport(cloneSelectedBlocks(orderedSelected));
    onClose();
  };

  const selectedCount = sourceBlocks.filter(
    (b) => selectedIds.has(b.id) && isBlockCompatible(b)
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import questions from form"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-[10px] border border-border bg-card text-foreground"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-transparent px-5 py-3.5">
          <h2 className="text-base font-bold text-foreground">Import Questions from Form</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border bg-transparent text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-pane body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[290px_1fr]">
          {/* Left pane: Source forms */}
          <div className="flex min-h-0 flex-col border-b border-border bg-transparent md:border-b-0 md:border-e">
            <div className="shrink-0 border-b border-border p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={formSearch}
                  onChange={(e) => setFormSearch(e.target.value)}
                  placeholder="Search forms..."
                  className="h-9 w-full rounded-[10px] border border-border bg-transparent ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {formsLoading ? (
                <div className="flex items-center justify-center py-10">
                  <Spinner />
                </div>
              ) : availableForms.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                  No other forms found
                </p>
              ) : (
                availableForms.map((f) => {
                  const active = f.id === sourceFormId;
                  const title = resolveText(f.title, previewLang, "en") || f.slug;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleSelectForm(f.id)}
                      style={{
                        borderWidth: "1px",
                        borderStyle: "solid",
                        borderColor: active
                          ? "hsl(var(--primary))"
                          : "hsl(var(--border))",
                      }}
                      className={`flex w-full flex-col gap-1.5 rounded-[10px] p-3 text-start transition-colors ${
                        active
                          ? "bg-primary/10 text-foreground"
                          : "bg-transparent text-foreground hover:border-foreground/30"
                      }`}
                    >
                      <span className="break-words text-xs font-semibold leading-snug">
                        {title}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-[10px] border border-border px-1.5 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">
                          {f.presentation_style}
                        </span>
                        <span className="rounded-[10px] border border-border px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                          {f.language_mode === "both" ? "EN / AR" : f.language_mode}
                        </span>
                        <span
                          className={`ms-auto text-[11px] font-medium tabular-nums ${
                            f.block_count > 0 ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {f.block_count} {f.block_count === 1 ? "block" : "blocks"}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right pane: Source form blocks */}
          <div className="flex min-h-0 flex-col bg-transparent">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3">
              <div className="relative min-w-[160px] flex-1">
                <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={blockSearch}
                  onChange={(e) => setBlockSearch(e.target.value)}
                  placeholder="Filter questions..."
                  className="h-9 w-full rounded-[10px] border border-border bg-transparent ps-8 pe-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectableFilteredIds.length === 0}
                  onClick={handleSelectAll}
                  className="h-9 rounded-[10px] border border-border bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 disabled:opacity-50"
                >
                  Select all
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0}
                  onClick={handleClear}
                  className="h-9 rounded-[10px] border border-border bg-transparent px-3 text-xs font-semibold text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground disabled:opacity-50"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
              {!sourceFormId ? (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  Select a form to browse its questions
                </p>
              ) : detailLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Spinner />
                </div>
              ) : sourceBlocks.length === 0 ? (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  This form has no blocks yet
                </p>
              ) : filteredBlocks.length === 0 ? (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  No matching questions
                </p>
              ) : (
                filteredBlocks.map((block) => {
                  const orderIdx = sourceBlocks.findIndex((b) => b.id === block.id);
                  const compatible = isBlockCompatible(block);
                  const checked = compatible && selectedIds.has(block.id);
                  const label =
                    resolveText(block.label, previewLang, "en") ||
                    BLOCK_REGISTRY[block.type]?.label ||
                    block.type;
                  const typeLabel = BLOCK_REGISTRY[block.type]?.label || block.type;
                  const optCount = block.options?.length ?? 0;

                  return (
                    <label
                      key={block.id}
                      style={{
                        borderWidth: "1px",
                        borderStyle: "solid",
                        borderColor: checked
                          ? "hsl(var(--primary))"
                          : "hsl(var(--border))",
                      }}
                      className={`flex items-start gap-3 rounded-[10px] px-3.5 py-2.5 transition-colors ${
                        compatible
                          ? checked
                            ? "cursor-pointer bg-primary/10"
                            : "cursor-pointer bg-transparent hover:border-foreground/30"
                          : "cursor-not-allowed bg-transparent opacity-55"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!compatible}
                        onChange={() => compatible && toggleBlock(block.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#653F84]"
                      />

                      <span className="mt-0.5 w-5 shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                        {orderIdx + 1}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="break-words text-sm font-semibold text-foreground">
                            {label}
                            {block.required && <span className="ms-1 text-rose-500">*</span>}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span className="rounded-[10px] border border-border px-1.5 py-0.5 font-medium">
                            {typeLabel}
                          </span>
                          {optCount > 0 && (
                            <span className="tabular-nums">
                              {optCount} {optCount === 1 ? "option" : "options"}
                            </span>
                          )}
                          {!compatible && (
                            <span className="rounded-[10px] border border-rose-500/40 px-1.5 py-0.5 font-semibold text-rose-500">
                              Classic only
                            </span>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-transparent px-5 py-3.5">
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">
            {selectedCount} {selectedCount === 1 ? "question" : "questions"} selected
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-[10px] border border-border bg-transparent px-4 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={handleImport}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                Import {selectedCount} {selectedCount === 1 ? "question" : "questions"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
