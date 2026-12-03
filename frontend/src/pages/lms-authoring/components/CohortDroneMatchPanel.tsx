import { useEffect, useRef, useState } from "react";
import { Play, Radio, Square, Users } from "lucide-react";
import {
 createDroneMatchApi,
 createDroneMatchWs,
 endDroneMatchApi,
 listCohortDroneMatchesApi,
 startDroneMatchApi,
 type DroneMatchMode,
 type DroneMatchOut,
} from "@/api/droneMatches";

export function CohortDroneMatchPanel({
 cohortId,
 readOnly = false,
}: {
 cohortId: string;
 readOnly?: boolean;
}) {
 const [matches, setMatches] = useState<DroneMatchOut[]>([]);
 const [mode, setMode] = useState<DroneMatchMode>("team_vs_team");
 const [durationS, setDurationS] = useState<number>(180);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState("");
 const wsRef = useRef<WebSocket | null>(null);

 useEffect(() => {
 let cancelled = false;
 listCohortDroneMatchesApi(cohortId)
      .then((list) => {
 if (!cancelled) setMatches(list);
 })
      .catch(() => {
        // Cohort may not yet have any matches
 });
 return () => {
 cancelled = true;
 };
 }, [cohortId]);

 const activeMatch = matches.find((m) => m.status !== "over") || matches[0] || null;
 const activeMatchId = activeMatch?.id ?? null;
 const activeMatchStatus = activeMatch?.status ?? null;

 useEffect(() => {
 if (wsRef.current) {
 wsRef.current.close();
 wsRef.current = null;
 }
 if (!activeMatchId || activeMatchStatus === "over") return;
 const ws = createDroneMatchWs(activeMatchId);
 if (!ws) return;
 wsRef.current = ws;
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
 setMatches((prev) =>
 prev.map((m) => (m.id === msg.payload!.id ? msg.payload! : m)),
          );
 }
 } catch {
        // Ignore pose frames
 }
 };
 return () => {
 ws.close();
 wsRef.current = null;
 };
 }, [activeMatchId, activeMatchStatus]);

 const handleCreate = async () => {
 setBusy(true);
 setError("");
 try {
 const created = await createDroneMatchApi({
 cohort_id: cohortId,
 mode,
 duration_s: durationS,
 });
 setMatches((prev) => [created, ...prev]);
 } catch {
 setError("Could not open Drone Soccer match lobby.");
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
 } catch {
 setError("Could not close Drone Soccer match.");
 } finally {
 setBusy(false);
 }
 };

 const sideAPlayers = (activeMatch?.players || []).filter((p) => p.side === "A");
 const sideBPlayers = (activeMatch?.players || []).filter((p) => p.side === "B");

 return (
    <div className="rounded-[10px] border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-[10px] bg-primary/15 text-primary flex items-center justify-center">
            <Radio className="size-4" />
          </div>
          <span className="text-sm font-bold text-foreground">Live Drone Soccer Match Room</span>
        </div>

        {!readOnly && (!activeMatch || activeMatch.status === "over") && (
          <div className="flex flex-wrap items-center gap-2">
            <select
 value={mode}
 onChange={(e) => setMode(e.target.value as DroneMatchMode)}
 className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs"
            >
              <option value="team_vs_team">Team vs Team</option>
              <option value="individual_pickup">Individual Pickup</option>
            </select>
            <select
 value={durationS}
 onChange={(e) => setDurationS(Number(e.target.value))}
 className="h-8 px-2.5 rounded-[10px] border border-border bg-background text-xs font-mono"
            >
              <option value={60}>1 min</option>
              <option value={120}>2 min</option>
              <option value={180}>3 min</option>
            </select>
            <button
 type="button"
 disabled={busy}
 onClick={handleCreate}
 className="h-8 px-3 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold disabled:opacity-50"
            >
 Open Match Lobby
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded-[10px] border border-destructive/40 bg-destructive/15 text-destructive text-xs font-medium">
          {error}
        </div>
      )}

      {activeMatch && (
        <div className="p-3 rounded-[10px] border border-border bg-background space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Join Code</span>
              <span className="px-3 py-1 rounded-[10px] bg-secondary text-secondary-foreground font-mono text-sm font-bold tracking-widest">
                {activeMatch.join_code}
              </span>
              <span
 className={`px-2 py-0.5 rounded-[10px] text-[11px] font-semibold uppercase ${
 activeMatch.status === "live"
                    ? "bg-emerald-500/15 text-emerald-500"
                    : activeMatch.status === "lobby"
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground"
 }`}
              >
                {activeMatch.status}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold font-mono">
                <span className="px-2.5 py-1 rounded-[10px] bg-primary/15 text-primary">
 Purple {activeMatch.score_a}
                </span>
                <span>:</span>
                <span className="px-2.5 py-1 rounded-[10px] bg-destructive/15 text-destructive">
                  {activeMatch.score_b} Crimson
                </span>
              </div>
              {!readOnly && activeMatch.status === "lobby" && (
                <button
 type="button"
 disabled={busy}
 onClick={() => handleStart(activeMatch.id)}
 className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] bg-emerald-600 hover:bg-emerald-600/90 text-white text-xs font-semibold"
                >
                  <Play className="size-3.5" />
                  <span>Start Match</span>
                </button>
              )}
              {!readOnly && activeMatch.status === "live" && (
                <button
 type="button"
 disabled={busy}
 onClick={() => handleEnd(activeMatch.id)}
 className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] bg-destructive hover:bg-destructive/90 text-destructive-foreground text-xs font-semibold"
                >
                  <Square className="size-3.5" />
                  <span>End Match</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-[10px] border border-primary/30 bg-primary/10 space-y-1">
              <div className="flex items-center justify-between font-bold text-primary">
                <span>Team Purple</span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Users className="size-3" /> {sideAPlayers.length}
                </span>
              </div>
              {sideAPlayers.length === 0 ? (
                <div className="text-[11px] text-muted-foreground">Waiting for pilots</div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {sideAPlayers.map((p) => (
                    <span
 key={p.id}
 className="px-2 py-0.5 rounded-[10px] bg-card border border-border text-foreground text-primary text-[11px] font-medium"
                    >
                      {p.callsign} ({p.role})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-[10px] border border-destructive/30 bg-destructive/10 space-y-1">
              <div className="flex items-center justify-between font-bold text-destructive">
                <span>Team Crimson</span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <Users className="size-3" /> {sideBPlayers.length}
                </span>
              </div>
              {sideBPlayers.length === 0 ? (
                <div className="text-[11px] text-muted-foreground">Waiting for pilots</div>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {sideBPlayers.map((p) => (
                    <span
 key={p.id}
 className="px-2 py-0.5 rounded-[10px] bg-card border border-border text-foreground text-destructive text-[11px] font-medium"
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
    </div>
  );
}
