/* Phase 4 · Software, in React: flight-code lessons on a virtual ESP32 + MPU-6050 (C++ or blocks), the simulator rig,
   the Serial Monitor with input, the I²C bus monitor, the lesson sheet, the code reader and the pin atlas, Arduino IDE
   export, the Betaflight setup for the report build and FlightIO.h for the ESP32 builds.
   Engine (plain JS, no DOM): engine/soft/ (cpp.js translator, runner.js virtual board, lessons.js, blocks.js, bf.js, live.js). */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Check, Code2, Download, PanelLeft, PanelRight, Play, Square, Terminal } from "lucide-react";
import { FlightView, drawHud } from "../engine/render3d.js";
import { transpile, CompileError } from "../engine/soft/cpp.js";
import { CTX, LMAP, lessonsFor, starterCode, codeKey, fioHeader, SIMDRONE_H, isDIY } from "../engine/soft/lessons.js";
import { genCpp } from "../engine/soft/blocks.js";
import { Runner } from "../engine/soft/runner.js";
import { RigSim, rigQP, txFresh, R2D } from "../engine/soft/rig.js";
import { BF_ITEMS, BF_GOAL, BFSession, bfAlignOK, bfChannels, bfPreflight, bfTilt, ALIGN_TEXT, EXP_DIR } from "../engine/soft/bf.js";
import { LIVE } from "../engine/soft/live.js";
import { BusLog } from "../engine/soft/bus.js";
import { makeZip } from "../engine/soft/zip.js";
import { KITS } from "../engine/kits.js";
import { cgCalc, MSTEPS, stepDone } from "../engine/mech.js";
import { POSN, OUT_POS, simulate, elecAct } from "../engine/elec.js";
import { diyPinMap, diyDivRatio } from "../engine/diy/pins.js";
import "../engine/diy/bench.js";   // registers the bench pin map
import { uCG } from "../engine/micro/micro.js";
import { saveFile } from "../util/download.js";
import CodeEditor, { Highlight } from "../components/CodeEditor.jsx";
import BlocksEditor from "../components/BlocksEditor.jsx";
import BusMonitor from "../components/BusMonitor.jsx";
import { LessonSheet, CodeReader, PinAtlas } from "../components/LearnViews.jsx";
import { useToasts } from "../components/Toasts.jsx";
import { keyName } from "../components/FlightSimulator.jsx";

const RIG = { hand: "hand", gimbal: "stand", free: "flight" };
const GARBLE = "¿¤ÿøÆ×";

/* ---------- Betaflight Configurator panels (report build) ---------- */
function Sticks({ TX, power, tick }) {
  const stick = ([h, v]) => {
    const set = (el, ev) => { const r = el.getBoundingClientRect(), x = Math.max(-1, Math.min(1, ((ev.clientX - r.left) / r.width) * 2 - 1)), y = Math.max(-1, Math.min(1, 1 - ((ev.clientY - r.top) / r.height) * 2)); TX[h] = x; if (v === "thr") TX.thr = (y + 1) / 2; else TX[v] = y; tick(); };
    const kx = (TX[h] + 1) * 50, ky = v === "thr" ? (1 - (TX.thr * 2 - 1)) * 50 : (1 - TX[v]) * 50;
    return <div className="db-stick" aria-label={v === "thr" ? "Left stick: throttle and yaw" : "Right stick: roll and pitch"}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); set(e.currentTarget, e); }} onPointerMove={e => { if (e.buttons) set(e.currentTarget, e); }}
      onPointerUp={() => { TX[h] = 0; if (v !== "thr") TX[v] = 0; tick(); }}><i style={{ left: kx + "%", top: ky + "%" }} /></div>; };
  return <div className="db-sticks">{stick(["yaw", "thr"])}
    <div className="db-swcol"><label className="db-chk"><input type="checkbox" checked={!!TX.arm} onChange={e => { TX.arm = e.target.checked; tick(); }} /> AUX1 arm</label>
      {power && <label className="db-chk"><input type="checkbox" checked={!!TX.on} onChange={e => { TX.on = e.target.checked; tick(); }} /> transmitter on</label>}</div>
    {stick(["roll", "pitch"])}</div>;
}
const Bars = ({ TX, b }) => <div className="db-bfbars">{bfChannels(TX, b).map(([n, v]) =>
  <div key={n} className="db-bar"><span>{n}</span><div><i style={{ left: 50 + Math.max(-1, Math.min(1, v)) * 50 + "%" }} /></div><b>{Math.round(1500 + v * 500)}</b></div>)}</div>;

function BfPanel({ id, b, setBf, ctx, TX, session, tick, notify, elecDone, setRev, log }) {
  const [tilt, setTilt] = useState(null), [phrase, setPhrase] = useState(b.phrase || "");
  const [, frame] = useReducer(x => x + 1, 0); useEffect(() => { const t = setInterval(frame, 120); return () => clearInterval(t); }, []);
  const st = session.status(), rot = ctx.rot || 0;
  const status = <span className="db-bfstatus"><span className={"db-pf " + (st.armed ? "p" : "n")}>{st.armed ? "ARMED" : "DISARMED"}</span> {st.msg || ""} · alt {st.alt.toFixed(2)} m</span>;
  let body = null;
  if (id === "setup") body = <><h3>Setup</h3><p className="db-small">The 3D model on the right must move the same way as the physical frame (manual, instructor test 3).</p>
    <div className="db-card"><b>Accelerometer</b><p className="db-small">Place the drone level and still, then calibrate.</p>
      <button className={"db-btn" + (b.accCal ? "" : " primary")} onClick={() => { const e = LIVE.on && LIVE.att ? LIVE.att : { roll: 0, pitch: 0 }; if (Math.abs(e.roll) > 3 || Math.abs(e.pitch) > 3) { notify("Not level: put the drone on a flat surface first.", "warn", 2600); return; } log("ok", "Accelerometer calibrated"); setBf({ accCal: true }); }}>{b.accCal ? "Calibrated" : "Calibrate accelerometer"}</button></div>
    <div className="db-card"><b>Board alignment · yaw</b><p className="db-small">The arrow on the CrazyF411 should face forward. In the mechanical phase it was mounted <b>{ALIGN_TEXT[rot]}</b>.</p>
      <div className="db-seg">{[0, 90, 180, 270].map(a => <button key={a} aria-pressed={b.align === a} onClick={() => setBf({ align: a })}>{a}°</button>)}</div>
      <div className="db-row"><button className="db-btn" onClick={() => setTilt("pitch")}>Tilt the nose up</button><button className="db-btn" onClick={() => setTilt("roll")}>Roll right</button></div>
      <p className="db-hint">{tilt ? bfTilt(b, ctx, tilt) : bfAlignOK(b, ctx) ? "Alignment matches the mounting." : "Tilt the real frame and watch the model: it should copy you."}</p></div></>;
  if (id === "rx") body = <><h3>Receiver</h3><p className="db-small">The ELRS receiver is built into the AIO (CRSF on a UART). Bind it to the RadioMaster with the same binding phrase on both, then check the channel map: each stick must move its own bar.</p>
    <div className="db-card"><b>ExpressLRS binding phrase</b><div className="db-row"><input className="db-input" value={phrase} placeholder="e.g. spacepoint-drone-07" onChange={e => setPhrase(e.target.value)} />
      <button className="db-btn primary" onClick={() => { const p = phrase.trim(); if (p.length < 4) { notify("Type a binding phrase (the same one is set on the RadioMaster).", "info", 2600); return; } TX.on = true; log("ok", "ELRS receiver bound"); setBf({ phrase: p, bound: true }); }}>{b.bound ? "Bound" : "Bind"}</button></div></div>
    <div className="db-card"><b>Channel map</b><div className="db-seg">{["AETR", "TAER"].map(m => <button key={m} aria-pressed={b.chmap === m} onClick={() => setBf({ chmap: m, seen: {} })}>{m}</button>)}</div><p className="db-small">ELRS sends Aileron, Elevator, Throttle, Rudder (AETR).</p></div>
    <Sticks TX={TX} tick={tick} /><Bars TX={TX} b={b} /></>;
  if (id === "modes") body = <><h3>Modes</h3><p className="db-small">Arming on a switch, never on a stick. Angle mode keeps the drone self-levelling for first flights.</p>
    <div className="db-card"><b>ARM</b> · AUX1 1800–2100 <label className="db-chk"><input type="checkbox" checked={!!b.armAux} onChange={e => setBf({ armAux: e.target.checked })} /> add range</label></div>
    <div className="db-card"><b>ANGLE</b> · AUX2 always on <label className="db-chk"><input type="checkbox" checked={!!b.angleAux} onChange={e => setBf({ angleAux: e.target.checked })} /> add range</label></div>
    <p className="db-hint">Test: flip the arm switch with the throttle low, then back off. The status above shows ARMED / DISARMED.</p><Sticks TX={TX} tick={tick} /></>;
  if (id === "motors") { const wrong = ["M1", "M2", "M3", "M4"].some(ctx.dirWrong);
    body = <><h3>Motors</h3><p className="db-small">Mixer Quad X, props in. Results from the electrical motor test carry over here: if a motor turns the wrong way, reverse it in the ESC settings, never by swapping plugs.</p>
      <label className="db-chk"><input type="checkbox" checked={!!b.propsOut} onChange={e => { if (e.target.checked) notify("Props out: every motor now spins the other way, so every propeller must be swapped too.", "info", 3600); setBf({ propsOut: e.target.checked, motorsOk: false }); }} /> Motor direction is reversed (props out)</label>
      <table className="db-table"><thead><tr><th>Motor</th><th>Expected</th><th>ESC</th><th>Bench</th></tr></thead><tbody>{["M1", "M2", "M3", "M4"].map(k => <tr key={k}><td><b>{k}</b> <small>{POSN[OUT_POS[k]]}</small></td><td>{EXP_DIR[k]}</td>
        <td><label className="db-chk"><input type="checkbox" checked={!!b.rev[k]} onChange={e => { setRev(k, e.target.checked); setBf({ rev: { ...b.rev, [k]: e.target.checked }, motorsOk: false }); }} /> reversed</label></td>
        <td>{ctx.dirWrong(k) ? <span className="db-pf f">spins wrong way</span> : <span className="db-pf p">ok</span>}</td></tr>)}</tbody></table>
      <button className="db-btn primary" disabled={wrong} onClick={() => { log("ok", "Motor order and direction confirmed in the configurator"); setBf({ motorsOk: true }); }}>{b.motorsOk ? "Confirmed" : "Confirm order and direction"}</button>
      <p className="db-hint">{elecDone ? "The electrical motor test passed, so order and direction are verified on the bench." : "Run Electrical mission 6 for the full bench test. Here the configurator uses the harness you built."}</p></>; }
  if (id === "fs") body = <><h3>Failsafe</h3><p className="db-small">When the radio link drops, the drone must not fly away. After the guard time, stage 2 cuts the motors (drop) or lands.</p>
    <div className="db-card"><b>Stage 2 procedure</b><div className="db-seg">{["Drop", "Land"].map(m => <button key={m} aria-pressed={b.failsafe === m} onClick={() => setBf({ failsafe: m })}>{m}</button>)}</div><p className="db-small">Guard time 1.0 s.</p></div>
    <p className="db-hint">Test: arm (low throttle), raise the throttle a little, then switch the transmitter off.</p><Sticks TX={TX} power tick={tick} /></>;
  if (id === "fly") body = <><h3>First hover</h3><p className="db-small">On the simulator first. Keyboard: <kbd>W</kbd>/<kbd>S</kbd> throttle, arrows roll and pitch, <kbd>A</kbd>/<kbd>D</kbd> yaw. Arm, lift off gently, hold it for 5 s, land, disarm.</p>
    <ol className="db-steps">{bfPreflight(b, ctx).map(([t, d], i) => <li key={t} data-done={!!d}><span className="db-ck">{d ? <Check size={12} /> : i + 1}</span>{t}</li>)}</ol><Sticks TX={TX} tick={tick} /></>;
  return <div className="db-bf"><div className="db-bfhead"><b>Betaflight Configurator</b><span className="db-muted db-small">CrazyF411 ELRS AIO · Betaflight 4.4 · Quad X</span>{status}</div><div className="db-bfbody">{body}</div></div>;
}

function FioPanel({ kit, pm, ratio }) { const bl = kit === "bl", head = fioHeader();
  return <div className="db-bf"><div className="db-bfhead"><b>FlightIO.h · {KITS[kit].name}</b><button className="db-btn sm" onClick={() => saveFile("FlightIO.h", head)}>Download FlightIO.h</button></div>
    <div className="db-bfbody">
      <table className="db-table"><thead><tr><th>Signal</th><th>ESP32 pin</th><th>From</th></tr></thead><tbody>
        {["M1", "M2", "M3", "M4"].map(k => <tr key={k}><td>{k} · {POSN[OUT_POS[k]]}</td><td>GPIO{pm[k]}</td><td>{pm.fromBench ? "your wiring" : "recommended"}</td></tr>)}
        <tr><td>Receiver TX → RX2</td><td>GPIO16</td><td>UART2</td></tr><tr><td>Receiver RX ← TX2</td><td>GPIO17</td><td>UART2</td></tr><tr><td>Battery sense</td><td>GPIO{pm.vbat}</td><td>÷ {(1 / ratio).toFixed(2)}</td></tr></tbody></table>
      {!pm.fromBench && <p className="db-hint err">Your bench wiring is not complete yet, so these are the recommended pins. Finish the Electrical missions and this file follows your wiring.</p>}
      <p className="db-hint"><b>Before the first flight on the real drone:</b> {bl ? "set the ESCs to the 1000–2000 µs range (BLHeli_S configurator, or calibrate them), check every direction with the motor test, props off." : "check every motor direction props off, and keep a fresh cell: a 1S pack sagging under load can brown out the ESP32."} Bind the ELRS receiver to your transmitter, AUX1 is the arm switch, and test the failsafe by switching the transmitter off with the props off.</p>
      <Highlight code={head} className="db-fio" /></div></div>;
}

/* ---------- the 3D simulator with the HUD and the rig controls ---------- */
function SimPanel({ setup, sim, view, l, TX, runner, hand, setHand, useLive, setUseLive, onCut, tick }) {
  const host = useRef(null), hud = useRef(null), v3 = useRef(null), props = useRef({}); props.current = { sim, runner };
  useEffect(() => { let v; try { v = new FlightView(host.current); } catch (e) { host.current.dataset.error = "3D needs WebGL."; return; } v3.current = v;
    let raf; const loop = () => { raf = requestAnimationFrame(loop); const { sim: S, runner: R } = props.current; const s = R ? R.sim : S.current; if (!s) return;
      v.show(s, R ? R.motors : s.thr); const e = s.euler();
      drawHud(hud.current, { roll: e.roll * R2D, pitch: e.pitch * R2D, yaw: e.yaw * R2D }, s.thr, { alt: s.mode === "free" ? s.p[1] : undefined, tag: LIVE.on && props.current.useLive ? "LIVE IMU" : R ? "RUNNING" : "", tagCol: LIVE.on ? "#10B981" : "#a880ff" }); };
    raf = requestAnimationFrame(loop); return () => { cancelAnimationFrame(raf); try { v.destroy(); } catch (e) {} v3.current = null; }; }, []);   // eslint-disable-line
  useEffect(() => { setup(v3.current); }, [setup]);   // eslint-disable-line
  props.current.useLive = useLive;
  const rig = view === "bf" ? "free" : view === "fio" ? "hand" : l.rig;
  return <div className="db-simview" ref={host}>
    <canvas ref={hud} width="300" height="110" className="db-hudcv" />
    <div className="db-simctl">
      {view === "code" && l.script === "fly" ? <><small><kbd>R</kbd> arm · <kbd>W</kbd>/<kbd>S</kbd> throttle · arrows roll/pitch · <kbd>A</kbd>/<kbd>D</kbd> yaw</small>
        <button className="db-btn sm" onClick={() => { TX.arm = !TX.arm; if (TX.arm) TX.thr = 0; tick(); }}>{TX.arm ? "Disarm" : "Arm"}</button>
        <button className="db-btn sm" onClick={onCut}>Cut radio link</button></>
      : rig === "hand" ? <><label className="db-chk"><input type="checkbox" checked={!!hand} onChange={e => setHand(e.target.checked ? { roll: 0, pitch: 0, yaw: 0 } : null)} /> tilt by hand</label>
        {hand ? <><label className="db-rng">roll <input type="range" min="-45" max="45" value={hand.roll} onChange={e => setHand({ ...hand, roll: +e.target.value })} /></label>
          <label className="db-rng">pitch <input type="range" min="-45" max="45" value={hand.pitch} onChange={e => setHand({ ...hand, pitch: +e.target.value })} /></label></> : <small>The test rig rocks the drone by itself.</small>}
        {LIVE.on && <label className="db-chk"><input type="checkbox" checked={!!useLive} onChange={e => setUseLive(e.target.checked)} /> follow the live IMU</label>}</>
      : rig === "gimbal" ? <small>Gimbal stand: free to rotate, fixed in place. {l.script === "mixer" ? "The test script moves one stick at a time." : l.script === "ledc" ? "Each motor's PWM shows on the bars." : "Gusts hit it every 2.5 s."}</small>
      : <small>{view === "bf" ? <>Fly: <kbd>W</kbd>/<kbd>S</kbd> throttle, arrows roll/pitch, <kbd>A</kbd>/<kbd>D</kbd> yaw.</> : "The test script flies the sticks."}</small>}
    </div>
  </div>;
}

/* ---------- the phase ---------- */
export default function Software({ state, dispatch }) {
  const notify = useToasts(); const [, tick] = useReducer(x => x + 1, 0);
  const kit = state.kit, s = state.soft, b = state.bf, diy = kit === "bl" || kit === "br";
  const m = state.mech?.[kit]; const pm = useMemo(() => diyPinMap(state), [state.diy, kit]);   // eslint-disable-line
  /* the lessons read the build, the wiring and the airframe through CTX */
  CTX.kit = kit; CTX.pinMap = () => pm; CTX.divRatio = diyDivRatio(state); CTX.hoverRc = KITS[kit].veh.hoverRc;
  CTX.cg = () => kit === "br" ? { x: 0, y: state.micro?.br?.bat ? uCG(state.micro.br).y : 1 } : (m && m.bat?.placed ? cgCalc(m, { kit }) : { x: 0, y: kit === "bl" ? 3 : 9.17 });
  const view = diy && s.view === "bf" ? "code" : !diy && s.view === "fio" ? "code" : s.view || "code", lview = s.lview || "write";
  const vis = lessonsFor(kit), l = vis.find(x => x.id === s.lesson) || vis[0], key = codeKey(l);
  const passed = x => !!s.passed[codeKey(x)] || (!diy && !!s.passed[x.id]);
  const mode = l.blocks ? s.mode[l.id] || "code" : "code";
  const prog = l.blocks ? s.prog[l.id] || l.blocks() : null;
  const code = s.code[key] ?? starterCode(l);
  const source = () => mode === "blocks" ? genCpp(prog, `${l.sk}.ino`) : code;
  const setSoft = useCallback(patch => dispatch({ type: "soft", patch }), [dispatch]);
  const log = useCallback((k, msg) => dispatch({ type: "log", k, m: msg }), [dispatch]);

  /* runtime objects: the board, the transmitter, the idle rig, the Betaflight session, serial text, console, bus */
  const TX = useRef(null); if (!TX.current) TX.current = txFresh();
  const R = useRef(null), [running, setRunning] = useState(false), [res, setRes] = useState(null), [errLine, setErrLine] = useState(0);
  const idle = useRef(null), bfs = useRef(null), viewRef = useRef(null);
  const serial = useRef(""), [con, setCon] = useState([]), bus = useRef(null); if (!bus.current) bus.current = new BusLog();
  const [baud, setBaud] = useState(115200), [auto, setAuto] = useState(true), [tx, setTx] = useState(""), [eol, setEol] = useState("nl"), [pane, setPane] = useState("center");
  const [showLessons, setShowLessons] = useState(true), [showSim, setShowSim] = useState(true), [showCprev, setShowCprev] = useState(false), [showConsole, setShowConsole] = useState(false);
  const [hand, setHand] = useState(null); const handRef = useRef(null); handRef.current = hand;
  const serialRef = useRef(null), conRef = useRef(null), baudRef = useRef(baud); baudRef.current = baud;
  const live = useRef(s.useLive); live.current = s.useLive;
  const say = useCallback((t, k = "") => setCon(c => [...c, [k, t]].slice(-200)), []);
  const append = useCallback(t => { serial.current += t; if (serial.current.length > 60000) serial.current = serial.current.slice(-40000); }, []);

  /* the Betaflight ctx: how the AIO was mounted, the bench's motor directions, the airframe */
  const esim = useMemo(() => { try { return state.elec ? simulate(state.elec) : null; } catch (e) { return null; } }, [state.elec]);
  const ctx = useMemo(() => ({ rot: m?.aio?.rot || 0, cg: m?.bat?.placed ? cgCalc(m, { kit }) : null, airframeDone: !!m && MSTEPS.slice(0, 9).every(st => stepDone(st, m, { kit })),
    dirWrong: k => { const x = esim?.motors?.[k]?.find(q => q.full); return x ? x.dir !== EXP_DIR[k] : false; } }), [m, esim, kit]);
  const bfRef = useRef(b); bfRef.current = b;
  const awardBf = useCallback(nb => { for (const it of BF_ITEMS) if (it.done(nb, ctx) && !state.awarded["bf_" + it.id]) { dispatch({ type: "award", key: "bf_" + it.id, pts: 60, why: `${it.t} done` }); notify(`${it.t} done. +60`, "ok", 2400); } }, [ctx, state.awarded, dispatch, notify]);
  const setBf = useCallback(patch => { const nb = { ...bfRef.current, ...patch }; bfRef.current = nb; dispatch({ type: "bf", patch }); awardBf(nb); }, [dispatch, awardBf]);
  const setRev = useCallback((k, v) => { if (!state.elec) return; try { const r = elecAct(state.elec, { type: "rev", out: k, v }); dispatch({ type: "elec", e: r.e }); } catch (e) {} }, [state.elec, dispatch]);

  const stop = useCallback(quiet => { const r = R.current; if (!r) return; r.stop(); R.current = null; setRunning(false); if (!quiet) say("Stopped.", "sys"); }, [say]);
  useEffect(() => () => stop(true), [stop]);
  useEffect(() => { stop(true); }, [kit, l.id, view]);   // eslint-disable-line

  /* the idle rig shown when nothing runs: the lesson's rig, or the free-flying quad of the Betaflight setup */
  const setup = useCallback(v => { if (v) viewRef.current = v; v = viewRef.current; const rig = view === "bf" ? "free" : view === "fio" ? "hand" : l.rig;
    idle.current = new RigSim(rig === "free" ? "free" : rig || "hand", rigQP(kit)); if (rig === "gimbal") idle.current.p = [0, 0.55, 0];
    if (view === "bf") { bfs.current = new BFSession(kit); idle.current = bfs.current.sim; }
    if (!v) return; v.setRig(rig === "gimbal" ? "gimbal" : null); v.follow = rig !== "free"; v.g.cam.target = [0, rig === "gimbal" ? 610 : 60, 0]; v.g.cam.dist = rig === "free" ? 900 : 560; }, [view, l.id, kit]);   // eslint-disable-line
  useEffect(() => { setup(); }, [setup]);
  useEffect(() => { let raf, last = performance.now();
    const loop = now => { raf = requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (R.current) return; const sm = idle.current; if (!sm) return;
      if (view === "bf" && bfs.current) { const ev = bfs.current.step(dt, TX.current, bfRef.current, s.setup || "setup", ctx);
        let save = false; for (const x of ev) { if (x.msg) notify(x.msg, x.kind === "err" ? "warn" : x.kind, 3600); if (x.award) dispatch({ type: "award", key: x.award[0], pts: x.award[1], why: "First hover on the simulator: 5 s in the air" }); if (x.save || x.kind === "save") save = true; }
        if (save) { const nb = { ...bfRef.current }; dispatch({ type: "bf", patch: nb }); awardBf(nb); } return; }
      if (sm.mode === "hand") { sm.hand = LIVE.on && LIVE.att && live.current ? { ...LIVE.att } : handRef.current ? { ...handRef.current } : { roll: 0, pitch: 0, yaw: 0 }; sm.step(Math.max(dt, 0.001)); } };
    raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf); }, [view, s.setup, ctx, awardBf, dispatch, notify]);   // eslint-disable-line

  const verify = (silent) => { setShowConsole(true); say(`Compiling sketch ${l.sk}.ino for ${l.cam ? "AI Thinker ESP32-CAM" : "ESP32 Dev Module"}…`, "sys"); setErrLine(0); let r;
    try { r = transpile(source(), {}); } catch (e) { const ce = e instanceof CompileError ? e : { message: e.message, line: 0 };
      say(`${l.sk}.ino${ce.line ? ":" + ce.line : ""}: error: ${ce.message}`, "err"); say("exit status 1 · Compilation error", "err"); if (mode === "code" && ce.line) setErrLine(ce.line); return null; }
    say(`Sketch uses ${r.size.toLocaleString()} bytes (${Math.round(r.size / 1310720 * 100)}%) of program storage space.`); if (!silent) notify("Compiled without errors.", "ok", 1600); return r; };
  const passedRef = useRef(s.passed); passedRef.current = s.passed;
  const upload = () => { if (R.current) stop(true); const r = verify(true); if (!r) return;
    say("esptool.py · Connecting.... Chip is ESP32-D0WD-V3 · Writing at 0x00010000 (100 %) · Hard resetting via RTS pin...", "sys"); append("\n");
    let lastCheck = 0; const run = new Runner(r.js, l.id, { tx: TX.current, hand: () => LIVE.on && LIVE.att && live.current ? LIVE.att : handRef.current, onBus: t => bus.current.add(t),
      onEvent: (ev, Rn) => { if (ev.k === "s") { const mb = baudRef.current; append(Rn.baud === null || Rn.baud === mb ? ev.v : ev.v.replace(/[^\n]/g, c => GARBLE[c.charCodeAt(0) % 6]));
          if (Rn.baud && Rn.baud !== mb && !Rn.bw) { Rn.bw = 1; say(`Garbled: the sketch uses ${Rn.baud} baud, the monitor is at ${mb}.`, "warn"); } }
        else if (ev.k === "w") say("WARN: " + ev.v, "warn"); else if (ev.k === "halt") { say("The sketch stopped.", "err"); stop(true); } } });
    run.hook = Rn => { const now = performance.now(); if (now - lastCheck < 300) return; lastCheck = now;
      const rr = Rn.L.checks.map(([, f]) => { try { return !!f(Rn); } catch (e) { return false; } }); Rn.res = rr; setRes(rr);
      const k = codeKey(Rn.L); if (rr.every(Boolean) && !passedRef.current[k]) { passedRef.current = { ...passedRef.current, [k]: true, [Rn.L.id]: true }; setSoft({ passed: passedRef.current });
        dispatch({ type: "award", key: "s_" + k, pts: 100, why: `${Rn.L.sk}.ino passes on the simulator (${KITS[kit].name})` }); notify(`${Rn.L.sk}.ino passes. +100`, "ok", 3600); } };
    if (l.script) TX.current.arm = false; R.current = run; setRunning(true); setRes(null); run.start(); log("info", `Uploaded ${l.sk}.ino to the simulator`); };
  const pick = patch => { if (R.current) stop(true); setRes(null); setErrLine(0); setSoft(patch); setPane("center"); };
  const send = () => { const r = R.current; if (!r || !r.send) { say("Nothing is listening on the port: upload a sketch first.", "warn"); return; } r.send(tx + ({ nl: "\n", none: "", both: "\r\n" }[eol])); setTx(""); };
  const cut = () => { if (R.current && R.current.cutLink()) say("Radio link cut: the receiver stops sending frames.", "sys"); };
  const exportZip = () => { const src = source(), files = [[`${l.sk}/${l.sk}.ino`, src]]; const libs = /Adafruit_MPU6050/.test(src) ? ["Adafruit MPU6050", "Adafruit Unified Sensor"] : [];
    if (diy) { if (/FlightIO\.h/.test(src)) files.push([`${l.sk}/FlightIO.h`, fioHeader()]);
      files.push([`${l.sk}/README.txt`, `Drone Bench · ${l.sk} · ${KITS[kit].name}\n\n${l.goal}\n\nBoard: ESP32 Dev Module (esp32 by Espressif, core 3.x)\nBoards Manager URL: https://espressif.github.io/arduino-esp32/package_esp32_index.json\n${libs.length ? "Libraries: " + libs.join(", ") + "\n" : ""}\nPins (from ${pm.fromBench ? "your bench wiring" : "the recommended map"}): M1 GPIO${pm.M1}, M2 GPIO${pm.M2}, M3 GPIO${pm.M3}, M4 GPIO${pm.M4}, receiver RX2 GPIO16 / TX2 GPIO17, battery GPIO${pm.vbat}, IMU SDA 21 / SCL 22.\n\nSAFETY: propellers OFF for every test on the bench. The motors only spin when armed() is true: a live ELRS link AND the AUX1 switch high.\n${kit === "bl" ? "ESCs: 1000-2000 us range. If they beep and do not arm, calibrate them or set the range in BLHeli_S.\n" : "1S: use a charged cell; a sagging pack can reset the ESP32 (brownout).\n"}`]); }
    else { if (/SimDrone\.h/.test(src)) files.push([`${l.sk}/SimDrone.h`, SIMDRONE_H]);
      files.push([`${l.sk}/README.txt`, `Drone Bench · ${l.sk}\n\n${l.goal}\n\nBoard: ${l.cam ? "AI Thinker ESP32-CAM (Tools > Board > esp32 > AI Thinker ESP32-CAM), programmed through the CP2102 adapter" : "ESP32 Dev Module"}\nBoards Manager URL: https://espressif.github.io/arduino-esp32/package_esp32_index.json (install "esp32" by Espressif)\n${libs.length ? "Libraries: " + libs.join(", ") + "\n" : ""}${l.cam ? "Also copy app_httpd.cpp, camera_index.h and camera_pins.h from File > Examples > ESP32 > Camera > CameraWebServer into this folder.\n" : ""}${/MPU6050/.test(src) ? "Wiring: MPU-6050 VCC 3V3, GND, SDA GPIO21, SCL GPIO22. Mount it with X to the right and Y forward.\n" : ""}${/ATT,/.test(src) ? "\nLive drone: upload, close the Arduino Serial Monitor, then in Drone Bench open Live drone > ESP32 + IMU.\n" : ""}${/SimDrone/.test(src) ? "\nSimDrone.h here only prints motor values: on the SpacePoint quadcopter the CrazyF411 (Betaflight) drives the ESCs.\n" : ""}`]); }
    saveFile(`${l.sk}.zip`, makeZip(files)); log("ok", `Exported ${l.sk} for Arduino IDE`); };

  /* keyboard: sticks for the Betaflight hover and 08_fly_it; Ctrl+R verify, Ctrl+U upload; R arm and F cut in 08 */
  const keysRef = useRef({}); keysRef.current = { verify, upload, cut, say, view };
  useEffect(() => { const skip = e => e.target.closest && e.target.closest("input,textarea,select,[contenteditable=true]"), K = () => keysRef.current, T = TX.current;
    const down = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r") { e.preventDefault(); K().verify(); return; } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") { e.preventDefault(); K().upload(); return; }
      if (skip(e)) return; const k = keyName(e); T.keys[k] = true; const fly = R.current && R.current.L.script === "fly"; if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k) && (K().view === "bf" || fly)) e.preventDefault();
      if (fly) { if (k === "r" && !e.ctrlKey && !e.metaKey) { T.arm = !T.arm; if (T.arm) T.thr = 0; K().say(T.arm ? "Armed (AUX1 high)." : "Disarmed.", "sys"); tick(); } if (k === "f") K().cut(); } };
    const up = e => { T.keys[keyName(e)] = false; }, blur = () => { for (const k in T.keys) T.keys[k] = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); }; }, []);
  useEffect(() => { const el = serialRef.current; if (el && auto) el.scrollTop = el.scrollHeight; const c = conRef.current; if (c) c.scrollTop = c.scrollHeight; });
  useEffect(() => { if (!running) return; const t = setInterval(tick, 250); return () => clearInterval(t); }, [running]);

  const bfId = s.setup || "setup", bfIt = BF_ITEMS.find(x => x.id === bfId) || BF_ITEMS[0];
  const shown = res || (R.current && R.current.lid === l.id ? R.current.res : null);
  const learn = { l, kit, kitName: KITS[kit].name, diy, pm, source: source(), mode, starter: starterCode(l), running, listening: running && R.current?.lid === "f09", store: s, setStore: setSoft, notify, send: t => R.current?.send?.(t), act: a => a === "verify" ? verify() : a === "upload" ? upload() : a === "write" ? setSoft({ lview: "write", mode: { ...s.mode, [l.id]: "code" } }) : a === "fio" ? pick({ view: "fio", fioSeen: { ...s.fioSeen, [kit]: true } }) : null };
  return <div className="db-main db-soft" data-pane={pane} data-hide-rail={showLessons ? undefined : "1"} data-hide-note={showSim ? undefined : "1"}>
    <nav className="db-rail" aria-label="Lessons">
      <h3>Flight code</h3>
      <ul className="db-list">{vis.map((x, i) => <li key={x.id}><button aria-current={view === "code" && l.id === x.id} onClick={() => pick({ lesson: x.id, view: "code" })}>
        <span className="db-ck">{passed(x) ? <Check size={12} /> : String(i + 1).padStart(2, "0")}</span><span><b>{x.t}</b><small>{x.sk}.ino{x.real ? " / real ESP32" : ""} ({RIG[x.rig]})</small></span></button></li>)}</ul>
      <h3>Flight controller setup</h3>
      <ul className="db-list">{diy ? <li><button aria-current={view === "fio"} onClick={() => pick({ view: "fio", fioSeen: { ...s.fioSeen, [kit]: true } })}><span className="db-ck">{s.fioSeen?.[kit] ? <Check size={12} /> : "H"}</span><span><b>FlightIO.h</b><small>pin map from your wiring</small></span></button></li>
        : BF_ITEMS.map((it, i) => <li key={it.id}><button aria-current={view === "bf" && bfId === it.id} onClick={() => pick({ view: "bf", setup: it.id })}><span className="db-ck">{it.done(b, ctx) ? <Check size={12} /> : "B" + (i + 1)}</span><span><b>{it.t}</b><small>{it.sub}</small></span></button></li>)}</ul>
    </nav>

    <div className="db-center db-idewrap">
      {view === "bf" ? <BfPanel id={bfId} b={b} setBf={setBf} ctx={ctx} TX={TX.current} session={bfs.current || (bfs.current = new BFSession(kit))} tick={tick} notify={notify} elecDone={!!state.elec?.completed?.test} setRev={setRev} log={log} />
        : view === "fio" ? <FioPanel kit={kit} pm={pm} ratio={CTX.divRatio} /> : <div className={"db-ide" + (showConsole ? "" : " no-con")}>
        <div className="db-idebar">
          <button className="db-ibtn" title={showLessons ? "Hide lessons panel" : "Show lessons panel"} aria-pressed={showLessons} onClick={() => setShowLessons(v => !v)}><PanelLeft size={14} /><span>Lessons</span></button>
          <button className="db-ibtn" title="Verify (Ctrl+R)" aria-label="Verify" onClick={() => verify()}><Check size={14} /><span>Verify</span></button>
          <button className="db-ibtn go" title="Upload and run (Ctrl+U)" aria-label="Upload and run" onClick={upload}><Play size={13} /><span>Run</span></button>
          <button className="db-ibtn" title="Stop" aria-label="Stop" disabled={!running} onClick={() => stop()}><Square size={12} /><span>Stop</span></button>
          <span className="db-board">{l.cam ? "AI Thinker ESP32-CAM" : "ESP32 + MPU-6050"}</span>
          <div className="db-seg dark" role="group" aria-label="Editor">{["blocks", "code"].map(md => <button key={md} aria-pressed={mode === md} disabled={!l.blocks && md === "blocks"} onClick={() => setSoft({ mode: { ...s.mode, [l.id]: md }, ...(md === "blocks" && !s.prog[l.id] ? { prog: { ...s.prog, [l.id]: l.blocks() } } : {}) })}>{md === "blocks" ? "Blocks" : "C++"}</button>)}</div>
          <button className="db-btn sm" onClick={exportZip} title="Export this sketch for Arduino IDE"><Download size={13} /> Arduino IDE</button>
          <button className="db-ibtn" title={showSim ? "Expand editor (hide simulator panel)" : "Show simulator & serial monitor"} aria-pressed={showSim} onClick={() => setShowSim(v => !v)}><PanelRight size={14} /></button>
        </div>
        <div className="db-ideviews" role="tablist" aria-label="Software views">
          {[["write", "Write"], ["sheet", "Lesson sheet"], ["read", "Read the code"], ["pins", "Pin atlas"]].map(([k, t]) =>
            <button key={k} role="tab" aria-selected={lview === k} onClick={() => setSoft({ lview: k })}>{t}</button>)}
          <div className="db-idemeta">
            <span className="db-ftab-inline">{l.sk}.ino{mode === "blocks" ? " · blocks" : ""}</span>
            {lview === "write" && mode === "blocks" && (
              <button className="db-btn sm" aria-pressed={showCprev} onClick={() => setShowCprev(v => !v)}><Code2 size={13} /><span>{showCprev ? "Hide C++" : "C++"}</span></button>
            )}
            {lview === "write" && mode === "code" && (
              <button className="db-btn sm ghost" onClick={() => { if (window.confirm("Restore the starter sketch? Your edits for this sketch are replaced.")) setSoft({ code: { ...s.code, [key]: starterCode(l) } }); }}>Restore</button>
            )}
            <button className="db-btn sm" aria-pressed={showConsole} onClick={() => setShowConsole(v => !v)} title="Toggle build console">
              <Terminal size={13} /><span>Console{con.length ? ` (${con.length})` : ""}</span>
            </button>
          </div>
        </div>
        {lview === "write" ? (
          <div className="db-editwrap">{mode === "blocks" ? <div className={"db-bwrap" + (showCprev ? "" : " no-prev")}><BlocksEditor prog={prog} notify={notify} onChange={() => setSoft({ prog: { ...s.prog, [l.id]: JSON.parse(JSON.stringify(prog)) } })} />
              {showCprev && <div className="db-cprev"><div className="db-cprevh">Generated C++ · read-only</div><Highlight code={genCpp(prog, `${l.sk}.ino`)} /></div>}</div>
            : <CodeEditor value={code} errorLine={errLine} onChange={v => { setErrLine(0); setSoft({ code: { ...s.code, [key]: v } }); }} />}</div>
        ) : <div className="db-learnpane">{lview === "sheet" ? <LessonSheet {...learn} /> : lview === "read" ? <CodeReader {...learn} /> : <PinAtlas {...learn} />}</div>}
        {showConsole && <div className="db-console" ref={conRef} aria-live="polite">{con.length ? con.map(([k, t], i) => <div key={i} className={k}>{t}</div>) : <div className="sys">Compiler output appears here after Verify or Run.</div>}</div>}
      </div>}
    </div>

    <aside className="db-note db-softside" aria-label="Simulator and serial monitor">
      <SimPanel setup={setup} sim={idle} view={view} l={l} TX={TX.current} runner={R.current} hand={hand} setHand={setHand} useLive={s.useLive} setUseLive={v => setSoft({ useLive: v })} onCut={cut} tick={tick} />
      <div className="db-serialhead"><b>Serial Monitor</b><select aria-label="Baud rate" value={baud} onChange={e => setBaud(+e.target.value)}><option>9600</option><option>115200</option></select>
        <label className="db-chk"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Autoscroll</label><button className="db-btn sm" onClick={() => { serial.current = ""; tick(); }}>Clear</button></div>
      <pre className="db-serial" ref={serialRef}>{serial.current}</pre>
      <form className="db-sendbar" autoComplete="off" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={tx} onChange={e => setTx(e.target.value)} placeholder="Message to the board (Enter to send)" aria-label="Message to send to the board" spellCheck={false} autoCapitalize="off" />
        <select aria-label="Line ending" value={eol} onChange={e => setEol(e.target.value)}><option value="nl">Newline</option><option value="none">No line ending</option><option value="both">Both NL &amp; CR</option></select>
        <button className="db-btn sm" type="submit">Send</button></form>
      <BusMonitor log={bus.current} />
      <div className="db-goal">{view === "bf" ? <><h4>{bfIt.t}</h4><p className="db-small">{BF_GOAL[bfId]}</p><p className="db-hint">{bfIt.done(b, ctx) ? "Done." : "Not done yet."} The real CrazyF411 can be connected with Live drone: its attitude then drives the 3D model here.</p></>
        : view === "fio" ? <><h4>FlightIO.h</h4><p className="db-small">Every DIY lesson from 04 on includes this header. It is the only file that knows your wiring.</p></>
        : <><h4>Sketch goal</h4><p className="db-small">{l.goal}</p><p className="db-hint">{l.why}</p>
          <ol className="db-steps">{l.checks.map(([t], i) => { const d = !!(shown && shown[i]) || !!s.passed[key]; return <li key={i} data-done={d}><span className="db-ck">{d ? <Check size={12} /> : i + 1}</span>{t}</li>; })}</ol>
          <p className="db-hint">{l.real ? <><b>Real hardware:</b> export with <b>Arduino IDE</b> and upload to {l.cam ? "the ESP32-CAM (through the CP2102 adapter, as the manual says)" : "an ESP32 with an MPU-6050 (X to the right, Y forward)"}{l.id === "f03" ? ". Then open Live drone and choose ESP32 + IMU: the 3D drone follows your hand." : "."}</>
            : <>Simulator lesson: <code>{diy ? "FlightIO.h" : "SimDrone.h"}</code> stands in for the sticks and ESC outputs. On the real quadcopter {diy ? "your ESP32 runs this loop" : "Betaflight does this job on the CrazyF411"}.</>}</p></>}</div>
    </aside>
    <nav className="db-tabs" aria-label="Software panes">{[["rail", "Lessons"], ["center", "Code"], ["note", "Simulator"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
export { LMAP, isDIY };
