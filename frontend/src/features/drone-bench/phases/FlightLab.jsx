/* Phase 5 · Flight Lab, in React: the flight lifecycle Plan → Predict → Fly → Analyze → Diagnose → Improve.
   Missions on the left; the simulator (or the flight data plots) in the centre; the six steps in the notebook.
   On a phone the three areas become tabs (Missions · Fly · Notebook). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Cpu,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  Radio,
  SlidersHorizontal,
  Target,
  X,
} from "lucide-react";
import FlightSimulator from "../components/FlightSimulator.jsx";
import FlightData from "../components/FlightData.jsx";
import { useToasts } from "../components/Toasts.jsx";
import { useViewportMode } from "../hooks/useViewportMode";
import { ASSIST, MISSIONS, SPEED, WIND, PREDS, CAUSES, VIB } from "../engine/missions.js";
import { HANDLING } from "../engine/handling.js";
import HandlingPicker from "../components/HandlingPicker.jsx";
import { kitOf } from "../engine/kits.js";
import { myVehicle } from "../engine/analysis.js";
import { cgCalc } from "../engine/mech.js";
import { SOC_PARTS, SOC_MASS_MAX, SOC_FIXED, SOC_DEFAULT, socCalc } from "../engine/soccer.js";
import { saveFile } from "../util/download.js";

const STEPS = [["plan", "Plan", "Choose a mission"], ["predict", "Predict", "Commit to numbers"], ["fly", "Fly", "Run the mission"], ["analyze", "Analyze", "Read the flight log"], ["diagnose", "Diagnose", "Name the cause"], ["improve", "Improve", "Tune and fly again"]];
const PID0 = { p: 1, i: 1, d: 1, a: 1 }, ALT0 = { p: 1, d: 1 };

/* the soccer drone: three parts, a 110 g limit, and the arena settings */
function SocDesign({ d, onChange, locked }) { const c = socCalc(d), pct = Math.min(100, c.mass / SOC_MASS_MAX * 100);
  const sel = (k, lab) => <label className="db-field"><span>{lab}</span><select value={d[k]} disabled={locked} onChange={e => onChange({ ...d, [k]: e.target.value })}>
    {SOC_PARTS[k].map(p => <option key={p.id} value={p.id}>{p.n}{p.g != null ? ` · ${p.g} g` : ""}</option>)}</select></label>;
  return <><h3>Design your soccer drone</h3>{sel("cage", "Cage")}{sel("motor", "Motors ×4")}{sel("bat", "Battery")}
    <p className="db-small db-muted">Plus {SOC_FIXED} g fixed: flight controller with ESCs, receiver, four 2" props and wiring.</p>
    <div className={"db-massbar" + (c.legal ? "" : " over")}><i style={{ width: pct + "%" }} /></div>
    <p className="db-small"><b>{c.mass.toFixed(0)} g</b> of {SOC_MASS_MAX} g <span className={"db-pf " + (c.legal ? "p" : "f")}>{c.legal ? "LEGAL" : "OVER LIMIT"}</span></p>
    <table className="db-table"><tbody><tr><td>Thrust</td><td>{c.T.toFixed(0)} g ({c.tg.toFixed(0)} g per motor)</td></tr><tr><td>Thrust : weight</td><td>{c.tw.toFixed(1)} : 1</td></tr>
      <tr><td>Hover throttle</td><td>≈ {Math.round(c.mass / c.T * 100)} %</td></tr><tr><td>Hover current</td><td>≈ {c.Ihov.toFixed(1)} A</td></tr><tr><td>Hover time</td><td>≈ {c.ft.toFixed(1)} min</td></tr></tbody></table>
    {c.checks.map((x, i) => <p key={i} className={"db-hint" + (x.s === "e" ? " err" : "")}>{x.t}</p>)}
    <h3>Arena settings</h3>{sel("ring", "Ring")}{sel("level", "Defenders")}
    <p className="db-small db-muted">A heavier drone is pushed less in collisions but accelerates more slowly; more voltage gives more thrust but drains the pack faster.</p>
    {locked && <p className="db-small db-muted">Finish or end the set before changing the drone.</p>}</>; }

const Seg = ({ value, options, onChange, label }) => <div className="db-seg" role="group" aria-label={label}>
  {Object.entries(options).map(([k, o]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{o.name}</button>)}</div>;
const Slider = ({ label, value, min, max, step = 0.05, onChange, fmt = v => Math.round(v * 100) + " %" }) => <label className="db-slide"><span>{label} <b>{fmt(value)}</b></span>
  <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)} /></label>;

/* "My drone": fly the student's own measurements instead of the kit */
function MyDrone({ my, set, state, locked }) { const base = kitOf(state.kit).veh, m = state.mech?.[state.kit];
  const sg = { mass: (() => { try { return m?.bat?.placed ? Math.round(cgCalc(m, { kit: state.kit }).M) : Math.round(base.auw); } catch (e) { return Math.round(base.auw); } })(), thrust: Math.round(base.T / 4), diag: 190, cells: base.cells, mah: base.mah, C: base.C };
  const f = (k, lab, u, step) => <label key={k} className="db-field"><span>{lab} <small>({u})</small></span><input type="number" step={step} min="0" value={my[k] || ""} placeholder={String(sg[k] ?? "")} disabled={locked} onChange={e => set({ ...my, [k]: e.target.value === "" ? 0 : +e.target.value })} /></label>;
  const v = my.on ? myVehicle(my, kitOf(state.kit)) : null;
  return <details className="db-card db-mydrone" open={!!my.on}><summary><b>My drone</b> <small className="db-muted">(fly your own measurements)</small></summary>
    <label className="db-chk"><input type="checkbox" checked={!!my.on} disabled={locked} onChange={e => set({ ...my, on: e.target.checked })} /> Fly my measured drone instead of the kit</label>
    {my.on && <><div className="db-mygrid">{f("mass", "All-up mass", "g, on a scale", 1)}{f("thrust", "Max thrust per motor", "g, thrust stand", 1)}{f("diag", "Motor-to-motor diagonal", "mm", 0.5)}{f("cells", "Battery cells", "S", 1)}{f("mah", "Battery capacity", "mAh", 10)}{f("C", "Battery C-rating", "C", 1)}</div>
      <div className="db-row"><button className="db-btn sm" disabled={locked} onClick={() => set({ ...my, ...sg, on: true })}>Use values from my build</button></div>
      <p className="db-small db-muted">Empty boxes use the grey suggestion: your Mechanical build (mass with the battery placed) and the kit's motor data.</p>
      {v && <p className="db-small">Thrust : weight <b>{v.veh.tw.toFixed(1)} : 1</b> · hover ≈ {(v.veh.hoverThrEst * 100).toFixed(0)} % · ≈ {v.veh.ftEst.toFixed(1)} min{v.checks.map(c => <span key={c} className="db-bad"> · {c}</span>)}</p>}</>}</details>; }

export default function FlightLab({
  state,
  dispatch,
  onRunComplete,
  cohortId = "",
  immersive: immersiveProp,
  onToggleImmersive,
  benchControls = null,
}) {
  const { isCompact } = useViewportMode();
  const immersive = immersiveProp ?? isCompact;
  const f = state.flight;
  const activeMissionId = MISSIONS[f.mission] && !MISSIONS[f.mission].mp ? f.mission : "soccer";
  const M = MISSIONS[activeMissionId] || MISSIONS.hover, set = patch => dispatch({ type: "flight", patch });
  const step = f.step || "plan", pid = f.pid || PID0, alt = f.alt || ALT0, my = f.my || { on: false }, preds = f.preds || {}, P = preds[activeMissionId] || {};
  const [pane, setPane] = useState("center"), [sheet, setSheet] = useState(null), [last, setLast] = useState(null), lastRun = useRef(null), [fv, setFv] = useState("3d"), [replayAt, setReplayAt] = useState(null);
  const socd = f.socd || SOC_DEFAULT; const [flying, setFlying] = useState(false);
  const notify = useToasts();
  useEffect(() => {
    if (MISSIONS[f.mission]?.mp) {
      dispatch({ type: "flight", patch: { mission: "soccer", step: "plan" } });
    }
  }, [dispatch, f.mission]);
  useEffect(() => {
    if (flying) setSheet(null);
  }, [flying]);
  useEffect(() => {
    if (!sheet) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setSheet(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [sheet]);
  const veh = useMemo(() => my.on && !M.soccer ? myVehicle(my, kitOf(state.kit)) : null, [my, M.soccer, state.kit]);
  const tuning = useMemo(() => ({ pid, alt, vib: f.vib || "low", glpf: f.glpf || 100, veh }), [pid, alt, f.vib, f.glpf, veh]);
  const V = M.soccer ? null : veh ? veh.veh : kitOf(state.kit).veh;
  const passed = id => state.runs.some(r => r.pass && r.mission === id && (MISSIONS[id]?.soccer || r.kit === state.kit));
  const finish = useCallback((res, run) => {
    setFlying(false);
    lastRun.current = run;
    const pe = res.pred.filter(p => p.err != null);
    const rec = { ...res, an: res.anoms.map(a => a.cause), pe: pe.length ? Math.round(pe.reduce((a, p) => a + Math.abs(p.err), 0) / pe.length) : null, anoms: undefined, rows: undefined, pred: undefined };
    setLast(res);
    dispatch({ type: "run", run: rec });
    dispatch({ type: "flight", patch: { step: "analyze", diag: {} } });
    onRunComplete && onRunComplete(res, run);
    if (!immersive) {
      setPane(p => p === "center" && window.innerWidth <= 960 ? "note" : p);
    }
  }, [dispatch, onRunComplete, immersive]);
  const runs = state.runs.filter(r => r.kit === state.kit || r.kit === "soccer").slice(-10).reverse();
  const pick = m => <li key={m.id}><button aria-current={activeMissionId === m.id} onClick={() => { set({ mission: m.id, step: "plan" }); setLast(null); setFv("3d"); if (immersive) setSheet("notebook"); else setPane("note"); }}>
    <span className="db-ck">{passed(m.id) ? <Check size={12} /> : m.soccer ? <Target size={12} /> : m.auto ? "A" : "P"}</span><span><b>{m.name}</b><small>{m.sub}</small></span></button></li>;
  const go = s => { set({ step: s }); if (s === "fly") { setFv("3d"); setPane("center"); setSheet(null); } };
  const csv = () => { const r = lastRun.current; if (r) saveFile(`flight_${r.mission}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`, r.csv()); };
  const R = last && last.mission === activeMissionId ? last : null;
  const stepIdx = Math.max(0, STEPS.findIndex(([k]) => k === step));
  const stepName = STEPS[stepIdx]?.[1] || "Plan";
  const head = (i, t, lede) => <><p className="db-eyebrow tabular-nums">Step {i} of 6 | Flight Lab</p><h2>{t}</h2>{lede && <p className="db-small">{lede}</p>}</>;

  let note = null;
  if (step === "plan") note = <>{head(1, "Plan the mission", <><b>{M.name}</b> — {M.d}</>)}<div className="db-card"><b>Pass criteria</b><br />{M.goal}</div>
    {V && <><h3>Vehicle readiness</h3><table className="db-table"><tbody><tr><td>Vehicle</td><td>{V.name}</td></tr><tr><td>All-up weight</td><td>{(V.auw || 0).toFixed(0)} g</td></tr><tr><td>Thrust : weight</td><td>{(V.tw || 0).toFixed(1)} : 1</td></tr>
      <tr><td>Battery</td><td>{V.cells}S {V.mah} mAh {V.C}C</td></tr><tr><td>Estimated hover time</td><td>{(V.ftEst || 0).toFixed(1)} min</td></tr></tbody></table>
      <MyDrone my={my} set={v => set({ my: v })} state={state} locked={flying} /></>}
    {M.soccer && <SocDesign d={socd} locked={flying} onChange={d => set({ socd: d })} />}
    <h3>Controls</h3><p className="db-small">{M.auto ? "The autopilot flies this mission. You watch and then analyse." : "T takes off, L lands, the arrows move, A/D turn, W/S climb. On a touch screen the two sticks appear. The coach on the 3D view tells you what to do next."}</p>
    <div className="db-row"><button className="db-btn primary" onClick={() => go("predict")}>Next: predict →</button></div></>;
  if (step === "predict") note = <>{head(2, "Commit to a prediction", "Write your numbers before you fly. After the flight, Analyze compares them with the log.")}
    {(PREDS[activeMissionId] || []).length ? PREDS[activeMissionId].map(([k, n, u, hint]) => <label key={k} className="db-field"><span>{n} {u && <small>({u})</small>}</span><input type="number" step="any" value={P[k] ?? ""} onChange={e => set({ preds: { ...preds, [activeMissionId]: { ...P, [k]: e.target.value } } })} />{hint && <small className="db-muted">{hint}</small>}</label>) : <p className="db-muted">Free flight has no numeric target.</p>}
    <label className="db-field"><span>Hypothesis</span><textarea rows="3" placeholder="What will limit this flight, and why?" value={(f.hyp || {})[activeMissionId] || ""} onChange={e => set({ hyp: { ...(f.hyp || {}), [activeMissionId]: e.target.value } })} /></label>
    {V && <details className="db-small"><summary>Hints from Real builds</summary><p>Estimated hover throttle {((V.hoverThrEst || 0) * 100).toFixed(0)} % of full thrust | hover current {(V.IhovEst || 0).toFixed(1)} A | hover time {(V.ftEst || 0).toFixed(1)} min (80 % of the pack).</p></details>}
    <div className="db-row"><button className="db-btn primary" onClick={() => go("fly")}>Lock prediction &amp; fly →</button></div></>;
  if (step === "fly") note = <>{head(3, "Fly", flying ? "The flight is being logged. Finish the mission, or end the flight." : "Press Start. The flight is logged for Analyze.")}<div className="db-card"><b>{M.name}</b><br />{M.goal}</div>
    {!M.auto && <><h3>Handling <small>(stick sensitivity)</small></h3><HandlingPicker value={f.handling || "easy"} sens={f.sens ?? 1} speed={f.speed} locked={flying} onChange={v => set(v)} />
      {(HANDLING[f.handling] || HANDLING.easy).legacy ? (
        <>
          <h3>Flight mode <small>(H to switch)</small></h3><Seg label="Flight mode" value={f.assist} options={ASSIST} onChange={a => set({ assist: a })} /><p className="db-small">{ASSIST[f.assist].d}</p>
          <h3>Speed</h3><Seg label="Speed" value={f.speed} options={SPEED} onChange={v => set({ speed: v })} /><p className="db-small">{SPEED[f.speed].d}</p>
        </>
      ) : (
        <p className="db-small">
          <b>Flight mode:</b> {ASSIST[HANDLING[f.handling].assist].name}, set by the {HANDLING[f.handling].name} level
          {HANDLING[f.handling].angle === false ? " (acro: no self-levelling)" : ""}.
        </p>
      )}
      {!M.soccer && <><h3>Wind <small>(set before the start)</small></h3><Seg label="Wind" value={f.wind} options={WIND} onChange={v => set({ wind: v })} /></>}</>}
    <label className="db-chk"><input type="checkbox" checked={f.coach} onChange={e => set({ coach: e.target.checked })} /> Show the coach box</label></>;
  if (step === "analyze") note = !R ? <>{head(4, "Analyze", "No flight in this session yet. Fly the mission first.")}<div className="db-row"><button className="db-btn primary" onClick={() => go("fly")}>Go to Fly →</button></div></>
    : <>{head(4, "Analyze the flight log")}<p><span className={"db-pf " + (R.pass ? "p" : "f")}>{R.pass ? "PASS" : "NOT PASSED"}</span> {R.summary}</p>
      <table className="db-table"><tbody>{R.rows.map(([k, v, u], i) => <tr key={i}><td>{k}</td><td>{v} {u}</td></tr>)}</tbody></table>
      {R.pred.length > 0 && <><h3>Prediction vs flight</h3><table className="db-table"><thead><tr><th>Quantity</th><th>Predicted</th><th>Flown</th><th>Error</th></tr></thead><tbody>{R.pred.map(p => <tr key={p.name}><td>{p.name}</td><td>{p.pred == null ? "—" : p.pred + " " + p.u}</td><td>{isFinite(p.meas) ? p.meas.toFixed(2) + " " + p.u : "—"}</td><td>{p.err == null ? "—" : (p.err > 0 ? "+" : "") + p.err.toFixed(0) + " %"}</td></tr>)}</tbody></table></>}
      <div className="db-row"><button className="db-btn primary" onClick={() => go("diagnose")}>Next: diagnose</button><button className="db-btn" onClick={() => { setFv("data"); setSheet(null); }}>Show plots</button><button className="db-btn" onClick={() => { setFv("3d"); setReplayAt({ t: 0 }); setSheet(null); }}><Play size={13} /> Replay in 3D</button><button className="db-btn" onClick={csv}>CSV</button></div></>;
  if (step === "diagnose") { const D = f.diag || {}; note = !R ? head(5, "Diagnose", "Fly and analyse a mission first.") : !R.anoms.length ? <>{head(5, "Diagnose", "Nominal flight. No anomaly detected.")}<p className="db-small">Explain the largest difference between your prediction and the flight:</p>
      <textarea className="db-ta" rows="4" value={D.note || ""} onChange={e => set({ diag: { ...D, note: e.target.value } })} /><div className="db-row"><button className="db-btn primary" onClick={() => go("improve")}>Next: improve →</button></div></>
    : <>{head(5, "Diagnose", "For each anomaly, read the evidence (and the plots), then pick the most likely engineering cause.")}
      {R.anoms.map(a => { const d = D[a.id] || {}, opts = a.opts.slice().sort((x, y) => (x + a.id).length % 3 - (y + a.id).length % 3);
        const submit = () => { if (!d.pick) { notify("Choose a cause first.", "warn", 1800); return; } const nd = { ...d }; if (d.pick === a.cause) { nd.done = true; nd.first = !d.tries; if (nd.first) dispatch({ type: "award", key: "fl_dg_" + a.cause, pts: 40, why: "Diagnosed: " + CAUSES[a.cause].t }); const g = f.dgs || { first: 0, tot: 0 }; set({ diag: { ...D, [a.id]: nd }, dgs: { first: g.first + (nd.first ? 1 : 0), tot: g.tot + 1 } }); return; } nd.tries = (d.tries || 0) + 1; set({ diag: { ...D, [a.id]: nd } }); };
        return <div key={a.id} className="db-card"><b>{a.title}</b>{a.t != null && !/ at [\d.]+ s$/.test(a.title) && <span className="db-muted"> at {a.t.toFixed(1)} s</span>}<p className="db-small">{a.ev}</p>
          {opts.map(k => <label key={k} className={"db-opt" + (d.done ? (k === a.cause ? " right" : d.pick === k ? " wrong" : "") : "")}><input type="radio" name={"fd_" + a.id} checked={d.pick === k} disabled={d.done} onChange={() => set({ diag: { ...D, [a.id]: { ...d, pick: k } } })} /> {CAUSES[k]?.t || k}</label>)}
          {d.done ? <p className="db-small"><b>{d.first ? "Correct first time." : "Cause:"}</b> {CAUSES[a.cause].t}<br /><b>Fix:</b> {CAUSES[a.cause].fix}</p>
            : <div className="db-row"><button className="db-btn sm" onClick={submit}>Submit</button>{d.tries ? <span className="db-small db-warn">Not the most likely cause ({d.tries}).</span> : null}{a.t != null && <button className="db-btn sm ghost" onClick={() => { setFv("3d"); setReplayAt({ t: Math.max(0, a.t - 1), paused: false }); setSheet(null); }}><Play size={12} /> Replay from {Math.max(0, a.t - 1).toFixed(1)} s</button>}</div>}</div>; })}
      <div className="db-row"><button className="db-btn primary" onClick={() => go("improve")}>Next: improve →</button></div></>; }
  if (step === "improve") note = M.soccer ? <>{head(6, "Improve your soccer drone", "Change one part, fly the same set again, and compare goals, top speed and collisions.")}<SocDesign d={socd} locked={flying} onChange={d => set({ socd: d })} />
      <div className="db-row"><button className="db-btn primary" onClick={() => go("fly")}>Play again →</button></div></>
    : <>{head(6, "Improve the drone", "Change one thing at a time, then fly the same mission again and compare.")}
      <h3>Roll / pitch PID gains <small>(% of default)</small></h3>
      {[["p", "Rate P"], ["i", "Rate I"], ["d", "Rate D"], ["a", "Angle strength (self-level)"]].map(([k, l]) => <Slider key={k} label={l} value={pid[k]} min={0.25} max={2.5} onChange={v => set({ pid: { ...pid, [k]: v } })} />)}
      <p className="db-small db-muted">The rate PID turns the rotation-rate error (gyro) into motor commands; the step response tests it. Angle strength is the self-level loop on top: it turns a tilt error into a rate request, and sets how crisp hover and landing feel.</p>
      <h3>Altitude hold</h3><Slider label="Height gain" value={alt.p} min={0.3} max={2.5} onChange={v => set({ alt: { ...alt, p: v } })} /><Slider label="Damping" value={alt.d} min={0.3} max={2.5} onChange={v => set({ alt: { ...alt, d: v } })} />
      <h3>Gyro noise and filtering</h3><p className="db-small">Frame vibration</p><Seg label="Frame vibration" value={f.vib || "low"} options={VIB} onChange={v => set({ vib: v })} />
      <Slider label="Gyro filter cutoff" value={f.glpf || 100} min={30} max={300} step={5} fmt={v => v + " Hz"} onChange={v => set({ glpf: v })} />
      <p className="db-small db-muted">Vibration from unbalanced props reaches the gyro. The D-term amplifies it into jittery motors. A lower filter cutoff removes more noise but delays the signal, and too much delay makes the drone oscillate. Try High vibration with D at 200 %, then fix it.</p>
      <div className="db-row"><button className="db-btn sm" onClick={() => set({ pid: PID0, alt: ALT0, vib: "low", glpf: 100 })}>Reset gains</button></div>
      <h3>Iteration history</h3><table className="db-table"><thead><tr><th>#</th><th>Mission</th><th>Vehicle</th><th>Angle / PID %</th><th>Result</th></tr></thead><tbody>{runs.length ? runs.map(r => <tr key={r.n}><td>{r.n}</td><td>{MISSIONS[r.mission]?.name}</td><td>{r.veh || "–"}</td><td className="tabular-nums">{r.pid ? `${Math.round((r.pid.a ?? 1) * 100)} (${Math.round(r.pid.p * 100)}/${Math.round(r.pid.i * 100)}/${Math.round(r.pid.d * 100)})` : "–"}</td><td>{r.pass ? <Check size={12} className="inline text-green-600" /> : ""} {r.key}</td></tr>) : <tr><td colSpan="5" className="db-muted">No flights yet</td></tr>}</tbody></table>
      <div className="db-row"><button className="db-btn primary" onClick={() => go("fly")}>Fly again →</button><button className="db-btn" onClick={() => go("plan")}>New mission</button></div></>;

  const missionsContent = <>
    <h3>Missions</h3>
    <ul className="db-list">{Object.values(MISSIONS).filter(m => !m.soccer).map(pick)}</ul>
    <h3>Drone soccer</h3>
    <ul className="db-list">{Object.values(MISSIONS).filter(m => m.soccer && !m.mp).map(pick)}</ul>
    <Link
      to="/learn/drone-soccer"
      search={cohortId ? { cohort: cohortId } : {}}
      className="mt-2.5 w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-bold transition-colors no-underline"
    >
      <Target className="size-4 shrink-0" />
      <span>Live Drone Soccer</span>
    </Link>
    <h3>Vehicle</h3>{M.soccer ? <p className="db-small"><b>Your soccer drone</b><br />{socCalc(socd).mass.toFixed(0)} g · thrust : weight {socCalc(socd).tw.toFixed(1)}. Change it in Plan.</p>
      : <p className="db-small"><b>{V.name}</b><br />{veh ? "Built from your measurements." : kitOf(state.kit).sub}</p>}
  </>;

  const notebookContent = <>
    <ol className="db-lifecycle" aria-label="Flight lifecycle">{STEPS.map(([k, n, sub], i) => <li key={k}><button aria-current={step === k} onClick={() => go(k)} title={sub}><i>{i + 1}</i>{n}</button></li>)}</ol>
    {note}
    <h3>Your flights</h3>
    <table className="db-table"><tbody>{runs.length ? runs.map(r => <tr key={r.n}><td className="tabular-nums">{r.n}</td><td>{MISSIONS[r.mission]?.name}</td><td>{r.pass ? <Check size={12} className="inline text-green-600" /> : ""} {r.key}</td></tr>) : <tr><td colSpan={3} className="db-muted">No flights yet</td></tr>}</tbody></table>
  </>;

  if (immersive) {
    return (
      <div className="db-main db-flab" data-pane="center" data-immersive="1" data-flying={flying ? "1" : undefined}>
        <div className="db-center">
          {!flying && (
            <div className="db-flab-bar">
              <div className="db-flab-bar-group">
                {benchControls?.onClose && (
                  <button
                    type="button"
                    className="db-pill icon"
                    onClick={benchControls.onClose}
                    aria-label="Close Flight Lab"
                    title="Close Flight Lab"
                  >
                    <X size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="db-pill"
                  onClick={() => setSheet(s => (s === "missions" ? null : "missions"))}
                  aria-expanded={sheet === "missions"}
                >
                  <Compass size={14} />
                  <span className="db-pill-label">{M.name}</span>
                </button>
                <button
                  type="button"
                  className={"db-pill" + (step === "analyze" && R ? " is-ready" : "")}
                  onClick={() => setSheet(s => (s === "notebook" ? null : "notebook"))}
                  aria-expanded={sheet === "notebook"}
                >
                  <BookOpen size={14} />
                  <span className="db-pill-label">{`Step ${stepIdx + 1}/6 · ${stepName}`}</span>
                </button>
              </div>

              <div className="db-flab-bar-group">
                <div className="db-pill-seg" role="tablist" aria-label="Centre view">
                  <button type="button" role="tab" aria-pressed={fv === "3d"} onClick={() => setFv("3d")}>3D</button>
                  <button type="button" role="tab" aria-pressed={fv === "data"} onClick={() => setFv("data")}>Data</button>
                </div>
                {benchControls?.onConfirm &&
                  benchControls.isValid &&
                  !benchControls.isConfirmed &&
                  !benchControls.isFrozen &&
                  !benchControls.readOnly && (
                    <button
                      type="button"
                      className="db-pill primary"
                      disabled={benchControls.confirming}
                      onClick={benchControls.onConfirm}
                    >
                      <CheckCircle2 size={14} />
                      <span>{benchControls.confirming ? "Saving…" : "Complete"}</span>
                    </button>
                  )}
                {benchControls && (
                  <button
                    type="button"
                    className="db-pill icon"
                    onClick={() => setSheet(s => (s === "bench" ? null : "bench"))}
                    aria-label="Bench settings"
                    aria-expanded={sheet === "bench"}
                    title="Bench settings"
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                )}
                {onToggleImmersive && (
                  <button
                    type="button"
                    className="db-pill icon"
                    onClick={onToggleImmersive}
                    aria-label="Exit full view"
                    title="Exit full view"
                  >
                    <Minimize2 size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="db-fvwrap" hidden={fv !== "3d"}>
            <FlightSimulator
              soccer={socd}
              onStart={() => { setFlying(true); setLast(null); if (step !== "fly") set({ step: "fly" }); }}
              kit={state.kit}
              mission={activeMissionId}
              assist={f.assist}
              handling={f.handling || "easy"}
              sens={f.sens ?? 1}
              speed={f.speed}
              wind={f.wind}
              camera={f.cam}
              coach={f.coach}
              compact={true}
              onAnalyze={() => { setFv("3d"); setSheet("notebook"); }}
              onAssistChange={a => set({ assist: a })}
              onCameraChange={c => set({ cam: c })}
              onFinish={finish}
              match={null}
              startSignal={0}
              tuning={tuning}
              preds={P}
              replayAt={replayAt}
            />
          </div>
          {fv === "data" && (
            <FlightData
              run={lastRun.current && lastRun.current.mission === activeMissionId ? lastRun.current : null}
              onCsv={csv}
              onReplay={() => { setFv("3d"); setReplayAt({ t: 0 }); }}
              onPick={t => { setFv("3d"); setReplayAt({ t, paused: true }); }}
            />
          )}
        </div>

        {sheet && (
          <>
            <div className="db-sheet-scrim" onClick={() => setSheet(null)} />
            {sheet === "missions" && (
              <nav className="db-sheet db-sheet-left" aria-label="Missions">
                <div className="db-sheet-head">
                  <strong>Missions</strong>
                  <button type="button" className="db-btn sm" onClick={() => setSheet(null)} aria-label="Close missions">
                    <X size={15} />
                  </button>
                </div>
                <div className="db-sheet-body">{missionsContent}</div>
              </nav>
            )}
            {sheet === "notebook" && (
              <aside className="db-sheet db-sheet-right" aria-label="Notebook">
                <div className="db-sheet-head">
                  <strong>Flight Lab Notebook</strong>
                  <div className="db-sheet-head-actions">
                    <button type="button" className="db-btn sm primary" onClick={() => { setFv("3d"); setSheet(null); }}>
                      Back to 3D
                    </button>
                    <button type="button" className="db-btn sm" onClick={() => setSheet(null)} aria-label="Close notebook">
                      <X size={15} />
                    </button>
                  </div>
                </div>
                <div className="db-sheet-body">{notebookContent}</div>
              </aside>
            )}
            {sheet === "bench" && benchControls && (
              <div className="db-sheet db-sheet-right db-sheet-sm" role="dialog" aria-label="Bench settings">
                <div className="db-sheet-head">
                  <span className="db-sheet-brand">
                    <Cpu size={15} />
                    <strong>Drone Bench</strong>
                  </span>
                  <button type="button" className="db-btn sm" onClick={() => setSheet(null)} aria-label="Close bench settings">
                    <X size={15} />
                  </button>
                </div>
                <div className="db-sheet-body">
                  <label className="db-field">
                    <span>Drone architecture</span>
                    <select
                      disabled={!benchControls.canEdit}
                      value={benchControls.kit}
                      onChange={e => benchControls.onSelectKit(e.target.value)}
                    >
                      {benchControls.kitOptions.map(k => (
                        <option key={k.id} value={k.id}>{k.name}</option>
                      ))}
                    </select>
                  </label>

                  <div className="db-bench-stats">
                    <div>
                      <small>Score</small>
                      <strong className="tabular-nums">{benchControls.score} pts</strong>
                    </div>
                    <div>
                      <small>Mistakes</small>
                      <strong className="tabular-nums">{benchControls.mistakes} err</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={"db-btn db-full-btn" + (benchControls.liveOn ? " primary" : "")}
                    onClick={() => { setSheet(null); benchControls.onOpenLive(); }}
                  >
                    <Radio size={15} />
                    <span>{benchControls.liveOn ? "Live IMU connected" : "Live drone"}</span>
                  </button>

                  <div className="db-bench-cta">
                    {benchControls.isFrozen || benchControls.readOnly ? (
                      <button type="button" className="db-btn db-full-btn" disabled>
                        <Lock size={14} />
                        <span>{benchControls.isConfirmed ? "Phase Completed" : "Locked (Read-Only)"}</span>
                      </button>
                    ) : benchControls.onConfirm ? (
                      <button
                        type="button"
                        className={"db-btn db-full-btn" + (benchControls.isConfirmed ? "" : " primary")}
                        disabled={!benchControls.isValid || benchControls.isConfirmed || benchControls.confirming}
                        onClick={async () => {
                          await benchControls.onConfirm();
                          setSheet(null);
                        }}
                      >
                        {benchControls.isConfirmed ? (
                          <>
                            <CheckCircle2 size={15} />
                            <span>Completed</span>
                          </>
                        ) : benchControls.confirming ? (
                          "Confirming..."
                        ) : (
                          "Complete this step"
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return <div className="db-main db-flab" data-pane={pane}>
    <nav className="db-rail" aria-label="Missions">
      {missionsContent}
    </nav>
    <div className="db-center">
      {!flying && (
        <div className="db-fvtabs" role="tablist" aria-label="Centre view">
          {[["3d", "3D"], ["data", "Flight data"]].map(([k, t]) => (
            <button key={k} role="tab" aria-pressed={fv === k} onClick={() => setFv(k)}>{t}</button>
          ))}
          {onToggleImmersive && (
            <button
              type="button"
              className="db-fvexpand"
              onClick={onToggleImmersive}
              aria-label="Full view"
              title="Full view"
            >
              <Maximize2 size={13} />
            </button>
          )}
        </div>
      )}
      <div className="db-fvwrap" hidden={fv !== "3d"}><FlightSimulator soccer={socd} onStart={() => { setFlying(true); setLast(null); if (step !== "fly") set({ step: "fly" }); }} kit={state.kit} mission={activeMissionId} assist={f.assist} handling={f.handling || "easy"} sens={f.sens ?? 1} speed={f.speed} wind={f.wind} camera={f.cam} coach={f.coach}
        compact={false}
        onAssistChange={a => set({ assist: a })} onCameraChange={c => set({ cam: c })} onFinish={finish} match={null} startSignal={0} tuning={tuning} preds={P} replayAt={replayAt} /></div>
      {fv === "data" && <FlightData run={lastRun.current && lastRun.current.mission === activeMissionId ? lastRun.current : null} onCsv={csv} onReplay={() => { setFv("3d"); setReplayAt({ t: 0 }); }} onPick={t => { setFv("3d"); setReplayAt({ t, paused: true }); }} />}
    </div>
    <aside className="db-note" aria-label="Notebook">
      {notebookContent}
    </aside>
    <nav className="db-tabs" aria-label="Flight Lab panes">{[["rail", "Missions"], ["center", "Fly"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
