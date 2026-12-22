import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { CheckCircle2, Eye, EyeOff, RotateCcw, Trophy, X } from "lucide-react";
import {
  endRunApi,
  getCurrentQuestionApi,
  getLeaderboardApi,
  getRosterApi,
  getRunApi,
  kickParticipantApi,
  nextQuestionApi,
  restartRunApi,
  revealAllNamesApi,
  revealParticipantNameApi,
  revealRunApi,
  startRunApi,
  type LeaderboardEntry,
  type QuestionResult,
  type RosterEntry,
} from "@/api/games_live";
import { resolveQuizImageUrl } from "@/api/lms";
import { AvatarBadge } from "@/components/games/AvatarBadge";
import { CountdownLeadIn } from "@/components/games/CountdownLeadIn";
import { PodiumBoard } from "@/components/games/PodiumBoard";
import { useToast } from "@/components/ui/toast";
import { useGameRunSocket } from "@/hooks/useGameRunSocket";
import type { NebulaSlide } from "@/types/nebula";

type Phase = "lobby" | "question" | "results" | "ended";

function QrGame({ url }: { url: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#140D21", light: "#FFFFFF" } })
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
      className="w-48 h-48 p-2.5 rounded-[10px] bg-white border-2 border-dashed border-[#653F84] [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function Countdown({
  seconds,
  keyProp,
  onExpire,
}: {
  seconds: number;
  keyProp: string;
  onExpire?: () => void;
}) {
  const [remaining, setRemaining] = useState(seconds);
  const firedRef = useRef(false);
  useEffect(() => {
    setRemaining(seconds);
    firedRef.current = false;
    const start = Date.now();
    const id = setInterval(() => {
      const left = Math.max(0, seconds - Math.floor((Date.now() - start) / 1000));
      setRemaining(left);
      if (left === 0) {
        clearInterval(id);
        if (!firedRef.current) {
          firedRef.current = true;
          onExpire?.();
        }
      }
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyProp, seconds]);

  const pct = seconds > 0 ? remaining / seconds : 0;
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const urgent = remaining <= 5;

  return (
    <div className="relative w-36 h-36 flex-none">
      <svg viewBox="0 0 156 156" className="w-full h-full -rotate-90">
        <circle cx="78" cy="78" r={radius} fill="none" strokeWidth="10" className="stroke-[#261934]" />
        <circle
          cx="78"
          cy="78"
          r={radius}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct)}
          className={`transition-[stroke-dashoffset] duration-200 ${
            urgent ? "stroke-rose-500" : "stroke-[#A880FF]"
          }`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
        <span
          className={`text-4xl font-extrabold leading-none tabular-nums ${
            urgent ? "text-rose-500" : "text-white"
          }`}
        >
          {remaining}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#D6C7E1]">SECONDS</span>
      </div>
    </div>
  );
}

function RevealNamePopover({
  runId,
  participantId,
  nickname,
  isFirst,
}: {
  runId: string;
  participantId: string;
  nickname: string;
  isFirst?: boolean;
}) {
  const [name, setName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reveal = async () => {
    if (name) {
      setName(null);
      return;
    }
    setLoading(true);
    try {
      const res = await revealParticipantNameApi(runId, participantId);
      setName(res.real_name);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={reveal}
      className={`text-sm font-bold hover:underline text-left flex-1 ${
        isFirst ? "text-[#140D21]" : "text-white"
      }`}
      title="Click to reveal real name (staff only)"
    >
      {name ?? nickname}
      {loading && "…"}
    </button>
  );
}

export function EmbeddedLiveGameSlide({
  slide,
  onRunUpdated,
}: {
  slide: NebulaSlide;
  onRunUpdated?: (newRunId: string) => void;
}) {
  const runId = slide.run_id || null;
  const qc = useQueryClient();
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState<QuestionResult[] | null>(null);
  const [showAnswersOnBoard, setShowAnswersOnBoard] = useState(false);
  const [leadIn, setLeadIn] = useState(false);
  const [namesRevealed, setNamesRevealed] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    setRevealed(false);
    setResults(null);
    setShowAnswersOnBoard(false);
    setLeadIn(false);
    setNamesRevealed(false);
    setNames({});
  }, [runId]);

  const runKey = ["nebula-live-game-run", runId];
  const runQuery = useQuery({
    queryKey: runKey,
    queryFn: () => getRunApi(runId!),
    enabled: Boolean(runId),
  });
  const run = runQuery.data;

  const questionQuery = useQuery({
    queryKey: ["nebula-live-game-q", runId, run?.current_question_position],
    queryFn: () => getCurrentQuestionApi(runId!),
    enabled: Boolean(runId) && run?.status === "live",
  });
  const rosterKey = ["nebula-live-game-roster", runId, run?.current_question_position];
  const rosterQuery = useQuery<RosterEntry[]>({
    queryKey: rosterKey,
    queryFn: () => getRosterApi(runId!),
    enabled: Boolean(runId) && (run?.status === "lobby" || run?.status === "live"),
    refetchInterval: run?.status === "lobby" || (run?.status === "live" && !revealed) ? 2500 : false,
  });
  const leaderboardQuery = useQuery<LeaderboardEntry[]>({
    queryKey: ["nebula-live-game-board", runId],
    queryFn: () => getLeaderboardApi(runId!),
    enabled: Boolean(runId) && (revealed || run?.status === "ended"),
  });

  const { connected } = useGameRunSocket(runId, (msg) => {
    if (msg.type === "question_started") {
      setRevealed(false);
      setResults(null);
      setShowAnswersOnBoard(false);
      setLeadIn(true);
      qc.invalidateQueries({ queryKey: runKey });
    } else if (msg.type === "leaderboard_update") {
      setRevealed(true);
      qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
    } else if (msg.type === "game_restarted") {
      toast.success("Game restarted");
      setRevealed(false);
      setResults(null);
      setShowAnswersOnBoard(false);
      setLeadIn(true);
      qc.invalidateQueries({ queryKey: runKey });
    } else if (msg.type === "game_ended") {
      qc.invalidateQueries({ queryKey: runKey });
      qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
    } else if (msg.type === "participant_joined") {
      qc.setQueryData<RosterEntry[]>(rosterKey, (old = []) =>
        old.some((p) => p.participant_id === msg.payload.participant_id)
          ? old
          : [
              ...old,
              {
                participant_id: msg.payload.participant_id,
                nickname: msg.payload.nickname,
                avatar: msg.payload.avatar,
                has_answered_current: false,
              },
            ],
      );
    } else if (msg.type === "participant_updated") {
      qc.setQueryData<RosterEntry[]>(rosterKey, (old = []) =>
        old.map((p) =>
          p.participant_id === msg.payload.participant_id
            ? { ...p, nickname: msg.payload.nickname, avatar: msg.payload.avatar }
            : p,
        ),
      );
    } else if (msg.type === "participant_answered") {
      qc.setQueryData<RosterEntry[]>(rosterKey, (old = []) =>
        old.map((p) =>
          p.participant_id === msg.payload.participant_id ? { ...p, has_answered_current: true } : p,
        ),
      );
    } else if (msg.type === "participant_removed") {
      qc.setQueryData<RosterEntry[]>(rosterKey, (old = []) =>
        old.filter((p) => p.participant_id !== msg.payload.participant_id),
      );
      qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
    }
  });

  useEffect(() => {
    if (!connected || !runId) return;
    qc.invalidateQueries({ queryKey: runKey });
    qc.invalidateQueries({ queryKey: rosterKey });
    qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  const startMut = useMutation({
    mutationFn: () => startRunApi(runId!),
    onSuccess: () => {
      setRevealed(false);
      setShowAnswersOnBoard(false);
      setLeadIn(true);
      qc.invalidateQueries({ queryKey: runKey });
    },
  });
  const revealMut = useMutation({
    mutationFn: () => revealRunApi(runId!),
    onSuccess: (r) => {
      setResults(r);
      setRevealed(true);
      qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
    },
  });
  const nextMut = useMutation({
    mutationFn: () => nextQuestionApi(runId!),
    onSuccess: () => {
      setRevealed(false);
      setResults(null);
      setShowAnswersOnBoard(false);
      setLeadIn(true);
      qc.invalidateQueries({ queryKey: runKey });
    },
  });
  const restartMut = useMutation({
    mutationFn: () => restartRunApi(runId!),
    onSuccess: (newRun) => {
      setRevealed(false);
      setResults(null);
      setShowAnswersOnBoard(false);
      setLeadIn(true);
      setNamesRevealed(false);
      toast.success("Restarted — everyone is back in the lobby");
      qc.invalidateQueries({ queryKey: runKey });
      if (newRun?.id) onRunUpdated?.(newRun.id);
    },
  });
  const endMut = useMutation({
    mutationFn: () => endRunApi(runId!),
    onSuccess: () => qc.invalidateQueries({ queryKey: runKey }),
  });
  const revealNamesMut = useMutation({
    mutationFn: () => revealAllNamesApi(runId!),
    onSuccess: (rows) => {
      setNames(Object.fromEntries(rows.map((r) => [r.participant_id, r.real_name])));
      setNamesRevealed(true);
    },
  });

  if (!runId) {
    return (
      <div className="w-full h-full bg-[#05030A] text-white flex flex-col items-center justify-center gap-3 p-8 text-center">
        <Trophy className="w-12 h-12 text-[#A880FF]" />
        <h2 className="text-2xl font-bold">{slide.game_title || slide.title || "Live Quiz Game"}</h2>
        <p className="text-sm text-[#D6C7E1]">
          Pick a quiz template or create a new quiz in the inspector to start a live run.
        </p>
      </div>
    );
  }

  if (runQuery.isLoading || !run) {
    return (
      <div className="w-full h-full bg-[#05030A] text-[#D6C7E1] flex items-center justify-center text-sm">
        Loading Live Quiz Game
      </div>
    );
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
  const joinUrl = `${origin}/learn/games/${runId}`;
  const roster = rosterQuery.data ?? [];
  const board = leaderboardQuery.data ?? [];
  const answered = roster.filter((p) => p.has_answered_current).length;
  const question = questionQuery.data;
  const phase: Phase =
    run.status === "ended"
      ? "ended"
      : run.status === "lobby"
        ? "lobby"
        : revealed
          ? "results"
          : "question";

  const correctResult = (results ?? []).find((r) => r.is_correct);
  const classFuelPct = correctResult ? correctResult.pct : 0;

  return (
    <div className="w-full h-full bg-[#05030A] text-white p-5 sm:p-7 flex flex-col gap-5 overflow-y-auto tabular-nums">
      <style>{`
        @keyframes spPop { from { transform: scale(0); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes spGrow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
        @keyframes spLbIn { from { transform: translateY(14px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        .sp-pop { animation: spPop 360ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        .sp-grow { transform-origin: bottom; animation: spGrow 700ms 150ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        .sp-lb-in { animation: spLbIn 420ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
        @media (prefers-reduced-motion: reduce) {
          .sp-pop, .sp-grow, .sp-lb-in { animation: none !important; }
        }
      `}</style>

      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5">
          {run.blackout_active && phase !== "lobby" && (
            <span
              title="Blackout round — students only see their own score now. You still see everything."
              className="inline-flex items-center text-[#D6C7E1]"
            >
              <EyeOff className="w-4 h-4" />
            </span>
          )}
          <span className="font-bold text-base">{slide.game_title || slide.title}</span>
          <span className="text-xs text-[#D6C7E1]">
            Run {run.run_no} · {run.total_questions} question{run.total_questions === 1 ? "" : "s"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={restartMut.isPending}
            onClick={() => restartMut.mutate()}
            className="h-8 px-3 rounded-[10px] bg-[#261934] text-white text-xs font-bold hover:bg-[#2D203C] inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Restart
          </button>
          {run.status !== "ended" && (
            <button
              type="button"
              disabled={endMut.isPending}
              onClick={() => endMut.mutate()}
              className="h-8 px-3 rounded-[10px] bg-[#261934] text-rose-500 text-xs font-bold hover:bg-rose-500/15"
            >
              End
            </button>
          )}
        </div>
      </div>

      {/* 1. LAUNCH PAD (LOBBY) */}
      {phase === "lobby" && (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-6 items-stretch">
          <div className="flex-1 flex flex-col justify-between gap-5">
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
              {roster.length} crew aboard
            </h1>
            <div className="flex-1 grid grid-cols-3 sm:grid-cols-4 gap-4 content-center">
              {roster.map((p, idx) => (
                <div
                  key={p.participant_id}
                  style={{ animationDelay: `${Math.min(idx, 12) * 50}ms` }}
                  className="sp-pop group relative flex flex-col items-center gap-1.5 text-center font-bold text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      void kickParticipantApi(runId, p.participant_id)
                        .then(() => {
                          qc.setQueryData<RosterEntry[]>(rosterKey, (old = []) =>
                            old.filter((r) => r.participant_id !== p.participant_id),
                          );
                          qc.invalidateQueries({ queryKey: ["nebula-live-game-board", runId] });
                          toast.success(`Removed ${p.nickname}`);
                        })
                        .catch(() => toast.error("Could not remove player"));
                    }}
                    title={`Kick ${p.nickname}`}
                    aria-label={`Kick ${p.nickname}`}
                    style={{ backgroundColor: "#E11D48" }}
                    className="absolute top-0 right-1 w-6 h-6 rounded-full text-white flex items-center justify-center opacity-0 group-hover:opacity-100 hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <AvatarBadge avatar={p.avatar} nickname={p.nickname} size={96} />
                  <span className="break-words w-full">{p.nickname}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                disabled={startMut.isPending}
                onClick={() => startMut.mutate()}
                className="h-11 px-7 rounded-[10px] bg-[#A880FF] text-[#140D21] text-base font-extrabold hover:opacity-90 disabled:opacity-50"
              >
                {startMut.isPending ? "Launching…" : "Launch"}
              </button>
              <span className="text-xs font-mono text-[#D6C7E1] break-all">{joinUrl}</span>
            </div>
          </div>

          <div className="w-full md:w-[32%] bg-[#1A0F26] border border-[#2E203C] rounded-[10px] p-5 flex flex-col items-center justify-center gap-4 text-center">
            <QrGame url={joinUrl} />
            <h2 className="text-xl font-bold">Scan to join</h2>
          </div>
        </div>
      )}

      {/* 2a. 3-2-1-GO LEAD-IN */}
      {phase === "question" && question && leadIn && (
        <div className="flex-1 flex items-center justify-center bg-[#1A0F26] rounded-[10px] p-6">
          <CountdownLeadIn onDone={() => setLeadIn(false)} />
        </div>
      )}

      {/* 2b. LIVE QUESTION */}
      {phase === "question" && question && !leadIn && (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-5">
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-3">
              <b className="text-sm text-[#D6C7E1]">
                Question {question.position} of {run.total_questions}
              </b>
              <button
                type="button"
                onClick={() => setShowAnswersOnBoard((prev) => !prev)}
                className={`h-8 px-3 rounded-[10px] text-xs font-bold flex items-center gap-1.5 ${
                  showAnswersOnBoard
                    ? "bg-green-600 text-white"
                    : "bg-[#261934] text-white hover:bg-[#2D203C]"
                }`}
              >
                {showAnswersOnBoard ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showAnswersOnBoard ? "Hide answers" : "Reveal answers"}</span>
              </button>
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-extrabold leading-snug">
              {question.prompt}
            </h2>

            {question.image_url && (
              <div className="overflow-hidden rounded-[10px] bg-[#1A0F26] flex justify-center p-2 max-h-52">
                <img
                  src={resolveQuizImageUrl(question.image_url)}
                  alt="Question diagram"
                  className="max-h-48 w-auto object-contain rounded-[10px]"
                />
              </div>
            )}

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {question.options.map((o, i) => {
                const showCorrect = showAnswersOnBoard && o.is_correct;
                return (
                  <div
                    key={i}
                    className={`rounded-[10px] p-4 sm:p-5 flex items-center gap-3.5 text-lg font-extrabold transition-colors ${
                      showCorrect ? "bg-green-600 text-white" : "bg-[#653F84] text-white"
                    }`}
                  >
                    <span className="shrink-0">{String.fromCharCode(65 + i)}.</span>
                    <span className="flex-1">{o.text}</span>
                    {showCorrect && <CheckCircle2 size={20} className="shrink-0" />}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="w-full lg:w-[270px] flex-none bg-[#1A0F26] rounded-[10px] p-5 flex flex-col items-center justify-between gap-4 text-center">
            <Countdown
              seconds={question.time_limit_seconds}
              keyProp={question.id}
              onExpire={() => {
                if (!revealMut.isPending && !revealed) revealMut.mutate();
              }}
            />
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#D6C7E1]">ANSWERED</div>
              <div className="text-3xl font-extrabold mt-0.5">
                {answered} <span className="text-base text-[#D6C7E1]">/ {roster.length}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => revealMut.mutate()}
              disabled={revealMut.isPending}
              className="w-full h-11 rounded-[10px] bg-[#A880FF] text-[#140D21] text-sm font-extrabold hover:opacity-90 disabled:opacity-50"
            >
              {revealMut.isPending ? "Ending…" : "End round"}
            </button>
          </div>
        </div>
      )}

      {/* 3. REVEAL / RESULTS + LEADERBOARD */}
      {phase === "results" && (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-5">
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-4">
            <h2 className="text-2xl font-extrabold leading-snug">
              {correctResult ? correctResult.text : "Round Results"}
            </h2>

            <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-4 items-end min-h-[160px]">
              {(results ?? []).map((r) => {
                const barHeight = Math.max(8, r.pct);
                return (
                  <div
                    key={r.index}
                    className="h-full flex flex-col justify-end items-center gap-2 font-extrabold"
                  >
                    <span className={`text-sm ${r.is_correct ? "text-green-500" : "text-[#D6C7E1]"}`}>
                      {r.count} ({r.pct}%)
                    </span>
                    <div className="flex-1 w-full flex items-end min-h-[96px]">
                      <div
                        className={`sp-grow w-full rounded-[10px] ${
                          r.is_correct ? "bg-green-600" : "bg-[#653F84]"
                        }`}
                        style={{ height: `${barHeight}%` }}
                      />
                    </div>
                    <span className="text-xs text-center break-words w-full">
                      {String.fromCharCode(65 + r.index)}. {r.text}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <b className="text-xs uppercase tracking-wider text-[#D6C7E1]">Class fuel</b>
              <div className="flex-1 h-4 rounded-[10px] bg-[#261934] overflow-hidden">
                <div
                  className="h-full rounded-[10px] bg-[#653F84] transition-[width] duration-500"
                  style={{ width: `${Math.max(4, classFuelPct)}%` }}
                />
              </div>
              <b className="text-sm">{classFuelPct}%</b>
              <button
                type="button"
                onClick={() => nextMut.mutate()}
                disabled={nextMut.isPending}
                className="h-10 px-6 rounded-[10px] bg-[#A880FF] text-[#140D21] text-sm font-extrabold hover:opacity-90 disabled:opacity-50"
              >
                {nextMut.isPending
                  ? "…"
                  : run.current_question_position === run.total_questions
                    ? "Show winners"
                    : "Next question"}
              </button>
            </div>
          </div>

          <div className="w-full lg:w-[32%] bg-[#1A0F26] border border-[#2E203C] rounded-[10px] p-5 flex flex-col gap-2.5">
            <h2 className="text-xl font-extrabold mb-1">Leaderboard</h2>
            {board.slice(0, 6).map((row, i) => {
              const isFirst = i === 0;
              return (
                <div
                  key={row.participant_id}
                  style={{ animationDelay: `${i * 70}ms` }}
                  className={`sp-lb-in flex items-center gap-2.5 px-3 py-2 rounded-[10px] font-bold ${
                    isFirst ? "bg-[#A880FF] text-[#140D21]" : "bg-[#261934] text-white"
                  }`}
                >
                  <span className="w-5 text-xs">{i + 1}</span>
                  <AvatarBadge avatar={row.avatar} nickname={row.nickname} size={32} />
                  <RevealNamePopover
                    runId={runId}
                    participantId={row.participant_id}
                    nickname={row.nickname}
                    isFirst={isFirst}
                  />
                  <span className="text-sm">{row.score}</span>
                </div>
              );
            })}
            {board.length === 0 && (
              <p className="text-xs text-[#D6C7E1]">Waiting for first scores…</p>
            )}
          </div>
        </div>
      )}

      {/* 4. FINAL PODIUM */}
      {phase === "ended" && (
        <div className="my-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-2xl font-extrabold">Final Winners</h2>
            <button
              type="button"
              onClick={() => (namesRevealed ? setNamesRevealed(false) : revealNamesMut.mutate())}
              className="h-9 px-3 rounded-[10px] bg-[#261934] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#2D203C]"
            >
              {namesRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {namesRevealed ? "Hide Names" : "Reveal Names"}
            </button>
          </div>
          <PodiumBoard entries={board} revealedNames={namesRevealed ? names : undefined} />
        </div>
      )}
    </div>
  );
}
