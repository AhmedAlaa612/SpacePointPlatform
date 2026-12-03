import { useState } from "react";
import { AlertTriangle, BookOpen, Calculator, Check, ChevronLeft, ChevronRight, Lightbulb, X } from "lucide-react";

export interface FieldGuideSection {
 heading: string;
 body: string;
 equation?: string;
 example?: string;
 tip?: string;
 hazard?: string;
}

export interface FieldGuideChapter {
 key: string;
 title: string;
 stepKey?: string;
 sections: FieldGuideSection[];
}

export interface MissionFieldGuideDrawerProps {
 title: string;
 chapters: FieldGuideChapter[];
 activeStepKey?: string | null;
 open?: boolean;
 onOpenChange?: (open: boolean) => void;
 readChapters?: string[];
 onMarkChapterRead?: (chapterKey: string) => void;
}

/**
 * Persistent side-edge reference book for SpacePoint multi-step missions.
 * Strict SpacePoint Design System compliance: solid flat fills, 10px radii,
 * no gradients, no truncation, and Purple / Neutral / Green / Rose palette only.
 */
export function MissionFieldGuideDrawer({
 title,
 chapters,
 activeStepKey,
 open: controlledOpen,
 onOpenChange,
 readChapters = [],
 onMarkChapterRead,
}: MissionFieldGuideDrawerProps) {
 const [internalOpen, setInternalOpen] = useState(false);
 const open = controlledOpen ?? internalOpen;
 const setOpen = (next: boolean) => {
 setInternalOpen(next);
 onOpenChange?.(next);
 };

 const matchedChapter = chapters.find((c) => c.stepKey && c.stepKey === activeStepKey) ?? chapters[0];
 const [manualSelection, setManualSelection] = useState<{ step?: string | null; key: string } | null>(null);
 const selectedKey =
 manualSelection && manualSelection.step === activeStepKey
      ? manualSelection.key
      : matchedChapter?.key ?? "";
 const setSelectedKey = (key: string) => setManualSelection({ step: activeStepKey ?? null, key });

 const activeIdx = Math.max(0, chapters.findIndex((c) => c.key === selectedKey));
 const chapter = chapters[activeIdx] ?? chapters[0];
 const isRead = chapter ? readChapters.includes(chapter.key) : false;

 if (chapters.length === 0) return null;

 return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Open ${title}`}
        className="fixed right-3 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-1.5 px-2.5 py-3 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 border border-primary/40 shadow-md cursor-pointer transition-colors"
      >
        <BookOpen className="size-4 shrink-0" />
        <span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl] rotate-180">
 Guide
        </span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <aside
 className="w-full max-w-[680px] h-full bg-background border-l border-border flex flex-col overflow-hidden"
 onClick={(e) => e.stopPropagation()}
 aria-label={title}
          >
            <header className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 bg-card">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[10px] bg-primary/10 dark:bg-primary/15 text-primary flex items-center justify-center shrink-0">
                  <BookOpen className="size-4" />
                </div>
                <h2 className="text-base font-bold text-foreground">{title}</h2>
              </div>
              <button
 type="button"
 onClick={() => setOpen(false)}
 aria-label="Close guide"
 className="w-9 h-9 rounded-[10px] border border-border bg-background hover:bg-muted text-foreground flex items-center justify-center cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </header>

            <div className="flex flex-1 min-h-0 flex-col md:flex-row">
              <nav
 className="md:w-[210px] shrink-0 border-b md:border-b-0 md:border-r border-border bg-muted/30 p-3 flex md:flex-col gap-1.5 overflow-x-auto md:overflow-y-auto"
 aria-label="Guide chapters"
              >
                {chapters.map((ch, idx) => {
 const selected = chapter?.key === ch.key;
 const chRead = readChapters.includes(ch.key);
 return (
                    <button
 key={ch.key}
 type="button"
 onClick={() => setSelectedKey(ch.key)}
 className={`text-left px-3 py-2 rounded-[10px] text-xs font-medium flex items-start justify-between gap-2 transition-colors cursor-pointer shrink-0 md:shrink ${
 selected
                          ? "bg-primary text-primary-foreground"
                          : "bg-background hover:bg-muted text-foreground border border-border"
 }`}
                    >
                      <span className="leading-snug">
                        <span className="font-mono text-[11px] opacity-75 mr-1.5">{idx + 1}.</span>
                        {ch.title}
                      </span>
                      {chRead && (
                        <Check className={`size-3.5 shrink-0 mt-0.5 ${selected ? "text-white" : "text-emerald-500"}`} />
                      )}
                    </button>
                  );
 })}
              </nav>

              <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
                {chapter && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-primary">
 Chapter {activeIdx + 1} of {chapters.length}
                        </div>
                        <h3 className="text-xl font-bold text-foreground mt-0.5">{chapter.title}</h3>
                      </div>
                      {onMarkChapterRead && (
                        <button
 type="button"
 onClick={() => onMarkChapterRead(chapter.key)}
 className={`px-3 py-1.5 rounded-[10px] text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-colors ${
 isRead
                              ? "bg-emerald-500/15 text-emerald-500 dark:text-emerald-500 border-emerald-500/40/40"
                              : "bg-card hover:bg-muted text-foreground border-border"
 }`}
                        >
                          <Check className="size-3.5" />
                          {isRead ? "Reviewed" : "Mark Reviewed"}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col gap-5">
                      {chapter.sections.map((sec, sIdx) => (
                        <section key={sIdx} className="pb-4 border-b border-border last:border-b-0 flex flex-col gap-2.5">
                          <h4 className="text-base font-bold text-foreground">{sec.heading}</h4>
                          <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-line">{sec.body}</p>

                          {sec.equation && (
                            <div className="p-3 rounded-[10px] bg-zinc-950 text-white border border-zinc-800 font-mono text-xs flex items-start gap-2">
                              <Calculator className="size-4 text-primary shrink-0 mt-0.5" />
                              <span className="whitespace-pre-wrap">{sec.equation}</span>
                            </div>
                          )}

                          {sec.example && (
                            <div className="p-3 rounded-[10px] bg-primary/10 dark:bg-primary/15/40 border border-primary/30 text-xs text-foreground flex items-start gap-2">
                              <Lightbulb className="size-4 text-primary shrink-0 mt-0.5" />
                              <span className="leading-relaxed whitespace-pre-line">{sec.example}</span>
                            </div>
                          )}

                          {sec.tip && (
                            <div className="p-3 rounded-[10px] bg-emerald-500/15 border border-emerald-500/40/30 text-xs text-foreground">
                              {sec.tip}
                            </div>
                          )}

                          {sec.hazard && (
                            <div className="p-3 rounded-[10px] bg-destructive/15 border border-destructive/40 text-xs text-destructive dark:text-rose-200 flex items-start gap-2">
                              <AlertTriangle className="size-4 shrink-0 mt-0.5 text-destructive" />
                              <span className="leading-relaxed">{sec.hazard}</span>
                            </div>
                          )}
                        </section>
                      ))}
                    </div>

                    <footer className="pt-3 border-t border-border flex items-center justify-between gap-2">
                      <button
 type="button"
 disabled={activeIdx === 0}
 onClick={() => activeIdx > 0 && setSelectedKey(chapters[activeIdx - 1].key)}
 className="px-3 py-2 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground disabled:opacity-40 cursor-pointer flex items-center gap-1"
                      >
                        <ChevronLeft className="size-3.5" />
 Previous
                      </button>
                      <button
 type="button"
 disabled={activeIdx >= chapters.length - 1}
 onClick={() => activeIdx < chapters.length - 1 && setSelectedKey(chapters[activeIdx + 1].key)}
 className="px-3 py-2 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"
                      >
 Next
                        <ChevronRight className="size-3.5" />
                      </button>
                    </footer>
                  </>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
