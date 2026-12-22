import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  QrCode,
  RotateCcw,
  Shuffle,
  Unlock,
  Users,
} from "lucide-react";
import { getNebulaPollResultsApi, startNebulaPollApi, updateNebulaPollApi } from "@/api/nebula";
import { useNebulaPollSocket } from "@/hooks/useNebulaPollSocket";
import type { NebulaPoll, NebulaPollResults, NebulaPollStatus, NebulaSlide } from "@/types/nebula";

interface LiveQuestionOverlayProps {
  deckId: string;
  slide: NebulaSlide;
}

const KIND_LABELS: Record<string, string> = {
  choice: "Multiple choice",
  thisorthat: "This or that",
  number: "Number answer",
  match: "Match the pairs",
  order: "Put in order",
  words: "Word cloud",
  rating: "Rating (1 to 5)",
  open: "Open answers",
};

function shuffleList<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length >= 2 && arr.every((v, idx) => v === items[idx])) {
    [arr[0], arr[1]] = [arr[1], arr[0]];
  }
  return arr;
}

function QrMini({ url }: { url: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toString(url, {
      type: "svg",
      margin: 1,
      color: { dark: "#140D21", light: "#FFFFFF" },
    })
      .then((res) => {
        if (active) setSvg(res);
      })
      .catch(() => {
        if (active) setSvg("");
      });
    return () => {
      active = false;
    };
  }, [url]);
  return (
    <div
      className="w-44 h-44 p-2.5 rounded-[10px] bg-white [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function LiveQuestionOverlay({ deckId, slide }: LiveQuestionOverlayProps) {
  const [poll, setPoll] = useState<NebulaPoll | null>(null);
  const [liveResults, setLiveResults] = useState<NebulaPollResults | null>(null);
  const [liveStatus, setLiveStatus] = useState<NebulaPollStatus>("open");
  const [liveTotal, setLiveTotal] = useState(0);
  const [showQr, setShowQr] = useState(true);

  // Local interactive states when presenting without starting a phone vote
  const [localRevealed, setLocalRevealed] = useState(false);
  const [localPicked, setLocalPicked] = useState<number | null>(null);
  const [localTotVotes, setLocalTotVotes] = useState<[number, number]>([0, 0]);
  const [localNum, setLocalNum] = useState("");
  const [localNumChecked, setLocalNumChecked] = useState<"ok" | "no" | null>(null);

  // Rating local state
  const [localRatingCounts, setLocalRatingCounts] = useState<[number, number, number, number, number]>([
    0, 0, 0, 0, 0,
  ]);

  // Words local state
  const [localWords, setLocalWords] = useState<Record<string, number>>({});
  const [localWordInput, setLocalWordInput] = useState("");

  // Open answers local state
  const [localAnswers, setLocalAnswers] = useState<Array<{ id: string; text: string }>>([]);
  const [localAnswerInput, setLocalAnswerInput] = useState("");

  // Match local state
  const [localMatchSelLeft, setLocalMatchSelLeft] = useState<number | null>(null);
  const [localMatchLinks, setLocalMatchLinks] = useState<Record<number, string>>({});
  const [localMatchChecked, setLocalMatchChecked] = useState(false);
  const [localRightChoices, setLocalRightChoices] = useState<string[]>([]);

  // Order local state
  const [localOrder, setLocalOrder] = useState<number[]>([]);
  const [localOrderSel, setLocalOrderSel] = useState<number | null>(null);
  const [localOrderChecked, setLocalOrderChecked] = useState(false);

  const optionCount = (slide.options ?? []).length;

  useEffect(() => {
    setPoll(null);
    setLiveResults(null);
    setLiveStatus("open");
    setLiveTotal(0);
    setShowQr(true);
    setLocalRevealed(false);
    setLocalPicked(null);
    setLocalTotVotes([0, 0]);
    setLocalNum("");
    setLocalNumChecked(null);
    setLocalRatingCounts([0, 0, 0, 0, 0]);
    setLocalWords({});
    setLocalWordInput("");
    setLocalAnswers([]);
    setLocalAnswerInput("");
    setLocalMatchSelLeft(null);
    setLocalMatchLinks({});
    setLocalMatchChecked(false);
    const pairs = (slide.options ?? []).map((o) => o.pair || "").filter(Boolean);
    setLocalRightChoices(shuffleList(pairs));
    setLocalOrder(shuffleList((slide.options ?? []).map((_, i) => i)));
    setLocalOrderSel(null);
    setLocalOrderChecked(false);
  }, [slide.id, optionCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const startMut = useMutation({
    mutationFn: () => startNebulaPollApi(deckId, { slide_id: slide.id }),
    onSuccess: (p) => {
      setPoll(p);
      setLiveResults(p.results);
      setLiveStatus(p.status);
      setLiveTotal(p.total_votes);
    },
  });

  const updateMut = useMutation({
    mutationFn: (payload: { status?: NebulaPollStatus; clear_votes?: boolean }) =>
      updateNebulaPollApi(poll!.id, payload),
    onSuccess: (p) => {
      setPoll(p);
      setLiveResults(p.results);
      setLiveStatus(p.status);
      setLiveTotal(p.total_votes);
    },
  });

  const { connected } = useNebulaPollSocket(poll?.join_code, (msg) => {
    if (msg.type === "vote_update") {
      setLiveResults(msg.payload.results);
      setLiveTotal(msg.payload.total_votes);
      setLiveStatus(msg.payload.status);
    } else if (msg.type === "poll_state") {
      setLiveStatus(msg.payload.status);
      setLiveTotal(msg.payload.total_votes);
      if (msg.payload.results) setLiveResults(msg.payload.results);
    }
  });

  const fallbackQuery = useQuery({
    queryKey: ["nebula-poll-results", poll?.id],
    queryFn: () => getNebulaPollResultsApi(poll!.id),
    enabled: Boolean(poll?.id) && !connected,
    refetchInterval: 3000,
  });

  useEffect(() => {
    const d = fallbackQuery.data;
    if (!d) return;
    setLiveResults(d.results);
    setLiveStatus(d.status);
    setLiveTotal(d.total_votes);
  }, [fallbackQuery.data]);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
  const voteUrl = poll ? `${origin}/nebula/vote/${poll.join_code}` : "";
  const kind = slide.kind || "choice";
  const revealed = poll ? liveStatus === "revealed" : localRevealed;
  const closed = liveStatus !== "open";
  const res = liveResults;

  const toggleReveal = () => {
    if (poll) {
      updateMut.mutate({ status: revealed ? "closed" : "revealed" });
    } else {
      setLocalRevealed((v) => !v);
    }
  };

  const resetLocalOrLive = () => {
    if (poll) {
      updateMut.mutate({ clear_votes: true, status: "open" });
    } else {
      setLocalPicked(null);
      setLocalTotVotes([0, 0]);
      setLocalNum("");
      setLocalNumChecked(null);
      setLocalRevealed(false);
      setLocalRatingCounts([0, 0, 0, 0, 0]);
      setLocalWords({});
      setLocalWordInput("");
      setLocalAnswers([]);
      setLocalAnswerInput("");
      setLocalMatchSelLeft(null);
      setLocalMatchLinks({});
      setLocalMatchChecked(false);
      setLocalOrder(shuffleList((slide.options ?? []).map((_, i) => i)));
      setLocalOrderSel(null);
      setLocalOrderChecked(false);
    }
  };

  const choiceOptions =
    res?.options ??
    (slide.options ?? []).map((o, i) => ({
      index: i,
      text: o.text,
      correct: Boolean(o.correct),
      count: 0,
      pct: 0,
    }));

  const matchPairs =
    res?.pairs && res.pairs.length > 0
      ? res.pairs
      : (slide.options ?? []).map((o) => ({
          prompt: o.text,
          expected: o.pair || "",
          correct_count: 0,
          pct: 0,
        }));

  const orderItems =
    res?.items && res.items.length > 0
      ? res.items
      : (slide.options ?? []).map((o, i) => ({
          text: o.text,
          expected_pos: i + 1,
          exact_count: 0,
          pct: 0,
        }));

  const moveLocalOrder = (rowIdx: number, dir: -1 | 1) => {
    const target = rowIdx + dir;
    if (target < 0 || target >= localOrder.length) return;
    setLocalOrder((prev) => {
      const next = [...prev];
      [next[rowIdx], next[target]] = [next[target], next[rowIdx]];
      return next;
    });
    setLocalOrderChecked(false);
    setLocalOrderSel(null);
  };

  const handleOrderCardClick = (rowIdx: number) => {
    if (localOrderSel === null) {
      setLocalOrderSel(rowIdx);
      return;
    }
    if (localOrderSel === rowIdx) {
      setLocalOrderSel(null);
      return;
    }
    setLocalOrder((prev) => {
      const next = [...prev];
      [next[localOrderSel], next[rowIdx]] = [next[rowIdx], next[localOrderSel]];
      return next;
    });
    setLocalOrderSel(null);
    setLocalOrderChecked(false);
  };

  const shuffleMatchAndClear = () => {
    const pairs = (slide.options ?? []).map((o) => o.pair || "").filter(Boolean);
    setLocalRightChoices(shuffleList(pairs));
    setLocalMatchSelLeft(null);
    setLocalMatchLinks({});
    setLocalMatchChecked(false);
  };

  const shuffleOrderAndClear = () => {
    setLocalOrder(shuffleList((slide.options ?? []).map((_, i) => i)));
    setLocalOrderSel(null);
    setLocalOrderChecked(false);
  };

  return (
    <div
      className="w-full h-full text-white p-6 sm:p-10 flex flex-col justify-between gap-6 overflow-y-auto"
      style={{ backgroundColor: slide.bg || "#231134" }}
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="px-3 py-1 rounded-[10px] bg-affair text-white text-xs font-bold uppercase tracking-wider">
            {slide.badge || "QUICK CHECK"}
          </span>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#D6C7E1]">
            {KIND_LABELS[kind] || kind}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!poll ? (
            <>
              <button
                type="button"
                disabled={startMut.isPending}
                onClick={() => startMut.mutate()}
                className="h-9 px-4 rounded-[10px] bg-primary text-[#140D21] font-bold hover:opacity-90 inline-flex items-center gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5" />
                {startMut.isPending ? "Starting" : "Start Live Vote"}
              </button>
              <button
                type="button"
                onClick={toggleReveal}
                className={`h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] font-semibold ${
                  revealed ? "bg-[#261934] text-white" : "bg-green-600 text-white"
                }`}
              >
                {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {revealed ? "Hide Answer" : "Reveal"}
              </button>
              <button
                type="button"
                onClick={resetLocalOrLive}
                className="h-9 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-[#261934] text-[#D6C7E1] hover:text-white"
                title="Reset"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <span className="px-2.5 py-1.5 rounded-[10px] bg-[#1A0F26] text-white inline-flex items-center gap-1.5 tabular-nums font-semibold">
                <Users className="w-3.5 h-3.5 text-primary" />
                {liveTotal} voted
              </span>
              <span
                className={`px-2 py-1 rounded-[10px] text-xs font-semibold ${
                  connected ? "bg-green-600/20 text-green-400" : "bg-[#261934] text-[#D6C7E1]"
                }`}
              >
                {connected ? "Live" : "Sync"}
              </span>
              <button
                type="button"
                onClick={() => setShowQr((v) => !v)}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-[#261934] hover:bg-[#2D203C]"
              >
                <QrCode className="w-3.5 h-3.5" /> QR
              </button>
              <button
                type="button"
                onClick={() => updateMut.mutate({ status: closed ? "open" : "closed" })}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-[#261934] hover:bg-[#2D203C]"
              >
                {closed ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {closed ? "Reopen" : "Close"}
              </button>
              <button
                type="button"
                onClick={toggleReveal}
                className={`h-8 px-3 inline-flex items-center gap-1 rounded-[10px] font-semibold ${
                  revealed ? "bg-[#261934] text-white" : "bg-green-600 text-white"
                }`}
              >
                {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {revealed ? "Hide Answer" : "Reveal"}
              </button>
              <button
                type="button"
                onClick={resetLocalOrLive}
                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-[10px] bg-[#261934] text-rose-400 hover:bg-rose-500/15"
                title="Reset votes"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div
        className={`flex-1 grid gap-6 items-center ${
          poll && showQr ? "grid-cols-1 lg:grid-cols-[1fr_220px]" : "grid-cols-1"
        }`}
      >
        <div className="space-y-6 min-w-0">
          <h2 className="text-2xl sm:text-4xl font-bold leading-tight">{slide.title}</h2>

          {/* This or That */}
          {kind === "thisorthat" && (() => {
            const pair = choiceOptions.slice(0, 2);
            const hasCorrect = pair.some((o) => o.correct);
            const localTotal = localTotVotes[0] + localTotVotes[1];
            return (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-4 items-center">
                {pair.map((opt, idx) => {
                  const count = poll ? opt.count : localTotVotes[idx] ?? 0;
                  const pct = poll
                    ? opt.pct
                    : localTotal > 0
                      ? Math.round((count / localTotal) * 100)
                      : 0;
                  const isRight = revealed && opt.correct;
                  const isDimmed = revealed && hasCorrect && !opt.correct;
                  return (
                    <div key={opt.index} className="contents">
                      {idx === 1 && (
                        <div className="flex items-center justify-center">
                          <span className="px-4 py-2 rounded-[10px] bg-[#1A0F26] text-[#D6C7E1] text-base font-extrabold uppercase tracking-wider">
                            or
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!poll) {
                            setLocalTotVotes((prev) =>
                              idx === 0 ? [prev[0] + 1, prev[1]] : [prev[0], prev[1] + 1],
                            );
                          }
                        }}
                        className={`min-h-[220px] p-6 rounded-[10px] flex flex-col justify-between items-center text-center gap-5 transition-all ${
                          isRight
                            ? "bg-green-600/25 ring-2 ring-green-500"
                            : "bg-[#1A0F26] hover:bg-[#261934]"
                        } ${isDimmed ? "opacity-45" : ""}`}
                      >
                        <span className="text-2xl sm:text-3xl font-extrabold leading-snug my-auto">
                          {opt.text}
                        </span>
                        <div className="w-full space-y-2">
                          <div className="h-2.5 w-full rounded-[10px] bg-[#2D203C] overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${
                                isRight ? "bg-green-500" : "bg-primary"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="text-sm font-mono tabular-nums text-[#D6C7E1]">
                            {count} {count === 1 ? "vote" : "votes"} {pct > 0 ? `(${pct}%)` : ""}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Multiple Choice */}
          {kind === "choice" && (
            <div
              className={`grid gap-3 ${
                choiceOptions.length === 2 || choiceOptions.length === 4
                  ? "grid-cols-1 sm:grid-cols-2"
                  : "grid-cols-1"
              }`}
            >
              {choiceOptions.map((opt) => {
                const isPicked = !poll && localPicked === opt.index;
                const isRight = revealed && opt.correct;
                const isWrong = revealed && isPicked && !opt.correct;
                return (
                  <button
                    key={opt.index}
                    type="button"
                    onClick={() => {
                      if (!poll) setLocalPicked(opt.index);
                    }}
                    className={`p-4 rounded-[10px] text-left space-y-2.5 transition-all ${
                      isRight
                        ? "bg-green-600/25 ring-2 ring-green-500"
                        : isWrong
                          ? "bg-rose-500/20 ring-2 ring-rose-500"
                          : isPicked
                            ? "bg-[#2D203C] ring-2 ring-primary"
                            : "bg-[#1A0F26] hover:bg-[#261934]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-base sm:text-lg font-bold">
                      <span className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-[10px] bg-affair text-white inline-flex items-center justify-center font-mono text-sm shrink-0">
                          {String.fromCharCode(65 + opt.index)}
                        </span>
                        <span>{opt.text}</span>
                      </span>
                      {poll && (
                        <span className="font-mono tabular-nums text-sm text-[#D6C7E1] shrink-0">
                          {opt.count} ({opt.pct}%)
                        </span>
                      )}
                    </div>
                    {poll && (
                      <div className="h-2.5 w-full rounded-[10px] bg-[#2D203C] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            isRight ? "bg-green-500" : "bg-primary"
                          }`}
                          style={{ width: `${opt.pct}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Rating 1-5 */}
          {kind === "rating" && (() => {
            const localTotal = localRatingCounts.reduce((a, b) => a + b, 0);
            const localSum = localRatingCounts.reduce((acc, c, idx) => acc + c * (idx + 1), 0);
            const localAvg = localTotal > 0 ? localSum / localTotal : 0;
            const localMax = Math.max(1, ...localRatingCounts);
            const buckets = poll
              ? res?.buckets ?? [1, 2, 3, 4, 5].map((v) => ({ value: v, count: 0, pct: 0 }))
              : localRatingCounts.map((c, idx) => ({
                  value: idx + 1,
                  count: c,
                  pct: localTotal > 0 ? Math.round((c / localMax) * 100) : 0,
                }));

            return (
              <div className="space-y-4">
                <div className="text-sm text-[#D6C7E1] tabular-nums">
                  {poll ? (
                    <>
                      Average rating:{" "}
                      <span className="text-2xl font-bold text-primary ml-1">
                        {res?.average != null ? res.average.toFixed(1) : "0.0"} / 5
                      </span>
                    </>
                  ) : localTotal > 0 ? (
                    <>
                      Average{" "}
                      <span className="text-2xl font-bold text-primary mx-1">
                        {localAvg.toFixed(1)}
                      </span>{" "}
                      / 5 ({localTotal} {localTotal === 1 ? "rating" : "ratings"})
                    </>
                  ) : (
                    "Tap a star column to count class ratings."
                  )}
                </div>
                <div className="grid grid-cols-5 gap-3 items-end h-52 pt-2">
                  {buckets.map((b, idx) => {
                    const bar = (
                      <>
                        <span className="text-xs font-mono tabular-nums text-[#D6C7E1]">
                          {b.count}
                        </span>
                        <div className="w-full flex-1 bg-[#1A0F26] rounded-[10px] flex items-end overflow-hidden">
                          <div
                            className="w-full bg-primary transition-all duration-300"
                            style={{ height: `${b.pct}%` }}
                          />
                        </div>
                        <span className="text-sm font-bold text-primary">
                          {"★".repeat(b.value)}
                        </span>
                      </>
                    );
                    if (!poll) {
                      return (
                        <button
                          key={b.value}
                          type="button"
                          onClick={() =>
                            setLocalRatingCounts((prev) => {
                              const next = [...prev] as [number, number, number, number, number];
                              next[idx] = next[idx] + 1;
                              return next;
                            })
                          }
                          className="h-full flex flex-col justify-end items-center gap-2 rounded-[10px] p-1 hover:bg-[#1A0F26] transition-colors"
                          title={`Add a ${b.value}-star rating`}
                        >
                          {bar}
                        </button>
                      );
                    }
                    return (
                      <div key={b.value} className="h-full flex flex-col justify-end items-center gap-2">
                        {bar}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Word Cloud */}
          {kind === "words" && (() => {
            const wordList = poll
              ? res?.words ?? []
              : Object.entries(localWords)
                  .map(([word, count]) => ({ word, count }))
                  .sort((a, b) => b.count - a.count);
            const maxC = Math.max(1, ...wordList.map((w) => w.count));

            const addLocalWords = (e: React.FormEvent) => {
              e.preventDefault();
              const parts = localWordInput
                .split(",")
                .map((w) => w.trim().toLowerCase())
                .filter(Boolean);
              if (parts.length === 0) return;
              setLocalWords((prev) => {
                const next = { ...prev };
                for (const p of parts) {
                  next[p] = (next[p] ?? 0) + 1;
                }
                return next;
              });
              setLocalWordInput("");
            };

            return (
              <div className="space-y-4">
                <div className="p-6 rounded-[10px] bg-[#1A0F26] min-h-[220px] flex flex-wrap items-center justify-center gap-4">
                  {wordList.length === 0 ? (
                    <span className="text-base text-[#D6C7E1]">
                      {poll
                        ? "Words from the audience appear here."
                        : "Add words from the class below, or start Live Vote."}
                    </span>
                  ) : (
                    wordList.map((w) => {
                      const size = Math.round(18 + (w.count / maxC) * 34);
                      return (
                        <span
                          key={w.word}
                          dir="auto"
                          className="font-extrabold tabular-nums"
                          style={{
                            fontSize: size,
                            color: w.count === maxC ? "#A880FF" : "#FFFFFF",
                          }}
                        >
                          {w.word}
                          <span className="text-xs text-[#D6C7E1] font-mono ml-1">({w.count})</span>
                        </span>
                      );
                    })
                  )}
                </div>
                {!poll && (
                  <form className="flex flex-wrap items-center gap-2.5" onSubmit={addLocalWords}>
                    <input
                      type="text"
                      dir="auto"
                      value={localWordInput}
                      onChange={(e) => setLocalWordInput(e.target.value)}
                      placeholder="Add word from class (comma-separated for multiple)..."
                      className="flex-1 min-w-[220px] h-11 px-4 rounded-[10px] bg-[#1A0F26] text-white text-sm"
                    />
                    <button
                      type="submit"
                      className="h-11 px-5 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold hover:opacity-90"
                    >
                      Add
                    </button>
                  </form>
                )}
              </div>
            );
          })()}

          {/* Open Answers */}
          {kind === "open" && (() => {
            const answersList = poll
              ? res?.answers ?? []
              : localAnswers.map((a) => ({ id: a.id, voter_name: "Class", text: a.text }));

            const addLocalAnswer = (e: React.FormEvent) => {
              e.preventDefault();
              const text = localAnswerInput.trim();
              if (!text) return;
              setLocalAnswers((prev) => [
                ...prev,
                { id: `${Date.now()}-${prev.length}`, text },
              ]);
              setLocalAnswerInput("");
            };

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
                  {answersList.length === 0 ? (
                    <div className="col-span-full p-8 rounded-[10px] bg-[#1A0F26] text-base text-[#D6C7E1] text-center">
                      {poll
                        ? "Answers from the audience appear here."
                        : "Add answers from the class below, or start Live Vote."}
                    </div>
                  ) : (
                    answersList.map((a) => (
                      <div key={a.id} className="p-4 rounded-[10px] bg-[#1A0F26] space-y-1.5">
                        {poll && (
                          <div className="text-xs font-bold text-primary">{a.voter_name}</div>
                        )}
                        <p dir="auto" className="text-sm leading-relaxed">
                          {a.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                {!poll && (
                  <form className="flex flex-wrap items-center gap-2.5" onSubmit={addLocalAnswer}>
                    <input
                      type="text"
                      dir="auto"
                      value={localAnswerInput}
                      onChange={(e) => setLocalAnswerInput(e.target.value)}
                      placeholder="Add answer from class..."
                      className="flex-1 min-w-[220px] h-11 px-4 rounded-[10px] bg-[#1A0F26] text-white text-sm"
                    />
                    <button
                      type="submit"
                      className="h-11 px-5 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold hover:opacity-90"
                    >
                      Add
                    </button>
                  </form>
                )}
              </div>
            );
          })()}

          {/* Number Answer */}
          {kind === "number" && (
            <div className="space-y-4">
              {!poll ? (
                <form
                  className="flex flex-wrap items-center gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const x = parseFloat(localNum.replace(",", "."));
                    if (!Number.isFinite(x) || slide.answer == null) return setLocalNumChecked(null);
                    const tol = Math.abs(slide.answer) * ((slide.tolerance ?? 3) / 100);
                    setLocalNumChecked(Math.abs(x - slide.answer) <= Math.max(tol, 0.0001) ? "ok" : "no");
                  }}
                >
                  <input
                    type="number"
                    step="any"
                    value={localNum}
                    onChange={(e) => {
                      setLocalNum(e.target.value);
                      setLocalNumChecked(null);
                    }}
                    placeholder="?"
                    className="w-44 h-12 px-4 rounded-[10px] bg-[#1A0F26] text-white text-2xl font-bold tabular-nums"
                  />
                  {slide.unit && <span className="text-xl text-[#D6C7E1]">{slide.unit}</span>}
                  <button
                    type="submit"
                    className="h-12 px-5 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold"
                  >
                    Check
                  </button>
                  {localNumChecked === "ok" && (
                    <span className="text-lg font-bold text-green-400">Correct!</span>
                  )}
                  {localNumChecked === "no" && (
                    <span className="text-lg font-bold text-rose-400">Not quite. Try again.</span>
                  )}
                </form>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    {[
                      ["Min", res?.min ?? "-"],
                      ["Median", res?.median ?? "-"],
                      ["Average", res?.average ?? "-"],
                      ["Max", res?.max ?? "-"],
                    ].map(([lbl, val]) => (
                      <div key={lbl as string} className="p-3.5 rounded-[10px] bg-[#1A0F26]">
                        <div className="text-xs text-[#D6C7E1] uppercase">{lbl}</div>
                        <div className="text-2xl font-bold tabular-nums text-primary mt-1">
                          {String(val)}
                        </div>
                      </div>
                    ))}
                  </div>
                  {res?.histogram && res.histogram.length > 0 && (
                    <div
                      className="grid gap-2 items-end h-32"
                      style={{ gridTemplateColumns: `repeat(${res.histogram.length}, minmax(0, 1fr))` }}
                    >
                      {(() => {
                        const maxB = Math.max(1, ...res.histogram.map((h) => h.count));
                        return res.histogram.map((h, i) => (
                          <div key={i} className="h-full flex flex-col justify-end items-center gap-1">
                            <span className="text-xs font-mono tabular-nums text-[#D6C7E1]">
                              {h.count}
                            </span>
                            <div className="w-full flex-1 bg-[#1A0F26] rounded-[10px] flex items-end overflow-hidden">
                              <div
                                className="w-full bg-primary"
                                style={{ height: `${Math.round((h.count / maxB) * 100)}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-[#D6C7E1]">
                              {h.label}
                            </span>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </>
              )}
              {revealed && slide.answer != null && (
                <div className="p-3.5 rounded-[10px] bg-green-600/20 text-base font-bold text-green-400 tabular-nums">
                  Answer: {slide.answer} {slide.unit || ""}
                  {poll && res?.within_tolerance_count != null
                    ? ` — ${res.within_tolerance_count} within tolerance (${res.within_tolerance_pct ?? 0}%)`
                    : ""}
                </div>
              )}
            </div>
          )}

          {/* Match the Pairs */}
          {kind === "match" && (() => {
            if (!poll && !revealed) {
              const opts = slide.options ?? [];
              const linkedCount = Object.keys(localMatchLinks).length;
              const rightMatches = opts.filter(
                (o, i) => localMatchLinks[i] && localMatchLinks[i] === (o.pair || ""),
              ).length;
              const usedValues = new Set(Object.values(localMatchLinks));

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2.5">
                      {opts.map((o, i) => {
                        const linkedVal = localMatchLinks[i];
                        const isSel = localMatchSelLeft === i;
                        const isRight = localMatchChecked && linkedVal === (o.pair || "");
                        const isWrong = localMatchChecked && linkedVal !== undefined && linkedVal !== (o.pair || "");
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              if (isSel) {
                                setLocalMatchSelLeft(null);
                              } else {
                                setLocalMatchSelLeft(i);
                                setLocalMatchChecked(false);
                              }
                            }}
                            className={`w-full p-3.5 rounded-[10px] text-left flex items-center justify-between gap-2 text-base font-semibold transition-all ${
                              isRight
                                ? "bg-green-600/25 ring-2 ring-green-500"
                                : isWrong
                                  ? "bg-rose-500/20 ring-2 ring-rose-500"
                                  : isSel
                                    ? "bg-[#2D203C] ring-2 ring-primary"
                                    : "bg-[#1A0F26] hover:bg-[#261934]"
                            }`}
                          >
                            <span>{o.text}</span>
                            {linkedVal && (
                              <span className="px-2.5 py-0.5 rounded-[10px] bg-affair/40 text-xs font-medium text-[#D6C7E1]">
                                → {linkedVal}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2.5">
                      {localRightChoices.map((val, rIdx) => {
                        const isUsed = usedValues.has(val);
                        const activeCanLink = localMatchSelLeft !== null;
                        return (
                          <button
                            key={`${val}-${rIdx}`}
                            type="button"
                            onClick={() => {
                              if (localMatchSelLeft === null) return;
                              setLocalMatchLinks((prev) => {
                                const next = { ...prev };
                                // Remove duplicate assignment of same right value
                                for (const k of Object.keys(next)) {
                                  if (next[Number(k)] === val) delete next[Number(k)];
                                }
                                next[localMatchSelLeft] = val;
                                return next;
                              });
                              setLocalMatchSelLeft(null);
                              setLocalMatchChecked(false);
                            }}
                            className={`w-full p-3.5 rounded-[10px] text-left text-base font-semibold transition-all ${
                              isUsed
                                ? "bg-[#1A0F26]/60 text-[#D6C7E1] opacity-60"
                                : activeCanLink
                                  ? "bg-[#2D203C] hover:ring-2 hover:ring-primary text-white"
                                  : "bg-[#1A0F26] text-white"
                            }`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={linkedCount === 0}
                      onClick={() => setLocalMatchChecked(true)}
                      className="h-10 px-5 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold disabled:opacity-40"
                    >
                      Check
                    </button>
                    <button
                      type="button"
                      onClick={shuffleMatchAndClear}
                      className="h-10 px-4 rounded-[10px] bg-[#261934] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#2D203C]"
                    >
                      <Shuffle className="w-3.5 h-3.5" /> Shuffle
                    </button>
                    <span className="text-sm text-[#D6C7E1]">
                      {localMatchChecked
                        ? `${rightMatches} of ${opts.length} matched.`
                        : "Select a left item, then click its match on the right."}
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div className="space-y-3">
                {poll && (
                  <div className="text-sm text-[#D6C7E1] tabular-nums">
                    Exact matches:{" "}
                    <span className="font-bold text-primary">
                      {res?.exact_count ?? 0} ({res?.exact_pct ?? 0}%)
                    </span>
                  </div>
                )}
                <div className="space-y-2.5">
                  {matchPairs.map((p, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-[1fr_auto_1fr] gap-3 items-center text-base font-semibold"
                    >
                      <div className="p-3.5 rounded-[10px] bg-[#1A0F26]">{p.prompt}</div>
                      <span className="text-primary font-bold">→</span>
                      <div
                        className={`p-3.5 rounded-[10px] flex items-center justify-between gap-2 ${
                          revealed ? "bg-green-600/25 text-white" : "bg-[#1A0F26] text-[#D6C7E1]"
                        }`}
                      >
                        <span>{revealed ? p.expected || "—" : "?"}</span>
                        {poll && (
                          <span className="font-mono tabular-nums text-xs text-[#D6C7E1]">
                            {p.pct}%
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Put in Order */}
          {kind === "order" && (() => {
            if (!poll && !revealed) {
              const opts = slide.options ?? [];
              const displayOrder =
                localOrder.length === opts.length ? localOrder : opts.map((_, i) => i);
              const rightCount = displayOrder.filter((origIdx, rowIdx) => origIdx === rowIdx).length;

              return (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {displayOrder.map((origIdx, rowIdx) => {
                      const opt = opts[origIdx];
                      if (!opt) return null;
                      const isSel = localOrderSel === rowIdx;
                      const isRight = localOrderChecked && origIdx === rowIdx;
                      const isWrong = localOrderChecked && origIdx !== rowIdx;
                      return (
                        <div
                          key={`${origIdx}-${rowIdx}`}
                          className={`p-3.5 rounded-[10px] flex items-center justify-between gap-3 text-base font-semibold transition-all ${
                            isRight
                              ? "bg-green-600/25 ring-2 ring-green-500"
                              : isWrong
                                ? "bg-rose-500/20 ring-2 ring-rose-500"
                                : isSel
                                  ? "bg-[#2D203C] ring-2 ring-primary"
                                  : "bg-[#1A0F26]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleOrderCardClick(rowIdx)}
                            className="flex-1 flex items-center gap-3 text-left"
                          >
                            <span className="w-8 h-8 rounded-[10px] bg-affair text-white inline-flex items-center justify-center font-mono text-sm font-bold tabular-nums shrink-0">
                              {rowIdx + 1}
                            </span>
                            <span>{opt.text}</span>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={rowIdx === 0}
                              onClick={() => moveLocalOrder(rowIdx, -1)}
                              className="p-1.5 rounded-[10px] bg-[#261934] hover:bg-[#2D203C] disabled:opacity-30"
                              aria-label="Move up"
                            >
                              <ArrowUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={rowIdx === displayOrder.length - 1}
                              onClick={() => moveLocalOrder(rowIdx, 1)}
                              className="p-1.5 rounded-[10px] bg-[#261934] hover:bg-[#2D203C] disabled:opacity-30"
                              aria-label="Move down"
                            >
                              <ArrowDown className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setLocalOrderChecked(true)}
                      className="h-10 px-5 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold"
                    >
                      Check
                    </button>
                    <button
                      type="button"
                      onClick={shuffleOrderAndClear}
                      className="h-10 px-4 rounded-[10px] bg-[#261934] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#2D203C]"
                    >
                      <Shuffle className="w-3.5 h-3.5" /> Shuffle
                    </button>
                    <span className="text-sm text-[#D6C7E1]">
                      {localOrderChecked
                        ? rightCount === opts.length
                          ? "All in order!"
                          : `${rightCount} of ${opts.length} in the right place.`
                        : "Use arrows or tap two cards to swap them."}
                    </span>
                  </div>
                </div>
              );
            }

            return (
              <div className="space-y-3">
                {poll && (
                  <div className="text-sm text-[#D6C7E1] tabular-nums">
                    Exact sequence:{" "}
                    <span className="font-bold text-primary">
                      {res?.exact_count ?? 0} ({res?.exact_pct ?? 0}%)
                    </span>
                  </div>
                )}
                <div className="space-y-2.5">
                  {orderItems.map((it, i) => (
                    <div
                      key={i}
                      className={`p-3.5 rounded-[10px] flex items-center justify-between gap-3 text-base font-semibold ${
                        revealed ? "bg-green-600/20" : "bg-[#1A0F26]"
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <span
                          className={`w-8 h-8 rounded-[10px] inline-flex items-center justify-center font-mono text-sm font-bold tabular-nums ${
                            revealed ? "bg-green-600 text-white" : "bg-affair text-white"
                          }`}
                        >
                          {it.expected_pos}
                        </span>
                        <span>{it.text}</span>
                      </span>
                      {poll && (
                        <span className="font-mono tabular-nums text-xs text-[#D6C7E1]">
                          {it.exact_count} ({it.pct}%)
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {revealed && slide.explain && (
            <div className="p-3.5 rounded-[10px] bg-[#1A0F26] text-sm text-[#D6C7E1]">
              <span className="font-bold text-green-400 mr-2">Explanation:</span>
              {slide.explain}
            </div>
          )}
        </div>

        {/* Scannable Join QR Panel (no random code pill) */}
        {poll && showQr && (
          <div className="p-4 rounded-[10px] bg-[#1A0F26] flex flex-col items-center gap-3 text-center">
            <QrMini url={voteUrl} />
            <div className="text-xs font-semibold text-[#D6C7E1]">Scan to vote</div>
            <a
              href={voteUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full h-9 px-3 rounded-[10px] bg-[#261934] hover:bg-[#2D203C] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              Try as Voter <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
