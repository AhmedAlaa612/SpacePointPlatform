import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  Flame,
  Fuel,
  Infinity as InfinityIcon,
  Orbit,
  PlayCircle,
  RefreshCw,
  Rocket,
  Search,
  Shield,
  Star,
  Target,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  completeOrbitDailyMission,
  completeOrbitLesson,
  fetchOrbitCatalog,
  fetchOrbitState,
  spendOrbitFuel,
  updateOrbitReminder,
  type OrbitDailyCompleteResult,
  type OrbitLessonCompleteResult,
  type OrbitReviewOutcome,
  type OrbitState,
} from "@/api/lms";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import {
  ORBIT_MAX_FUEL,
  buildDailyMissionQuestions,
  buildLessonQuestions,
  buildOrbitCatalogIndex,
  txt,
  type OrbitLesson,
  type OrbitResolvedQuestion,
  type OrbitTrackFull,
} from "./orbitData";
import { OrbitGamesLab } from "./OrbitGamesLab";
import { OrbitQuestionCard } from "./OrbitQuestionCard";
import { isOrbitSoundEnabled, orbitSfx, setOrbitSoundEnabled } from "./orbitSound";

type OrbitTab = "today" | "tracks" | "daily-mission" | "games-lab";

const NODE_OFFSETS = [0, 36, 56, 36, 0, -36, -56, -36];

function formatCountdown(resetsAtIso?: string): string {
  if (!resetsAtIso) return "--:--:--";
  const ms = Math.max(0, Date.parse(resetsAtIso) - Date.now());
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function minuteToInput(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function inputToMinute(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Math.max(0, Math.min(23, Number(hStr) || 0));
  const m = Math.max(0, Math.min(59, Number(mStr) || 0));
  return h * 60 + m;
}

export default function LearnOrbit() {
  const { currentUser, roles } = useAuth();
  const isObserver = roles.includes("observer") || currentUser?.roles?.includes("observer");
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<OrbitTab>("today");
  const [soundOn, setSoundOn] = useState<boolean>(() => isOrbitSoundEnabled());

  const { data: orbitState } = useQuery({
    queryKey: ["orbit-state"],
    queryFn: fetchOrbitState,
    enabled: !!currentUser,
    staleTime: 20_000,
  });

  const { data: catalogRaw } = useQuery({
    queryKey: ["orbit-catalog"],
    queryFn: fetchOrbitCatalog,
    staleTime: 60_000,
  });

  const catalog = useMemo(() => buildOrbitCatalogIndex(catalogRaw), [catalogRaw]);

  const syncState = (next: OrbitState) => {
    queryClient.setQueryData(["orbit-state"], next);
  };

  const spendFuelMut = useMutation({
    mutationFn: spendOrbitFuel,
    onSuccess: (res) => syncState(res),
  });

  const [lessonResult, setLessonResult] = useState<OrbitLessonCompleteResult | null>(null);
  const completeLessonMut = useMutation({
    mutationFn: ({
      lessonId,
      trackId,
      correct,
      total,
      reviews,
    }: {
      lessonId: string;
      trackId: string;
      correct: number;
      total: number;
      reviews: OrbitReviewOutcome[];
    }) => completeOrbitLesson(lessonId, { track_id: trackId, correct, total, reviews }),
    onSuccess: (res) => {
      syncState(res);
      setLessonResult(res);
      if (res.passed) {
        orbitSfx.complete();
      }
      void queryClient.invalidateQueries({ queryKey: ["lms-leaderboard"] });
    },
  });

  const [rewardNotice, setRewardNotice] = useState<string | null>(null);
  const completeDailyMut = useMutation({
    mutationFn: completeOrbitDailyMission,
    onSuccess: (res: OrbitDailyCompleteResult) => {
      syncState(res);
      if (res.already_used_today) {
        setRewardNotice("Today's Daily Mission was already completed.");
      } else if (res.passed) {
        if (res.fuel_refilled > 0) {
          orbitSfx.refuel();
        } else {
          orbitSfx.complete();
        }
        const parts: string[] = [];
        if (res.awarded_points > 0) parts.push(`+${res.awarded_points} LMS pts`);
        if (res.fuel_refilled > 0) parts.push(`+${res.fuel_refilled} energy restored (${res.fuel}/${res.max_fuel})`);
        setRewardNotice(
          parts.length > 0
            ? `Daily Mission passed — ${parts.join(", ")}. Today's streak is secured!`
            : "Daily Mission passed — today's streak is secured!",
        );
      } else {
        setRewardNotice("Scored below 60% — no points or energy were deducted. Try again tomorrow at midnight GST.");
      }
    },
  });

  const updateReminderMut = useMutation({
    mutationFn: updateOrbitReminder,
    onSuccess: (res) => syncState(res),
  });

  const userTimezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }, []);

  const [countdown, setCountdown] = useState(() => formatCountdown(orbitState?.resets_at));
  useEffect(() => {
    setCountdown(formatCountdown(orbitState?.resets_at));
    const timer = setInterval(() => {
      setCountdown(formatCountdown(orbitState?.resets_at));
    }, 1000);
    return () => clearInterval(timer);
  }, [orbitState?.resets_at]);

  const streak = orbitState?.streak ?? 0;
  const completedToday = orbitState?.completed_today ?? false;
  const orbitPoints = orbitState?.orbit_points ?? 0;
  const milestoneEarned = orbitState?.milestone_earned ?? false;
  const weekDays = orbitState?.week ?? [];
  const fuel = orbitState?.fuel ?? ORBIT_MAX_FUEL;
  const dailyMissionUsedToday = orbitState?.daily_mission_used_today ?? orbitState?.refueled_today ?? false;
  const todayDate = orbitState?.today_date ?? new Date().toISOString().slice(0, 10);
  const dueReviews = orbitState?.due_reviews ?? [];
  const completedLessonsList = orbitState?.completed_lessons ?? [];
  const completedLessonMap = useMemo(
    () => new Map(completedLessonsList.filter((l) => l.passed).map((l) => [l.lesson_id, l])),
    [completedLessonsList],
  );
  const completedLessonIds = useMemo(
    () => completedLessonsList.filter((l) => l.passed).map((l) => l.lesson_id),
    [completedLessonsList],
  );

  const weeklyDone = completedToday && streak > 0 && streak % 7 === 0;
  const weeklyProgress = weeklyDone ? 7 : streak % 7;
  const milestoneDone = milestoneEarned || streak >= 30;

  const [activeLesson, setActiveLesson] = useState<OrbitLesson | null>(null);
  const [lessonPhase, setLessonPhase] = useState<"cards" | "quiz" | "summary">("cards");
  const [cardIdx, setCardIdx] = useState(0);
  const [lessonSeed, setLessonSeed] = useState("init");
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizOutcomes, setQuizOutcomes] = useState<OrbitReviewOutcome[]>([]);
  const [questionAnswered, setQuestionAnswered] = useState(false);

  const [selectedTrack, setSelectedTrack] = useState<OrbitTrackFull | null>(null);
  const [trackFilter, setTrackFilter] = useState<"all" | "school" | "university">("all");
  const [trackSearch, setTrackSearch] = useState("");

  const [dailyIdx, setDailyIdx] = useState(0);
  const [dailyOutcomes, setDailyOutcomes] = useState<OrbitReviewOutcome[]>([]);
  const [dailyObserverSummary, setDailyObserverSummary] = useState<{ correct: number; total: number } | null>(null);

  const [remTime, setRemTime] = useState(minuteToInput(orbitState?.reminder.reminder_minute ?? 1200));
  useEffect(() => {
    if (orbitState?.reminder) {
      setRemTime(minuteToInput(orbitState.reminder.reminder_minute));
    }
  }, [orbitState?.reminder]);

  const currentNextLesson = useMemo(() => {
    for (const unit of catalog.units) {
      for (const lid of unit.lessonIds) {
        if (!completedLessonMap.has(lid)) {
          const found = catalog.lessonMap.get(lid);
          if (found) return found;
        }
      }
    }
    return catalog.lessonMap.get(catalog.units[0]?.lessonIds[0] ?? "") ?? catalog.allLessons[0];
  }, [catalog, completedLessonMap]);

  const lessonQuestions: OrbitResolvedQuestion[] = useMemo(() => {
    if (!activeLesson) return [];
    return buildLessonQuestions(activeLesson, lessonSeed);
  }, [activeLesson, lessonSeed]);

  const dailyMissionQuestions: OrbitResolvedQuestion[] = useMemo(() => {
    return buildDailyMissionQuestions(dueReviews, completedLessonIds, todayDate, 0, catalog);
  }, [dueReviews, completedLessonIds, todayDate, catalog]);

  const openLesson = (lesson: OrbitLesson) => {
    const cards = lesson.cards ?? [];
    setActiveLesson(lesson);
    setCardIdx(0);
    setQuizIdx(0);
    setQuizOutcomes([]);
    setQuestionAnswered(false);
    setLessonResult(null);
    setLessonSeed(`${lesson.id}:${Date.now()}`);
    setLessonPhase(cards.length > 0 ? "cards" : "quiz");
  };

  const handleQuestionResult = (
    question: OrbitResolvedQuestion,
    ok: boolean,
    inLesson: boolean,
    meta?: { choiceIndex?: number | null; durationSec?: number | null },
  ) => {
    const item: OrbitReviewOutcome = {
      question_id: question.baseId,
      correct: ok,
      ...(meta?.choiceIndex != null ? { choice_index: meta.choiceIndex } : {}),
      ...(meta?.durationSec != null ? { duration_sec: meta.durationSec } : {}),
    };
    if (inLesson) {
      setQuestionAnswered(true);
      setQuizOutcomes((prev) => [...prev, item]);
      if (!ok && !isObserver) {
        spendFuelMut.mutate();
      }
    } else {
      setDailyOutcomes((prev) => [...prev, item]);
    }
  };

  const filteredTracks = useMemo(() => {
    const q = trackSearch.trim().toLowerCase();
    return catalog.tracks.filter((tr) => {
      if (trackFilter !== "all" && tr.audience && tr.audience !== "all" && tr.audience !== trackFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tr.title.en.toLowerCase().includes(q) ||
        tr.description.en.toLowerCase().includes(q) ||
        tr.lessons.some((l) => l.title.en.toLowerCase().includes(q))
      );
    });
  }, [catalog.tracks, trackFilter, trackSearch]);

  const fuelLabel = isObserver
    ? "Unlimited Fuel"
    : fuel === 0
      ? `Fuel empty · refills in ${countdown}`
      : `Fuel ${fuel} of ${ORBIT_MAX_FUEL} · refills in ${countdown}`;

  const reminderEnabled = orbitState?.reminder.enabled ?? false;
  const firstName = currentUser?.full_name?.trim().split(/\s+/)[0] || "Explorer";

  return (
    <div className="orbit-ui min-h-screen bg-[var(--orbit-bg)]">
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 pb-16 pt-6 sm:px-6 md:gap-6 md:pt-10 lg:px-8">
        {/* Header + Telemetry */}
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-[2px] text-[var(--orbit-primary)] md:hidden">
              Orbit · SpacePoint
            </span>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--orbit-ink)] md:text-3xl">
              Hi {firstName}
            </h1>
            <p className="text-sm text-[var(--orbit-muted)]">A few minutes of space every day</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 md:gap-3">
            <div className="flex flex-col items-center rounded-2xl bg-[var(--orbit-card)] px-3.5 py-2">
              <span className="flex items-center gap-1 font-display text-base font-extrabold text-[var(--orbit-primary)] tabular-nums">
                <Rocket className="size-4" />
                {orbitPoints.toLocaleString()}
              </span>
              <span className="text-[10px] text-[var(--orbit-muted)]">points</span>
            </div>

            <div
              className="flex items-center gap-1.5 rounded-2xl bg-[var(--orbit-card)] px-3 py-2"
              title={fuelLabel}
              aria-label={fuelLabel}
            >
              <Fuel
                className={cn(
                  "size-4",
                  fuel === 0
                    ? "text-[var(--orbit-error)]"
                    : fuel <= 2
                      ? "text-[var(--orbit-streak)]"
                      : "text-[var(--orbit-secondary)]",
                )}
              />
              {isObserver ? (
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--orbit-secondary)]">
                  <InfinityIcon className="size-4" />
                  Unlimited
                </span>
              ) : (
                <span className="flex items-center gap-1.5" dir="ltr">
                  <span className="flex gap-[3px]">
                    {Array.from({ length: ORBIT_MAX_FUEL }).map((_, i) => (
                      <span
                        key={i}
                        className={cn(
                          "h-3.5 w-2 rounded-sm transition-colors",
                          i < fuel
                            ? fuel === 0
                              ? "bg-[var(--orbit-error)]"
                              : fuel <= 2
                                ? "bg-[var(--orbit-streak)]"
                                : "bg-[var(--orbit-secondary)]"
                            : "bg-[var(--orbit-card-high)]",
                        )}
                      />
                    ))}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--orbit-muted)] tabular-nums">{countdown}</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 px-1 text-sm font-semibold text-[var(--orbit-ink)] tabular-nums">
              <Flame className="size-4 text-[var(--orbit-streak)]" />
              {streak}d streak
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !soundOn;
                setOrbitSoundEnabled(next);
                setSoundOn(next);
                if (next) orbitSfx.correct();
              }}
              title={soundOn ? "Mute sounds" : "Enable sounds"}
              aria-label={soundOn ? "Mute Orbit sounds" : "Enable Orbit sounds"}
              aria-pressed={soundOn}
              className="flex size-9 cursor-pointer items-center justify-center rounded-2xl bg-[var(--orbit-card)] px-0 text-[var(--orbit-muted)] transition-colors hover:bg-[var(--orbit-card-high)] hover:text-[var(--orbit-ink)]"
            >
              {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-[2rem] bg-[var(--orbit-card)] p-1">
          {(
            [
              { key: "today", label: "Today" },
              { key: "tracks", label: `Tracks (${catalog.tracks.length})` },
              { key: "daily-mission", label: "Daily Mission" },
              { key: "games-lab", label: "Games" },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setActiveLesson(null);
                setSelectedTrack(null);
              }}
              className={cn(
                "cursor-pointer rounded-[2rem] px-4 py-2 font-display text-sm font-bold transition-colors",
                tab === item.key
                  ? "bg-[var(--orbit-primary)] text-white"
                  : "bg-transparent text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Fuel Lockout Banner */}
        {!isObserver && fuel === 0 && tab !== "daily-mission" && (
          <div className="flex flex-col gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Fuel className="mt-0.5 size-5 shrink-0 text-[var(--orbit-streak)]" />
              <div className="flex flex-col gap-1">
                <strong className="font-display text-base font-extrabold text-[var(--orbit-ink)]">Out of fuel</strong>
                <p className="text-xs leading-5 text-[var(--orbit-muted)]">
                  {dailyMissionUsedToday
                    ? `Energy refills automatically in ${countdown}.`
                    : `Your tank refills automatically in ${countdown}. Or score 60%+ in today's Daily Mission to restore +2 energy.`}
                </p>
              </div>
            </div>
            {!dailyMissionUsedToday && (
              <button
                type="button"
                onClick={() => {
                  setTab("daily-mission");
                  setActiveLesson(null);
                  setDailyIdx(0);
                  setDailyOutcomes([]);
                  setDailyObserverSummary(null);
                }}
                className="shrink-0 cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-5 py-3 font-display text-sm font-bold text-white transition hover:brightness-110"
              >
                Refuel with Daily Mission
              </button>
            )}
          </div>
        )}

        {/* ACTIVE LESSON RUNNER (Teaching Cards FIRST -> Quiz Questions -> Summary) */}
        {activeLesson && (
          <div className="mx-auto flex w-full max-w-[680px] flex-col gap-5">
            <div className="flex items-center justify-between gap-3 px-1">
              <button
                type="button"
                onClick={() => {
                  setActiveLesson(null);
                  setQuestionAnswered(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--orbit-muted)] transition-colors hover:text-[var(--orbit-ink)]"
              >
                <ArrowLeft className="size-3.5" /> Back
              </button>
              <span className="text-xs font-semibold tabular-nums text-[var(--orbit-muted)]">
                {txt(activeLesson.title)} ·{" "}
                {lessonPhase === "cards"
                  ? `Card ${cardIdx + 1}/${activeLesson.cards?.length ?? 0}`
                  : lessonPhase === "quiz"
                    ? `${quizIdx + 1}/${lessonQuestions.length}`
                    : "Done"}
              </span>
            </div>

            {lessonPhase === "cards" && activeLesson.cards?.[cardIdx] && (
              <div className="flex flex-col gap-6 rounded-[2rem] bg-[var(--orbit-card)] p-6 sm:p-8">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-bold uppercase tracking-[2px] text-[var(--orbit-primary)]">
                    {txt(catalog.trackMap.get(activeLesson.trackId)?.title)}
                  </span>
                  <h2 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)]">
                    {txt(activeLesson.cards[cardIdx].title)}
                  </h2>
                </div>

                <p className="text-base leading-7 text-[var(--orbit-ink)]">
                  {txt(activeLesson.cards[cardIdx].body)}
                </p>

                {activeLesson.cards[cardIdx].formula && (
                  <div className="rounded-2xl bg-[var(--orbit-card-high)] px-5 py-4 font-mono text-sm font-bold text-[var(--orbit-primary)]">
                    {activeLesson.cards[cardIdx].formula}
                  </div>
                )}

                {activeLesson.cards[cardIdx].videoUrl && (
                  <a
                    href={activeLesson.cards[cardIdx].videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex w-fit items-center gap-2 rounded-2xl bg-[var(--orbit-card-high)] px-4 py-2.5 text-xs font-bold text-[var(--orbit-secondary)] hover:brightness-95"
                  >
                    Watch explainer
                  </a>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2.5">
                    {cardIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => setCardIdx((i) => i - 1)}
                        className="cursor-pointer rounded-[2rem] bg-[var(--orbit-card-high)] px-5 py-3 font-display text-sm font-bold text-[var(--orbit-ink)]"
                      >
                        Previous
                      </button>
                    )}
                    {cardIdx + 1 < activeLesson.cards.length ? (
                      <button
                        type="button"
                        onClick={() => setCardIdx((i) => i + 1)}
                        className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white shadow-[inset_0_-4px_0_rgba(0,0,0,0.18)]"
                      >
                        Next card
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setLessonPhase("quiz")}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white shadow-[inset_0_-4px_0_rgba(0,0,0,0.18)]"
                      >
                        Start Quiz
                        <ArrowRight className="size-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setLessonPhase("quiz")}
                    className="cursor-pointer text-xs font-semibold text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]"
                  >
                    Skip to quiz →
                  </button>
                </div>
              </div>
            )}

            {lessonPhase === "quiz" && fuel <= 0 && !isObserver && !questionAnswered && (
              <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-8 text-center">
                <Fuel className="size-10 text-[var(--orbit-streak)]" />
                <h3 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)]">Out of energy</h3>
                <p className="max-w-md text-sm text-[var(--orbit-muted)]">
                  {dailyMissionUsedToday
                    ? `You've used today's Daily Mission restore. Your energy refills to ${ORBIT_MAX_FUEL} in ${countdown}.`
                    : "Take today's 5-question Daily Mission (60%+ accuracy) to restore +2 energy once today."}
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  {!dailyMissionUsedToday && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveLesson(null);
                        setTab("daily-mission");
                        setDailyIdx(0);
                        setDailyOutcomes([]);
                      }}
                      className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                    >
                      Restore +2 with Daily Mission
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveLesson(null)}
                    className="cursor-pointer rounded-[2rem] bg-[var(--orbit-card-high)] px-5 py-3 font-display text-sm font-bold text-[var(--orbit-ink)]"
                  >
                    Back to map
                  </button>
                </div>
              </div>
            )}

            {lessonPhase === "quiz" && (fuel > 0 || isObserver || questionAnswered) && lessonQuestions[quizIdx] && (
              <OrbitQuestionCard
                question={lessonQuestions[quizIdx]}
                accentHex={catalog.trackMap.get(activeLesson.trackId)?.color ?? "#653F84"}
                showMascot
                spendsFuel={!isObserver}
                disabledFuel={fuel <= 0 && !isObserver && !questionAnswered}
                onResult={(ok, meta) => handleQuestionResult(lessonQuestions[quizIdx], ok, true, meta)}
                onNext={() => {
                  setQuestionAnswered(false);
                  if (quizIdx + 1 < lessonQuestions.length) {
                    if (fuel <= 0 && !isObserver) {
                      orbitSfx.empty();
                    }
                    setQuizIdx((i) => i + 1);
                  } else {
                    const correctCount = quizOutcomes.filter((o) => o.correct).length;
                    setLessonPhase("summary");
                    if (!isObserver) {
                      completeLessonMut.mutate({
                        lessonId: activeLesson.id,
                        trackId: activeLesson.trackId,
                        correct: correctCount,
                        total: Math.max(quizOutcomes.length, lessonQuestions.length),
                        reviews: quizOutcomes,
                      });
                    }
                  }
                }}
              />
            )}

            {lessonPhase === "summary" && (() => {
              const correctCnt = quizOutcomes.filter((o) => o.correct).length;
              const totalCnt = Math.max(quizOutcomes.length, lessonQuestions.length);
              const pct = totalCnt > 0 ? Math.round((100 * correctCnt) / totalCnt) : 100;
              const passed = lessonResult ? lessonResult.passed : pct >= 60;
              return (
                <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-8 text-center">
                  <CheckCircle2 className={cn("size-12", passed ? "text-[var(--orbit-success)]" : "text-[var(--orbit-streak)]")} />
                  <h3 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)]">
                    {passed ? "Lesson passed!" : "Keep practicing"}
                  </h3>
                  <p className="font-mono text-base font-bold text-[var(--orbit-primary)] tabular-nums">
                    {correctCnt} / {totalCnt} correct ({pct}%)
                  </p>
                  <p className="max-w-md text-xs leading-5 text-[var(--orbit-muted)]">
                    {passed ? (
                      <>
                        {lessonResult?.awarded_points
                          ? `Earned +${lessonResult.awarded_points} LMS points. `
                          : "Lesson recorded cleanly (already awarded +10 pts once). "}
                        Today&apos;s Orbit streak is secured!
                      </>
                    ) : (
                      "Score at least 60% to pass this lesson, earn +10 LMS points, and secure today's streak."
                    )}
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => openLesson(activeLesson)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[2rem] bg-[var(--orbit-card-high)] px-5 py-3 text-xs font-bold text-[var(--orbit-ink)]"
                    >
                      <RefreshCw className="size-3.5" /> Try again
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveLesson(null)}
                      className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                    >
                      Continue
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* TODAY */}
        {tab === "today" && !activeLesson && (
          <div className="flex flex-col gap-5 md:grid md:grid-cols-[minmax(0,1fr)_320px] md:items-start md:gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <aside className="contents md:sticky md:top-8 md:col-start-2 md:row-start-1 md:flex md:flex-col md:gap-5">
              {/* Your Orbit Streak */}
              <div className="order-1 rounded-[2rem] bg-[var(--orbit-card)] p-5 md:order-none">
                <div className="flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-[var(--orbit-muted)]">Your orbit</span>
                      <span className="font-display text-xl font-extrabold text-[var(--orbit-ink)]">
                        {streak} {streak === 1 ? "day" : "days"} in orbit
                      </span>
                      <span className="text-sm font-medium text-[var(--orbit-streak)]">
                        {completedToday
                          ? "Orbit secured for today"
                          : "Pass a lesson or Daily Mission today to keep your orbit"}
                      </span>
                    </div>
                    <Orbit className="size-8 shrink-0 text-[var(--orbit-muted)]" strokeWidth={1.5} />
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {weekDays.map((d) => {
                      const label = new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en-US", {
                        weekday: "short",
                        timeZone: "UTC",
                      });
                      const dayState = d.completed ? "done" : d.is_today ? "today" : "idle";
                      return (
                        <div
                          key={d.date}
                          className={cn(
                            "flex h-14 flex-col items-center justify-center gap-1 rounded-xl",
                            dayState === "done"
                              ? "bg-[var(--orbit-primary)] text-white"
                              : dayState === "today"
                                ? "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] ring-2 ring-[color:var(--orbit-streak)]"
                                : "bg-[var(--orbit-card-high)] text-[var(--orbit-muted)]",
                          )}
                        >
                          {dayState === "done" ? <Check className="size-3.5" /> : <span className="size-3.5" />}
                          <span className="text-[9px] font-semibold leading-none">{label}</span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 text-[var(--orbit-muted)]">
                    <Shield className="size-3.5 text-[var(--orbit-secondary)]" />
                    <span className="text-[11px]">A missed day resets your streak</span>
                  </div>
                </div>
              </div>

              {/* Streak Milestones */}
              <div className="order-3 rounded-[2rem] bg-[var(--orbit-card)] p-5 md:order-none">
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-sm font-bold text-[var(--orbit-ink)]">Orbit rewards</h2>
                    <span className="text-[11px] text-[var(--orbit-muted)]">Resets in {countdown}</span>
                  </div>

                  <ul className="flex flex-col gap-3">
                    {[
                      { label: "Pass a lesson or Daily Mission", current: completedToday ? 1 : 0, target: 1, reward: "+10 pts", done: completedToday },
                      { label: "7-day streak bonus", current: weeklyProgress, target: 7, reward: "+100 pts", done: weeklyDone },
                      { label: "30-day milestone", current: Math.min(streak, 30), target: 30, reward: "+1000 pts", done: milestoneDone },
                    ].map((q) => {
                      const pct = Math.min(100, Math.round((q.current / q.target) * 100));
                      return (
                        <li key={q.label} className="flex items-center gap-3">
                          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <span className="text-xs font-medium text-[var(--orbit-ink)]">{q.label}</span>
                            <div className="flex items-center gap-2">
                              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--orbit-card-high)]">
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all duration-300",
                                    q.done ? "bg-[var(--orbit-success)]" : "bg-[var(--orbit-streak)]",
                                  )}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-9 text-right text-[10px] tabular-nums text-[var(--orbit-muted)]">
                                {Math.min(q.current, q.target)}/{q.target}
                              </span>
                            </div>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 text-[11px] font-semibold tabular-nums",
                              q.done ? "text-[var(--orbit-success)]" : "text-[var(--orbit-muted)]",
                            )}
                          >
                            {q.reward}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              {/* Remind me (Disabled by Default, User Local Timezone) */}
              <div className="order-4 flex flex-col gap-3 rounded-[2rem] bg-[var(--orbit-card)] p-4 md:order-none">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Bell
                      className={cn(
                        "size-5 shrink-0",
                        reminderEnabled ? "text-[var(--orbit-primary)]" : "text-[var(--orbit-muted)]",
                      )}
                    />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-display text-sm font-bold text-[var(--orbit-ink)]">Daily email reminder</span>
                      <span className="truncate text-xs leading-5 text-[var(--orbit-muted)]">
                        {orbitState?.reminder.email ?? currentUser?.email ?? "1 email/day if incomplete"}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isObserver || updateReminderMut.isPending}
                    onClick={() =>
                      updateReminderMut.mutate({
                        enabled: !reminderEnabled,
                        reminder_minute: inputToMinute(remTime),
                        timezone: userTimezone,
                      })
                    }
                    className={cn(
                      "shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 font-display text-xs font-bold transition-colors disabled:opacity-40",
                      reminderEnabled
                        ? "bg-[var(--orbit-primary)] text-white"
                        : "bg-[var(--orbit-card-high)] text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]",
                    )}
                  >
                    {reminderEnabled ? "Enabled" : "Disabled"}
                  </button>
                </div>

                {reminderEnabled && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--orbit-card-high)] px-3.5 py-2.5 text-xs">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--orbit-ink)]">Reminder time</span>
                      <span className="text-[11px] text-[var(--orbit-muted)]">Your timezone ({userTimezone})</span>
                    </div>
                    <input
                      type="time"
                      disabled={isObserver}
                      value={remTime}
                      onChange={(e) => {
                        const nextTime = e.target.value;
                        setRemTime(nextTime);
                        updateReminderMut.mutate({
                          enabled: reminderEnabled,
                          reminder_minute: inputToMinute(nextTime),
                          timezone: userTimezone,
                        });
                      }}
                      className="orbit-input h-9 px-3 font-mono text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Daily Mission Quick Launch */}
              <button
                type="button"
                onClick={() => {
                  setTab("daily-mission");
                  setDailyIdx(0);
                  setDailyOutcomes([]);
                  setDailyObserverSummary(null);
                }}
                className="order-4 flex cursor-pointer items-center gap-3 rounded-[2rem] bg-[var(--orbit-card)] p-4 text-left transition-colors hover:bg-[var(--orbit-card-high)] md:order-none"
              >
                <Target className="size-5 shrink-0 text-[var(--orbit-secondary)]" />
                <span className="font-display text-sm font-bold text-[var(--orbit-ink)]">Daily Mission</span>
              </button>
            </aside>

            {/* Left Column: Purple Hero + 9-Unit Zigzag Path */}
            <div className="contents md:col-start-1 md:row-start-1 md:flex md:flex-col md:gap-6">
              {currentNextLesson && (
                <div className="order-2 md:order-none">
                  <button
                    type="button"
                    onClick={() => openLesson(currentNextLesson)}
                    className="flex w-full cursor-pointer flex-col gap-4 rounded-[2rem] bg-[var(--orbit-hero)] p-5 text-left text-white shadow-[inset_0_2px_0_0_rgba(255,255,255,0.16),0px_8px_28px_0px_rgba(35,17,52,0.25)] transition hover:brightness-110 active:scale-[0.98] md:p-6"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-white/75">Your next lesson</span>
                        <span className="font-display text-xl font-extrabold leading-tight md:text-2xl">
                          {txt(currentNextLesson.title)}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 text-[11px] text-white/75 tabular-nums">
                          <span>{txt(catalog.trackMap.get(currentNextLesson.trackId)?.title)}</span>
                          <span>·</span>
                          <span>{currentNextLesson.cards?.length ?? 0} cards</span>
                          <span>·</span>
                          <span>{currentNextLesson.minutes ?? 3} min</span>
                        </span>
                      </div>
                      <span className="flex shrink-0 items-center gap-1.5 rounded-[2rem] bg-white/20 px-4 py-2 font-display text-sm font-bold text-white">
                        Start
                        <ArrowRight className="size-4" />
                      </span>
                    </div>
                  </button>
                </div>
              )}

              <div className="order-5 flex flex-col gap-3 pb-6 md:order-none">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-display text-lg font-bold text-[var(--orbit-ink)]">Your Mission Path</h2>
                  <button
                    type="button"
                    onClick={() => setTab("tracks")}
                    className="cursor-pointer text-xs font-medium text-[var(--orbit-primary)] hover:underline"
                  >
                    All {catalog.tracks.length} tracks
                  </button>
                </div>

                <div className="flex flex-col gap-8 rounded-[2rem] bg-[var(--orbit-card)] p-5 md:p-6">
                  {catalog.units.map((unit) => {
                    const lessons = unit.lessonIds
                      .map((id) => catalog.lessonMap.get(id))
                      .filter((l): l is OrbitLesson => !!l);
                    const doneInUnit = lessons.filter((l) => completedLessonMap.has(l.id)).length;
                    const isCurrentUnit = lessons.some((l) => l.id === currentNextLesson?.id);

                    return (
                      <section key={unit.id} className="flex flex-col gap-5" aria-label={txt(unit.title)}>
                        <div
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-[1.6rem] px-4 py-3",
                            isCurrentUnit
                              ? "bg-[var(--orbit-hero)] text-white shadow-[inset_0_2px_0_0_rgba(255,255,255,0.16)]"
                              : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)]",
                          )}
                        >
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="font-display text-base font-extrabold leading-tight">{txt(unit.title)}</span>
                            <span className={cn("text-xs", isCurrentUnit ? "text-white/75" : "text-[var(--orbit-muted)]")}>
                              {txt(unit.subtitle)}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {doneInUnit === lessons.length && <Star className="size-3.5 fill-current text-[var(--orbit-streak)]" />}
                            <span className={cn("text-[11px] font-semibold tabular-nums", isCurrentUnit ? "text-white/85" : "text-[var(--orbit-muted)]")}>
                              {doneInUnit}/{lessons.length}
                            </span>
                          </div>
                        </div>

                        <ol className="flex flex-col items-center gap-4">
                          {lessons.map((lesson, idx) => {
                            const isDone = completedLessonMap.has(lesson.id);
                            const isActive = lesson.id === currentNextLesson?.id;
                            const offset = NODE_OFFSETS[idx % NODE_OFFSETS.length];

                            return (
                              <li key={lesson.id} style={{ transform: `translateX(${offset}px)` }} className="flex justify-center">
                                <button
                                  type="button"
                                  onClick={() => openLesson(lesson)}
                                  aria-current={isActive ? "step" : undefined}
                                  className="flex cursor-pointer flex-col items-center gap-1.5 transition-transform active:scale-95"
                                >
                                  <span
                                    className={cn(
                                      "flex size-16 items-center justify-center rounded-[999px] px-0 transition-transform",
                                      isDone
                                        ? "bg-[var(--orbit-success)] text-white shadow-[inset_0_-5px_0_rgba(0,0,0,0.22)]"
                                        : isActive
                                          ? "scale-110 bg-[var(--orbit-primary)] text-white shadow-[inset_0_-5px_0_rgba(0,0,0,0.22)] ring-8 ring-[color:var(--orbit-primary-ring)]"
                                          : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] shadow-[inset_0_-5px_0_rgba(0,0,0,0.18)]",
                                    )}
                                  >
                                    {isDone ? <Check className="size-7" /> : <BookOpen className="size-5" />}
                                  </span>
                                  <span
                                    className={cn(
                                      "max-w-[175px] text-center text-[11px] leading-4",
                                      isDone || isActive ? "font-semibold text-[var(--orbit-ink)]" : "text-[var(--orbit-muted)]",
                                    )}
                                  >
                                    {txt(lesson.title)}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ol>
                      </section>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TRACKS */}
        {tab === "tracks" && !activeLesson && !selectedTrack && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-1 rounded-[2rem] bg-[var(--orbit-card)] p-1">
                {(["all", "school", "university"] as const).map((aud) => (
                  <button
                    key={aud}
                    type="button"
                    onClick={() => setTrackFilter(aud)}
                    className={cn(
                      "cursor-pointer rounded-[2rem] px-4 py-1.5 font-display text-xs font-bold capitalize",
                      trackFilter === aud ? "bg-[var(--orbit-primary)] text-white" : "text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]",
                    )}
                  >
                    {aud}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[220px] flex-1 max-w-xs">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 size-4 text-[var(--orbit-muted)]" />
                <input
                  type="text"
                  value={trackSearch}
                  onChange={(e) => setTrackSearch(e.target.value)}
                  placeholder="Search tracks & lessons..."
                  className="orbit-input h-11 w-full pl-10 pr-4 text-xs"
                />
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredTracks.map((track) => {
                const doneCount = track.lessons.filter((l) => completedLessonMap.has(l.id)).length;
                const totalQ = track.lessons.reduce((s, l) => s + l.questions.length, 0);
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => setSelectedTrack(track)}
                    className="flex cursor-pointer flex-col justify-between gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-6 text-left transition-colors hover:bg-[var(--orbit-card-high)]"
                  >
                    <span className="flex flex-col gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: track.color }}>
                        {track.lessons.length} lessons · {totalQ} questions
                      </span>
                      <span className="font-display text-xl font-extrabold text-[var(--orbit-ink)]">{txt(track.title)}</span>
                      <span className="text-xs leading-5 text-[var(--orbit-muted)]">{txt(track.description)}</span>
                    </span>
                    <span className="flex flex-col gap-2">
                      <span className="h-1.5 w-full overflow-hidden rounded-[999px] bg-[var(--orbit-card-high)]">
                        <span
                          className="block h-full rounded-[999px] transition-[width]"
                          style={{
                            width: `${track.lessons.length ? (doneCount / track.lessons.length) * 100 : 0}%`,
                            backgroundColor: track.color,
                          }}
                        />
                      </span>
                      <span className="flex items-center justify-between text-xs font-bold" style={{ color: track.color }}>
                        <span>Open track</span>
                        <span className="font-mono text-[var(--orbit-muted)]">
                          {doneCount}/{track.lessons.length}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {tab === "tracks" && !activeLesson && selectedTrack && (
          <div className="mx-auto flex w-full max-w-[780px] flex-col gap-4">
            <div
              className="flex flex-col gap-4 rounded-[2rem] border border-[var(--orbit-card-high)] border-l-4 bg-[var(--orbit-card)] p-6 sm:p-8"
              style={{
                borderLeftColor: selectedTrack.color,
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedTrack(null)}
                className="w-fit cursor-pointer text-xs font-semibold text-[var(--orbit-muted)] transition-colors hover:text-[var(--orbit-ink)]"
              >
                ← Tracks
              </button>
              <div>
                <h2 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)] sm:text-3xl">
                  {txt(selectedTrack.title)}
                </h2>
                <p className="mt-1 text-sm text-[var(--orbit-muted)]">{txt(selectedTrack.description)}</p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {(() => {
                const nextUpId = selectedTrack.lessons.find((l) => !completedLessonMap.has(l.id))?.id;
                return selectedTrack.lessons.map((lesson, idx) => {
                  const prog = completedLessonMap.get(lesson.id);
                  const isDone = !!prog;
                  const isNextUp = !isDone && lesson.id === nextUpId;
                  const levelLabel = lesson.level ? lesson.level.charAt(0).toUpperCase() + lesson.level.slice(1) : "Explorer";

                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => openLesson(lesson)}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-4 rounded-[2rem] px-5 py-4 text-left transition-colors",
                        isDone
                          ? "bg-[var(--orbit-success-soft)] hover:brightness-95"
                          : isNextUp
                            ? "bg-[var(--orbit-card)] ring-1 ring-[var(--orbit-primary)] hover:bg-[var(--orbit-card-high)]"
                            : "bg-[var(--orbit-card)] opacity-85 hover:bg-[var(--orbit-card-high)] hover:opacity-100",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-4">
                        <span
                          className={cn(
                            "flex size-10 shrink-0 items-center justify-center rounded-[999px] px-0 font-display text-sm font-extrabold",
                            isDone
                              ? "bg-[var(--orbit-success)] text-white"
                              : isNextUp
                                ? "bg-[var(--orbit-primary)] text-white"
                                : "bg-[var(--orbit-card-high)] text-[var(--orbit-muted)]",
                          )}
                        >
                          {isDone ? <Check className="size-5" /> : idx + 1}
                        </span>
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-xs font-medium text-[var(--orbit-muted)]">
                            {isNextUp ? "Next up" : `Lesson ${idx + 1}`} · {lesson.minutes ?? 3} min · {levelLabel}
                          </span>
                          <span className="truncate font-display text-base font-extrabold text-[var(--orbit-ink)]">
                            {txt(lesson.title)}
                          </span>
                          {!isDone && !isNextUp && (
                            <span className="text-[11px] text-[var(--orbit-subtle)]">
                              {lesson.cards?.length ?? 0} cards · {lesson.drawCount ?? lesson.questions.length} questions
                            </span>
                          )}
                        </div>
                      </div>

                      {isDone && prog && (
                        <span className="shrink-0 font-mono text-xs font-bold text-[var(--orbit-success)] tabular-nums">
                          {prog.best_correct}/{prog.best_total}
                        </span>
                      )}
                      {isNextUp && <PlayCircle className="size-6 shrink-0 text-[var(--orbit-primary)]" />}
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* DAILY MISSION (Once/Day Refill Only) */}
        {tab === "daily-mission" && !activeLesson && (
          <div className="mx-auto flex w-full max-w-[680px] flex-col gap-5">
            <div className="flex items-center justify-between gap-3 px-1">
              <span className="text-[11px] font-bold uppercase tracking-[2px] text-[var(--orbit-streak)]">
                Daily Mission Refill · {todayDate}
              </span>
              <span className="text-xs font-semibold tabular-nums text-[var(--orbit-muted)]">
                {dailyIdx + 1} / {dailyMissionQuestions.length}
              </span>
            </div>

            {dailyObserverSummary ? (
              <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-8 text-center">
                <CheckCircle2 className="size-12 text-[var(--orbit-success)]" />
                <h2 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)]">
                  Preview complete
                </h2>
                <p className="font-mono text-base font-bold text-[var(--orbit-primary)] tabular-nums">
                  {dailyObserverSummary.correct} / {dailyObserverSummary.total} correct (
                  {dailyObserverSummary.total > 0
                    ? Math.round((100 * dailyObserverSummary.correct) / dailyObserverSummary.total)
                    : 0}
                  %)
                </p>
                <p className="max-w-md text-sm text-[var(--orbit-muted)]">
                  Observer preview mode does not consume energy or record Daily Mission attempts.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDailyObserverSummary(null);
                      setDailyOutcomes([]);
                      setDailyIdx(0);
                    }}
                    className="cursor-pointer rounded-[2rem] bg-[var(--orbit-card-high)] px-5 py-3 font-display text-sm font-bold text-[var(--orbit-ink)]"
                  >
                    Run again
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDailyObserverSummary(null);
                      setTab("today");
                    }}
                    className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                  >
                    Back to Today
                  </button>
                </div>
              </div>
            ) : dailyMissionUsedToday ? (
              <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-8 text-center">
                <CheckCircle2 className="size-12 text-[var(--orbit-success)]" />
                <h2 className="font-display text-2xl font-extrabold text-[var(--orbit-ink)]">
                  Today&apos;s Daily Mission is used
                </h2>
                <p className="max-w-md text-sm text-[var(--orbit-muted)]">
                  {rewardNotice ||
                    "You can run the Daily Mission once per day. Scoring 60%+ awards +10 LMS points, secures today's streak, and restores +2 energy."}
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setTab("today")}
                    className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                  >
                    Back to Today
                  </button>
                </div>
              </div>
            ) : (
              dailyMissionQuestions[dailyIdx] && (
                <OrbitQuestionCard
                  question={dailyMissionQuestions[dailyIdx]}
                  accentHex="#e8781a"
                  showMascot
                  spendsFuel={false}
                  disabledFuel={false}
                  onResult={(ok, meta) => handleQuestionResult(dailyMissionQuestions[dailyIdx], ok, false, meta)}
                  onNext={() => {
                    if (dailyIdx + 1 < dailyMissionQuestions.length) {
                      setDailyIdx((i) => i + 1);
                    } else {
                      const finalOutcomes = dailyOutcomes;
                      const correctCount = finalOutcomes.filter((o) => o.correct).length;
                      if (!isObserver) {
                        completeDailyMut.mutate({
                          correct: correctCount,
                          total: dailyMissionQuestions.length,
                          reviews: finalOutcomes,
                        });
                      } else {
                        setDailyObserverSummary({
                          correct: correctCount,
                          total: dailyMissionQuestions.length,
                        });
                      }
                      setDailyIdx(0);
                    }
                  }}
                />
              )
            )}
          </div>
        )}

        {/* GAMES LAB */}
        {tab === "games-lab" && !activeLesson && <OrbitGamesLab dateKey={todayDate} />}
      </div>
    </div>
  );
}
