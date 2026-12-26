import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, HelpCircle, RotateCcw, XCircle } from "lucide-react";
import { Mascot } from "@/components/Mascot";
import { useAuth } from "@/context/AuthContext";
import { getMascotSheets } from "@/lib/mascots";
import { cn } from "@/lib/utils";
import { parseLocalizedNumber, type OrbitResolvedQuestion } from "./orbitData";
import { OrbitHotspotSvg } from "./OrbitHotspotSvg";
import { OrbitSimulatorWidget } from "./OrbitSims";
import { orbitSfx } from "./orbitSound";

export function OrbitQuestionCard({
  question,
  accentHex = "#653F84",
  showMascot = false,
  spendsFuel = true,
  disabledFuel = false,
  onResult,
  onNext,
}: {
  question: OrbitResolvedQuestion;
  accentHex?: string;
  showMascot?: boolean;
  spendsFuel?: boolean;
  disabledFuel?: boolean;
  onResult: (correct: boolean, meta?: { choiceIndex?: number | null; durationSec?: number | null }) => void;
  onNext?: () => void;
}) {
  const { currentUser } = useAuth();
  const mascotSheets = currentUser?.mascot_id
    ? getMascotSheets(currentUser.mascot_id, "bust")
    : null;

  const [checked, setChecked] = useState<boolean | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [numVal, setNumVal] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [sliderVal, setSliderVal] = useState<number>(
    question.min != null && question.max != null
      ? Math.round(((question.min + question.max) / 2) * 10) / 10
      : 400,
  );
  const [orderList, setOrderList] = useState<string[]>(() =>
    question.items ? [...question.items].reverse() : [],
  );
  const [matchLeft, setMatchLeft] = useState<string | null>(null);
  const [matchedPairs, setMatchedPairs] = useState<Record<string, string>>({});
  const [hotspotIdx, setHotspotIdx] = useState<number | null>(null);
  const [simPassed, setSimPassed] = useState(false);
  const questionStartRef = useRef<number>(Date.now());

  const rightOptions = useMemo(() => {
    if (!question.pairs) return [];
    return [...question.pairs.map((p) => p[1])].sort((a, b) => a.localeCompare(b));
  }, [question.pairs]);

  useEffect(() => {
    setChecked(null);
    setSelectedIdx(null);
    setNumVal("");
    setShowHint(false);
    setSliderVal(
      question.min != null && question.max != null
        ? Math.round(((question.min + question.max) / 2) * 10) / 10
        : 400,
    );
    setOrderList(question.items ? [...question.items].reverse() : []);
    setMatchLeft(null);
    setMatchedPairs({});
    setHotspotIdx(null);
    setSimPassed(false);
    questionStartRef.current = Date.now();
  }, [question.id, question.min, question.max, question.items]);

  const canCheck = (() => {
    if (disabledFuel || checked !== null) return false;
    switch (question.kind) {
      case "mcq":
      case "tf":
        return selectedIdx !== null;
      case "numeric":
        return !Number.isNaN(parseLocalizedNumber(numVal));
      case "slider":
        return true;
      case "order":
        return orderList.length > 0;
      case "match":
        return !!question.pairs && Object.keys(matchedPairs).length === question.pairs.length;
      case "hotspot":
        return hotspotIdx !== null;
      case "sim":
        return simPassed;
      default:
        return false;
    }
  })();

  const handleCheck = () => {
    if (!canCheck) return;
    let ok = false;

    if (question.kind === "mcq" || question.kind === "tf") {
      ok = selectedIdx === question.correctIndex;
    } else if (question.kind === "numeric") {
      const n = parseLocalizedNumber(numVal);
      const ans = question.answer ?? 0;
      const absTol = question.absTol ?? 0;
      const relTol = question.relTol ?? 0.02;
      const tol = Math.max(absTol, Math.abs(ans) * relTol, 1e-6);
      ok = Number.isFinite(n) && Math.abs(n - ans) <= tol;
    } else if (question.kind === "slider") {
      const ans = question.answer ?? 0;
      const tol = Math.max(question.absTol ?? 1, Math.abs(ans) * (question.relTol ?? 0.05));
      ok = Math.abs(sliderVal - ans) <= tol;
    } else if (question.kind === "order" && question.items) {
      ok = orderList.every((item, idx) => item === question.items![idx]);
    } else if (question.kind === "match" && question.pairs) {
      ok = question.pairs.every(([l, r]) => matchedPairs[l] === r);
    } else if (question.kind === "hotspot") {
      ok = hotspotIdx === question.correctIndex;
    } else if (question.kind === "sim") {
      ok = simPassed;
    }

    let choiceIndex: number | null = null;
    if ((question.kind === "mcq" || question.kind === "tf") && selectedIdx !== null) {
      choiceIndex = question.optionIndices ? (question.optionIndices[selectedIdx] ?? selectedIdx) : selectedIdx;
    } else if (question.kind === "hotspot" && hotspotIdx !== null) {
      choiceIndex = hotspotIdx;
    }
    const durationSec = Math.min(900, Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000)));

    setChecked(ok);
    if (ok) {
      orbitSfx.correct();
    } else {
      orbitSfx.wrong();
      if (spendsFuel) {
        orbitSfx.fuel();
      }
    }
    onResult(ok, { choiceIndex, durationSec });
  };

  const moveOrder = (idx: number, dir: -1 | 1) => {
    if (checked !== null) return;
    const next = idx + dir;
    if (next < 0 || next >= orderList.length) return;
    const copy = [...orderList];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    setOrderList(copy);
  };

  return (
    <div className="relative flex flex-col gap-6 rounded-[2rem] bg-[var(--orbit-card)] p-5 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[2px]" style={{ color: accentHex }}>
            {question.kind === "tf"
              ? "True / False"
              : question.kind === "numeric"
                ? "Calculation"
                : question.kind === "hotspot"
                  ? "Diagram"
                  : question.kind === "sim"
                    ? "Simulator"
                    : question.kind.toUpperCase()}
          </span>
          <h3 className="font-display text-xl font-extrabold leading-snug text-[var(--orbit-ink)] sm:text-2xl">
            {question.prompt}
          </h3>
        </div>
        {showMascot && mascotSheets && (
          <div className="shrink-0">
            <Mascot
              directions={mascotSheets.directions}
              reactions={mascotSheets.reactions}
              size={56}
            />
          </div>
        )}
      </div>

      {(question.kind === "mcq" || question.kind === "tf") && question.options && (
        <div className={cn("grid gap-2.5", question.kind === "tf" ? "grid-cols-2" : "grid-cols-1")}>
          {question.options.map((opt, idx) => {
            const isSel = selectedIdx === idx;
            const isRight = checked !== null && idx === question.correctIndex;
            const isWrong = checked !== null && isSel && !isRight;
            return (
              <button
                key={`${question.id}-opt-${idx}`}
                type="button"
                disabled={checked !== null || disabledFuel}
                onClick={() => {
                  orbitSfx.tap();
                  setSelectedIdx(idx);
                }}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left text-sm font-medium transition-colors disabled:cursor-default",
                  isRight
                    ? "bg-[var(--orbit-success)] text-white"
                    : isWrong
                      ? "bg-[var(--orbit-error)] text-white"
                      : isSel
                        ? "bg-[var(--orbit-primary)] text-white"
                        : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] hover:brightness-95",
                )}
              >
                <span>{opt}</span>
                {isRight && <CheckCircle2 className="size-4 shrink-0" />}
                {isWrong && <XCircle className="size-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}

      {question.kind === "numeric" && (
        <div className="flex flex-col gap-3">
          <div className="flex max-w-xs items-center gap-3">
            <input
              type="text"
              inputMode="decimal"
              disabled={checked !== null || disabledFuel}
              value={numVal}
              onChange={(e) => setNumVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canCheck) handleCheck();
              }}
              placeholder="Enter value"
              className="orbit-input h-12 w-full px-4 font-mono text-base tabular-nums"
            />
            {question.unit && (
              <span className="shrink-0 text-sm font-bold text-[var(--orbit-muted)]">{question.unit}</span>
            )}
          </div>
          {question.hint && checked === null && (
            <div>
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--orbit-secondary)] hover:underline"
              >
                <HelpCircle className="size-3.5" />
                {showHint ? "Hide hint" : "Hint"}
              </button>
              {showHint && (
                <p className="mt-2 rounded-2xl bg-[var(--orbit-card-high)] px-4 py-2.5 text-xs text-[var(--orbit-muted)]">
                  {question.hint}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {question.kind === "slider" && (
        <div className="flex flex-col gap-3 rounded-2xl bg-[var(--orbit-card-high)] p-4">
          <div className="flex items-center gap-4">
            <input
              type="range"
              disabled={checked !== null || disabledFuel}
              min={question.min ?? 0}
              max={question.max ?? 100}
              step={question.step ?? 1}
              value={sliderVal}
              onChange={(e) => setSliderVal(Number(e.target.value))}
              className="flex-1 accent-[var(--orbit-primary)]"
            />
            <span className="w-24 text-right font-mono text-sm font-bold text-[var(--orbit-ink)] tabular-nums">
              {sliderVal} {question.unit ?? ""}
            </span>
          </div>
          <div className="flex justify-between font-mono text-[11px] text-[var(--orbit-muted)]">
            <span>{question.min ?? 0}</span>
            <span>{question.max ?? 100}</span>
          </div>
        </div>
      )}

      {question.kind === "order" && (
        <div className="flex flex-col gap-2.5">
          {orderList.map((item, idx) => (
            <div key={`${item}-${idx}`} className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--orbit-card-high)] p-3.5">
              <span className="text-sm font-medium text-[var(--orbit-ink)]">
                <strong className="mr-2 text-[var(--orbit-muted)] tabular-nums">{idx + 1}.</strong>
                {item}
              </span>
              {checked === null && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveOrder(idx, -1)}
                    className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[var(--orbit-card)] text-[var(--orbit-ink)] transition-colors hover:brightness-95 disabled:cursor-default disabled:opacity-30"
                    aria-label="Move up"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderList.length - 1}
                    onClick={() => moveOrder(idx, 1)}
                    className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-[var(--orbit-card)] text-[var(--orbit-ink)] transition-colors hover:brightness-95 disabled:cursor-default disabled:opacity-30"
                    aria-label="Move down"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {question.kind === "match" && question.pairs && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-2.5">
            {question.pairs.map(([left]) => {
              const matched = matchedPairs[left];
              return (
                <button
                  key={left}
                  type="button"
                  disabled={checked !== null || disabledFuel}
                  onClick={() => setMatchLeft(matchLeft === left ? null : left)}
                  className={cn(
                    "cursor-pointer rounded-2xl px-3.5 py-3 text-left text-xs font-semibold transition-colors disabled:cursor-default sm:text-sm",
                    matchLeft === left
                      ? "bg-[var(--orbit-primary)] text-white"
                      : matched
                        ? "bg-[var(--orbit-success-soft)] text-[var(--orbit-ink)]"
                        : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] hover:brightness-95",
                  )}
                >
                  <div>{left}</div>
                  {matched && <div className="mt-1 font-mono text-[11px] opacity-80">→ {matched}</div>}
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-2.5">
            {rightOptions.map((right) => (
              <button
                key={right}
                type="button"
                disabled={checked !== null || !matchLeft}
                onClick={() => {
                  if (!matchLeft) return;
                  setMatchedPairs((prev) => ({ ...prev, [matchLeft]: right }));
                  setMatchLeft(null);
                }}
                className="cursor-pointer rounded-2xl bg-[var(--orbit-card-high)] px-3.5 py-3 text-left text-xs font-medium text-[var(--orbit-ink)] transition-colors hover:brightness-95 disabled:cursor-default disabled:opacity-45 sm:text-sm"
              >
                {right}
              </button>
            ))}
            {checked === null && Object.keys(matchedPairs).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMatchedPairs({});
                  setMatchLeft(null);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs font-semibold text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]"
              >
                <RotateCcw className="size-3.5" /> Reset pairs
              </button>
            )}
          </div>
        </div>
      )}

      {question.kind === "hotspot" && (
        <OrbitHotspotSvg
          diagramId={question.diagram}
          parts={question.parts}
          labels={question.labels}
          selectedIndex={hotspotIdx}
          checked={checked !== null}
          correctIndex={question.correctIndex}
          onSelect={setHotspotIdx}
        />
      )}

      {question.kind === "sim" && (
        <OrbitSimulatorWidget
          sim={question.sim}
          tier={question.tier}
          disabled={checked !== null || disabledFuel}
          onGoalChange={setSimPassed}
        />
      )}

      {checked === null ? (
        <button
          type="button"
          disabled={!canCheck}
          onClick={handleCheck}
          className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3.5 font-display text-sm font-bold text-white shadow-[inset_0_-4px_0_rgba(0,0,0,0.18)] transition hover:brightness-110 active:translate-y-px disabled:cursor-default disabled:opacity-40"
        >
          {disabledFuel ? "Out of fuel for today" : question.kind === "sim" ? "Verify simulator goals" : "Check"}
        </button>
      ) : (
        <div
          className={cn(
            "flex flex-col gap-3 rounded-[1.6rem] p-5",
            checked ? "bg-[var(--orbit-success-soft)]" : "bg-[var(--orbit-error-soft)]",
          )}
        >
          <div className="flex items-center gap-2 font-display text-base font-extrabold text-[var(--orbit-ink)]">
            {checked ? (
              <>
                <CheckCircle2 className="size-5 text-[var(--orbit-success)]" />
                Correct!
              </>
            ) : (
              <>
                <XCircle className="size-5 text-[var(--orbit-error)]" />
                {spendsFuel ? "Not quite (-1 fuel)" : "Not quite"}
              </>
            )}
          </div>
          <p className="text-sm leading-relaxed text-[var(--orbit-ink)]">{question.explain}</p>
          {!checked && (question.kind === "numeric" || question.kind === "slider") && question.answer != null && (
            <p className="font-mono text-xs font-bold text-[var(--orbit-ink)]">
              Answer: {question.answer} {question.unit ?? ""}
            </p>
          )}
          {onNext && (
            <button
              type="button"
              onClick={onNext}
              className="mt-1 w-fit cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white transition hover:brightness-110"
            >
              Continue
            </button>
          )}
        </div>
      )}
    </div>
  );
}
