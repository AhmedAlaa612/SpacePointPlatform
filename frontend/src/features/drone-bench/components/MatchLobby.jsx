/* The team-match lobby: match code, host pickup room, nickname, team, role, roster, match controls.
   useMatch() owns one MatchClient (src/engine/match.js) cleanly across React StrictMode and async cohort loads. */
import { useEffect, useReducer, useRef, useState } from "react";
import { Check, Copy, Play, Plus, Radio, Square, Star } from "lucide-react";
import { MatchClient, MP_TEAM, mpClean } from "../engine/match.js";

export function useMatch({ enabled, settings, onSettings, onLive, onToast, getRoom, cohorts, cohortId }) {
  const [, bump] = useReducer((x) => x + 1, 0);
  const [client, setClient] = useState(null);
  const cb = useRef({});
  cb.current = { onSettings, onLive, onToast };
  const initialSettingsRef = useRef(settings);
  initialSettingsRef.current = settings;
  const ctxRef = useRef({ getRoom, cohorts, cohortId });
  ctxRef.current = { getRoom, cohorts, cohortId };

  useEffect(() => {
    if (!enabled) {
      setClient(null);
      return undefined;
    }
    const m = new MatchClient({
      settings: initialSettingsRef.current,
      getRoom: ctxRef.current.getRoom,
      onChange: () => bump(),
      onLive: (h) => cb.current.onLive?.(h),
      onToast: (t) => cb.current.onToast?.(t),
    });
    m.setRoomContext?.({
      getRoom: ctxRef.current.getRoom,
      cohorts: ctxRef.current.cohorts,
      cohortId: ctxRef.current.cohortId,
    });
    m.saveSettings = (patch) => {
      m.set(patch);
      cb.current.onSettings?.({ ...m.s });
    };
    setClient(m);
    if (ctxRef.current.getRoom) {
      void m.connect();
    }
    return () => {
      m.destroy();
    };
  }, [enabled]);

  useEffect(() => {
    if (!client) return;
    client.setRoomContext?.({ getRoom, cohorts, cohortId });
    if (getRoom && (client.state === "off" || (client.state === "none" && !client.lobby)) && !client.connecting) {
      void client.connect();
    }
  }, [client, getRoom, cohorts, cohortId]);

  return client;
}

export default function MatchLobby({ match, locked, cohortId = "" }) {
  const [code, setCode] = useState(match.s.code || "");
  const [selectedCohortId, setSelectedCohortId] = useState("");
  const [title, setTitle] = useState("");
  const [maxPerSide, setMaxPerSide] = useState(1);
  const [durationS, setDurationS] = useState(120);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCode(match.s.code || "");
  }, [match.s.code]);

  const m = match;
  const ps = m.players();
  const pilots = ps.filter(
    (p) => p.peer !== "__host__" && !p.presence.spectator && (p.presence.team === "A" || p.presence.team === "B"),
  );
  const H = m.host;
  const maxPer = m.maxPerSide();
  const canManage = m.canManage();
  const cohorts = m.availableCohorts();
  const effectiveCohortId = cohortId || selectedCohortId || m.preferredCohortId?.() || cohorts?.[0]?.id || "";
  const status = m.connecting
    ? "Connecting…"
    : m.state === "none"
      ? null
      : m.room
        ? "on"
        : "Enter a join code or host a pickup match.";

  const join = () => {
    if (locked) return;
    const cleaned = mpClean(code);
    m.join(cleaned);
    m.saveSettings({ code: cleaned });
  };

  const leave = () => {
    if (locked) return;
    m.leaveRoom?.();
  };

  const createPickup = async () => {
    if (locked || creating || !effectiveCohortId || !m.lobby) return;
    setCreating(true);
    try {
      const created = await m.createMatch?.({
        cohortId: effectiveCohortId,
        maxPerSide,
        durationS,
        title: title.trim() || undefined,
      });
      if (created) {
        setTitle("");
      }
    } finally {
      setCreating(false);
    }
  };

  const copyCode = async () => {
    if (!m.code || !navigator?.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(m.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="db-card db-mpbox rounded-[10px]">
      <b>Match lobby</b>
      {status === null ? (
        <p className="db-hint">Sign in to join or create a live cohort Drone Soccer match.</p>
      ) : status === "on" ? (
        <div className="db-small flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Radio size={13} className="text-green-600" />
            <span className="db-ok">Connected</span>
          </span>
          <span className="tabular-nums font-semibold">{m.code}</span>
          {m.code && (
            <button type="button" className="db-btn sm ghost" onClick={copyCode} title="Copy invite code">
              {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      ) : (
        <p className="db-small">{status}</p>
      )}

      {m.err && <p className="db-warn db-small">{m.err}</p>}

      <div className="db-mprow">
        <label className="db-field">
          <span>Match code</span>
          <input
            value={code}
            maxLength={24}
            autoComplete="off"
            placeholder="ABCDEF"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                join();
              }
            }}
            disabled={locked}
          />
        </label>
        <button type="button" className="db-btn sm" onClick={join} disabled={locked || !m.lobby}>
          Join
        </button>
        {m.room && (
          <button type="button" className="db-btn sm ghost" onClick={leave} disabled={locked}>
            Leave
          </button>
        )}
      </div>

      {!m.room && (
        <div className="rounded-[10px] border border-border/60 p-2.5 space-y-2">
          <b className="text-xs uppercase tracking-wider text-muted-foreground">Host a pickup match</b>
          {cohorts.length > 1 && !cohortId && (
            <label className="db-field">
              <span>Cohort</span>
              <select
                value={effectiveCohortId}
                onChange={(e) => setSelectedCohortId(e.target.value)}
                disabled={locked}
              >
                {cohorts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="db-field">
            <span>Title (optional)</span>
            <input
              value={title}
              maxLength={60}
              autoComplete="off"
              placeholder="e.g. Workshop Semifinal"
              onChange={(e) => setTitle(e.target.value)}
              disabled={locked}
            />
          </label>
          <div className="db-mprow">
            <label className="db-small flex items-center gap-1.5">
              <span>Format</span>
              <select
                value={maxPerSide}
                onChange={(e) => setMaxPerSide(Number(e.target.value))}
                disabled={locked}
                className="tabular-nums"
              >
                <option value={1}>1v1</option>
                <option value={2}>2v2</option>
                <option value={3}>3v3</option>
              </select>
            </label>
            <label className="db-small flex items-center gap-1.5">
              <span>Clock</span>
              <select
                value={durationS}
                onChange={(e) => setDurationS(Number(e.target.value))}
                disabled={locked}
                className="tabular-nums"
              >
                <option value={60}>1 min</option>
                <option value={120}>2 min</option>
                <option value={180}>3 min</option>
              </select>
            </label>
            <button
              type="button"
              className="db-btn sm primary"
              onClick={createPickup}
              disabled={locked || !effectiveCohortId || !m.lobby || creating}
            >
              <Plus size={12} /> {creating ? "Hosting…" : "Host pickup match"}
            </button>
          </div>
          {!effectiveCohortId && (
            <p className="db-small db-muted">Enroll in a cohort to host a match, or join with a code above.</p>
          )}
        </div>
      )}

      <label className="db-field">
        <span>Callsign</span>
        <input
          value={m.s.nick}
          maxLength={24}
          autoComplete="off"
          onChange={(e) => m.saveSettings({ nick: e.target.value })}
        />
      </label>

      <div className="db-mprow">
        <div className="db-seg" role="group" aria-label="Team">
          {["A", "B"].map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={m.s.team === t}
              disabled={locked}
              style={{ "--tc": MP_TEAM[t].c }}
              className="db-team"
              onClick={() => m.saveSettings({ team: t })}
            >
              {MP_TEAM[t].n}
            </button>
          ))}
        </div>
        <div className="db-seg" role="group" aria-label="Role">
          <button
            type="button"
            aria-pressed={m.s.role === "S"}
            disabled={locked}
            onClick={() => m.saveSettings({ role: "S" })}
          >
            <Star size={12} /> Striker
          </button>
          <button
            type="button"
            aria-pressed={m.s.role === "D"}
            disabled={locked}
            onClick={() => m.saveSettings({ role: "D" })}
          >
            Defender
          </button>
        </div>
      </div>

      {m.room &&
        ["A", "B"].map((t) => {
          const tp = pilots.filter((p) => p.presence.team === t);
          const st = tp.filter((p) => p.presence.role === "S").length;
          return (
            <div key={t} className="db-mpteam rounded-[10px]" style={{ "--tc": MP_TEAM[t].c }}>
              <b>{MP_TEAM[t].n}</b>{" "}
              <span className="db-muted tabular-nums">
                {tp.length} / {maxPer}
              </span>
              {st > 1 && <span className="db-warn db-small"> {st} strikers</span>}
              {st === 0 && tp.length > 0 && <span className="db-warn db-small"> no striker</span>}
              <ul>
                {tp.length ? (
                  tp.map((p) => {
                    const P = p.presence;
                    const d = P.d || {};
                    return (
                      <li key={p.peer}>
                        {m.name(p)}
                        {P.role === "S" ? " (S)" : ""}
                        {p.sameTab && <i> (you)</i>}
                        <span className="db-muted tabular-nums">
                          {d.m ? ` ${d.m} g` : ""}
                          {d.l === 0 && <b className="db-warn"> over limit</b>}
                          {P.fly && P.fly.a ? " flying" : ""}
                        </span>
                      </li>
                    );
                  })
                ) : (
                  <li className="db-muted">nobody yet</li>
                )}
              </ul>
            </div>
          );
        })}

      {m.room && H && (
        <div className="db-row items-center justify-between">
          <p className="db-small tabular-nums">
            {H.st === "live"
              ? `Live: ${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`
              : H.st === "over"
                ? `Final: ${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`
                : `Lobby ready (${maxPer}v${maxPer})`}
          </p>
          {canManage && H.st === "lobby" && (
            <button type="button" className="db-btn primary sm" onClick={() => m.startMatch()} disabled={locked}>
              <Play size={13} /> Start match
            </button>
          )}
          {canManage && H.st === "live" && (
            <button type="button" className="db-btn sm" onClick={() => m.endMatch()} disabled={locked}>
              <Square size={12} /> End match
            </button>
          )}
        </div>
      )}
    </div>
  );
}
