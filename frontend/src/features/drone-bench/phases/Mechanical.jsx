/* Phase 3 · Mechanical, in React: assembly steps and the parts tray on the left, the 3D airframe in the centre,
   the notebook (Procedure · Balance · Preflight) on the right. On a phone: Stages · Assembly · Notebook tabs. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import MechView3D from "../components/MechView3D.jsx";
import { useToasts } from "../components/Toasts.jsx";
import { CORNERS, POSN, GEAR_HOLES, MSTEPS, mechFresh, finishedAirframe, mechAct, curStep, stepDone, stepTitle, stepText, cgCalc, cgOK, preflight } from "../engine/mech.js";

const Btn = ({ children, on, disabled, primary, ...p }) => <button className={"db-btn sm" + (primary ? " primary" : "")} disabled={disabled} onClick={on} {...p}>{children}</button>;
const Seg = ({ items, value, onPick, disabled }) => <div className="db-seg sm">{items.map(([v, l]) => <button key={v} aria-pressed={value === v} disabled={disabled} onClick={() => onPick(v)}>{l}</button>)}</div>;
const Pf = ({ kind, children }) => <span className={"db-pf " + kind}>{children}</span>;

function Tray({ m, cur, ctx, act, calOn, setCalOn }) {
  const K = Object.keys(CORNERS);
  if (cur === "inspect") return <><h3>Parts to inspect</h3><div className="db-tray">
    {[["frame", "Centre frame (70 × 70 × 4)"], ["FR", "Arm · front right"], ["FL", "Arm · front left"], ["RL", "Arm · rear left"], ["RR", "Arm · rear right"], ["gearL", "Landing gear · left"], ["gearR", "Landing gear · right"]].map(([k, l]) =>
      <div className="db-titem" key={k}><button className="db-link" onClick={() => act({ type: "inspect", part: k })}>{l}</button>
        <Pf kind={m.inspected[k] ? (k === m.crack && !m.spare ? "f" : "p") : "n"}>{m.inspected[k] ? (k === m.crack && !m.spare ? "CRACK" : "OK") : "inspect"}</Pf></div>)}
    <div className="db-titem"><button className="db-link" onClick={() => act({ type: "inspect", part: "spare" })}>Spare arm</button><Pf kind={m.spare ? "p" : "n"}>{m.spare ? "fitted" : "in reserve"}</Pf></div></div>
    <p className="db-hint">Click each part on the bench, or here. A cracked part is replaced with the spare.</p></>;
  if (cur === "gear") return <><h3>Landing gear</h3><p className="db-hint">{m.flip ? "Frame is upside down. Click each gear (or its purple slot), then each screw: first click starts it, second tightens. Tighten diagonally." : "Use FLIP to turn the frame over: the gear bolts in from underneath."}</p>
    <div className="db-row"><Btn on={() => act({ type: "flip" })}>{m.flip ? "Turn it back over" : "FLIP the frame"}</Btn>
      {m.gear.L && m.gear.R && Object.keys(GEAR_HOLES).every(k => m.gs[k] === 2) && !m.flip && <Btn primary on={() => act({ type: "flipBack" })}>Press each corner</Btn>}</div>
    {m.flip && <div className="db-tray">{["L", "R"].map(sd => <div className="db-titem" key={sd}><span>Landing gear · {sd === "L" ? "left" : "right"}</span><Btn disabled={m.gear[sd]} on={() => act({ type: "gear", side: sd })}>{m.gear[sd] ? "placed" : "Place"}</Btn></div>)}</div>}
    {m.flip && <div className="db-tray">{Object.keys(GEAR_HOLES).map(k => <div className="db-titem" key={k}><span>Screw {k}</span><Btn disabled={!m.gear[k[0]] || m.gs[k] === 2} on={() => act({ type: "gearScrew", hole: k })}>{m.gs[k] === 2 ? "tight" : m.gs[k] === 1 ? "Tighten" : "Start"}</Btn></div>)}</div>}</>;
  if (cur === "motors") return <><h3>Motors</h3><p className="db-hint">Arm 4 mm + motor thread. Pick the screw length for each motor, fit it, then turn the bell by hand.</p><div className="db-tray">
    {K.map(k => <div className="db-titem col" key={k}><b>{POSN[k]} arm</b><Seg items={[4, 6, 8].map(l => [l, "M2×" + l])} value={m.len[k]} onPick={l => act({ type: "len", k, l })} />
      <div className="db-row"><Btn disabled={m.motors[k] && m.mscrew[k] === 6} on={() => act({ type: "fitMotor", k })}>{m.motors[k] ? "Refit screws" : "Fit motor · 4 screws"}</Btn>
        <Btn disabled={!m.motors[k] || m.bell[k]} on={() => act({ type: "bell", k })}>Turn the bell</Btn><Pf kind={m.bell[k] ? "p" : "n"}>{m.bell[k] ? "spins free" : "–"}</Pf></div></div>)}</div></>;
  if (cur === "arms") return <><h3>Arms</h3><p className="db-hint">Select an arm, then click its purple slot on the frame (or Place). Fit two screws, then measure both diagonals with the calipers.</p><div className="db-tray">
    {Object.entries(CORNERS).map(([k, c]) => <div className="db-titem" key={k}><span><b>{c.label}</b> {POSN[k]}</span>
      {m.arms[k] ? (m.ascrew[k] ? <Pf kind="p">2× M2 + locknuts</Pf> : <Btn on={() => act({ type: "armScrews", k })}>Fit 2 screws</Btn>)
        : m.sel === k ? <Btn primary on={() => act({ type: "placeArm", k })}>Place</Btn> : <Btn on={() => act({ type: "selectArm", k })}>Select</Btn>}</div>)}</div>
    <div className="db-row"><Btn primary={calOn} disabled={!K.every(k => m.arms[k])} on={() => setCalOn(!calOn)}>{calOn ? "Calipers: click a motor, then the opposite one" : "Calipers: measure diagonals"}</Btn></div>
    {calOn && <div className="db-row">{[["FR", "RL"], ["FL", "RR"]].map(([a, b]) => <Btn key={a} on={() => act({ type: "diag", a, b })}>{POSN[a]} ↔ {POSN[b]}</Btn>)}</div>}
    <p className="db-small">{m.diag.a ? `Diagonal 1: ${m.diag.a} mm` : ""} {m.diag.b ? `· Diagonal 2: ${m.diag.b} mm` : ""}</p></>;
  if (cur === "aio") return <><h3>Flight controller</h3><div className="db-tray">
    {ctx.kit === "bl" ? <div className="db-titem">Your PCB uses the 30.5 mm pattern: no adapter needed</div>
      : <div className="db-titem">Printed 30.5 → 25.5 adapter<Btn disabled={m.aio.adapter} on={() => act({ type: "adapter" })}>{m.aio.adapter ? "fitted" : "Fit on standoffs"}</Btn></div>}
    <div className="db-titem col"><b>{ctx.kit === "bl" ? "FC stack orientation (IMU Y forward)" : "CrazyF411 orientation"}</b><Seg items={[0, 1, 2, 3].map(r => [r, ["arrow ↑", "arrow →", "arrow ↓", "arrow ←"][r]])} value={m.aio.rot} onPick={r => act({ type: "rot", r })} />
      <Btn disabled={!m.aio.adapter && ctx.kit !== "bl"} on={() => act({ type: "placeAio" })}>{m.aio.placed ? "Re-seat" : ctx.kit === "bl" ? "Place the stack" : "Place AIO"}</Btn></div>
    <div className="db-titem">{ctx.kit === "bl" ? "M3 screws, snug" : "M2 screws, snug (do not crush)"}<Btn disabled={!m.aio.placed || m.aio.screws >= 4} on={() => act({ type: "aioScrews" })}>Fit 4 screws</Btn></div>
    <div className="db-titem">Top plate on 4 posts<Btn disabled={m.aio.screws < 4 || m.top.placed} on={() => act({ type: "top" })}>{m.top.placed ? "fitted" : "Fit top plate"}</Btn></div></div></>;
  if (cur === "plugs") return <><h3>Motor plugs</h3><p className="db-hint">Each arm’s MT30 plug goes to the lead with the same label.</p><div className="db-tray">
    {Object.entries(CORNERS).map(([k, c]) => <div className="db-titem col" key={k}><b>Arm {c.label} <small>{POSN[k]}</small></b><Seg items={["M1", "M2", "M3", "M4"].map(l => [l, "lead " + l])} value={m.plugs[k]} onPick={l => act({ type: "plug", k, l })} /></div>)}</div></>;
  if (cur === "cam") return <><h3>ESP32-CAM</h3><div className="db-tray">
    <div className="db-titem">Camera in the fixed front mount<Btn disabled={m.cam.placed} on={() => act({ type: "cam" })}>{m.cam.placed ? "fitted" : "Fit"}</Btn></div>
    <div className="db-titem">Mount on the front tab · 2× M2<Btn disabled={!m.cam.placed || m.cam.screws >= 2} on={() => act({ type: "camScrews" })}>Fit screws</Btn></div>
    <div className="db-titem">CAMERA 5V keyed plug<Btn disabled={m.cam.screws < 2 || m.cam.plug} on={() => act({ type: "camPlug" })}>{m.cam.plug ? "seated" : "Connect"}</Btn></div></div></>;
  if (cur === "bat") return <><h3>Battery</h3><div className="db-tray">
    <div className="db-titem">3S 450 mAh into its holder<Btn disabled={m.bat.placed} on={() => act({ type: "bat" })}>{m.bat.placed ? "in" : "Insert"}</Btn></div>
    <div className="db-titem">Strap and anti-slip pad<Btn disabled={!m.bat.placed || m.bat.strap} on={() => act({ type: "strap" })}>{m.bat.strap ? "strapped" : "Strap it"}</Btn></div></div>
    <p className="db-hint">Open the <b>Balance</b> tab to check the centre of gravity and move the pack.</p></>;
  if (cur === "xt") return <><h3>XT30</h3><label className="db-chk"><input type="checkbox" checked={!!m.pre.propsOff} onChange={e => act({ type: "propsOff", v: e.target.checked })} /> Propellers are off</label>
    <div className="db-row"><Btn primary disabled={!m.pre.propsOff} on={() => act({ type: "xt" })}>Connect XT30 (supervised)</Btn></div></>;
  return <><h3>Propellers</h3>{!ctx.motorTestOk && <p className="db-hint"><b>Not approved yet.</b> Finish the motor test first (Electrical mission 6, or the Betaflight Motors tab).</p>}
    <div className="db-tray">{Object.entries(CORNERS).map(([k, c]) => <div className="db-titem col" key={k}><b>{c.label} <small>{POSN[k]}</small></b>
      <Seg disabled={!ctx.motorTestOk} items={[["CW", "CW (orange)"], ["CCW", "CCW (blue)"]]} value={m.props[k]} onPick={d => act({ type: "prop", k, d })} /></div>)}</div></>;
}

function CgPlot({ c, ok }) { const S = 1.4, cx = 110, cy = 110, pt = (x, y) => [cx + x * S, cy - y * S];
  const mo = [[67.2, 67.2], [67.2, -67.2], [-67.2, -67.2], [-67.2, 67.2]].map(p => pt(...p)), sk = [[-32, 40], [32, 40], [32, -40], [-32, -40]].map(p => pt(...p)); const [gx, gy] = pt(c.x, c.y);
  return <svg className="db-cg" viewBox="0 0 220 220" role="img" aria-label={`Top view: the centre of gravity is ${c.y.toFixed(1)} mm forward and ${c.x.toFixed(1)} mm to the side of the motor centre`}>
    <polygon points={mo.map(p => p.join(",")).join(" ")} fill="rgba(168,128,255,.08)" stroke="#a880ff" strokeDasharray="4 3" />
    <polygon points={sk.map(p => p.join(",")).join(" ")} fill="rgba(62,207,142,.06)" stroke="rgba(62,207,142,.6)" />
    {mo.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="9" fill="none" stroke="#7f8aa3" />)}
    <line x1={cx} y1="10" x2={cx} y2="210" stroke="#7f8aa3" strokeOpacity=".4" /><line x1="10" y1={cy} x2="210" y2={cy} stroke="#7f8aa3" strokeOpacity=".4" />
    <circle cx={gx} cy={gy} r="5" fill={ok ? "#3ecf8e" : "#f2b441"} /><text x={gx + 8} y={gy - 6} fontSize="10" fill="currentColor">CG {c.y.toFixed(1)}</text>
    <text x={cx} y="18" textAnchor="middle" fontSize="9" fill="#7f8aa3">FRONT</text></svg>; }

export default function Mechanical({ state, dispatch }) {
  const kit = state.kit, notify = useToasts(), B = state.bf || {};
  /* Betaflight setup in the Software phase (state.bf) and the Electrical motor test approve the propellers and the preflight */
  const ctx = useMemo(() => ({ kit, motorTestOk: !!(B.motorsOk || state.elec?.completed?.test || state.diy?.[kit]?.completed?.test), propsOut: !!B.propsOut, bfBound: !!B.bound, bfFailsafe: !!B.fsTested }), [kit, B.motorsOk, B.propsOut, B.bound, B.fsTested, state.elec?.completed?.test, state.diy]);
  const m = state.mech[kit] || null; const [tab, setTab] = useState("steps"); const [pane, setPane] = useState("center"); const [calOn, setCalOn] = useState(false); const [armReset, setArmReset] = useState(false); const view = useRef(null);
  useEffect(() => { if (!m) dispatch({ type: "mech", kit, m: mechFresh() }); }, [kit, m, dispatch]);
  const act = useCallback(a => { if (!m) return; const r = mechAct(m, a, ctx); r.msgs.forEach(x => notify(x.text, x.kind, x.kind === "err" ? 4600 : 3000));
    if (r.penalty) dispatch({ type: "penalty", pts: r.penalty[0], why: r.penalty[1] });
    dispatch({ type: "mech", kit, m: r.m });
    for (const s of MSTEPS) if (!stepDone(s, m, ctx) && stepDone(s, r.m, ctx) && !state.awarded[`m_${kit}_${s.id}`]) { dispatch({ type: "award", key: `m_${kit}_${s.id}`, pts: 60, why: "Assembly step done: " + stepTitle(s, ctx) }); notify(`${stepTitle(s, ctx)} +60`, "ok", 2600); }
    if (a.type === "bat") setTab("cg"); if (a.type === "diag" && r.m.diag.a && r.m.diag.b) setCalOn(false); }, [m, ctx, kit, dispatch, notify, state.awarded]);
  if (!m) return <div className="db-main" />;
  const cur = curStep(m, ctx), c = cgCalc(m, ctx), ok = cgOK(m, ctx), done = MSTEPS.filter(s => stepDone(s, m, ctx)).length;
  return <div className="db-main db-mech" data-pane={pane}>
    <nav className="db-rail" aria-label="Assembly steps and parts">
      <p className="db-eyebrow">Now · step {cur.n} of {MSTEPS.length}</p>
      <Tray m={m} cur={cur.id} ctx={ctx} act={act} calOn={calOn} setCalOn={setCalOn} />
      <h3>Assembly sequence <small>Table 28 · {done}/{MSTEPS.length}</small></h3>
      <ol className="db-list">{MSTEPS.map(s => { const d = stepDone(s, m, ctx); return <li key={s.id}><button aria-current={s === cur} onClick={() => setTab("steps")}>
        <span className={"db-ck" + (d ? " ok" : "")}>{d ? <Check size={12} /> : s.n}</span><span><b>{stepTitle(s, ctx)}</b><small>{s.ref}</small></span></button></li>; })}</ol>
      <h3>Bench</h3><div className="db-row"><button className="db-btn sm" onClick={() => { dispatch({ type: "mech", kit, m: finishedAirframe() }); notify("Finished airframe loaded (propellers off).", "info"); }}>Load finished airframe</button>
        <button className="db-btn sm danger" onClick={() => { if (!armReset) { setArmReset(true); setTimeout(() => setArmReset(false), 3000); return; } setArmReset(false); dispatch({ type: "mech", kit, m: mechFresh() }); setCalOn(false); notify("Every part is back on the bench.", "info"); }}>{armReset ? "Click again to reset" : "Reset assembly"}</button></div>
    </nav>
    <div className="db-center db-stage">
      <MechView3D ref={view} m={m} ctx={ctx} onAction={act} calOn={calOn} />
      <div className="db-hintbar"><b>Step {cur.n}:</b> {stepTitle(cur, ctx)}. Drag to orbit, scroll to zoom.</div>
      <div className="db-stagectl"><button aria-label="Zoom in" onClick={() => view.current?.zoom(0.8)}>+</button><button aria-label="Zoom out" onClick={() => view.current?.zoom(1.25)}>−</button>
        <button aria-label="Fit" onClick={() => view.current?.fit()}>FIT</button><button aria-label="Turn the frame over" aria-pressed={m.flip} onClick={() => act({ type: "flip" })}>FLIP</button></div>
    </div>
    <aside className="db-note" aria-label="Assembly notebook">
      <div className="db-tabbar" role="tablist">{[["steps", "Procedure"], ["cg", "Balance"], ["pre", "Preflight"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>
      {tab === "steps" && <><p className="db-eyebrow">Step {cur.n} · {cur.ref}</p><h2>{stepTitle(cur, ctx)}</h2><p className="db-small">{stepText(cur, ctx)}</p>
        <ol className="db-steps">{MSTEPS.map(s => <li key={s.id} data-done={stepDone(s, m, ctx)} data-active={s === cur}><span className="db-ck">{stepDone(s, m, ctx) ? <Check size={12} /> : s.n}</span><span>{stepTitle(s, ctx)} <small>{s.ref}</small></span></li>)}</ol></>}
      {tab === "cg" && <><p className="db-small">Task 9 method: r<sub>CG</sub> = Σ(m·r) / Σm. Origin at the centre of the motor pattern, +y forward, +z up.</p>
        <table className="db-table"><thead><tr><td><b>Item</b></td><td><b>g</b></td><td><b>y mm</b></td><td><b>z mm</b></td></tr></thead><tbody>
          {c.items.map(i => <tr key={i[0]}><td>{i[0]}</td><td>{i[1]}</td><td>{i[3].toFixed(1)}</td><td>{i[4]}</td></tr>)}
          <tr><td><b>Total</b></td><td><b>{c.M.toFixed(1)}</b></td><td><b>{c.y.toFixed(2)}</b></td><td><b>{c.z.toFixed(2)}</b></td></tr></tbody></table>
        <CgPlot c={c} ok={ok} />
        {m.bat.placed ? <><label className="db-rng">Battery fore–aft <b>{m.bat.y > 0 ? "+" : ""}{m.bat.y} mm</b><input type="range" min="-15" max="10" step="1" value={m.bat.y} onChange={e => act({ type: "batPos", axis: "y", v: +e.target.value })} /></label>
          <label className="db-rng">Battery left–right <b>{m.bat.x} mm</b><input type="range" min="-6" max="6" step="1" value={m.bat.x} onChange={e => act({ type: "batPos", axis: "x", v: +e.target.value })} /></label>
          <div className="db-row"><button className={"db-btn sm" + (m.balance ? " primary" : "")} onClick={() => act({ type: "balance" })}>{m.balance ? "Take it off the balance stand" : "Balance on two points"}</button></div>
          <p className="db-hint"><Pf kind={ok ? "p" : "f"}>{ok ? "BALANCED" : "ADJUST"}</Pf> Target: |x| ≤ 1 mm and y between −3 and +7 mm. Moving the 41 g pack 10 mm moves the CG about {(410 / c.M).toFixed(1)} mm.</p></>
          : <p className="db-hint">Insert the battery to balance the airframe.</p>}</>}
      {tab === "pre" && <><p className="db-small">Preflight checklist from the manual. Items tick themselves from your build; the last two are your own confirmation.</p>
        <ol className="db-steps">{preflight(m, ctx).map(([t, d, key], i) => <li key={t} data-done={d}><span className="db-ck">{d ? <Check size={12} /> : i + 1}</span><span>{t}{key && <label className="db-chk inline"><input type="checkbox" checked={d} onChange={e => act({ type: "pre", key, v: e.target.checked })} /> confirm</label>}</span></li>)}</ol>
        {!(ctx.bfBound && ctx.bfFailsafe) && <p className="db-small db-muted">The ELRS and failsafe line ticks after the Betaflight setup in phase 4.</p>}</>}
    </aside>
    <nav className="db-tabs" aria-label="Mechanical panes">{[["rail", "Stages"], ["center", "Assembly"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
