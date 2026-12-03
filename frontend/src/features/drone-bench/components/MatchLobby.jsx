/* The team-match lobby (in the Flight Lab notebook): match code, nickname, team, role, who is here, host controls.
   useMatch() owns one MatchClient (src/engine/match.js) and re-renders when the room changes. */
import { useEffect, useReducer, useRef, useState } from "react";
import { Play, Radio, Star } from "lucide-react";
import { MatchClient, MP_TEAM, mpClean } from "../engine/match.js";

export function useMatch({ enabled, settings, onSettings, onLive, onToast, getRoom }) {
  const [, bump] = useReducer(x => x + 1, 0); const ref = useRef(null); const cb = useRef({}); cb.current = { onSettings, onLive, onToast };
  if (enabled && !ref.current) ref.current = new MatchClient({ settings, getRoom, onChange: () => bump(), onLive: h => cb.current.onLive?.(h), onToast: t => cb.current.onToast?.(t) });
  useEffect(() => { const m = ref.current; if (enabled && m) m.connect(); }, [enabled]);
  useEffect(() => () => { ref.current?.destroy(); ref.current = null; }, []);
  const m = ref.current; if (m) m.saveSettings = patch => { m.set(patch); cb.current.onSettings?.({ ...m.s }); };
  return m;
}

export default function MatchLobby({ match, locked }) {
  const [code, setCode] = useState(match.s.code); useEffect(() => setCode(match.s.code), [match.s.code]);
  const m = match, ps = m.players(), pilots = ps.filter(p => p.peer !== "__host__" && !p.presence.spectator && (p.presence.team === "A" || p.presence.team === "B")), hp = m.hostPeer(), H = m.host, me = m.iAmHost(), D = m.hostData;
  const status = m.connecting ? "Connecting…" : m.state === "none" ? null : m.room ? "on" : "Enter a join code to join a match.";
  const join = () => { if (locked) return; m.join(code); m.saveSettings({ code: mpClean(code) }); };
  const leave = () => { if (locked) return; m.leaveRoom?.(); };
  return <div className="db-card db-mpbox"><b>Match lobby</b>
    {status === null ? <p className="db-hint">Solo soccer runs offline; live cohort matches require an active cohort room session.</p>
      : status === "on" ? <p className="db-small inline-flex items-center gap-1.5"><Radio size={13} className="text-emerald-500" /> <span className="db-ok">Connected</span> <span>Match <b>{m.code}</b></span>{m.err && <span className="db-muted"> {m.err}</span>}</p> : <p className="db-small">{status}</p>}
    <div className="db-mprow"><label className="db-field"><span>Match code</span>
      <input value={code} maxLength={24} autoComplete="off" onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); join(); } }} disabled={locked} /></label>
      <button className="db-btn sm" onClick={join} disabled={locked || !m.lobby}>Join</button>
      {m.room && <button className="db-btn sm ghost" onClick={leave} disabled={locked}>Leave</button>}</div>
    <label className="db-field"><span>Callsign</span>
      <input value={m.s.nick} maxLength={24} autoComplete="off" onChange={e => m.saveSettings({ nick: e.target.value })} /></label>
    <div className="db-mprow">
      <div className="db-seg" role="group" aria-label="Team">{["A", "B"].map(t => <button key={t} aria-pressed={m.s.team === t} disabled={locked} style={{ "--tc": MP_TEAM[t].c }} className="db-team" onClick={() => m.saveSettings({ team: t })}>{MP_TEAM[t].n}</button>)}</div>
      <div className="db-seg" role="group" aria-label="Role"><button aria-pressed={m.s.role === "S"} disabled={locked} onClick={() => m.saveSettings({ role: "S" })}><Star size={12} /> Striker</button><button aria-pressed={m.s.role === "D"} disabled={locked} onClick={() => m.saveSettings({ role: "D" })}>Defender</button></div></div>
    {m.room && ["A", "B"].map(t => { const tp = pilots.filter(p => p.presence.team === t), st = tp.filter(p => p.presence.role === "S").length;
      return <div key={t} className="db-mpteam" style={{ "--tc": MP_TEAM[t].c }}><b>{MP_TEAM[t].n}</b> <span className="db-muted">{tp.length} player{tp.length === 1 ? "" : "s"}</span>
        {st > 1 && <span className="db-warn db-small"> {st} strikers</span>}{st === 0 && tp.length > 0 && <span className="db-warn db-small"> no striker</span>}
        <ul>{tp.length ? tp.map(p => { const P = p.presence, d = P.d || {}; return <li key={p.peer}>{m.name(p)}{P.role === "S" ? " (S)" : ""}{p.sameTab && <i> (you)</i>}{hp && hp.peer === p.peer && <i> host</i>}
          <span className="db-muted"> {d.m || "?"} g{d.l === 0 && <b className="db-warn"> over limit</b>}{P.fly && P.fly.a ? " flying" : ""}</span></li>; }) : <li className="db-muted">nobody yet</li>}</ul></div>; })}
    {m.room && (!hp ? <div className="db-row"><button className="db-btn" onClick={() => m.hostMatch()}>Host match</button></div>
      : me && D ? <><p className="db-small"><b>Host</b> {D.st === "live" ? `Live ${MP_TEAM.A.n} ${D.A} - ${D.B} ${MP_TEAM.B.n}` : D.st === "over" ? `Final ${MP_TEAM.A.n} ${D.A} - ${D.B} ${MP_TEAM.B.n}` : "Ready to start."}</p>
        <div className="db-row">{D.st === "live" ? <button className="db-btn" onClick={() => m.endMatch()}>End match</button>
          : <><label className="db-small">Duration <select value={D.dur} onChange={e => m.setDuration(e.target.value)}>{[60, 120, 180].map(x => <option key={x} value={x}>{x / 60} min</option>)}</select></label>
            <button className="db-btn primary" onClick={() => m.startMatch()}><Play size={13} /> Start match</button></>}
          <button className="db-btn sm" onClick={() => m.unhost()}>Leave host</button></div></>
      : <p className="db-small">Host: <b>{m.name(hp)}</b> {H && H.st === "over" ? `${MP_TEAM.A.n} ${H.A} - ${H.B} ${MP_TEAM.B.n}` : ""}</p>)}
  </div>;
}
