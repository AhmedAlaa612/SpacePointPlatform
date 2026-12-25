import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, X, XCircle } from "lucide-react";
import rawGuides from "./orbitGuidesCatalog.json";

export type OrbitGuideId =
  | "adaptive"
  | "circuit"
  | "build"
  | "ground"
  | "daily"
  | "orbit"
  | "power"
  | "link"
  | "rocket"
  | "eo"
  | "thermal"
  | "attitude"
  | "data"
  | "circuit2";

interface BloomLevel {
  id: string;
  name: string;
  verb: string;
}

export interface OrbitGuideEntry {
  title: string;
  idea: string;
  concepts: string[];
  bloom: Record<string, string>;
  example: {
    setup: string;
    question: string;
    options: string[];
    correct: number;
    explain: string;
  };
  activity: string[];
  book: string;
}

interface GuidesCatalog {
  bloomLevels: BloomLevel[];
  guides: Record<OrbitGuideId, OrbitGuideEntry>;
}

export const ORBIT_GUIDES = rawGuides as GuidesCatalog;

const STEP_LABELS = ["The idea", "Thinking skills", "Try an example", "Your activity"] as const;

function GuideIdea({ guide }: { guide: OrbitGuideEntry }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-base leading-7 text-[var(--orbit-ink)]">{guide.idea}</p>
      <div className="flex flex-col gap-2.5 rounded-[1.5rem] bg-[var(--orbit-card-high)] p-5">
        <span className="font-display text-sm font-bold text-[var(--orbit-ink)]">Key concepts</span>
        <ul className="flex flex-col gap-2">
          {guide.concepts.map((concept, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-sm leading-6 text-[var(--orbit-ink)]">
              <Check className="mt-1 size-4 shrink-0 text-[var(--orbit-primary)]" />
              <span>{concept}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-[var(--orbit-subtle)]">{guide.book}</p>
    </div>
  );
}

function GuideBloom({ guide }: { guide: OrbitGuideEntry }) {
  const levelsReversed = [...ORBIT_GUIDES.bloomLevels].reverse();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm leading-6 text-[var(--orbit-muted)]">
        Bloom&apos;s taxonomy sorts thinking from recalling facts up to creating something new. Highlighted: what this activity trains.
      </p>
      <div className="flex flex-col items-center gap-1.5">
        <span className="self-end text-[11px] font-bold uppercase tracking-wider text-[var(--orbit-subtle)]">
          higher order ↑
        </span>
        {levelsReversed.map((lvl, idx) => {
          const desc = guide.bloom[lvl.id];
          const widthPct = 58 + idx * 8.4;
          return (
            <div
              key={lvl.id}
              style={{ width: `${widthPct}%` }}
              className={`rounded-xl px-4 py-2.5 transition-colors ${
                desc
                  ? "bg-[var(--orbit-primary)] text-white"
                  : "bg-[var(--orbit-card-high)] text-[var(--orbit-muted)]"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-sm font-bold">{lvl.name}</span>
                <span className={`text-[11px] ${desc ? "text-white/85" : "text-[var(--orbit-subtle)]"}`}>
                  {lvl.verb}
                </span>
              </div>
              {desc && (
                <p className="mt-1 text-xs leading-5 text-white/95">
                  <strong>Here:</strong> {desc}
                </p>
              )}
            </div>
          );
        })}
        <span className="self-start text-[11px] font-bold uppercase tracking-wider text-[var(--orbit-subtle)]">
          ↓ lower order
        </span>
      </div>
    </div>
  );
}

function GuideExample({ guide }: { guide: OrbitGuideEntry }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const ex = guide.example;
  const isRight = picked === ex.correct;

  return (
    <div className="flex flex-col gap-3.5">
      <p className="rounded-[1.5rem] bg-[var(--orbit-card-high)] p-4 text-sm leading-6 text-[var(--orbit-ink)]">
        {ex.setup}
      </p>
      <h3 className="font-display text-lg font-extrabold text-[var(--orbit-ink)]">{ex.question}</h3>
      <div className="flex flex-col gap-2">
        {ex.options.map((opt, idx) => {
          const isSelected = picked === idx;
          const showRight = checked && idx === ex.correct;
          const showWrong = checked && isSelected && !isRight;
          return (
            <button
              key={idx}
              type="button"
              disabled={checked}
              onClick={() => setPicked(idx)}
              className={`cursor-pointer rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors ${
                showRight
                  ? "bg-[var(--orbit-success-soft)] text-[var(--orbit-ink)] ring-2 ring-[var(--orbit-success)]"
                  : showWrong
                    ? "bg-[var(--orbit-error-soft)] text-[var(--orbit-ink)] ring-2 ring-[var(--orbit-error)]"
                    : isSelected
                      ? "bg-[var(--orbit-primary-soft)] text-[var(--orbit-ink)] ring-2 ring-[var(--orbit-primary)]"
                      : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] hover:brightness-95"
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
      {checked ? (
        <div
          aria-live="polite"
          className={`flex items-start gap-2.5 rounded-2xl px-4 py-3.5 text-sm leading-6 ${
            isRight ? "bg-[var(--orbit-success-soft)]" : "bg-[var(--orbit-error-soft)]"
          }`}
        >
          {isRight ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--orbit-success)]" />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0 text-[var(--orbit-error)]" />
          )}
          <p className="text-[var(--orbit-ink)]">
            <strong>{isRight ? "Right!" : "Not quite."}</strong> {ex.explain}
          </p>
        </div>
      ) : (
        <button
          type="button"
          disabled={picked === null}
          onClick={() => setChecked(true)}
          className="cursor-pointer self-start rounded-[2rem] bg-[var(--orbit-card-high)] px-5 py-2.5 font-display text-sm font-bold text-[var(--orbit-ink)] transition hover:brightness-95 disabled:opacity-40"
        >
          Check
        </button>
      )}
    </div>
  );
}

function GuideActivitySteps({ guide }: { guide: OrbitGuideEntry }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {guide.activity.map((item, idx) => (
        <li key={idx} className="flex items-start gap-3 rounded-2xl bg-[var(--orbit-card-high)] p-3.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-[999px] bg-[var(--orbit-primary)] px-0 font-display text-sm font-bold text-white">
            {idx + 1}
          </span>
          <span className="pt-0.5 text-sm leading-6 text-[var(--orbit-ink)]">{item}</span>
        </li>
      ))}
    </ol>
  );
}

export function OrbitGamesLabGuide({
  guideId,
  headerTitle,
  onBackToGrid,
  children,
}: {
  guideId: OrbitGuideId;
  headerTitle: string;
  onBackToGrid: () => void;
  children: ReactNode;
}) {
  const guide = ORBIT_GUIDES.guides[guideId];
  const [introOpen, setIntroOpen] = useState(true);
  const [step, setStep] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    setIntroOpen(true);
    setStep(0);
    setSheetOpen(false);
  }, [guideId]);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-4">
      {/* Top Activity Bar: Close to Grid, Title, Persistent Guide Pill */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBackToGrid}
          aria-label="Back to Games"
          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[999px] bg-[var(--orbit-card)] px-0 text-[var(--orbit-muted)] transition-colors hover:bg-[var(--orbit-card-high)] hover:text-[var(--orbit-ink)]"
        >
          <X className="size-5" />
        </button>
        <h2 className="flex-1 truncate font-display text-lg font-extrabold text-[var(--orbit-ink)]">
          {headerTitle}
        </h2>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[2rem] bg-[var(--orbit-primary-soft)] px-4 py-2 font-display text-xs font-bold text-[var(--orbit-primary)] transition hover:brightness-95"
        >
          <BookOpen className="size-4" />
          <span>Guide</span>
        </button>
      </div>

      {introOpen ? (
        <div className="mx-auto flex w-full max-w-[700px] flex-col gap-6 rounded-[2rem] bg-[var(--orbit-card)] p-6 sm:p-8">
          {/* 4-Stage Progress Bar */}
          <div className="flex items-center gap-2" aria-label={`${step + 1} / 4`}>
            {STEP_LABELS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx)}
                className="flex flex-1 cursor-pointer flex-col gap-1.5 text-left"
              >
                <span
                  className={`h-1.5 w-full rounded-[999px] px-0 transition-colors ${
                    idx <= step ? "bg-[var(--orbit-primary)]" : "bg-[var(--orbit-card-high)]"
                  }`}
                />
                <span
                  className={`text-[11px] font-semibold ${
                    idx === step ? "text-[var(--orbit-primary)]" : "text-[var(--orbit-subtle)]"
                  }`}
                >
                  {label}
                </span>
              </button>
            ))}
          </div>

          <h3 className="font-display text-2xl font-extrabold leading-8 text-[var(--orbit-ink)]">
            {step === 0 ? guide.title : STEP_LABELS[step]}
          </h3>

          {step === 0 && <GuideIdea guide={guide} />}
          {step === 1 && <GuideBloom guide={guide} />}
          {step === 2 && <GuideExample guide={guide} />}
          {step === 3 && <GuideActivitySteps guide={guide} />}

          <div className="mt-2 flex flex-col gap-3">
            {step < 3 ? (
              <div className="flex gap-3">
                {step > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep((s) => s - 1)}
                    className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-[2rem] bg-[var(--orbit-card-high)] px-5 font-display text-sm font-bold text-[var(--orbit-ink)] transition hover:brightness-95"
                  >
                    <ArrowLeft className="size-4" />
                    <span>Back</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[2rem] bg-[var(--orbit-primary)] px-6 font-display text-sm font-bold text-white shadow-[inset_0_-3px_0_0_rgba(0,0,0,0.22)] transition hover:brightness-110"
                >
                  <span>Next</span>
                  <ArrowRight className="size-4" />
                </button>
              </div>
            ) : (
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-[2rem] bg-[var(--orbit-card-high)] px-5 font-display text-sm font-bold text-[var(--orbit-ink)] transition hover:brightness-95"
                >
                  <ArrowLeft className="size-4" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIntroOpen(false)}
                  className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-[2rem] bg-[var(--orbit-primary)] px-6 font-display text-sm font-bold text-white shadow-[inset_0_-3px_0_0_rgba(0,0,0,0.22)] transition hover:brightness-110"
                >
                  Start the activity
                </button>
              </div>
            )}

            {step < 3 && (
              <button
                type="button"
                onClick={() => setIntroOpen(false)}
                className="min-h-9 cursor-pointer self-center text-xs font-semibold text-[var(--orbit-subtle)] underline underline-offset-4 hover:text-[var(--orbit-ink)]"
              >
                Skip to activity
              </button>
            )}
          </div>
        </div>
      ) : (
        children
      )}

      {/* Full Scrollable Guide Reference Sheet */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={guide.title}
          onClick={() => setSheetOpen(false)}
          className="fixed inset-0 z-50 flex justify-center bg-black/50 p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[680px] flex-col overflow-y-auto bg-[var(--orbit-bg)] sm:rounded-[2rem]"
          >
            <div className="sticky top-0 z-10 flex items-center gap-3 bg-[var(--orbit-card)] px-5 py-3.5">
              <BookOpen className="size-5 shrink-0 text-[var(--orbit-primary)]" />
              <h2 className="flex-1 truncate font-display text-base font-extrabold text-[var(--orbit-ink)]">
                {guide.title}
              </h2>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close guide"
                className="flex size-9 cursor-pointer items-center justify-center rounded-[999px] bg-[var(--orbit-card-high)] px-0 text-[var(--orbit-ink)]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-col gap-8 p-5 pb-14 sm:p-6">
              <section className="flex flex-col gap-3">
                <h3 className="font-display text-lg font-bold text-[var(--orbit-primary)]">The idea</h3>
                <GuideIdea guide={guide} />
              </section>
              <section className="flex flex-col gap-3">
                <h3 className="font-display text-lg font-bold text-[var(--orbit-primary)]">Thinking skills</h3>
                <GuideBloom guide={guide} />
              </section>
              <section className="flex flex-col gap-3">
                <h3 className="font-display text-lg font-bold text-[var(--orbit-primary)]">Try an example</h3>
                <GuideExample guide={guide} />
              </section>
              <section className="flex flex-col gap-3">
                <h3 className="font-display text-lg font-bold text-[var(--orbit-primary)]">What you&apos;ll do</h3>
                <GuideActivitySteps guide={guide} />
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
