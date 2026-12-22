import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, CheckCircle2 } from "lucide-react";
import { getNebulaPublicPollApi, submitNebulaPublicVoteApi } from "@/api/nebula";
import { useNebulaPollSocket } from "@/hooks/useNebulaPollSocket";
import { getErrorMessage } from "@/lib/utils";

function getVoterKey(): string {
  try {
    const existing = localStorage.getItem("nebula_voter_key");
    if (existing && existing.length >= 6) return existing;
    const generated = `v_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
    localStorage.setItem("nebula_voter_key", generated);
    return generated;
  } catch {
    return `v_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export default function NebulaVotePage() {
  const { joinCode } = useParams({ strict: false }) as { joinCode: string };
  const code = (joinCode || "").toUpperCase();
  const qc = useQueryClient();
  const voterKey = useMemo(() => getVoterKey(), []);

  const [voterName, setVoterName] = useState(() => {
    try {
      return localStorage.getItem("nebula_voter_name") || "";
    } catch {
      return "";
    }
  });
  const [submitted, setSubmitted] = useState(false);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [ratingVal, setRatingVal] = useState<number | null>(null);
  const [numVal, setNumVal] = useState("");
  const [textVal, setTextVal] = useState("");
  const [matchVals, setMatchVals] = useState<string[]>([]);
  const [orderItems, setOrderItems] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pollQuery = useQuery({
    queryKey: ["nebula-public-poll", code],
    queryFn: () => getNebulaPublicPollApi(code),
    enabled: Boolean(code),
    refetchInterval: 5000,
  });

  const { connected } = useNebulaPollSocket(code, (msg) => {
    if (msg.type === "poll_state" || msg.type === "vote_update") {
      qc.invalidateQueries({ queryKey: ["nebula-public-poll", code] });
    }
  });

  const poll = pollQuery.data;
  const q = poll?.question;
  const kind = q?.kind || "choice";
  const opts = q?.options ?? [];

  useEffect(() => {
    if (!q) return;
    if (kind === "match" && matchVals.length !== opts.length) {
      setMatchVals(opts.map(() => q.pair_choices?.[0] || ""));
    }
    if (kind === "order" && orderItems.length !== opts.length) {
      setOrderItems(opts.map((o) => o.text));
    }
  }, [q?.title, kind, opts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const voteMut = useMutation({
    mutationFn: async () => {
      setErrorMsg(null);
      try {
        if (voterName.trim()) localStorage.setItem("nebula_voter_name", voterName.trim());
      } catch {
        // Ignore storage error
      }
      let answer: Record<string, unknown> = {};
      if (kind === "choice" || kind === "thisorthat") {
        if (pickedIdx === null) throw new Error("Please select an option first.");
        answer = { index: pickedIdx };
      } else if (kind === "rating") {
        if (ratingVal === null) throw new Error("Please choose a rating from 1 to 5.");
        answer = { value: ratingVal };
      } else if (kind === "number") {
        if (numVal.trim() === "") throw new Error("Please enter a number.");
        answer = { value: Number(numVal) };
      } else if (kind === "words" || kind === "open") {
        if (!textVal.trim()) throw new Error("Please enter your response.");
        answer = { text: textVal.trim() };
      } else if (kind === "match") {
        answer = { pairs: matchVals };
      } else if (kind === "order") {
        answer = { order: orderItems };
      }
      return submitNebulaPublicVoteApi(code, {
        voter_key: voterKey,
        voter_name: voterName.trim() || undefined,
        answer,
      });
    },
    onSuccess: () => {
      setSubmitted(true);
      qc.invalidateQueries({ queryKey: ["nebula-public-poll", code] });
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const moveOrder = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= orderItems.length) return;
    const next = [...orderItems];
    [next[idx], next[target]] = [next[target], next[idx]];
    setOrderItems(next);
  };

  if (pollQuery.isLoading) {
    return (
      <div className="min-h-screen bg-[#05030A] text-[#D6C7E1] flex items-center justify-center p-6 text-sm">
        Loading live question
      </div>
    );
  }

  if (pollQuery.isError || !poll || !q) {
    return (
      <div className="min-h-screen bg-[#05030A] text-white flex flex-col items-center justify-center p-6 text-center gap-2">
        <p className="text-base font-semibold">Poll not found</p>
        <p className="text-xs text-[#D6C7E1]">Check the join code ({code}) and try again.</p>
      </div>
    );
  }

  const isClosed = poll.status !== "open";
  const isRevealed = poll.status === "revealed";

  return (
    <div className="min-h-screen bg-[#05030A] text-white flex flex-col items-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-5 my-auto">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-[10px] bg-[#231134] border border-affair text-primary font-mono font-bold tracking-wider">
            {code}
          </span>
          <span className="px-2.5 py-1 rounded-[10px] bg-[#1A0F26] border border-[#2E203C] text-[#D6C7E1] tabular-nums">
            {connected ? "Live" : "Syncing"} {poll.total_votes} voted
          </span>
        </div>

        <div className="p-5 sm:p-6 rounded-[10px] bg-[#231134] border border-affair space-y-5">
          <div className="space-y-2">
            <span className="inline-block px-2.5 py-1 rounded-[10px] bg-affair text-white text-xs font-bold uppercase tracking-wider">
              {q.badge || "LIVE QUESTION"}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold leading-snug">{q.title}</h1>
          </div>

          {/* Optional name input for open answers */}
          {(kind === "open" || kind === "words") && !isClosed && (
            <label className="block space-y-1 text-xs">
              <span className="text-[#D6C7E1]">Your name (optional)</span>
              <input
                type="text"
                value={voterName}
                onChange={(e) => setVoterName(e.target.value)}
                placeholder="Display name"
                className="w-full h-10 px-3 rounded-[10px] bg-[#1A0F26] border border-[#653F84] text-white outline-none focus:border-primary"
              />
            </label>
          )}

          {/* Answer Inputs */}
          {(kind === "choice" || kind === "thisorthat") && (
            <div className={`grid gap-2.5 ${kind === "thisorthat" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
              {opts.map((opt, idx) => {
                const picked = pickedIdx === idx;
                const correct = isRevealed && opt.correct;
                const wrong = isRevealed && picked && !opt.correct;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isClosed}
                    onClick={() => {
                      setPickedIdx(idx);
                      setSubmitted(false);
                    }}
                    className={`w-full p-4 rounded-[10px] border-2 text-left text-sm font-semibold transition-colors ${
                      correct
                        ? "border-green-500 bg-green-500/20 text-white"
                        : wrong
                          ? "border-rose-500 bg-rose-500/20 text-white"
                          : picked
                            ? "border-primary bg-[#2D203C] text-white"
                            : "border-[#D7D2CB]/70 bg-[#1A0F26] text-[#D6C7E1] hover:border-white"
                    }`}
                  >
                    <span className="font-mono mr-2">{String.fromCharCode(65 + idx)}.</span>
                    {opt.text}
                  </button>
                );
              })}
            </div>
          )}

          {kind === "rating" && (
            <div className="grid grid-cols-5 gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={isClosed}
                  onClick={() => {
                    setRatingVal(n);
                    setSubmitted(false);
                  }}
                  className={`h-14 rounded-[10px] border-2 text-lg font-bold tabular-nums ${
                    ratingVal === n
                      ? "border-primary bg-primary text-[#140D21]"
                      : "border-[#D7D2CB]/70 bg-[#1A0F26] text-white hover:border-white"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          )}

          {kind === "number" && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                disabled={isClosed}
                value={numVal}
                onChange={(e) => {
                  setNumVal(e.target.value);
                  setSubmitted(false);
                }}
                placeholder="Enter number"
                className="flex-1 h-12 px-4 rounded-[10px] bg-[#1A0F26] border-2 border-[#653F84] text-white text-lg font-mono tabular-nums outline-none focus:border-primary"
              />
              {q.unit && <span className="text-sm font-semibold text-[#D6C7E1]">{q.unit}</span>}
            </div>
          )}

          {kind === "words" && (
            <input
              type="text"
              disabled={isClosed}
              maxLength={60}
              value={textVal}
              onChange={(e) => {
                setTextVal(e.target.value);
                setSubmitted(false);
              }}
              placeholder="Enter 1-3 words"
              className="w-full h-12 px-4 rounded-[10px] bg-[#1A0F26] border-2 border-[#653F84] text-white text-base outline-none focus:border-primary"
            />
          )}

          {kind === "open" && (
            <textarea
              rows={4}
              disabled={isClosed}
              value={textVal}
              onChange={(e) => {
                setTextVal(e.target.value);
                setSubmitted(false);
              }}
              placeholder="Type your response"
              className="w-full p-3.5 rounded-[10px] bg-[#1A0F26] border-2 border-[#653F84] text-white text-sm outline-none focus:border-primary"
            />
          )}

          {kind === "match" && (
            <div className="space-y-2.5">
              {opts.map((opt, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 items-center text-xs">
                  <div className="p-3 rounded-[10px] bg-[#1A0F26] border border-[#653F84] font-medium">
                    {opt.text}
                  </div>
                  <select
                    disabled={isClosed}
                    value={matchVals[idx] || ""}
                    onChange={(e) => {
                      const next = [...matchVals];
                      next[idx] = e.target.value;
                      setMatchVals(next);
                      setSubmitted(false);
                    }}
                    className="h-10 px-2.5 rounded-[10px] bg-[#1A0F26] border border-[#653F84] text-white"
                  >
                    {(q.pair_choices ?? []).map((pc) => (
                      <option key={pc} value={pc}>
                        {pc}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {kind === "order" && (
            <div className="space-y-2">
              {orderItems.map((item, idx) => (
                <div
                  key={`${item}-${idx}`}
                  className="p-3 rounded-[10px] bg-[#1A0F26] border border-[#653F84] flex items-center justify-between gap-2 text-sm"
                >
                  <span className="font-mono tabular-nums text-primary font-bold">{idx + 1}.</span>
                  <span className="flex-1">{item}</span>
                  {!isClosed && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveOrder(idx, -1)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-[#653F84] disabled:opacity-35"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderItems.length - 1}
                        onClick={() => moveOrder(idx, 1)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-[10px] border border-[#653F84] disabled:opacity-35"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {errorMsg && <p className="text-xs text-rose-400 font-medium">{errorMsg}</p>}

          {submitted && !isClosed && (
            <div className="p-3 rounded-[10px] bg-green-500/15 border border-green-500/40 text-green-400 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Response recorded. You can update it until voting closes.</span>
            </div>
          )}

          {isClosed && !isRevealed && (
            <div className="p-3 rounded-[10px] bg-[#1A0F26] border border-[#653F84] text-[#D6C7E1] text-xs font-medium text-center">
              Voting is closed. Waiting for the instructor to reveal the answer.
            </div>
          )}

          {isRevealed && (q.explain || q.answer != null) && (
            <div className="p-3.5 rounded-[10px] bg-green-500/15 border border-green-500/40 text-white text-xs space-y-1">
              <div className="font-bold text-green-400">Answer Revealed</div>
              {q.answer != null && (
                <div className="tabular-nums font-semibold">
                  Correct: {q.answer} {q.unit || ""}
                </div>
              )}
              {q.explain && <p className="text-[#D6C7E1]">{q.explain}</p>}
            </div>
          )}

          {!isClosed && (
            <button
              type="button"
              disabled={voteMut.isPending}
              onClick={() => voteMut.mutate()}
              className="w-full h-12 rounded-[10px] bg-primary text-[#140D21] text-sm font-bold hover:opacity-90 disabled:opacity-50"
            >
              {voteMut.isPending ? "Submitting" : submitted ? "Update Response" : "Submit Answer"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
