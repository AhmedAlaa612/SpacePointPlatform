import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCircle2, Copy, Maximize2, Minimize2, Play, Plus, Radio, Star, Target, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { completeChecklistItem } from "@/api/lms";
import {
  getCohortDroneMatchStandingsApi,
  listCohortDroneMatchesApi,
  type DroneMatchHandling,
  type DroneMatchOut,
} from "@/api/droneMatches";
import "@/features/drone-bench/styles.css";
import FlightSimulator from "@/features/drone-bench/components/FlightSimulator.jsx";
import HandlingPicker from "@/features/drone-bench/components/HandlingPicker.jsx";
import { useMatch } from "@/features/drone-bench/components/MatchLobby.jsx";
import { ToastHost, useToasts } from "@/features/drone-bench/components/Toasts.jsx";
import { useViewportMode } from "@/features/drone-bench/hooks/useViewportMode";
import { createSpacePointMatchRoom as createRoomFactory } from "@/features/drone-bench/engine/spacepointRoom";
import { HANDLING, HANDLING_ORDER, SENS_MAX, SENS_MIN, handlingLabel } from "@/features/drone-bench/engine/handling.js";
import { ASSIST, SPEED } from "@/features/drone-bench/engine/missions.js";
import { MP_TEAM, mpClean } from "@/features/drone-bench/engine/match.js";
import {
  SOC_DEFAULT,
  SOC_FIXED,
  SOC_MASS_MAX,
  SOC_PARTS,
  socCalc,
  type SoccerDesignSpec,
} from "@/features/drone-bench/engine/soccer.js";

type SoccerMode = "soccer_mp" | "soccer" | "soccer_ai";
type ArenaView = "design" | "lobby" | "game";

function ArenaContent() {
  const { currentUser } = useAuth();
  const search = useSearch({ strict: false }) as { cohort?: string; program?: string; itemId?: string };
  const queryClient = useQueryClient();
  const notify = useToasts();

  const currentUserId = currentUser?.id || "";
  const defaultCallsign = currentUser?.full_name || "Pilot";
  const cohortId = search.cohort || "";
  const programAssignmentId = search.program || "";
  const checklistItemId = search.itemId || "";
  const hasCohort = Boolean(cohortId);

  const [view, setView] = useState<ArenaView>("design");
  const [mode, setMode] = useState<SoccerMode>(hasCohort ? "soccer_mp" : "soccer");
  const [socd, setSocd] = useState<SoccerDesignSpec>({ ...SOC_DEFAULT });
  const [callsign, setCallsign] = useState<string>(defaultCallsign);
  const [assist, setAssist] = useState<string>("pos");
  const [speed, setSpeed] = useState<string>("normal");
  const [handling, setHandling] = useState<string>("easy");
  const [sens, setSens] = useState<number>(1);
  const [cam, setCam] = useState<string>("chase");
  const [coach, setCoach] = useState<boolean>(true);
  const [flying, setFlying] = useState<boolean>(false);
  const [startSignal, setStartSignal] = useState<number>(0);
  const [expandedGame, setExpandedGame] = useState<boolean>(false);
  const { isCompact } = useViewportMode();
  const fullViewGame = view === "game" && (isCompact || expandedGame);

  useEffect(() => {
    if (view !== "game") {
      setExpandedGame(false);
    }
  }, [view]);

  useEffect(() => {
    if (!fullViewGame) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.classList.add("db-immersive-open");
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove("db-immersive-open");
    };
  }, [fullViewGame]);

  const [joinCode, setJoinCode] = useState<string>("");
  const [matchTitle, setMatchTitle] = useState<string>("");
  const [maxPerSide, setMaxPerSide] = useState<number>(1);
  const [durationS, setDurationS] = useState<number>(120);
  const [createHandling, setCreateHandling] = useState<DroneMatchHandling>("easy");
  const [createSens, setCreateSens] = useState<number>(1);
  const [creating, setCreating] = useState<boolean>(false);
  const [resolvingAction, setResolvingAction] = useState<"claim_win" | "cancel" | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    setCallsign(defaultCallsign);
  }, [defaultCallsign]);

  useEffect(() => {
    if (!hasCohort && view === "lobby") {
      setView("design");
    }
    if (!hasCohort && mode === "soccer_mp") {
      setMode("soccer");
    }
  }, [hasCohort, mode, view]);

  const completeMutation = useMutation({
    mutationFn: () => {
      if (!programAssignmentId || !checklistItemId) throw new Error("Missing checklist step reference");
      return completeChecklistItem(programAssignmentId, checklistItemId);
    },
    onSuccess: () => {
      notify("Step completed.", "ok", 2200);
      if (programAssignmentId) {
        void queryClient.invalidateQueries({ queryKey: ["lms-checklist", programAssignmentId] });
      }
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Failed to complete step.";
      notify(msg, "err", 2600);
    },
  });

  const { data: cohortMatches = [] } = useQuery({
    queryKey: ["cohort-drone-matches", cohortId],
    queryFn: () => listCohortDroneMatchesApi(cohortId),
    enabled: !!currentUserId && hasCohort,
    refetchInterval: 5000,
  });

  const { data: standings } = useQuery({
    queryKey: ["cohort-drone-standings", cohortId],
    queryFn: () => getCohortDroneMatchStandingsApi(cohortId),
    enabled: !!currentUserId && hasCohort,
    refetchInterval: 10000,
  });

  const refreshCohortData = useCallback(() => {
    if (!cohortId) return;
    void queryClient.invalidateQueries({ queryKey: ["cohort-drone-matches", cohortId] });
    void queryClient.invalidateQueries({ queryKey: ["cohort-drone-standings", cohortId] });
  }, [cohortId, queryClient]);

  const cohortsProp = useMemo(
    () => (hasCohort ? [{ id: cohortId, name: "Cohort" }] : []),
    [cohortId, hasCohort],
  );

  const getRoom = useMemo(() => {
    if (!currentUserId || !hasCohort) return undefined;
    return createRoomFactory({
      userId: currentUserId,
      cohortId,
      cohorts: cohortsProp,
      defaultCallsign,
      onMatchChange: refreshCohortData,
    });
  }, [cohortId, cohortsProp, currentUserId, defaultCallsign, hasCohort, refreshCohortData]);

  const flyingRef = useRef(flying);
  flyingRef.current = flying;
  const matchRef = useRef<ReturnType<typeof useMatch>>(null);

  const match = useMatch({
    enabled: !!getRoom && hasCohort,
    settings: { code: "", team: "A", role: "S", nick: defaultCallsign },
    getRoom,
    cohorts: cohortsProp,
    cohortId,
    onToast: (t) => notify(t, "ok", 2200),
    onLive: () => {
      const cur = matchRef.current;
      setMode("soccer_mp");
      setView("game");
      if (!flyingRef.current) {
        setStartSignal((n) => n + 1);
      }
      const sideName = cur?.s.team === "B" ? MP_TEAM.B.n : MP_TEAM.A.n;
      const roleName = cur?.s.role === "D" ? "Defender" : "Striker";
      notify(`Match live: ${sideName} Team (${roleName}).`, "ok", 2600);
    },
  });
  matchRef.current = match;

  const designCalc = useMemo(() => socCalc(socd), [socd]);
  useEffect(() => {
    if (match) match.setDesign(designCalc);
  }, [match, designCalc]);

  const activeMatches = useMemo(
    () => cohortMatches.filter((m) => m.status !== "over" && m.status !== "cancelled"),
    [cohortMatches],
  );

  const handleCopyCode = async (codeToCopy: string) => {
    if (!codeToCopy || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedCode(codeToCopy);
      window.setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleJoinCode = async (rawCode: string, isAlreadyLive = false) => {
    if (!match || flying) return;
    const cleaned = mpClean(rawCode);
    if (!cleaned) return;
    setMode("soccer_mp");
    await match.join(cleaned);
    if ((isAlreadyLive || match.host?.st === "live") && !match.err) {
      setView("game");
      setStartSignal((n) => n + 1);
    }
  };

  const handleCreateGame = async () => {
    if (!match || !hasCohort || creating || flying) return;
    setCreating(true);
    try {
      const created = await match.createMatch({
        cohortId,
        maxPerSide,
        durationS,
        title: matchTitle.trim() || undefined,
        handling: createHandling,
        sensitivity: createHandling === "easy" ? 1 : createSens,
      });
      if (created) {
        setMatchTitle("");
        refreshCohortData();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleExitMatch = useCallback(async () => {
    setFlying(false);
    if (match?.leaveRoom) {
      await match.leaveRoom();
    }
    refreshCohortData();
    setView(hasCohort ? "lobby" : "design");
  }, [hasCohort, match, refreshCohortData]);

  const handleFinish = useCallback(() => {
    setFlying(false);
    refreshCohortData();
  }, [refreshCohortData]);

  const handleResolveMatch = useCallback(
    async (action: "claim_win" | "cancel") => {
      if (!match?.resolveMatch || resolvingAction) return;
      setResolvingAction(action);
      try {
        await match.resolveMatch(action);
        refreshCohortData();
      } finally {
        setResolvingAction(null);
      }
    },
    [match, refreshCohortData, resolvingAction],
  );

  const pct = Math.min(100, (designCalc.mass / SOC_MASS_MAX) * 100);
  const pilots = match
    ? match
        .players()
        .filter((p) => p.peer !== "__host__" && !p.presence.spectator && (p.presence.team === "A" || p.presence.team === "B"))
    : [];
  const hostState = match?.host || null;
  const maxRoomPerSide = match ? match.maxPerSide() : 3;
  const canManageRoom = match ? match.canManage() : false;
  const oppSide = match?.s?.team === "B" ? "A" : "B";
  const opponentLeft =
    mode === "soccer_mp" &&
    hostState?.st === "live" &&
    Array.isArray(hostState?.departedSides) &&
    hostState.departedSides.includes(oppSide);

  const navSteps: Array<{ key: ArenaView; label: string; disabled?: boolean }> = hasCohort
    ? [
        { key: "design", label: "1. Design Drone" },
        { key: "lobby", label: "2. Lobby & Standings" },
        { key: "game", label: "3. Game View" },
      ]
    : [
        { key: "design", label: "1. Design Drone" },
        { key: "game", label: "2. Game View" },
      ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-background text-foreground db-surface">
      <div className="border-b border-border bg-card px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 flex-wrap">
          {programAssignmentId && (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: programAssignmentId }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Program</span>
            </Link>
          )}
          <div className="flex items-center gap-2">
            <Target className="size-4 text-primary shrink-0" />
            <h1 className="text-base font-bold tracking-tight text-foreground">Drone Soccer</h1>
          </div>

          <div className="inline-flex rounded-[10px] border border-border bg-background p-0.5 gap-0.5">
            {navSteps.map((stepItem) => (
              <button
                key={stepItem.key}
                type="button"
                disabled={flying || stepItem.disabled}
                onClick={() => {
                  if (stepItem.key === "lobby" && hostState?.st === "over") {
                    void match?.leaveRoom?.();
                  }
                  if (stepItem.key === "game" && !match?.room && mode === "soccer_mp") {
                    setMode("soccer");
                  }
                  setView(stepItem.key);
                }}
                className={`px-3 py-1 rounded-[8px] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                  view === stepItem.key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {stepItem.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {programAssignmentId && checklistItemId && (
            <button
              type="button"
              disabled={completeMutation.isPending}
              onClick={() => completeMutation.mutate()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-green-500/40 bg-green-500/15 text-green-600 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="size-4" />
              <span>Mark Step Complete</span>
            </button>
          )}
        </div>
      </div>

      {view === "design" && (
        <div className="max-w-5xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-5">
            <h2 className="text-lg font-bold text-foreground">Design Your Soccer Drone</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Callsign</span>
                <input
                  value={callsign}
                  maxLength={24}
                  onChange={(e) => {
                    setCallsign(e.target.value);
                    match?.saveSettings({ nick: e.target.value });
                  }}
                  placeholder="Pilot"
                  className="h-10 px-3 rounded-[10px] border border-border bg-card text-sm text-foreground focus:outline-none focus:border-primary"
                />
              </label>

              {(
                [
                  ["cage", "Cage"],
                  ["motor", "Motors x4"],
                  ["bat", "Battery"],
                  ["ring", "Target Ring"],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</span>
                  <select
                    value={socd[field]}
                    onChange={(e) => setSocd((prev) => ({ ...prev, [field]: e.target.value }))}
                    className="h-10 px-3 rounded-[10px] border border-border bg-card text-sm text-foreground"
                  >
                    {(SOC_PARTS[field] || []).map((part) => (
                      <option key={part.id} value={part.id}>
                        {part.n}
                        {part.g != null ? ` (${part.g} g)` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ))}

              <div className="sm:col-span-2 flex flex-col gap-1.5 pt-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Solo Practice Handling {hasCohort ? "(live matches use each room's setting)" : ""}
                </span>
                <HandlingPicker
                  value={handling}
                  sens={sens}
                  speed={speed}
                  locked={flying}
                  onChange={({ handling: h, sens: s }) => {
                    setHandling(h);
                    setSens(s);
                  }}
                />
              </div>

              {(HANDLING[handling] || HANDLING.easy).legacy ? (
                <>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Flight Assist</span>
                    <select
                      value={assist}
                      onChange={(e) => setAssist(e.target.value)}
                      className="h-10 px-3 rounded-[10px] border border-border bg-card text-sm text-foreground"
                    >
                      {Object.entries(ASSIST).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Speed Preset</span>
                    <select
                      value={speed}
                      onChange={(e) => setSpeed(e.target.value)}
                      className="h-10 px-3 rounded-[10px] border border-border bg-card text-sm text-foreground"
                    >
                      {Object.entries(SPEED).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <div className="sm:col-span-2 p-2.5 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
                  <strong className="text-foreground">Flight mode:</strong>{" "}
                  {ASSIST[HANDLING[handling]?.assist || "pos"]?.name} (set by the {HANDLING[handling]?.name} level
                  {HANDLING[handling]?.angle === false ? ", acro without self-levelling" : ""}).
                </div>
              )}

              <label className="flex items-center gap-2.5 sm:col-span-2 cursor-pointer pt-1">
                <input type="checkbox" checked={coach} onChange={(e) => setCoach(e.target.checked)} />
                <span className="text-sm font-medium text-foreground">Show on-screen flight coach</span>
              </label>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-[10px] border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-foreground">Drone Specifications</h3>
                <span
                  className={`px-2.5 py-0.5 rounded-[10px] text-xs font-semibold uppercase ${
                    designCalc.legal ? "bg-green-500/15 text-green-600" : "bg-destructive/15 text-destructive"
                  }`}
                >
                  {designCalc.legal ? "Legal" : "Over 110 g"}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="h-2.5 rounded-[10px] bg-muted overflow-hidden">
                  <div
                    className={`h-full transition-all ${designCalc.legal ? "bg-primary" : "bg-destructive"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                  <span>
                    <strong className="text-foreground">{designCalc.mass.toFixed(0)} g</strong> / {SOC_MASS_MAX} g ({SOC_FIXED} g fixed)
                  </span>
                  <span className="font-mono font-semibold text-foreground">{designCalc.tw.toFixed(1)} : 1</span>
                </div>
              </div>

              <table className="w-full text-sm border-collapse tabular-nums">
                <tbody>
                  <tr className="border-b border-border">
                    <td className="py-2 text-muted-foreground">Total Thrust</td>
                    <td className="py-2 text-right font-mono font-semibold text-foreground">
                      {designCalc.T.toFixed(0)} g ({designCalc.tg.toFixed(0)} g/motor)
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <td className="py-2 text-muted-foreground">Hover Throttle</td>
                    <td className="py-2 text-right font-mono font-semibold text-foreground">
                      {Math.round((designCalc.mass / designCalc.T) * 100)} %
                    </td>
                  </tr>
                  <tr className="border-b border-border">
                    <td className="py-2 text-muted-foreground">Hover Current</td>
                    <td className="py-2 text-right font-mono font-semibold text-foreground">{designCalc.Ihov.toFixed(1)} A</td>
                  </tr>
                  <tr>
                    <td className="py-2 text-muted-foreground">Estimated Flight Time</td>
                    <td className="py-2 text-right font-mono font-semibold text-foreground">{designCalc.ft.toFixed(1)} min</td>
                  </tr>
                </tbody>
              </table>

              {designCalc.checks.length > 0 && (
                <div className="space-y-1.5">
                  {designCalc.checks.map((c, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-[10px] text-xs font-medium ${
                        c.s === "e"
                          ? "border border-destructive/40 bg-destructive/10 text-destructive"
                          : "border border-border bg-background text-muted-foreground"
                      }`}
                    >
                      {c.t}
                    </div>
                  ))}
                </div>
              )}

              {hasCohort ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setView("lobby")}
                    className="h-10 px-4 py-2.5 rounded-[10px] inline-flex items-center justify-center bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 cursor-pointer"
                  >
                    Continue to Lobby
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("soccer");
                      setView("game");
                    }}
                    className="h-10 px-4 py-2.5 rounded-[10px] inline-flex items-center justify-center border border-border bg-background text-foreground text-sm font-semibold hover:bg-muted cursor-pointer"
                  >
                    Solo Practice
                  </button>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("soccer")}
                      className={`h-9 rounded-[10px] text-xs font-semibold border cursor-pointer ${
                        mode === "soccer"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      Solo Striker
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("soccer_ai")}
                      className={`h-9 rounded-[10px] text-xs font-semibold border cursor-pointer ${
                        mode === "soccer_ai"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      vs 3 Defenders
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("game")}
                    className="w-full h-10 px-4 rounded-[10px] bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    <Play className="size-4" />
                    <span>Launch Game</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {view === "lobby" && hasCohort && (
        <div className="max-w-6xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-5">
            {match?.room ? (
              <div className="rounded-[10px] border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <Radio className="size-4 text-green-600 shrink-0" />
                    <span className="font-mono text-xl font-bold tracking-widest text-foreground tabular-nums">
                      {match.code}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(match.code)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] border border-border bg-background text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {copiedCode === match.code ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
                      <span>{copiedCode === match.code ? "Copied" : "Copy"}</span>
                    </button>
                    <span className="px-2.5 py-0.5 rounded-[10px] bg-primary/15 text-primary text-xs font-semibold tabular-nums">
                      {maxRoomPerSide}v{maxRoomPerSide}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-[10px] border border-border bg-background text-foreground text-xs font-semibold tabular-nums">
                      {handlingLabel(String(hostState?.handling || "easy"), Number(hostState?.sensitivity ?? 1))}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-[10px] text-xs font-semibold uppercase ${
                      hostState?.st === "live"
                        ? "bg-green-500/15 text-green-600"
                        : "bg-primary/15 text-primary"
                    }`}
                  >
                    {String(hostState?.st || "lobby")}
                  </span>
                </div>

                {match.err && (
                  <div className="p-2.5 rounded-[10px] border border-destructive/40 bg-destructive/15 text-destructive text-xs font-medium">
                    {match.err}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-[10px] border border-border overflow-hidden">
                    {(["A", "B"] as const).map((sideKey) => (
                      <button
                        key={sideKey}
                        type="button"
                        onClick={() => match.saveSettings({ team: sideKey })}
                        className={`px-4 py-2 text-xs font-bold cursor-pointer transition-colors ${
                          match.s.team === sideKey
                            ? sideKey === "A"
                              ? "bg-[#E11D48] text-white"
                              : "bg-[#2563EB] text-white"
                            : "bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {MP_TEAM[sideKey].n} Team
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-[10px] border border-border overflow-hidden">
                    <button
                      type="button"
                      onClick={() => match.saveSettings({ role: "S" })}
                      className={`inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold cursor-pointer ${
                        match.s.role === "S" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"
                      }`}
                    >
                      <Star className="size-3.5" />
                      <span>Striker</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => match.saveSettings({ role: "D" })}
                      className={`px-4 py-2 text-xs font-semibold cursor-pointer ${
                        match.s.role === "D" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"
                      }`}
                    >
                      Defender
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {(["A", "B"] as const).map((sideKey) => {
                    const tp = pilots.filter((p) => p.presence.team === sideKey);
                    const isRed = sideKey === "A";
                    return (
                      <div
                        key={sideKey}
                        className={`p-3 rounded-[10px] border space-y-2 ${
                          isRed ? "border-[#E11D48]/35 bg-[#E11D48]/10" : "border-[#2563EB]/35 bg-[#2563EB]/10"
                        }`}
                      >
                        <div className={`flex items-center justify-between font-bold ${isRed ? "text-[#E11D48]" : "text-[#2563EB]"}`}>
                          <span>{isRed ? "Red Team" : "Blue Team"}</span>
                          <span className="font-mono tabular-nums">
                            {tp.length} / {maxRoomPerSide}
                          </span>
                        </div>
                        {tp.length === 0 ? (
                          <div className="text-muted-foreground">Waiting for pilots</div>
                        ) : (
                          <ul className="space-y-1">
                            {tp.map((p) => (
                              <li key={p.peer} className="flex items-center justify-between text-foreground">
                                <span>
                                  {match.name(p)} ({p.presence.role === "S" ? "Striker" : "Defender"})
                                  {p.sameTab ? " (you)" : ""}
                                </span>
                                {p.presence.d?.m && (
                                  <span className="font-mono text-muted-foreground tabular-nums">{p.presence.d.m} g</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                  <button
                    type="button"
                    onClick={() => void match.leaveRoom()}
                    className="h-9 px-4 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Leave Match
                  </button>

                  <div className="flex items-center gap-2">
                    {canManageRoom && hostState?.st === "lobby" && (
                      <button
                        type="button"
                        onClick={() => void match.startMatch()}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-green-600 hover:bg-green-600/90 text-white text-xs font-semibold cursor-pointer"
                      >
                        <Play className="size-3.5" />
                        <span>Start Match</span>
                      </button>
                    )}
                    {hostState?.st === "live" && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode("soccer_mp");
                          setView("game");
                          setStartSignal((n) => n + 1);
                        }}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 cursor-pointer"
                      >
                        <Play className="size-3.5" />
                        <span>Enter Arena</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {match?.err && (
                  <div className="p-3 rounded-[10px] border border-destructive/40 bg-destructive/15 text-destructive text-xs font-medium">
                    {match.err}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2.5">
                    <h2 className="text-sm font-bold text-foreground">Join with Invite Code</h2>
                    <div className="flex items-center gap-2">
                      <input
                        value={joinCode}
                        maxLength={24}
                        placeholder="ABCDEF"
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleJoinCode(joinCode);
                          }
                        }}
                        className="flex-1 min-w-0 h-10 px-3 rounded-[10px] border border-border bg-card font-mono text-sm uppercase tracking-widest text-foreground focus:outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        disabled={!joinCode.trim() || !match?.lobby}
                        onClick={() => void handleJoinCode(joinCode)}
                        className="h-10 px-4 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                      >
                        Join
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <h2 className="text-sm font-bold text-foreground">Create New Game</h2>
                    <input
                      value={matchTitle}
                      maxLength={60}
                      placeholder="Match title (optional)"
                      onChange={(e) => setMatchTitle(e.target.value)}
                      className="w-full h-10 px-3 rounded-[10px] border border-border bg-card text-sm text-foreground focus:outline-none focus:border-primary"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={maxPerSide}
                        onChange={(e) => setMaxPerSide(Number(e.target.value))}
                        aria-label="Players per side"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-semibold tabular-nums text-foreground"
                      >
                        <option value={1}>1v1</option>
                        <option value={2}>2v2</option>
                        <option value={3}>3v3</option>
                      </select>
                      <select
                        value={durationS}
                        onChange={(e) => setDurationS(Number(e.target.value))}
                        aria-label="Match duration"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-mono tabular-nums text-foreground"
                      >
                        <option value={60}>1 min</option>
                        <option value={120}>2 min</option>
                        <option value={180}>3 min</option>
                      </select>
                      <select
                        value={createHandling}
                        onChange={(e) => setCreateHandling(e.target.value as DroneMatchHandling)}
                        aria-label="Match handling level"
                        className="h-9 px-2.5 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground"
                      >
                        {HANDLING_ORDER.map((k) => (
                          <option key={k} value={k}>
                            {HANDLING[k]?.name || k} ({HANDLING[k]?.tag || ""})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={creating || !match?.lobby}
                        onClick={() => void handleCreateGame()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="size-3.5" />
                        <span>{creating ? "Creating…" : "Create Game"}</span>
                      </button>
                    </div>
                    {createHandling !== "easy" && (
                      <div className="flex items-center gap-2.5 px-3 py-2 rounded-[10px] border border-border bg-background text-xs tabular-nums">
                        <span className="text-muted-foreground font-medium">Match Sensitivity</span>
                        <input
                          type="range"
                          min={SENS_MIN}
                          max={SENS_MAX}
                          step={0.05}
                          value={createSens}
                          onChange={(e) => setCreateSens(Number(e.target.value))}
                          aria-label="Match stick sensitivity"
                          className="flex-1 accent-primary"
                        />
                        <span className="font-mono font-semibold text-foreground w-10 text-right">
                          {Math.round(createSens * 100)}%
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-[10px] border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="size-4 text-primary" />
                  <h2 className="text-sm font-bold text-foreground">Open Games</h2>
                </div>
                <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                  {activeMatches.length} Active
                </span>
              </div>

              {activeMatches.length === 0 ? (
                <div className="p-3 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
                  No active cohort games yet. Create a new 1v1 to 3v3 game above.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeMatches.map((m: DroneMatchOut) => {
                    const redPlayers = m.players.filter((p) => p.side === "A");
                    const bluePlayers = m.players.filter((p) => p.side === "B");
                    const joinedHere = m.join_code === match?.code;
                    return (
                      <div
                        key={m.id}
                        className={`p-3 rounded-[10px] border space-y-2.5 ${
                          joinedHere ? "border-primary bg-primary/5" : "border-border bg-background"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold tracking-widest text-foreground tabular-nums">
                              {m.join_code}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(m.join_code)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-border bg-card text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                              title="Copy invite code"
                            >
                              {copiedCode === m.join_code ? <Check className="size-3 text-green-600" /> : <Copy className="size-3" />}
                            </button>
                            <span className="text-xs font-medium text-foreground">
                              {m.title || `${m.max_per_side}v${m.max_per_side}`}
                            </span>
                            <span className="px-2 py-0.5 rounded-[10px] border border-border bg-card text-[11px] font-semibold text-foreground tabular-nums">
                              {handlingLabel(m.handling || "easy", m.sensitivity ?? 1)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-[10px] text-[11px] font-semibold uppercase ${
                                m.status === "live"
                                  ? "bg-green-500/15 text-green-600"
                                  : "bg-primary/15 text-primary"
                              }`}
                            >
                              {m.status}
                            </span>
                            <button
                              type="button"
                              disabled={flying || joinedHere || !match?.lobby}
                              onClick={() => void handleJoinCode(m.join_code, m.status === "live")}
                              className="inline-flex items-center gap-1 h-7 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                            >
                              <Play className="size-3" />
                              <span>{joinedHere ? "Joined" : "Join"}</span>
                            </button>
                          </div>
                        </div>

                        <div className="border-t border-border pt-2.5 grid grid-cols-2 divide-x divide-border text-xs tabular-nums">
                          <div className="pr-3 space-y-1">
                            <div className="flex items-center justify-between font-semibold text-[#E11D48]">
                              <span>Red ({redPlayers.length}/{m.max_per_side})</span>
                              <span className="font-mono">{m.score_a}</span>
                            </div>
                            {redPlayers.length === 0 ? (
                              <div className="text-[11px] text-muted-foreground">No pilots</div>
                            ) : (
                              <ul className="space-y-0.5">
                                {redPlayers.map((p) => (
                                  <li key={p.id} className="text-foreground">
                                    {p.callsign} ({p.role})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div className="pl-3 space-y-1">
                            <div className="flex items-center justify-between font-semibold text-[#2563EB]">
                              <span>Blue ({bluePlayers.length}/{m.max_per_side})</span>
                              <span className="font-mono">{m.score_b}</span>
                            </div>
                            {bluePlayers.length === 0 ? (
                              <div className="text-[11px] text-muted-foreground">No pilots</div>
                            ) : (
                              <ul className="space-y-0.5">
                                {bluePlayers.map((p) => (
                                  <li key={p.id} className="text-foreground">
                                    {p.callsign} ({p.role})
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-[10px] border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-foreground">Cohort Standings</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {standings?.standings.length || 0} Pilots
                </span>
              </div>

              {!standings || standings.standings.length === 0 ? (
                <div className="p-3 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
                  Completed cohort matches appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto border border-border rounded-[10px]">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border text-[11px] uppercase text-muted-foreground">
                        <th className="py-2 px-2.5">#</th>
                        <th className="py-2 px-2.5">Pilot</th>
                        <th className="py-2 px-2 text-right">MP</th>
                        <th className="py-2 px-2 text-right">W</th>
                        <th className="py-2 px-2 text-right">D</th>
                        <th className="py-2 px-2 text-right">L</th>
                        <th className="py-2 px-2 text-right">GF</th>
                        <th className="py-2 px-2 text-right">GA</th>
                        <th className="py-2 px-2.5 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {standings.standings.map((row) => (
                        <tr
                          key={row.user_id}
                          className={`border-b border-border last:border-b-0 ${
                            row.user_id === currentUserId ? "bg-primary/10" : ""
                          }`}
                        >
                          <td className="py-2 px-2.5 font-mono text-muted-foreground">{row.rank}</td>
                          <td className="py-2 px-2.5 font-semibold text-foreground">{row.callsign}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.matches_played}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.wins}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.draws}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.losses}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.goals_for}</td>
                          <td className="py-2 px-2 text-right font-mono">{row.goals_against}</td>
                          <td className="py-2 px-2.5 text-right font-mono font-bold text-primary">{row.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {view === "game" && fullViewGame && (
        <div className="fixed inset-0 z-50 h-[100dvh] w-full bg-[#07040d] overflow-hidden">
          <div
            className="absolute z-20 flex items-center gap-1.5 flex-nowrap max-w-[calc(100vw-16px)]"
            style={{
              top: "max(8px, env(safe-area-inset-top))",
              left: "max(8px, env(safe-area-inset-left))",
            }}
          >
            {mode === "soccer_mp" && match?.room ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleExitMatch()}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-white/15 bg-[#090612]/80 backdrop-blur text-xs font-semibold text-white hover:bg-[#1a0f26] cursor-pointer whitespace-nowrap"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Leave</span>
                </button>
                {!flying && (
                  <>
                    <span className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] bg-primary/20 border border-primary/40 text-primary text-xs font-mono font-bold tabular-nums whitespace-nowrap">
                      <Radio className="size-3" />
                      <span>{match.code}</span>
                    </span>
                    <span className="hidden sm:inline-flex items-center h-8 px-2.5 rounded-[10px] border border-white/15 bg-[#090612]/80 text-xs font-semibold text-white tabular-nums whitespace-nowrap">
                      {handlingLabel(String(hostState?.handling || "easy"), Number(hostState?.sensitivity ?? 1))}
                    </span>
                  </>
                )}
              </>
            ) : (
              !flying && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (hasCohort) void handleExitMatch();
                      else setView("design");
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-white/15 bg-[#090612]/80 backdrop-blur text-xs font-semibold text-white hover:bg-[#1a0f26] cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="size-3.5" />
                    <span>{hasCohort ? "Lobby" : "Design"}</span>
                  </button>
                  <div className="inline-flex rounded-[10px] border border-white/15 bg-[#090612]/80 backdrop-blur p-0.5 gap-0.5">
                    <button
                      type="button"
                      disabled={flying}
                      onClick={() => setMode("soccer")}
                      className={`h-7 px-2.5 rounded-[8px] text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        mode === "soccer" ? "bg-primary text-primary-foreground" : "text-zinc-300"
                      }`}
                    >
                      Solo
                    </button>
                    <button
                      type="button"
                      disabled={flying}
                      onClick={() => setMode("soccer_ai")}
                      className={`h-7 px-2.5 rounded-[8px] text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        mode === "soccer_ai" ? "bg-primary text-primary-foreground" : "text-zinc-300"
                      }`}
                    >
                      vs AI
                    </button>
                  </div>
                </>
              )
            )}
            {!isCompact && expandedGame && !flying && (
              <button
                type="button"
                onClick={() => setExpandedGame(false)}
                aria-label="Exit full view"
                title="Exit full view"
                className="inline-flex items-center justify-center h-8 w-8 rounded-[10px] border border-white/15 bg-[#090612]/80 backdrop-blur text-white hover:bg-[#1a0f26] cursor-pointer shrink-0"
              >
                <Minimize2 className="size-3.5" />
              </button>
            )}
          </div>

          {opponentLeft && (
            <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 max-w-md w-[92%] rounded-[10px] border border-border bg-card/95 backdrop-blur px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xl">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-foreground">Opponent left the match</p>
                <p className="text-[11px] text-muted-foreground">
                  Timer running. Pick an option or wait for rejoin.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={resolvingAction !== null}
                  onClick={() => void handleResolveMatch("claim_win")}
                  className="h-7 px-2.5 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                >
                  {resolvingAction === "claim_win" ? "Claiming..." : "Take Win"}
                </button>
                <button
                  type="button"
                  disabled={resolvingAction !== null}
                  onClick={() => void handleResolveMatch("cancel")}
                  className="h-7 px-2.5 rounded-[8px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                  {resolvingAction === "cancel" ? "Cancelling..." : "Cancel"}
                </button>
              </div>
            </div>
          )}

          <div className="relative h-full w-full overflow-hidden">
            <FlightSimulator
              className="flex-1 min-h-0"
              kit="aio"
              mission={mode}
              soccer={socd}
              assist={assist}
              speed={speed}
              handling={mode === "soccer_mp" && hostState?.handling ? String(hostState.handling) : handling}
              sens={mode === "soccer_mp" && hostState?.sensitivity != null ? Number(hostState.sensitivity) : sens}
              camera={cam}
              coach={coach}
              compact={true}
              onAssistChange={setAssist}
              onCameraChange={setCam}
              match={mode === "soccer_mp" ? match : null}
              startSignal={mode === "soccer_mp" ? startSignal : 0}
              onStart={() => setFlying(true)}
              onFinish={handleFinish}
              onExitMatch={handleExitMatch}
            />
          </div>
        </div>
      )}

      {view === "game" && !fullViewGame && (
        <div className="p-4 max-w-[1600px] mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {mode === "soccer_mp" && match?.room ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] bg-primary/15 text-primary text-xs font-mono font-bold tabular-nums">
                    <Radio className="size-3.5" />
                    <span>{match.code}</span>
                  </span>
                  <span className="px-2.5 py-1 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground tabular-nums">
                    {handlingLabel(String(hostState?.handling || "easy"), Number(hostState?.sensitivity ?? 1))}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedGame(true)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Maximize2 className="size-3.5" />
                    <span>Full view</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExitMatch()}
                    className="h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    Leave Match
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="inline-flex rounded-[10px] border border-border bg-card p-0.5 gap-0.5">
                  <button
                    type="button"
                    disabled={flying}
                    onClick={() => setMode("soccer")}
                    className={`px-3 py-1 rounded-[8px] text-xs font-semibold cursor-pointer ${
                      mode === "soccer" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    }`}
                  >
                    Solo Striker
                  </button>
                  <button
                    type="button"
                    disabled={flying}
                    onClick={() => setMode("soccer_ai")}
                    className={`px-3 py-1 rounded-[8px] text-xs font-semibold cursor-pointer ${
                      mode === "soccer_ai" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                    }`}
                  >
                    vs 3 Defenders
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedGame(true)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Maximize2 className="size-3.5" />
                    <span>Full view</span>
                  </button>
                  <button
                    type="button"
                    disabled={flying}
                    onClick={() => setView("design")}
                    className="h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
                  >
                    Edit Drone
                  </button>
                  {hasCohort && (
                    <button
                      type="button"
                      onClick={() => void handleExitMatch()}
                      className="h-8 px-3 rounded-[10px] border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                    >
                      Back to Lobby
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {opponentLeft && (
            <div className="rounded-[10px] border border-border bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-foreground">Opponent left the match</p>
                <p className="text-xs text-muted-foreground">
                  Timer is still running. If they rejoin before you pick an option, the game continues.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resolvingAction !== null}
                  onClick={() => void handleResolveMatch("claim_win")}
                  className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                >
                  {resolvingAction === "claim_win" ? "Claiming..." : "Take the Win"}
                </button>
                <button
                  type="button"
                  disabled={resolvingAction !== null}
                  onClick={() => void handleResolveMatch("cancel")}
                  className="h-8 px-3 rounded-[10px] border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
                >
                  {resolvingAction === "cancel" ? "Cancelling..." : "Cancel Game"}
                </button>
              </div>
            </div>
          )}

          <div className="relative h-[calc(100vh-11rem)] min-h-[540px] w-full rounded-[10px] border border-border bg-card overflow-hidden">
            <FlightSimulator
              className="flex-1 min-h-0"
              kit="aio"
              mission={mode}
              soccer={socd}
              assist={assist}
              speed={speed}
              handling={mode === "soccer_mp" && hostState?.handling ? String(hostState.handling) : handling}
              sens={mode === "soccer_mp" && hostState?.sensitivity != null ? Number(hostState.sensitivity) : sens}
              camera={cam}
              coach={coach}
              onAssistChange={setAssist}
              onCameraChange={setCam}
              match={mode === "soccer_mp" ? match : null}
              startSignal={mode === "soccer_mp" ? startSignal : 0}
              onStart={() => setFlying(true)}
              onFinish={handleFinish}
              onExitMatch={handleExitMatch}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function LearnDroneSoccer() {
  return (
    <ToastHost>
      <ArenaContent />
    </ToastHost>
  );
}
