import { useCallback, useEffect, useMemo, useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Download,
  Eye,
  Paperclip,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { Spinner } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { ensureAbsoluteUrl } from "@/lib/utils";
import {
  downloadFormExportApi,
  downloadSubmissionReceiptApi,
  useDeleteSubmission,
  useFormSubmissionsPaged,
} from "../api/formsApi";
import { resolveText } from "../engine/bilingual";
import { formatOptionValue } from "../engine/otherOption";
import { formatCurrencyAmount } from "../engine/payment";
import { INPUT_BLOCK_TYPES, OPTION_BLOCK_TYPES } from "../schema/registry";
import { SubmissionFormView } from "./SubmissionFormView";
import type {
  FormBlock,
  FormLang,
  FormRecord,
  PaymentComputedSummary,
  QuizComputedSummary,
} from "../schema/types";

function getPaymentSummary(
  computed: Record<string, unknown> | undefined
): PaymentComputedSummary | undefined {
  const raw = computed?.payment;
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Partial<PaymentComputedSummary>;
  if (
    typeof candidate.status !== "string" ||
    typeof candidate.amount !== "number" ||
    typeof candidate.currency !== "string"
  ) {
    return undefined;
  }
  return candidate as PaymentComputedSummary;
}

function getPaymentBadge(status: string): { className: string; label: string } {
  switch (status.toLowerCase()) {
    case "paid":
      return {
        className:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        label: "Paid",
      };
    case "pending":
      return {
        className:
          "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
        label: "Pending",
      };
    case "expired":
      return {
        className:
          "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
        label: "Expired",
      };
    case "refunded":
      return {
        className: "border-border bg-transparent text-muted-foreground",
        label: "Refunded",
      };
    default:
      return {
        className: "border-border bg-transparent text-muted-foreground",
        label: status,
      };
  }
}

function getQuizSummary(computed: Record<string, unknown> | undefined): QuizComputedSummary | undefined {
  const raw = computed?.quiz;
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Partial<QuizComputedSummary>;
  if (
    typeof candidate.score !== "number" ||
    typeof candidate.max_score !== "number" ||
    typeof candidate.percentage !== "number"
  ) {
    return undefined;
  }
  return candidate as QuizComputedSummary;
}

interface NormalizedFileRef {
  url: string;
  name: string;
  size?: number;
}

const DEFAULT_VISIBLE_COL_COUNT = 6;

function formatDuration(ms: unknown): string | null {
  const num = Number(ms);
  if (!Number.isFinite(num) || num <= 0) return null;
  const sec = Math.round(num / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

function resolveSignatureSrc(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/")) return trimmed;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/")
  ) {
    return ensureAbsoluteUrl(trimmed);
  }
  return null;
}

function parseSingleFile(entry: unknown): NormalizedFileRef | null {
  if (typeof entry === "string") {
    const trimmed = entry.trim();
    if (!trimmed) return null;
    if (
      trimmed.startsWith("http://") ||
      trimmed.startsWith("https://") ||
      trimmed.startsWith("/")
    ) {
      const parts = trimmed.split("/");
      const guess = parts[parts.length - 1] || "File";
      return { url: ensureAbsoluteUrl(trimmed), name: guess };
    }
    return null;
  }
  if (typeof entry === "object" && entry !== null) {
    const obj = entry as { url?: unknown; name?: unknown; size?: unknown };
    const rawUrl = typeof obj.url === "string" ? obj.url.trim() : "";
    if (!rawUrl) return null;
    const safeUrl = ensureAbsoluteUrl(rawUrl);
    if (!safeUrl.startsWith("http://") && !safeUrl.startsWith("https://") && !safeUrl.startsWith("/")) {
      return null;
    }
    const rawName = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "File";
    const size = typeof obj.size === "number" && Number.isFinite(obj.size) ? obj.size : undefined;
    return { url: safeUrl, name: rawName, size };
  }
  return null;
}

function parseUploadedFiles(value: unknown): NormalizedFileRef[] {
  if (Array.isArray(value)) {
    return value
      .map(parseSingleFile)
      .filter((item): item is NormalizedFileRef => item !== null);
  }
  const single = parseSingleFile(value);
  return single ? [single] : [];
}

function formatPlainValue(block: FormBlock, value: unknown, lang: FormLang): string {
  if (value === null || value === undefined || value === "") return "—";
  if (OPTION_BLOCK_TYPES.has(block.type)) {
    const map = new Map(
      block.options.map((o) => [o.id, resolveText(o.label, lang) || o.id])
    );
    if (Array.isArray(value)) {
      if (value.length === 0) return "—";
      return value.map((v) => formatOptionValue(String(v), map, lang)).join(", ");
    }
    return formatOptionValue(String(value), map, lang);
  }
  if (block.type === "toggle") {
    return value ? (lang === "ar" ? "نعم" : "Yes") : lang === "ar" ? "لا" : "No";
  }
  if (block.type === "signature") {
    return value ? (lang === "ar" ? "موقّع" : "Signed") : "—";
  }
  if (block.type === "file_upload") {
    const files = parseUploadedFiles(value);
    if (files.length > 0) return files.map((f) => f.name).join(", ");
    return "—";
  }
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : "—";
  return String(value);
}

function renderCellContent(block: FormBlock, value: unknown, lang: FormLang) {
  if (block.type === "signature") {
    if (!value) return <span className="text-muted-foreground">—</span>;
    const src = resolveSignatureSrc(value);
    return (
      <div className="inline-flex items-center gap-2">
        {src && (
          <img
            src={src}
            alt="Signature"
            className="h-7 w-16 rounded-[10px] border border-border bg-white object-contain p-0.5"
          />
        )}
        <span className="inline-flex rounded-[10px] border border-green-600/30 bg-green-500/10 px-2 py-0.5 text-xs font-semibold text-green-600">
          {lang === "ar" ? "موقّع" : "Signed"}
        </span>
      </div>
    );
  }

  if (block.type === "file_upload") {
    const files = parseUploadedFiles(value);
    if (files.length === 0) return <span className="text-muted-foreground">—</span>;
    return (
      <div className="flex flex-col gap-1">
        {files.map((file, idx) => (
          <a
            key={`${file.url}-${idx}`}
            href={file.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-start gap-1.5 text-xs font-medium text-primary hover:underline break-words"
          >
            <Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{file.name}</span>
          </a>
        ))}
      </div>
    );
  }

  const text = formatPlainValue(block, value, lang);
  if (text === "—") return <span className="text-muted-foreground">—</span>;
  return (
    <span dir={lang === "ar" ? "rtl" : "ltr"} className="break-words">
      {text}
    </span>
  );
}

export function ResponsesTab({
  form,
  previewLang,
}: {
  form: FormRecord;
  previewLang: FormLang;
}) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "completed" | "partial" | "pending_payment" | "all"
  >("completed");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exporting, setExporting] = useState<"xlsx" | "csv" | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [showLangColumn, setShowLangColumn] = useState(true);
  const [showScoreColumn, setShowScoreColumn] = useState(true);
  const [showPaymentColumn, setShowPaymentColumn] = useState(true);
  const [drawerLang, setDrawerLang] = useState<FormLang>(previewLang);

  const debouncedSearch = useDebouncedValue(search, 250);
  const { data, isLoading, isFetching } = useFormSubmissionsPaged(form.id, {
    page,
    page_size: pageSize,
    search: debouncedSearch,
    language: languageFilter || undefined,
    status_filter: statusFilter,
  });
  const deleteMutation = useDeleteSubmission(form.id);

  const inputBlocks = useMemo(
    () =>
      (form.draft_schema?.blocks ?? []).filter((b) =>
        INPUT_BLOCK_TYPES.has(b.type)
      ),
    [form.draft_schema?.blocks]
  );

  const defaultColIds = useMemo(
    () => inputBlocks.slice(0, DEFAULT_VISIBLE_COL_COUNT).map((b) => b.id),
    [inputBlocks]
  );

  const [visibleColIds, setVisibleColIds] = useState<Set<string>>(
    () => new Set(defaultColIds)
  );

  useEffect(() => {
    setVisibleColIds(new Set(defaultColIds));
    setShowLangColumn(true);
    setShowScoreColumn(true);
    setShowPaymentColumn(true);
  }, [form.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleColumns = useMemo(
    () => inputBlocks.filter((b) => visibleColIds.has(b.id)),
    [inputBlocks, visibleColIds]
  );

  // Reset bulk selection whenever the query scope changes
  useEffect(() => {
    setSelectedIds(new Set());
  }, [page, pageSize, debouncedSearch, languageFilter, form.id]);

  const items = data?.items ?? [];
  const hasScoreData = useMemo(
    () =>
      Boolean(form.settings?.quiz_enabled) ||
      items.some((sub) => Boolean(getQuizSummary(sub.computed))),
    [form.settings?.quiz_enabled, items]
  );
  const hasPaymentData = useMemo(
    () =>
      Boolean(form.settings?.payment_enabled) ||
      items.some((sub) => Boolean(getPaymentSummary(sub.computed))),
    [form.settings?.payment_enabled, items]
  );
  const showLangCol = showLangColumn;
  const showScoreCol = showScoreColumn && hasScoreData;
  const showPaymentCol = showPaymentColumn && hasPaymentData;
  const totalMetaColumns = 1 + (hasScoreData ? 1 : 0) + (hasPaymentData ? 1 : 0);
  const visibleMetaColumns =
    (showLangCol ? 1 : 0) + (showScoreCol ? 1 : 0) + (showPaymentCol ? 1 : 0);
  const selectedIndex = useMemo(
    () => (selectedId ? items.findIndex((item) => item.id === selectedId) : -1),
    [items, selectedId]
  );
  const selectedSubmission =
    selectedIndex >= 0 ? items[selectedIndex] : null;
  const selectedQuiz = selectedSubmission
    ? getQuizSummary(selectedSubmission.computed)
    : undefined;
  const selectedPayment = selectedSubmission
    ? getPaymentSummary(selectedSubmission.computed)
    : undefined;

  useEffect(() => {
    if (!selectedSubmission) return;
    setDrawerLang(
      selectedSubmission.submitted_language === "ar" ? "ar" : "en"
    );
  }, [selectedSubmission?.id, selectedSubmission?.submitted_language]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close drawer if selected row disappears from current page
  useEffect(() => {
    if (selectedId && !isFetching && !selectedSubmission) {
      setSelectedId(null);
    }
  }, [selectedId, isFetching, selectedSubmission]);

  const handlePrev = useCallback(() => {
    if (selectedIndex > 0) {
      setSelectedId(items[selectedIndex - 1].id);
    }
  }, [items, selectedIndex]);

  const handleNext = useCallback(() => {
    if (selectedIndex >= 0 && selectedIndex < items.length - 1) {
      setSelectedId(items[selectedIndex + 1].id);
    }
  }, [items, selectedIndex]);

  // Keyboard navigation for submission detail drawer
  useEffect(() => {
    if (!selectedSubmission) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedId(null);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        handlePrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedSubmission, handlePrev, handleNext]);

  const allVisibleSelected =
    items.length > 0 && items.every((row) => selectedIds.has(row.id));
  const someVisibleSelected =
    !allVisibleSelected && items.some((row) => selectedIds.has(row.id));

  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const row of items) next.delete(row.id);
      } else {
        for (const row of items) next.add(row.id);
      }
      return next;
    });
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleColumn = (id: string) => {
    setVisibleColIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const label = ids.length === 1 ? "submission" : "submissions";
    if (!window.confirm(`Delete ${ids.length} selected ${label} permanently?`)) {
      return;
    }

    setBulkDeleting(true);
    try {
      const results = await Promise.allSettled(
        ids.map((id) => deleteMutation.mutateAsync(id))
      );
      const deletedCount = results.filter((r) => r.status === "fulfilled").length;
      const failedCount = results.length - deletedCount;

      if (deletedCount > 0) {
        toast.success(
          `${deletedCount} ${deletedCount === 1 ? "submission" : "submissions"} deleted`
        );
      }
      if (failedCount > 0) {
        toast.error(
          `Failed to delete ${failedCount} ${failedCount === 1 ? "submission" : "submissions"}`
        );
      }
      if (selectedId && ids.includes(selectedId)) {
        setSelectedId(null);
      }
      setSelectedIds(new Set());
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleExport = async (format: "xlsx" | "csv") => {
    setExporting(format);
    try {
      await downloadFormExportApi(form.id, form.slug, format, previewLang);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async (submissionId: string) => {
    setDownloadingPdf(true);
    try {
      await downloadSubmissionReceiptApi(form.id, submissionId, form.slug, previewLang);
    } catch {
      toast.error("Failed to download PDF receipt");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const contentDir = previewLang === "ar" ? "rtl" : "ltr";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-6 py-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search answers..."
              aria-label="Search answers"
              className="h-10 w-64 rounded-[10px] border border-border bg-card ps-9 pe-3 text-sm text-foreground outline-none focus:border-primary"
            />
          </div>

          <div className="w-44">
            <SearchableSelect
              value={languageFilter}
              onChange={(v) => {
                setLanguageFilter(v);
                setPage(1);
              }}
              className="w-full"
              options={[
                { value: "", label: "All languages" },
                { value: "en", label: "English" },
                { value: "ar", label: "Arabic" },
              ]}
              placeholder="All languages"
              ariaLabel="Filter by language"
            />
          </div>

          <div className="w-44">
            <SearchableSelect
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(
                  v as "completed" | "partial" | "pending_payment" | "all"
                );
                setPage(1);
              }}
              className="w-full"
              options={[
                { value: "completed", label: "Completed" },
                { value: "partial", label: "Partial drafts" },
                { value: "pending_payment", label: "Pending payment" },
                { value: "all", label: "All responses" },
              ]}
              placeholder="Completed"
              ariaLabel="Filter by status"
            />
          </div>

          <PopoverPrimitive.Root open={columnsOpen} onOpenChange={setColumnsOpen}>
            <PopoverPrimitive.Trigger asChild>
              <button
                type="button"
                aria-label="Toggle visible columns"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-3.5 text-sm font-medium text-foreground transition-colors hover:border-foreground/30"
              >
                <Columns3 className="h-4 w-4 text-muted-foreground" />
                <span>Columns</span>
                <span className="rounded-[10px] border border-border px-1.5 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  {visibleColumns.length + visibleMetaColumns}/
                  {inputBlocks.length + totalMetaColumns}
                </span>
              </button>
            </PopoverPrimitive.Trigger>
            <PopoverPrimitive.Portal>
              <PopoverPrimitive.Content
                align="start"
                sideOffset={6}
                className="z-50 flex max-h-96 w-80 flex-col rounded-[10px] border border-border bg-card p-3 text-foreground"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-border pb-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Columns
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleColIds(
                          new Set(inputBlocks.map((b) => b.id))
                        );
                        setShowLangColumn(true);
                        setShowScoreColumn(true);
                        setShowPaymentColumn(true);
                      }}
                      className="rounded-[10px] border border-border bg-transparent px-2 py-1 text-xs font-medium text-foreground transition-colors hover:border-foreground/30"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleColIds(new Set(defaultColIds));
                        setShowLangColumn(true);
                        setShowScoreColumn(true);
                        setShowPaymentColumn(true);
                      }}
                      className="rounded-[10px] border border-border bg-transparent px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="mb-2 space-y-0.5 border-b border-border pb-2">
                  <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Response info
                  </div>
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-sm transition-colors hover:bg-secondary/60">
                    <input
                      type="checkbox"
                      checked={showLangColumn}
                      onChange={() => setShowLangColumn((v) => !v)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary"
                    />
                    <span className="break-words text-xs font-medium text-foreground">
                      Language
                    </span>
                  </label>
                  {hasScoreData && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-sm transition-colors hover:bg-secondary/60">
                      <input
                        type="checkbox"
                        checked={showScoreColumn}
                        onChange={() => setShowScoreColumn((v) => !v)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary"
                      />
                      <span className="break-words text-xs font-medium text-foreground">
                        Score
                      </span>
                    </label>
                  )}
                  {hasPaymentData && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-sm transition-colors hover:bg-secondary/60">
                      <input
                        type="checkbox"
                        checked={showPaymentColumn}
                        onChange={() => setShowPaymentColumn((v) => !v)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary"
                      />
                      <span className="break-words text-xs font-medium text-foreground">
                        Payment
                      </span>
                    </label>
                  )}
                </div>

                {inputBlocks.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    No input fields
                  </p>
                ) : (
                  <div className="flex-1 space-y-1 overflow-y-auto pe-1">
                    {inputBlocks.map((block) => {
                      const checked = visibleColIds.has(block.id);
                      const label =
                        resolveText(block.label, previewLang) ||
                        block.key ||
                        block.id;
                      return (
                        <label
                          key={block.id}
                          className="flex cursor-pointer items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-sm transition-colors hover:bg-secondary/60"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleColumn(block.id)}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary"
                          />
                          <span
                            dir={contentDir}
                            className="break-words text-xs font-medium text-foreground"
                          >
                            {label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </PopoverPrimitive.Content>
            </PopoverPrimitive.Portal>
          </PopoverPrimitive.Root>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport("csv")}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{exporting === "csv" ? "Exporting..." : "CSV"}</span>
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport("xlsx")}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-affair px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{exporting === "xlsx" ? "Exporting..." : "Excel (.xlsx)"}</span>
          </button>
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-primary/40 bg-primary/10 px-4 py-2.5">
          <span className="text-sm font-semibold tabular-nums text-foreground">
            {selectedIds.size} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bulkDeleting}
              onClick={() => setSelectedIds(new Set())}
              className="inline-flex h-8 items-center rounded-[10px] border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-50"
            >
              Clear selection
            </button>
            <button
              type="button"
              disabled={bulkDeleting}
              onClick={handleBulkDelete}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-rose-500 bg-rose-500 px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{bulkDeleting ? "Deleting..." : "Delete selected"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Sheet Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Spinner />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
          <p className="text-base font-semibold text-foreground">
            No submissions yet
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
          <table className="w-full min-w-[680px] border-collapse text-start text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="sticky start-0 z-20 min-w-[220px] border-e border-border bg-secondary px-4 py-3 text-start">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = someVisibleSelected;
                      }}
                      onChange={toggleAllVisible}
                      aria-label="Select all visible submissions"
                      className="h-4 w-4 shrink-0 rounded accent-primary"
                    />
                    <span>Submitted</span>
                  </div>
                </th>
                {showLangCol && (
                  <th className="px-3 py-3 text-start">Lang</th>
                )}
                {showScoreCol && (
                  <th className="min-w-[140px] px-3 py-3 text-start">Score</th>
                )}
                {showPaymentCol && (
                  <th className="min-w-[160px] px-3 py-3 text-start">Payment</th>
                )}
                {visibleColumns.map((col) => (
                  <th
                    key={col.id}
                    dir={contentDir}
                    className="min-w-[160px] max-w-[300px] px-4 py-3 text-start break-words"
                  >
                    {resolveText(col.label, previewLang) || col.key || col.id}
                  </th>
                ))}
                <th className="px-4 py-3 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((sub) => {
                const isSelected = selectedIds.has(sub.id);
                const isActiveDrawerRow = selectedId === sub.id;
                return (
                  <tr
                    key={sub.id}
                    className={
                      isActiveDrawerRow
                        ? "bg-primary/5"
                        : isSelected
                          ? "bg-secondary/40"
                          : "transition-colors hover:bg-secondary/30"
                    }
                  >
                    <td className="sticky start-0 z-10 border-e border-border bg-card px-4 py-3 align-top">
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(sub.id)}
                          aria-label={`Select submission from ${new Date(sub.submitted_at).toLocaleString()}`}
                          className="h-4 w-4 shrink-0 rounded accent-primary"
                        />
                        <div className="flex flex-col gap-1">
                          <span className="whitespace-nowrap text-xs font-medium tabular-nums text-foreground">
                            {new Date(sub.submitted_at).toLocaleString()}
                          </span>
                          {sub.status === "partial" && (
                            <span className="inline-flex w-fit rounded-[10px] border border-border bg-transparent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                              Partial
                            </span>
                          )}
                          {sub.status === "pending_payment" && (
                            <span className="inline-flex w-fit rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                              Pending payment
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    {showLangCol && (
                      <td className="px-3 py-3 align-top">
                        <span className="inline-flex rounded-[10px] border border-border bg-transparent px-2 py-0.5 text-xs font-semibold uppercase text-foreground">
                          {sub.submitted_language}
                        </span>
                      </td>
                    )}
                    {showScoreCol && (() => {
                      const quiz = getQuizSummary(sub.computed);
                      return (
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          {quiz ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold tabular-nums text-foreground">
                                {quiz.score} / {quiz.max_score} ({quiz.percentage}%)
                              </span>
                              {quiz.passed !== null && (
                                <span
                                  className={
                                    quiz.passed
                                      ? "text-[11px] font-semibold text-green-600"
                                      : "text-[11px] font-semibold text-rose-500"
                                  }
                                >
                                  {quiz.passed ? "Passed" : "Not Passed"}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      );
                    })()}
                    {showPaymentCol && (() => {
                      const pay = getPaymentSummary(sub.computed);
                      if (!pay) {
                        return (
                          <td className="whitespace-nowrap px-3 py-3 align-top">
                            <span className="text-muted-foreground">—</span>
                          </td>
                        );
                      }
                      const badge = getPaymentBadge(pay.status);
                      return (
                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <div className="inline-flex items-center gap-2">
                            <span
                              className={`inline-flex rounded-[10px] border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-foreground">
                              {formatCurrencyAmount(pay.amount, pay.currency)}
                            </span>
                          </div>
                        </td>
                      );
                    })()}
                    {visibleColumns.map((col) => (
                      <td
                        key={col.id}
                        className="min-w-[160px] max-w-[300px] px-4 py-3 align-top text-foreground break-words"
                      >
                        {renderCellContent(col, sub.answers[col.id], previewLang)}
                      </td>
                    ))}
                    <td className="whitespace-nowrap px-4 py-3 align-top">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedId(sub.id)}
                          aria-label="Inspect submission"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-foreground transition-colors hover:border-foreground/30"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              !window.confirm("Delete this submission permanently?")
                            ) {
                              return;
                            }
                            deleteMutation.mutate(sub.id, {
                              onSuccess: () => {
                                toast.success("Submission deleted");
                                if (selectedId === sub.id) setSelectedId(null);
                                setSelectedIds((prev) => {
                                  if (!prev.has(sub.id)) return prev;
                                  const next = new Set(prev);
                                  next.delete(sub.id);
                                  return next;
                                });
                              },
                            });
                          }}
                          aria-label="Delete submission"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-rose-500 transition-colors hover:border-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <PaginationBar
          page={data.page}
          pageSize={data.page_size}
          total={data.total}
          totalPages={data.total_pages}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          itemLabel="submissions"
          isFetching={isFetching}
        />
      )}

      {/* Slide-over submission detail drawer */}
      {selectedSubmission && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          onClick={() => setSelectedId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Submission Detail"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-2xl flex-col border-s border-border bg-background"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-foreground">
                  Submission Detail
                </h3>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums text-muted-foreground">
                  <span>
                    {new Date(selectedSubmission.submitted_at).toLocaleString()}
                  </span>
                  {formatDuration(selectedSubmission.metadata?.duration_ms) && (
                    <span className="inline-flex items-center gap-1 rounded-[10px] border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground">
                      <Clock className="h-3 w-3 text-muted-foreground" />
                      <span>
                        Time taken{" "}
                        {formatDuration(selectedSubmission.metadata?.duration_ms)}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={() => handleDownloadPdf(selectedSubmission.id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{downloadingPdf ? "Downloading..." : "Download PDF"}</span>
                </button>

                <span className="inline-flex rounded-[10px] border border-border bg-transparent px-2.5 py-1 text-xs font-semibold tabular-nums text-muted-foreground">
                  Row {selectedIndex + 1} / {items.length}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={selectedIndex <= 0}
                    onClick={handlePrev}
                    aria-label="Previous submission"
                    className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-border bg-transparent px-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedIndex < 0 || selectedIndex >= items.length - 1}
                    onClick={handleNext}
                    aria-label="Next submission"
                    className="inline-flex h-8 items-center gap-1 rounded-[10px] border border-border bg-transparent px-2 text-xs font-medium text-foreground transition-colors hover:border-foreground/30 disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Close"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-border bg-transparent text-foreground transition-colors hover:border-foreground/30"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {selectedQuiz && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-4 py-3.5">
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Score
                    </div>
                    <div className="flex items-baseline gap-2.5 tabular-nums">
                      <span className="text-2xl font-bold text-foreground">
                        {selectedQuiz.score} / {selectedQuiz.max_score}
                      </span>
                      <span className="text-sm font-semibold text-primary">
                        {selectedQuiz.percentage}%
                      </span>
                    </div>
                  </div>
                  {selectedQuiz.passed !== null && (
                    <span
                      className={
                        selectedQuiz.passed
                          ? "inline-flex rounded-[10px] border border-green-600/30 bg-green-500/10 px-3 py-1 text-xs font-semibold text-green-600"
                          : "inline-flex rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-500"
                      }
                    >
                      {selectedQuiz.passed ? "Passed" : "Not Passed"}
                    </span>
                  )}
                </div>
              )}

              {selectedPayment && (() => {
                const badge = getPaymentBadge(selectedPayment.status);
                return (
                  <div className="space-y-3 rounded-[10px] border border-border bg-card px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Payment
                      </span>
                      <span
                        className={`inline-flex rounded-[10px] border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Amount
                        </div>
                        <div className="font-bold tabular-nums text-foreground">
                          {formatCurrencyAmount(selectedPayment.amount, selectedPayment.currency)}
                        </div>
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Currency
                        </div>
                        <div className="font-semibold uppercase text-foreground">
                          {selectedPayment.currency}
                        </div>
                      </div>
                    </div>
                    {((typeof selectedPayment.tax_amount === "number" &&
                      selectedPayment.tax_amount > 0) ||
                      selectedPayment.tax_mode === "stripe_automatic") && (
                      <div className="space-y-0.5 border-t border-border pt-2.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          {selectedPayment.tax_mode === "stripe_automatic"
                            ? "Tax"
                            : selectedPayment.tax_mode === "inclusive"
                              ? `Includes ${selectedPayment.tax_label || "VAT"}${selectedPayment.tax_rate != null ? ` (${selectedPayment.tax_rate}%)` : ""}`
                              : `${selectedPayment.tax_label || "VAT"}${selectedPayment.tax_rate != null ? ` (${selectedPayment.tax_rate}%)` : ""}`}
                        </div>
                        <div className="text-xs font-semibold tabular-nums text-foreground">
                          {selectedPayment.tax_mode === "stripe_automatic"
                            ? "Calculated by Stripe at checkout"
                            : formatCurrencyAmount(
                                Number(selectedPayment.tax_amount || 0),
                                selectedPayment.currency
                              )}
                        </div>
                      </div>
                    )}
                    {selectedPayment.payment_intent_id && (
                      <div className="space-y-0.5 border-t border-border pt-2.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Payment Reference
                        </div>
                        <div className="break-all font-mono text-xs text-foreground">
                          {selectedPayment.payment_intent_id}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="overflow-hidden rounded-[10px] border border-border">
                <SubmissionFormView
                  form={form}
                  submission={selectedSubmission}
                  lang={drawerLang}
                  onLangChange={setDrawerLang}
                />
              </div>

              {Boolean(
                selectedSubmission.metadata?.utm_source ||
                  selectedSubmission.metadata?.utm_medium
              ) && (
                <div className="flex flex-wrap gap-2">
                  {selectedSubmission.metadata?.utm_source ? (
                    <span className="rounded-[10px] border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
                      Source: {String(selectedSubmission.metadata.utm_source)}
                    </span>
                  ) : null}
                  {selectedSubmission.metadata?.utm_medium ? (
                    <span className="rounded-[10px] border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
                      Medium: {String(selectedSubmission.metadata.utm_medium)}
                    </span>
                  ) : null}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-border px-6 py-3.5">
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm("Delete this submission permanently?")) {
                    return;
                  }
                  const deletingId = selectedSubmission.id;
                  deleteMutation.mutate(deletingId, {
                    onSuccess: () => {
                      toast.success("Submission deleted");
                      setSelectedId(null);
                    },
                  });
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-3 text-xs font-semibold text-rose-500 transition-colors hover:border-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete submission</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex h-9 items-center rounded-[10px] border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
