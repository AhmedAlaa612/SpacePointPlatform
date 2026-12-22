import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, ChevronRight, Layers, X } from "lucide-react";
import type { NebulaEmbedBook } from "@/types/nebula";

export interface BookPickerSelection {
  book_id: string;
  book_title: string;
  chapter_key: string;
  chapter_title: string;
  spreads: Array<{ spread: string; title_en: string; title_ar?: string | null }>;
}

interface Props {
  open: boolean;
  books: NebulaEmbedBook[];
  initialBookId?: string;
  initialChapterKey?: string;
  initialSpreads?: Array<{ spread: string; title_en: string; title_ar?: string | null }>;
  onClose: () => void;
  onConfirm: (selection: BookPickerSelection) => void;
}

export function BookPickerModal({
  open,
  books,
  initialBookId,
  initialChapterKey,
  initialSpreads,
  onClose,
  onConfirm,
}: Props) {
  const [selectedBookId, setSelectedBookId] = useState<string>("");
  const [activeChapterKey, setActiveChapterKey] = useState<string>("");
  const [selectedSpreads, setSelectedSpreads] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    const book = books.find((b) => b.id === initialBookId) ?? books[0];
    setSelectedBookId(book?.id ?? "");
    const ch =
      book?.chapters.find((c) => c.key === initialChapterKey) ?? book?.chapters[0];
    setActiveChapterKey(ch?.key ?? "");
    if (initialSpreads && initialSpreads.length > 0) {
      setSelectedSpreads(new Set(initialSpreads.map((s) => s.spread).filter(Boolean)));
    } else if (ch?.spreads?.length) {
      setSelectedSpreads(new Set(ch.spreads.map((s) => s.spread).filter(Boolean)));
    } else {
      setSelectedSpreads(new Set());
    }
  }, [open, books, initialBookId, initialChapterKey, initialSpreads]);

  const activeBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? books[0] ?? null,
    [books, selectedBookId],
  );

  const activeChapter = useMemo(
    () =>
      activeBook?.chapters.find((c) => c.key === activeChapterKey) ??
      activeBook?.chapters[0] ??
      null,
    [activeBook, activeChapterKey],
  );

  const orderedSelectedSpreads = useMemo(() => {
    if (!activeBook) return [];
    const list: Array<{ spread: string; title_en: string; title_ar?: string | null; chapterKey: string; chapterTitle: string }> = [];
    const seen = new Set<string>();
    for (const ch of activeBook.chapters) {
      for (const sp of ch.spreads) {
        if (sp.spread && selectedSpreads.has(sp.spread) && !seen.has(sp.spread)) {
          seen.add(sp.spread);
          list.push({
            spread: sp.spread,
            title_en: sp.title_en,
            title_ar: sp.title_ar,
            chapterKey: ch.key,
            chapterTitle: ch.title_en,
          });
        }
      }
    }
    return list;
  }, [activeBook, selectedSpreads]);

  if (!open) return null;

  const handleSelectBook = (book: NebulaEmbedBook) => {
    setSelectedBookId(book.id);
    const firstCh = book.chapters[0];
    setActiveChapterKey(firstCh?.key ?? "");
    setSelectedSpreads(
      new Set((firstCh?.spreads ?? []).map((s) => s.spread).filter(Boolean)),
    );
  };

  const toggleChapterAll = (chKey: string) => {
    const ch = activeBook?.chapters.find((c) => c.key === chKey);
    if (!ch) return;
    const chSpreads = ch.spreads.map((s) => s.spread).filter(Boolean);
    const allSelected = chSpreads.length > 0 && chSpreads.every((sp) => selectedSpreads.has(sp));
    setSelectedSpreads((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        chSpreads.forEach((sp) => next.delete(sp));
      } else {
        chSpreads.forEach((sp) => next.add(sp));
      }
      return next;
    });
  };

  const toggleSpread = (spread: string) => {
    setSelectedSpreads((prev) => {
      const next = new Set(prev);
      if (next.has(spread)) next.delete(spread);
      else next.add(spread);
      return next;
    });
  };

  const handleConfirm = () => {
    if (!activeBook) return;
    const firstMatch = orderedSelectedSpreads[0];
    const ch =
      activeBook.chapters.find((c) => c.key === firstMatch?.chapterKey) ??
      activeChapter ??
      activeBook.chapters[0];
    onConfirm({
      book_id: activeBook.id,
      book_title: activeBook.title,
      chapter_key: ch?.key ?? "",
      chapter_title: ch?.title_en ?? activeBook.title,
      spreads: orderedSelectedSpreads.map(({ spread, title_en, title_ar }) => ({
        spread,
        title_en,
        title_ar,
      })),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[78vh] max-h-[640px] rounded-[12px] bg-card border border-border flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-border flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-primary" />
            <div>
              <h2 className="text-sm font-semibold">Add Book / Chapter / Lessons</h2>
              <p className="text-[11px] text-muted-foreground">
                Pick a book, browse chapters, and multi-select chapters, lessons, or pages
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] hover:bg-secondary"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Column Picker */}
        {books.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground p-6">
            No published books available for your account.
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
            {/* Column 1: Books */}
            <div className="flex flex-col min-h-0">
              <div className="px-3 py-2 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-secondary/40">
                1. Books ({books.length})
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {books.map((b) => {
                  const active = b.id === activeBook?.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleSelectBook(b)}
                      className={`w-full text-left px-3 py-2.5 rounded-[10px] text-xs flex items-center justify-between gap-2 ${
                        active
                          ? "bg-affair text-white font-semibold"
                          : "hover:bg-secondary text-foreground"
                      }`}
                    >
                      <span className="truncate">{b.title}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Column 2: Chapters */}
            <div className="flex flex-col min-h-0">
              <div className="px-3 py-2 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-muted-foreground bg-secondary/40">
                2. Chapters ({activeBook?.chapters.length ?? 0})
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {(activeBook?.chapters ?? []).map((ch) => {
                  const active = ch.key === activeChapter?.key;
                  const chSpreads = ch.spreads.map((s) => s.spread).filter(Boolean);
                  const selectedInCh = chSpreads.filter((sp) => selectedSpreads.has(sp)).length;
                  const allInCh = chSpreads.length > 0 && selectedInCh === chSpreads.length;
                  return (
                    <div
                      key={ch.key}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-[10px] text-xs ${
                        active ? "bg-secondary font-semibold" : "hover:bg-secondary/60"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleChapterAll(ch.key)}
                        title="Select entire chapter"
                        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${
                          allInCh
                            ? "bg-affair border-affair text-white"
                            : selectedInCh > 0
                              ? "bg-primary/25 border-primary text-primary"
                              : "border-border bg-background"
                        }`}
                      >
                        {(allInCh || selectedInCh > 0) && <Check className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveChapterKey(ch.key)}
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-2"
                      >
                        <span className="truncate">{ch.title_en}</span>
                        {chSpreads.length > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-muted-foreground shrink-0">
                            {selectedInCh}/{chSpreads.length}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Column 3: Lessons & Pages (Multi-select) */}
            <div className="flex flex-col min-h-0">
              <div className="px-3 py-2 border-b border-border flex items-center justify-between bg-secondary/40">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  3. Lessons / Pages
                </span>
                {activeChapter && activeChapter.spreads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleChapterAll(activeChapter.key)}
                    className="text-[11px] text-primary font-medium hover:underline"
                  >
                    Toggle all
                  </button>
                )}
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {(activeChapter?.spreads ?? []).length === 0 ? (
                  <div className="p-4 text-xs text-muted-foreground text-center">
                    No lessons listed in this chapter. You can still insert the chapter link.
                  </div>
                ) : (
                  (activeChapter?.spreads ?? []).map((sp, i) => {
                    const checked = selectedSpreads.has(sp.spread);
                    return (
                      <button
                        key={`${sp.spread}-${i}`}
                        type="button"
                        onClick={() => toggleSpread(sp.spread)}
                        className={`w-full text-left px-2.5 py-2 rounded-[10px] text-xs flex items-center gap-2.5 ${
                          checked ? "bg-primary/15 text-foreground font-medium" : "hover:bg-secondary/60"
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 ${
                            checked
                              ? "bg-affair border-affair text-white"
                              : "border-border bg-background"
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="truncate">{sp.title_en}</div>
                          {sp.spread && (
                            <div className="text-[10px] font-mono text-muted-foreground truncate">
                              {sp.spread}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border bg-secondary/20 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Layers className="w-4 h-4 text-primary shrink-0" />
            <span>
              {orderedSelectedSpreads.length > 0
                ? `${orderedSelectedSpreads.length} lesson${orderedSelectedSpreads.length === 1 ? "" : "s"} / page${orderedSelectedSpreads.length === 1 ? "" : "s"} selected`
                : activeChapter
                  ? `Chapter: ${activeChapter.title_en}`
                  : "Pick a book"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3 rounded-[10px] border border-border bg-background text-xs font-medium hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!activeBook}
              onClick={handleConfirm}
              className="h-9 px-4 rounded-[10px] bg-affair text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40"
            >
              Insert Book Slide
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
