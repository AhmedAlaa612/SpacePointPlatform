/* <FlightSimulator/>: the Drone Bench flight simulator as one React component.
   Props are the settings; the flight itself lives in a FlightRun (src/engine/flight.js) driven by requestAnimationFrame.
   Usage:
     <FlightSimulator kit="aio" mission="hover" assist="pos" speed="slow" wind="off"
       onAssistChange={a=>…} onFinish={result=>…} />                                                       */
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Pause, Play, RotateCcw, Square, Star, Target } from "lucide-react";
import { FlightRun } from "../engine/flight.js";
import { QuadSim, Q, D2R } from "../engine/quad.js";
import { ASSIST, MISSIONS, SPEED } from "../engine/missions.js";
import { HANDLING, handlingLabel } from "../engine/handling.js";
import { socCoach } from "../engine/soccer.js";
import { MP_TEAM } from "../engine/match.js";
import FlightView3D from "./FlightView3D.jsx";
import { MiniMap, Attitude } from "./Instruments.jsx";
import TouchSticks from "./TouchSticks.jsx";

const CAM_NAME = { chase: "Chase", orbit: "Orbit (drag)", top: "Top view", stands: "Stands" }; const camsFor = mission => MISSIONS[mission]?.soccer ? ["chase", "orbit", "stands"] : ["chase", "orbit", "top"];
/* physical key position, so the letters work on an Arabic (or any) keyboard layout too */
/* Gamepad / USB radio Mode 2 polling scoped per simulator instance via padSeenRef. */
function pollPad(r, padSeenRef) {
  const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
  const g = [...(pads || [])].find(p => p && p.connected && p.axes && p.axes.length >= 4);
  if (!g) {
    if (padSeenRef.current) {
      r.sticks = { l: null, r: null };
      padSeenRef.current = false;
    }
    return;
  }
  const dz = v => (Math.abs(v) < 0.04 ? 0 : v);
  const a = g.axes;
  if (!padSeenRef.current && !a.slice(0, 4).some(v => Math.abs(v) > 0.2)) return;
  padSeenRef.current = true;
  r.sticks = { l: [dz(a[0]), dz(a[1])], r: [dz(a[2]), dz(a[3])] };
}
export function keyName(e) { const c = e.code || ""; const m = c.match(/^Key([A-Z])$/); if (m) return m[1].toLowerCase(); if (/^Arrow/.test(c)) return c.toLowerCase(); if (c === "Enter" || c === "NumpadEnter") return "enter"; return (e.key || "").toLowerCase(); }
const isTouchDevice = () => typeof matchMedia === "function" && matchMedia("(pointer:coarse)").matches;

function coachFor(run, status, touch, match) {
  if (status === "flying" && run.M.auto) return { h: "Autopilot", t: run.mission === "step" ? "The autopilot climbs to 1 m, then gives a roll-rate doublet at 4 s. Watch the drone twitch, then read the plots." : run.mission === "endure" ? "The autopilot hovers until the battery cut-off. Time runs 20× faster." : "The autopilot hovers at 1.5 m. A motor will weaken: watch how the drone reacts." };
  if (status === "ready" && run.M.mp) return null;
  if (status === "ready" && run.assist === "manual") return { h: "Ready - manual throttle", t: run.H?.angle === false ? "Acro: Start the mission, arm (R), then hold W to lift off. Releasing W/S holds hover throttle; keep tiny inputs." : "Start the mission, arm (R), then hold W to lift off. S descends, and releasing W/S holds hover throttle." };
  if (status === "ready") return { h: "Ready", t: touch ? "Tap ▶ Start mission, then TAKE OFF." : "Press ▶ Start mission (or Enter), then T to take off." };
  if (status === "ended") return null; if (run.paused) return { h: "Paused", t: "Press P to carry on." };
  const s = run.sim;
  if (run.sk?.mp && match) { const m = match.coach(); if (m) return m; }
  if (!run.armed && s.ground && run.assist === "manual") return { h: "Step 1 - Arm, then throttle up", t: touch ? "Tap ARM, then push the left stick up slowly until it lifts." : "Press R to arm, hold W to lift off, S to descend; releasing W/S holds hover throttle." };
  if (!run.armed && s.ground) return { h: "Step 1 · Take off", t: touch ? `Tap TAKE OFF: the drone climbs to ${run.isSoccer ? 2 : 1} m by itself.` : `Press T: the drone arms and climbs to ${run.isSoccer ? 2 : 1} m by itself.` };
  if (run.auto === "takeoff") return { h: "Taking off", t: `Hands off: climbing to ${run.isSoccer ? 2 : 1} m.` };
  if (run.auto === "land") return { h: "Landing", t: "Coming down slowly; the motors stop on the ground." };
  if (run.isSoccer) return socCoach(run, touch, match);
  if (run.mission === "hover") return { h: `Hold · ${run.holdT.toFixed(1)} / 10 s`, t: Math.abs(s.p[1] - 1) > 0.15 ? (s.p[1] < 1 ? "Climb a little (W / left stick up)." : "Come down a little (S / left stick down).") : Math.hypot(s.p[0], s.p[2]) > 0.3 ? "Steer back over the green circle." : "Good: stay still inside the circle." };
  if (run.mission === "gates") return run.gate < 3 ? { h: `Gate ${run.gate + 1} of 3`, t: "Match the gate’s height, line up, then fly straight through." } : { h: "Land on the pad", t: "Stop over the orange pad, then press L." };
  if (run.mission === "land") return { h: "Precision landing", t: "Stop over the pad first, then come down gently (L)." };
  return { h: "Free flight", t: touch ? "Right stick moves, left stick climbs and turns. LAND when you’re done." : "Tap the arrows to move, A/D to turn, L to land." };
}

export default function FlightSimulator({ soccer, kit = "aio", mission = "hover", assist = "pos", speed = "slow", wind = "off", camera = "chase", coach = true, handling = "easy", sens = 1,
  showTouch, compact = false, onAnalyze = null, onAssistChange, onCameraChange, onFinish, onStart, onExitMatch, autoFocus = true, className = "", match = null, startSignal = 0, tuning = null, preds = null, replayAt = null }) {
  const run = useRef(null), view = useRef(null), mini = useRef(null), att = useRef(null), raf = useRef(0), root = useRef(null), padSeenRef = useRef(false);
  const [status, setStatus] = useState("ready"); const [result, setResult] = useState(null); const [, setTick] = useState(0); const [touch] = useState(() => showTouch ?? isTouchDevice());
  const cam = useRef(camera); cam.current = camera;
  const settings = useRef({}); settings.current = { kit, mission, assist, speed, wind, soccer, match, handling, sens, ...(tuning || {}) }; const predsRef = useRef(preds); predsRef.current = preds;
  const [rp, setRp] = useState(null); const rpRef = useRef(null); rpRef.current = rp; const rsim = useRef(null);
  const [blocked, setBlocked] = useState(null); const isMp = !!MISSIONS[mission]?.mp;
  const socKey = soccer ? JSON.stringify(soccer) : "";

  const makeRun = useCallback(() => { const r = new FlightRun(settings.current); run.current = r; return r; }, []);
  useEffect(() => { if (status !== "flying") { makeRun(); setStatus("ready"); } }, [kit, mission, wind, socKey]);   // eslint-disable-line
  useEffect(() => { const r = run.current; if (r && r.assist !== assist) r.setAssist(assist); }, [assist]);
  useEffect(() => { const r = run.current; if (r) r.setSpeed(speed); }, [speed]);
  useEffect(() => { const r = run.current; if (r && r.handling !== handling) r.setHandling(handling); }, [handling]);
  useEffect(() => { const r = run.current; if (r) r.setSens(sens); }, [sens]);

  /* the frame loop: physics, 3D, instruments; React re-renders the HUD ~10 times a second */
  useEffect(() => { let prev = performance.now(), acc = 0;
    const loop = now => { const dt = Math.min(0.05, (now - prev) / 1000); prev = now; const r = run.current;
      const R = rpRef.current; if (R && r && r.log.length && status !== "flying") { const L = r.log, end = L[L.length - 1].t; if (R.playing) { R.t = Math.min(end, R.t + dt * R.speed); if (R.t >= end) R.playing = false; }
        let a0 = 0, b0 = L.length - 1; while (a0 < b0) { const m = (a0 + b0 + 1) >> 1; if (L[m].t <= R.t) a0 = m; else b0 = m - 1; } const a = L[a0], b = L[Math.min(L.length - 1, a0 + 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (R.t - a.t) / (b.t - a.t))) : 0, lerp = k => a[k] + (b[k] - a[k]) * u;
        const s = rsim.current || (rsim.current = new QuadSim(r.sim.P)); s.p = [lerp("x"), lerp("y"), lerp("z")]; s.q = Q.fromEuler(a.roll * D2R, a.pitch * D2R, a.yaw * D2R); s.thr = { M1: a.m1, M2: a.m2, M3: a.m3, M4: a.m4 }; s.v = [a.vx, a.vy, a.vz]; s.ground = a.y <= 0.001;
        const fake = { sim: s, sk: r.sk, isSoccer: r.isSoccer, M: r.M, mission: r.mission, trail: r.trail, wind: r.wind, gate: r.gate, t: R.t, replay: a }; view.current?.update(fake, cam.current, dt); mini.current?.draw(fake); att.current?.draw(fake); }
      else if (r) { if (status === "flying") { pollPad(r, padSeenRef); r.advance(dt); } view.current?.update(r, cam.current, dt); mini.current?.draw(r); att.current?.draw(r);
        if (status === "flying" && r.done && !r._reported) { r._reported = true; const res = r.analyse(predsRef.current || {}); if (r.match) r.match.attach(null); setResult(res); setStatus("ended"); onFinish && onFinish(res, r); } }
      acc += dt; if (acc > 0.1) { acc = 0; setTick(t => t + 1); } raf.current = requestAnimationFrame(loop); };
    raf.current = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf.current); }, [status, onFinish]);

  const start = useCallback(() => { const S = settings.current; if (MISSIONS[S.mission]?.mp) { const why = S.match ? S.match.canStart() : "Live matches require joining an active cohort match."; if (why) { setBlocked(why); return; } }
    setBlocked(null); const r = makeRun(); if (r.match) r.match.attach(r); if (/[?&]dbtest\b/.test(location.search)) { window.__dbRun = r; window.__dbMatch = r.match; } setStatus("flying"); onStart && onStart(r); root.current?.focus(); }, [makeRun, onStart]);
  useEffect(() => { if (startSignal && status !== "flying") start(); }, [startSignal]);   // eslint-disable-line
  useEffect(() => { if (replayAt && status !== "flying" && run.current?.log.length) setRp({ t: replayAt.t ?? 0, playing: !replayAt.paused, speed: 1 }); }, [replayAt]);   // eslint-disable-line
  useEffect(() => { if (status === "flying") setRp(null); }, [status]);
  useEffect(() => () => { const r = run.current; if (r && r.match && r.match.run === r) r.match.attach(null); }, []);
  const end = useCallback(() => { const r = run.current; if (r && status === "flying") { r.done = r.done || (r.sk?.mp ? "Left the match" : "Stopped by the pilot"); } }, [status]);
  const restart = useCallback(() => { if (status !== "ready") start(); }, [status, start]);
  const cycleCam = useCallback(() => { const L = camsFor(settings.current.mission); const n = L[(L.indexOf(cam.current) + 1) % L.length]; onCameraChange && onCameraChange(n); }, [onCameraChange]);
  const cycleAssist = useCallback(() => { if (run.current && !run.current.H?.legacy) { run.current.setAssist(assist); return; } const order = { pos: "alt", alt: "manual", manual: "pos" }; onAssistChange && onAssistChange(order[assist] || "pos"); }, [assist, onAssistChange]);

  /* keyboard: flight keys go to the FlightRun; shortcut keys act once */
  useEffect(() => { const ignore = e => e.target.closest && e.target.closest("input,textarea,select,[contenteditable=true]");
    const down = e => { if (ignore(e) || e.ctrlKey || e.metaKey) return; const k = keyName(e), r = run.current;
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k) && status === "flying") e.preventDefault();
      if (k === "enter" && status !== "flying") { e.preventDefault(); return start(); }
      if (k === "c") return cycleCam(); if (!r || status !== "flying") return; if (e.repeat && !["w", "s"].includes(k)) return r.keyDown(k);
      ({ r: () => r.toggleArm(), t: () => r.autoFly("takeoff"), l: () => r.autoFly("land"), p: () => { if (!r.sk?.mp) r.paused = !r.paused; }, n: () => !settings.current.match || !MISSIONS[settings.current.mission]?.mp ? restart() : null, h: cycleAssist })[k]?.(); r.keyDown(k); };
    const up = e => { run.current && run.current.keyUp(keyName(e)); }; const blur = () => run.current && run.current.clearKeys();
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); }; }, [status, start, restart, cycleCam, cycleAssist]);

  const r = run.current, M = MISSIONS[mission] || MISSIONS.hover, c = coach && r ? coachFor(r, status, touch, match) : null;
  const mh = isMp && match ? match.hud() : null;
  const isSoccer = !!M.soccer;
  const s = r?.sim, airborne = s && !s.ground;
  return <div className={"db-sim " + className} ref={root} tabIndex={-1} data-status={status} data-mp={isMp ? "1" : undefined} data-soccer={isSoccer ? "1" : undefined} data-compact={compact ? "1" : undefined} data-touch={touch ? "1" : undefined}>
    <FlightView3D ref={view} kit={kit} mission={mission} socd={M.soccer ? soccer || {} : null} defs={M.defs || 0} team={isMp ? (match?.s.team || "A") : null} match={isMp ? match : null} />
    {rp && r?.log.length > 0 && status !== "flying" ? (() => { const L = r.log; let i = L.findIndex(q => q.t > rp.t); i = i < 0 ? L.length - 1 : Math.max(0, i - 1); const a = L[i], ev = r.events.filter(e => e.t <= rp.t + 0.05).slice(-1)[0];
      return <><div className="db-status tabular-nums"><b>Replay</b><span>{rp.t.toFixed(2)} s</span><span>Alt <b>{a.y.toFixed(2)} m</b> ({a.vy.toFixed(2)} m/s)</span><span>roll {a.roll.toFixed(0)}° pitch {a.pitch.toFixed(0)}° yaw {a.yaw.toFixed(0)}°</span>
        <span>M1–M4 {[a.m1, a.m2, a.m3, a.m4].map(v => Math.round(v * 100)).join(" / ")} %</span><span>Battery <b>{a.Vc.toFixed(2)} V</b>/cell ({Math.round((a.soc ?? 1) * 100)} % / {a.I.toFixed(1)} A)</span></div>
        {ev && <div className="db-coach"><small>Replay ({ev.t.toFixed(1)} s)</small><p>{ev.m}</p></div>}</>; })() : r && isSoccer && r.sk ? (
      <>
        <div className="db-scoreboard tabular-nums" aria-live="off">
          {mh ? (
            <>
              <div className="db-sb-team">
                <span className="db-sb-label" style={{ color: MP_TEAM.A.c }}>RED</span>
                <b className="db-sb-score" style={{ color: MP_TEAM.A.c }}>{mh.A}</b>
              </div>
              <div className="db-sb-mid">
                <b className="db-sb-clock">
                  {!mh.host ? "WAIT" : mh.starts ? `T-${mh.starts}` : `${Math.floor(mh.left / 60)}:${String(Math.floor(mh.left % 60)).padStart(2, "0")}`}
                </b>
                <span className="db-sb-sub">
                  <span style={{ color: MP_TEAM[mh.team].c }}>{MP_TEAM[mh.team].n} {mh.role === "S" ? "Striker" : "Defender"}</span>
                  {status === "flying" && r.sk.role === "S" && (
                    <b style={{ color: r.sk.ready ? "#16A34A" : "#E11D48" }}>
                      {r.sk.ready ? "STRIKE READY" : "RETURN TO HALF"}
                    </b>
                  )}
                </span>
              </div>
              <div className="db-sb-team">
                <b className="db-sb-score" style={{ color: MP_TEAM.B.c }}>{mh.B}</b>
                <span className="db-sb-label" style={{ color: MP_TEAM.B.c }}>BLUE</span>
              </div>
            </>
          ) : (
            <>
              <div className="db-sb-team">
                <span className="db-sb-label" style={{ color: "#A880FF" }}>GOALS</span>
                <b className="db-sb-score" style={{ color: "#A880FF" }}>{r.sk.goals}</b>
              </div>
              <div className="db-sb-mid">
                <b className="db-sb-clock">
                  {Math.floor(Math.max(0, r.sk.setT - r.t) / 60)}:{String(Math.floor(Math.max(0, r.sk.setT - r.t) % 60)).padStart(2, "0")}
                </b>
                <span className="db-sb-sub">
                  <b style={{ color: r.sk.ready ? "#16A34A" : "#E11D48" }}>
                    {r.sk.ready ? "STRIKE READY" : "RETURN TO HALF"}
                  </b>
                </span>
              </div>
            </>
          )}
        </div>
        <div className="db-telem-mini tabular-nums" aria-live="off">
          <span>Bat <b>{(r.volts / r.V.cells).toFixed(2)}V</b> ({(r.soc * 100).toFixed(0)}%)</span>
          <span>Alt <b>{s.p[1].toFixed(1)}m</b></span>
          {r.assist === "manual" && <span>Thr <b>{Math.round((r.inp?.thr || 0) * 100)}%</b></span>}
          <span>{Math.hypot(s.v[0], s.v[2]).toFixed(1)} m/s</span>
          <span className="db-mode">{r.H && !r.H.legacy ? handlingLabel(r.handling, r.sens) : ASSIST[r.assist || assist].name}</span>
          {r.paused && <span className="db-warn">PAUSED</span>}
        </div>
      </>
    ) : r && <div className="db-status tabular-nums" aria-live="off">
      <b>{r.t.toFixed(1)} s</b><span>{M.name}</span>
      {mission === "gates" && <span>Gate {Math.min(3, r.gate + 1)} of 3</span>}
      <span>Battery <b>{(r.volts / r.V.cells).toFixed(2)} V</b>/cell ({(r.soc * 100).toFixed(0)} %)</span>
      <span>Alt <b>{s.p[1].toFixed(2)} m</b></span>
      {r.assist === "manual" && <span>Thr <b>{Math.round((r.inp?.thr || 0) * 100)}%</b></span>}
      <span>{Math.hypot(s.v[0], s.v[2]).toFixed(1)} m/s</span>
      {r.wind.W.v > 0 && <span>Wind {Math.hypot(r.wind.cur[0], r.wind.cur[2]).toFixed(1)} m/s</span>}
      <span className={"db-mode " + (r.assist || assist)}>
        {r.H && !r.H.legacy ? `${handlingLabel(r.handling, r.sens)} | ` : ""}
        {ASSIST[r.assist || assist].name}
        {!r.H || r.H.legacy ? ` (${SPEED[speed].name})` : ""}
      </span>{r.paused && <span className="db-warn">PAUSED</span>}
    </div>}
    {c && !rp && !((compact || touch) && status === "ready") && <div className="db-coach" role="status"><small>{c.h}</small><p>{c.t}</p></div>}
    <MiniMap ref={mini} mission={mission} />
    <Attitude ref={att} />
    {status === "ready" && <div className="db-ready">{isMp ? <><p className="db-mpwait">{(match && match.canStart()) || "Match live: ready to join."}</p>
        {match && !match.canStart() && <button className="db-btn primary big" onClick={start}><Play size={16} /> Join match</button>}</>
      : <button className="db-btn primary big" onClick={start}><Play size={16} /> Start mission</button>}{blocked && !isMp && <p className="db-warn">{blocked}</p>}<p>{M.d}</p></div>}
    {status === "ended" && result && !rp && (
      isMp ? (
        <div className="db-ready">
          <div className="db-endcard tabular-nums">
            <div className="db-end-title" style={{ color: result.result === "won" ? "#16A34A" : result.result === "lost" ? "#E11D48" : "#D6C7E1" }}>
              {result.result === "won" ? "YOU WON" : result.result === "lost" ? "YOU LOST" : result.result === "cancelled" ? "MATCH CANCELLED" : result.result === "draw" ? "DRAW" : "MATCH ENDED"}
            </div>
            {result.result !== "cancelled" && (
              <div className="db-end-score">
                <span style={{ color: MP_TEAM.A.c }}>{MP_TEAM.A.n} {result.scoreA ?? mh?.A ?? 0}</span>
                <span className="db-muted">–</span>
                <span style={{ color: MP_TEAM.B.c }}>{result.scoreB ?? mh?.B ?? 0} {MP_TEAM.B.n}</span>
              </div>
            )}
            <button
              type="button"
              className="db-btn primary"
              onClick={() => {
                if (onExitMatch) onExitMatch();
                else void match?.leaveRoom?.();
              }}
            >
              Back to Lobby
            </button>
          </div>
        </div>
      ) : r?.sk ? (
        <div className="db-ready">
          <div className="db-endcard tabular-nums">
            <div className="db-end-title" style={{ color: "#A880FF" }}>SET COMPLETE</div>
            <div className="db-end-score">{r.sk.goals} {r.sk.goals === 1 ? "Goal" : "Goals"}</div>
            <div className="db-row justify-center">
              <button type="button" className="db-btn primary" onClick={start}>Play again</button>
              <button type="button" className="db-btn" onClick={() => setRp({ t: r.log[0]?.t || 0, playing: true, speed: 1 })}><Play size={13} /> Replay in 3D</button>
              {onAnalyze && <button type="button" className="db-btn" onClick={onAnalyze}>Analyze</button>}
            </div>
          </div>
        </div>
      ) : (
        <div className="db-ready"><p className={"db-result " + (result.pass ? "ok" : "no")}>{result.pass ? <span className="inline-flex items-center gap-1"><Check size={14} /> Mission passed ({result.key})</span> : r.done}</p>
          <div className="db-row"><button className="db-btn primary" onClick={start}>Fly again</button><button className="db-btn" onClick={() => setRp({ t: r.log[0]?.t || 0, playing: true, speed: 1 })}><Play size={13} /> Replay in 3D</button>{onAnalyze && <button type="button" className="db-btn" onClick={onAnalyze}>Analyze</button>}</div></div>
      )
    )}
    {status === "flying" && touch && <TouchSticks run={run} manualThr={r?.assist === "manual"}>
      {r.assist !== "manual" && (
        <button className={"db-btn " + (airborne ? "land" : "takeoff")} onClick={() => r.autoFly(airborne ? "land" : "takeoff")}>{airborne ? "LAND" : "TAKE OFF"}</button>
      )}
      <button className="db-btn ghost sm" onClick={() => r.toggleArm()}>{r.armed ? "DISARM" : "ARM"}</button></TouchSticks>}
    {(touch || compact) && !rp && (status === "flying" || !isSoccer) && (
      <div className="db-sim-actions">
        {!isSoccer && (
          <button type="button" className="db-pill icon" onClick={cycleCam} aria-label={CAM_NAME[camera]} title={CAM_NAME[camera]}>
            <Camera size={14} />
          </button>
        )}
        {status === "flying" && (
          isMp ? (
            !onExitMatch && (
              <button type="button" className="db-pill" onClick={end}>
                <Square size={12} />
                <span>Leave</span>
              </button>
            )
          ) : (
            <>
              <button type="button" className="db-pill icon" onClick={restart} aria-label="Restart" title="Restart">
                <RotateCcw size={13} />
              </button>
              <button type="button" className="db-pill" onClick={end}>
                <Square size={12} />
                <span>End</span>
              </button>
            </>
          )
        )}
      </div>
    )}
    {((rp && r?.log.length > 0 && status !== "flying") || (!touch && !compact)) && (
      <div className="db-ctl">
        {!touch && !rp && (
          r?.assist === "manual"
            ? <span className="db-keys"><kbd>R</kbd> arm | <kbd>W</kbd><kbd>S</kbd> throttle | <kbd>Arrows</kbd> move | <kbd>A</kbd><kbd>D</kbd> turn | <kbd>P</kbd> pause</span>
            : <span className="db-keys"><kbd>T</kbd> take off | <kbd>L</kbd> land | <kbd>Arrows</kbd> move | <kbd>A</kbd><kbd>D</kbd> turn | <kbd>W</kbd><kbd>S</kbd> alt | <kbd>H</kbd> mode | <kbd>P</kbd> pause</span>
        )}
        {rp && r?.log.length > 0 && status !== "flying" && (() => { const L = r.log, t0 = L[0].t, t1 = L[L.length - 1].t; return <span className="db-rpbar">
          <button className="db-btn sm" aria-label={rp.playing ? "Pause the replay" : "Play the replay"} onClick={() => setRp({ ...rp, t: rp.t >= t1 - 0.01 ? t0 : rp.t, playing: !rp.playing })}>{rp.playing ? <Pause size={13} /> : <Play size={13} />}</button>
          <input type="range" aria-label="Replay time" min={t0} max={t1} step="0.01" value={rp.t} onChange={e => setRp({ ...rp, t: +e.target.value, playing: false })} />
          <span className="db-muted">{rp.t.toFixed(1)} / {t1.toFixed(1)} s</span>{[0.25, 0.5, 1, 2].map(v => <button key={v} className="db-btn sm ghost" aria-pressed={rp.speed === v} onClick={() => setRp({ ...rp, speed: v })}>{v}x</button>)}
          <button className="db-btn sm" onClick={() => setRp(null)}><Square size={12} /> Close replay</button></span>; })()}
        <span className="db-sp" />
        {!isSoccer && <button className="db-btn ghost sm" onClick={cycleCam}><Camera size={13} /> {CAM_NAME[camera]}</button>}
        {status === "flying" && (isMp ? (!onExitMatch && <button className="db-btn sm" onClick={end}><Square size={12} /> Leave match</button>) : <><button className="db-btn ghost sm" onClick={restart}><RotateCcw size={12} /> Restart</button><button className="db-btn sm" onClick={end}><Square size={12} /> End flight</button></>)}
      </div>
    )}
  </div>;
}
