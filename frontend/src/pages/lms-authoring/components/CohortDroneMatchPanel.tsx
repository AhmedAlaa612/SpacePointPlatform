import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Play, Plus, Radio, Square, Trophy, Users } from "lucide-react";
import {
  createDroneMatchApi,
  createDroneMatchWs,
  endDroneMatchApi,
  getCohortDroneMatchStandingsApi,
  listCohortDroneMatchesApi,
  startDroneMatchApi,
  type DroneMatchHandling,
  type DroneMatchMode,
  type DroneMatchOut,
  type DroneMatchStandingsOut,
} from "@/api/droneMatches";
import { HANDLING, HANDLING_ORDER, SENS_MAX, SENS_MIN, handlingLabel } from "@/features/drone-bench/engine/handling.js";

const WS_BASE_DELAY_MS = 1000;
const WS_MAX_DELAY_MS = 30000;

function formatRemaining(match: DroneMatchOut, nowMs: number): string {
  if (match.status === "lobby") {
    const mins = Math.floor(match.duration_s / 60);
    const secs = match.duration_s % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }
  if (match.status === "over" || match.status === "cancelled" || !match.started_at) {
    return "0:00";
  }
  const elapsedS = Math.max(0, (nowMs - Date.parse(match.started_at)) / 1000 - 3);
  const left = Math.max(0, Math.ceil(match.duration_s - elapsedS));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

export function CohortDroneMatchPanel({
  cohortId,
  readOnly = false,
}: {
  cohortId: string;
  readOnly?: boolean;
}) {
  const [matches, setMatches] = useState<DroneMatchOut[]>([]);
  const [standings, setStandings] = useState<DroneMatchStandingsOut | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [mode, setMode] = useState<DroneMatchMode>("individual_pickup");
  const [maxPerSide, setMaxPerSide] = useState<number>(3);
  const [durationS, setDurationS] = useState<number>(120);
  const [matchHandling, setMatchHandling] = useState<DroneMatchHandling>("easy");
  const [matchSensitivity, setMatchSensitivity] = useState<number>(1);
  const [title, setTitle] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [matchList, standingData] = await Promise.all([
        listCohortDroneMatchesApi(cohortId),
        getCohortDroneMatchStandingsApi(cohortId),
      ]);
      setMatches(matchList);
      setStandings(standingData);
    } catch {
      // Cohort may not yet have match activity
    }
  }, [cohortId]);

  useEffect(() => {
    void loadData();
    const poll = window.setInterval(() => {
      void loadData();
    }, 5000);
    return () => window.clearInterval(poll);
  }, [loadData]);

  const runningMatches = useMemo(
    () => matches.filter((m) => m.status !== "over" && m.status !== "cancelled"),
    [matches],
  );
  const hasLiveMatch = runningMatches.some((m) => m.status === "live");

  useEffect(() => {
    if (!hasLiveMatch) return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(tick);
  }, [hasLiveMatch]);

  const activeMatch = useMemo(() => {
    if (selectedMatchId) {
      const found = matches.find((m) => m.id === selectedMatchId);
      if (found) return found;
    }
    return runningMatches[0] || matches[0] || null;
  }, [matches, runningMatches, selectedMatchId]);

  const activeMatchId = activeMatch?.id ?? null;
  const activeMatchStatus = activeMatch?.status ?? null;

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;

    const cleanupWs = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };

    const connect = () => {
      cleanupWs();
      if (!activeMatchId || activeMatchStatus === "over" || activeMatchStatus === "cancelled" || cancelled) return;
      const ws = createDroneMatchWs(activeMatchId);
      if (!ws) return;
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; payload?: DroneMatchOut };
          if (
            msg.payload &&
            (msg.type === "roster_update" ||
              msg.type === "match_started" ||
              msg.type === "score_update" ||
              msg.type === "match_ended")
          ) {
            setMatches((prev) => prev.map((m) => (m.id === msg.payload!.id ? msg.payload! : m)));
            if (msg.type === "match_ended") {
              void loadData();
            }
          }
        } catch {
          // Ignore non-roster WS packets
        }
      };

      ws.onclose = () => {
        if (cancelled || !activeMatchId) return;
        const delay = Math.min(WS_BASE_DELAY_MS * 2 ** attempt, WS_MAX_DELAY_MS);
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };
    };

    connect();
    return () => {
      cancelled = true;
      cleanupWs();
    };
  }, [activeMatchId, activeMatchStatus, loadData]);

  const handleCreate = async () => {
    setBusy(true);
    setError("");
    try {
      const created = await createDroneMatchApi({
        cohort_id: cohortId,
        mode,
        duration_s: durationS,
        max_per_side: maxPerSide,
        title: title.trim() || undefined,
        handling: matchHandling,
        sensitivity: matchHandling === "easy" ? 1 : matchSensitivity,
      });
      setTitle("");
      setMatches((prev) => [created, ...prev]);
      setSelectedMatchId(created.id);
    } catch {
      setError("Could not create Drone Soccer match.");
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async (matchId: string) => {
    setBusy(true);
    setError("");
    try {
      const updated = await startDroneMatchApi(matchId);
      setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch {
      setError("Could not start Drone Soccer match.");
    } finally {
      setBusy(false);
    }
  };

  const handleEnd = async (matchId: string) => {
    setBusy(true);
    setError("");
    try {
      const updated = await endDroneMatchApi(matchId);
      setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      void loadData();
    } catch {
      setError("Could not end Drone Soccer match.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async (joinCode: string) => {
    if (!navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(joinCode);
      setCopiedCode(joinCode);
      window.setTimeout(() => setCopiedCode(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  const sideAPlayers = (activeMatch?.players || []).filter((p) => p.side === "A");
  const sideBPlayers = (activeMatch?.players || []).filter((p) => p.side === "B");

  return (
    <div className="rounded-[10px] border border-border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Radio className="size-4 text-primary shrink-0" />
          <span className="text-sm font-bold text-foreground">Live Drone Soccer Matches</span>
          {runningMatches.length > 0 && (
            <span className="px-2 py-0.5 rounded-[10px] bg-green-500/15 text-green-600 text-xs font-semibold tabular-nums">
              {runningMatches.length} Active
            </span>
          )}
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={title}
              maxLength={60}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Match title (optional)"
              aria-label="Match title"
              className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as DroneMatchMode)}
              aria-label="Match mode"
              className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground"
            >
              <option value="individual_pickup">Pickup</option>
              <option value="team_vs_team">Team vs Team</option>
            </select>
            <select
              value={maxPerSide}
              onChange={(e) => setMaxPerSide(Number(e.target.value))}
              aria-label="Players per side"
              className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground tabular-nums"
            >
              <option value={1}>1v1</option>
              <option value={2}>2v2</option>
              <option value={3}>3v3</option>
            </select>
            <select
              value={durationS}
              onChange={(e) => setDurationS(Number(e.target.value))}
              aria-label="Match duration"
              className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs font-mono tabular-nums text-foreground"
            >
              <option value={60}>1 min</option>
              <option value={120}>2 min</option>
              <option value={180}>3 min</option>
            </select>
            <select
              value={matchHandling}
              onChange={(e) => setMatchHandling(e.target.value as DroneMatchHandling)}
              aria-label="Match handling level"
              className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground"
            >
              {HANDLING_ORDER.map((k) => (
                <option key={k} value={k}>
                  {HANDLING[k]?.name || k}
                </option>
              ))}
            </select>
            {matchHandling !== "easy" && (
              <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs text-foreground tabular-nums">
                <span className="text-muted-foreground">Sens</span>
                <input
                  type="range"
                  min={SENS_MIN}
                  max={SENS_MAX}
                  step={0.05}
                  value={matchSensitivity}
                  onChange={(e) => setMatchSensitivity(Number(e.target.value))}
                  aria-label="Match sensitivity"
                  className="w-20 accent-primary"
                />
                <span className="font-mono font-semibold w-9 text-right">{Math.round(matchSensitivity * 100)}%</span>
              </label>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={handleCreate}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Create Match</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded-[10px] border border-destructive/40 bg-destructive/15 text-destructive text-xs font-medium">
          {error}
        </div>
      )}

      {runningMatches.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {runningMatches.map((m) => {
            const selected = activeMatch?.id === m.id;
            const countA = m.players.filter((p) => p.side === "A").length;
            const countB = m.players.filter((p) => p.side === "B").length;
            return (
              <div
                key={m.id}
                onClick={() => setSelectedMatchId(m.id)}
                className={`p-3 rounded-[10px] border transition-colors cursor-pointer space-y-2 ${
                  selected ? "border-primary bg-primary/5" : "border-border bg-background hover:bg-muted/30"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold tracking-widest text-foreground tabular-nums">
                      {m.join_code}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleCopyCode(m.join_code);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] border border-border bg-card text-[11px] text-muted-foreground hover:text-foreground"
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
                    <span className="text-xs font-mono tabular-nums text-muted-foreground">
                      {formatRemaining(m, nowMs)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-[10px] text-[11px] font-semibold uppercase ${
                        m.status === "live"
                          ? "bg-green-500/15 text-green-600"
                          : "bg-primary/15 text-primary"
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#E11D48]">
                      Red {m.score_a} ({countA}/{m.max_per_side})
                    </span>
                    <span className="text-muted-foreground">vs</span>
                    <span className="font-semibold text-[#2563EB]">
                      {m.score_b} Blue ({countB}/{m.max_per_side})
                    </span>
                  </div>

                  {!readOnly && (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {m.status === "lobby" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleStart(m.id)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[10px] bg-green-600 hover:bg-green-600/90 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Play className="size-3" />
                          <span>Start</span>
                        </button>
                      )}
                      {m.status === "live" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleEnd(m.id)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[10px] bg-destructive hover:bg-destructive/90 text-destructive-foreground text-xs font-semibold cursor-pointer"
                        >
                          <Square className="size-3" />
                          <span>End</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeMatch && (
        <div className="p-3 rounded-[10px] border border-border bg-background space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Selected Room</span>
              <span className="px-3 py-1 rounded-[10px] bg-secondary text-secondary-foreground font-mono text-sm font-bold tracking-widest tabular-nums">
                {activeMatch.join_code}
              </span>
              <span className="text-xs font-semibold text-foreground tabular-nums">
                {activeMatch.max_per_side}v{activeMatch.max_per_side}
              </span>
              <span className="px-2 py-0.5 rounded-[10px] border border-border bg-card text-[11px] font-semibold text-foreground tabular-nums">
                {handlingLabel(activeMatch.handling || "easy", activeMatch.sensitivity ?? 1)}
              </span>
              <span
                className={`px-2 py-0.5 rounded-[10px] text-[11px] font-semibold uppercase ${
                  activeMatch.status === "live"
                    ? "bg-green-500/15 text-green-600"
                    : activeMatch.status === "lobby"
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {activeMatch.status}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold font-mono tabular-nums">
                <span className="px-2.5 py-1 rounded-[10px] bg-[#E11D48]/15 text-[#E11D48]">
                  Red {activeMatch.score_a}
                </span>
                <span>:</span>
                <span className="px-2.5 py-1 rounded-[10px] bg-[#2563EB]/15 text-[#2563EB]">
                  {activeMatch.score_b} Blue
                </span>
              </div>
              {!readOnly && activeMatch.status === "lobby" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStart(activeMatch.id)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] bg-green-600 hover:bg-green-600/90 text-white text-xs font-semibold cursor-pointer"
                >
                  <Play className="size-3.5" />
                  <span>Start Match</span>
                </button>
              )}
              {!readOnly && activeMatch.status === "live" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEnd(activeMatch.id)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] bg-destructive hover:bg-destructive/90 text-destructive-foreground text-xs font-semibold cursor-pointer"
                >
                  <Square className="size-3.5" />
                  <span>End Match</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-[10px] border border-[#E11D48]/30 bg-[#E11D48]/10 space-y-1">
              <div className="flex items-center justify-between font-bold text-[#E11D48]">
                <span>Red Team</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Users className="size-3" /> {sideAPlayers.length} / {activeMatch.max_per_side}
                </span>
              </div>
              {sideAPlayers.length === 0 ? (
                <div className="text-[11px] text-muted-foreground">Waiting for pilots</div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {sideAPlayers.map((p) => (
                    <span
                      key={p.id}
                      className="px-2 py-0.5 rounded-[10px] bg-card border border-border text-[#E11D48] text-[11px] font-medium"
                    >
                      {p.callsign} ({p.role})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-[10px] border border-[#2563EB]/30 bg-[#2563EB]/10 space-y-1">
              <div className="flex items-center justify-between font-bold text-[#2563EB]">
                <span>Blue Team</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Users className="size-3" /> {sideBPlayers.length} / {activeMatch.max_per_side}
                </span>
              </div>
              {sideBPlayers.length === 0 ? (
                <div className="text-[11px] text-muted-foreground">Waiting for pilots</div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {sideBPlayers.map((p) => (
                    <span
                      key={p.id}
                      className="px-2 py-0.5 rounded-[10px] bg-card border border-border text-[#2563EB] text-[11px] font-medium"
                    >
                      {p.callsign} ({p.role})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2 pt-1 border-t border-border">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          <Trophy className="size-3.5 text-primary" />
          <span>Cohort Standings</span>
        </div>
        {!standings || standings.standings.length === 0 ? (
          <div className="p-3 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
            Completed cohort matches will populate live standings here.
          </div>
        ) : (
          <div className="overflow-x-auto border border-border rounded-[10px]">
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-[11px] uppercase text-muted-foreground">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Pilot</th>
                  <th className="py-2 px-3 text-right">MP</th>
                  <th className="py-2 px-3 text-right">W</th>
                  <th className="py-2 px-3 text-right">D</th>
                  <th className="py-2 px-3 text-right">L</th>
                  <th className="py-2 px-3 text-right">GF</th>
                  <th className="py-2 px-3 text-right">GA</th>
                  <th className="py-2 px-3 text-right">GD</th>
                  <th className="py-2 px-3 text-right">Pts</th>
                </tr>
              </thead>
              <tbody>
                {standings.standings.map((row) => {
                  const goalDiff = row.goals_for - row.goals_against;
                  return (
                    <tr key={row.user_id} className="border-b border-border last:border-b-0">
                      <td className="py-2 px-3 font-mono text-muted-foreground">{row.rank}</td>
                      <td className="py-2 px-3 font-semibold text-foreground">{row.callsign}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.matches_played}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.wins}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.draws}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.losses}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.goals_for}</td>
                      <td className="py-2 px-3 text-right font-mono">{row.goals_against}</td>
                      <td className="py-2 px-3 text-right font-mono">
                        {goalDiff > 0 ? `+${goalDiff}` : goalDiff}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-primary">{row.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
