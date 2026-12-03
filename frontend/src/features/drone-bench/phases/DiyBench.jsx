/* Phase 1 · Electrical for the ESP32 builds (brushless and micro), in React: module-by-module wiring of an ESP32 flight
   controller. Students solder wires pin to pin, check with the meter, power up through the smoke stopper and spin the
   motors. The wiring becomes the pin map of the flight firmware (Software · FlightIO.h) and the schematic of the PCB.
   Model: engine/diy/bench.js. Scene: components/DiyView3D.jsx. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import DiyView3D from "../components/DiyView3D.jsx";
import Multimeter, { MeterIcon } from "../components/Multimeter.jsx";
import { useToasts } from "../components/Toasts.jsx";
import { EXP_DIR } from "../engine/quad.js";
import { POSN } from "../engine/elec.js";
import { DIY_COLORS, MPOS, DM, diyFresh, diyUse, diyAct, dMissions, dStepDone, dMeasure, dInspect, dPinInfo, dAllPins, diyPinMap } from "../engine/diy/bench.js";

const TOOLS = [["select", "Hand", "S"], ["wire", "Solder", "W"], ["probe", "Probe", "P"], ["cut", "Desolder", "X"]];
let actx = null; function tone(kind) { try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); const f = { buzz: 2600, solder: 1800, spin: 900, bad: 300 }[kind]; if (!f) return;
  const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.type = "square"; g.gain.value = 0.035; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + (kind === "bad" ? 0.4 : kind === "buzz" ? 0.16 : 0.06)); } catch (e) {} }
/* trusted mission text from the model: <b> and <code> only */
const Rich = ({ html, as: T = "span", className }) => <T className={className} dangerouslySetInnerHTML={{ __html: html }} />;

export default function DiyBench({ state, dispatch, onGoPcb }) {
  const notify = useToasts(), kit = state.kit, view = useRef(null);
  const d = state.diy?.[kit] || null;
  const [ui, setUi] = useState({ pending: null, hover: null, running: {} });
  const [tab, setTab] = useState("mission"), [pane, setPane] = useState("center"), [meterOpen, setMeterOpen] = useState(false), [armReset, setArmReset] = useState(false);
  const undo = useRef([]);
  useEffect(() => { if (!d) dispatch({ type: "diy", kit, d: diyFresh() }); }, [d, kit, dispatch]);
  const sim = useMemo(() => d ? diyUse(kit, d) : null, [d, kit]);
  if (d) diyUse(kit, d);   // the model's current bench for the helpers below
  const act = useCallback(a => { if (!d) return; if (a.type === "wire" || a.type === "cut" || a.type === "reference") undo.current.push(d.wires);
    const r = diyAct(kit, d, a); r.msgs.forEach(m => notify(m.t, m.k === "err" ? "warn" : m.k, m.ms || 3400)); r.penalties.forEach(x => dispatch({ type: "penalty", pts: x.p, why: x.why })); r.beeps.forEach(tone);
    for (const [key, pts, why] of r.awards) dispatch({ type: "award", key, pts, why }); if (r.log) dispatch({ type: "log", k: "ok", m: r.log });
    if (r.spin) { setUi(u => ({ ...u, running: r.spin })); setTimeout(() => setUi(u => ({ ...u, running: {} })), 1700); }
    if (a.type === "bat" && a.v === "off") setUi(u => ({ ...u, running: {} }));
    if (a.type === "tool") { setUi(u => ({ ...u, pending: null })); if (a.tool === "probe") setMeterOpen(true); }
    dispatch({ type: "diy", kit, d: r.d }); }, [d, kit, dispatch, notify]);

  const onHit = useCallback(hit => { if (!d) return; const t = d.tool;
    if (hit?.pin) { const id = hit.pin;
      if (t === "probe") return act({ type: "probe", pin: id });
      if (t === "wire") { if (!ui.pending) return setUi(u => ({ ...u, pending: id })); if (ui.pending === id) return setUi(u => ({ ...u, pending: null })); const a = ui.pending; setUi(u => ({ ...u, pending: null })); return act({ type: "wire", a, b: id }); }
      if (t === "select") { act({ type: "part", id: id.split(".")[0] }); return setTab("part"); } }
    if (hit?.wire && t === "cut") return act({ type: "cut", id: hit.wire });
    if (hit?.mod && (t === "select" || (t === "wire" && !ui.pending))) { act({ type: "part", id: hit.mod }); setTab("part"); } }, [d, ui.pending, act]);

  useEffect(() => { const k = ev => { if (ev.target.closest && ev.target.closest("input,textarea,select") || ev.ctrlKey || ev.metaKey) return; const key = ev.key.toLowerCase();
      const tool = { s: "select", w: "wire", p: "probe", x: "cut" }[key]; if (tool) return act({ type: "tool", tool }); if (key === "escape") setUi(u => ({ ...u, pending: null })); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [act]);

  if (!d || !sim) return <div className="db-main" />;
  const L = dMissions(), M = L.find(m => m.id === d.mission) || L[0], first = M.steps.findIndex(x => !dStepDone(x));
  const issues = dInspect(), nErr = issues.filter(i => i.s === "e").length, nWarn = issues.length - nErr;
  const reading = dMeasure(), lbl = id => id ? dPinInfo(id).label : null, pm = diyPinMap(), bl = kit === "bl";
  const hp = ui.hover ? dPinInfo(ui.hover) : null, part = DM(kit)[d.part || "esp"] || DM(kit).esp;
  const hint = <>{d.tool === "wire" ? <><b>Solder:</b> click a pin, then the pin it connects to. Colour: <b>{d.color}</b>.</> : d.tool === "probe" ? <><b>Probe:</b> first click = red probe, second = black.</> : d.tool === "cut" ? <><b>Desolder:</b> click a wire.</> : <><b>Hand:</b> click a module to read about it. Drag to orbit.</>}
    {hp && <span className="db-hpin"> · {hp.label}{hp.desc && <small> {hp.desc}</small>}</span>}</>;
  const next = () => { const i = L.findIndex(x => x.id === M.id); act({ type: "mission", id: L[Math.min(L.length - 1, i + 1)].id }); };

  return <div className="db-main db-elec db-diy" data-pane={pane}>
    <nav className="db-rail" aria-label="Missions and tools">
      <h3>Missions <small>{bl ? "ESP32 brushless" : "ESP32 micro"}</small></h3>
      <ol className="db-list">{L.map(m => { const n = m.steps.filter(dStepDone).length, done = !!d.completed[m.id];
        return <li key={m.id}><button aria-current={d.mission === m.id} onClick={() => { act({ type: "mission", id: m.id }); setTab("mission"); }}>
          <span className={"db-ck" + (done ? " ok" : "")}>{done ? <Check size={12} /> : m.n}</span><span><b>{m.title}</b><small>{m.short}</small></span><small className="db-cnt">{done ? "done" : `${n}/${m.steps.length}`}</small></button></li>; })}</ol>
      <h3>Tools</h3><div className="db-tools" role="toolbar" aria-label="Bench tools">{TOOLS.map(([id, n, k]) => <button key={id} aria-pressed={d.tool === id} onClick={() => act({ type: "tool", tool: id })}>{n}<kbd>{k}</kbd></button>)}</div>
      <h3>Wire colour</h3><div className="db-swatches">{DIY_COLORS.map(([id, hex, l]) => <button key={id} aria-pressed={d.color === id} title={l} onClick={() => act({ type: "color", color: id })}><i style={{ background: hex }} />{l.split(" ·")[0]}</button>)}</div>
      <h3>Battery</h3><div className="db-seg" role="group" aria-label="Battery">{[["off", "Off"], ["ss", "Smoke stopper"], ["on", "Direct"]].map(([k, n]) => <button key={k} aria-pressed={d.bat === k} onClick={() => act({ type: "bat", v: k })}>{n}</button>)}</div>
      <h3>Bench</h3><div className="db-row">
        <button className="db-btn sm" disabled={!undo.current.length} onClick={() => { const w = undo.current.pop(); if (w) act({ type: "wires", wires: w }); }}>Undo</button>
        <button className="db-btn sm" onClick={() => act({ type: "reference" })}>Reference wiring</button>
        <button className="db-btn sm danger" onClick={() => { if (!armReset) { setArmReset(true); setTimeout(() => setArmReset(false), 3000); return; } setArmReset(false); undo.current = []; setUi({ pending: null, hover: null, running: {} }); act({ type: "reset" }); }}>{armReset ? "Click again to reset" : "Reset bench"}</button></div>
      <p className="db-hint"><b>Safety:</b> propellers stay off on the bench. The first power-up always goes through the smoke stopper.</p>
    </nav>
    <div className="db-center db-stage">
      <DiyView3D ref={view} kit={kit} d={d} sim={sim} ui={ui} onHit={onHit} onHover={id => setUi(u => u.hover === id ? u : { ...u, hover: id })} />
      <div className="db-hintbar">{hint}</div>
      <div className="db-stagectl"><button aria-label="Zoom in" onClick={() => view.current?.zoom(0.8)}>+</button><button aria-label="Zoom out" onClick={() => view.current?.zoom(1.25)}>−</button>
        <button aria-label="Fit the bench" onClick={() => view.current?.camera("iso")}>FIT</button><button aria-label="Top view" onClick={() => view.current?.camera("top")}>TOP</button>
        <button className="db-meterbtn" aria-label="Multimeter" aria-pressed={meterOpen} title={meterOpen ? "Hide the multimeter" : "Show the multimeter"} onClick={() => setMeterOpen(o => !o)}><MeterIcon /></button></div>
      <div className="db-dock" role="toolbar" aria-label="Bench tools">{TOOLS.map(([id, n]) => <button key={id} aria-pressed={d.tool === id} onClick={() => act({ type: "tool", tool: id })}>{n}</button>)}</div>
      <Multimeter open={meterOpen} onClose={() => setMeterOpen(false)} reading={reading} mode={d.meter || "v"} onMode={m => act({ type: "meter", mode: m })} onClear={() => act({ type: "clearProbe" })} red={lbl(d.probe?.r)} black={lbl(d.probe?.b)} />
    </div>
    <aside className="db-note" aria-label="Engineering notebook">
      <div className="db-tabbar" role="tablist">{[["mission", "Mission"], ["motors", "Motor test"], ["inspect", "Inspect"], ["part", "Part"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{n}{k === "inspect" && (nErr || nWarn) ? <span className={"db-dot " + (nErr ? "e" : "w")}>{nErr || nWarn}</span> : null}</button>)}</div>
      {tab === "mission" && <><p className="db-eyebrow">Mission {M.n} · {bl ? "ESP32 brushless" : "ESP32 micro"}</p><h2>{M.title}</h2><Rich as="p" className="db-small" html={M.brief} />
        <ol className="db-steps">{M.steps.map((x, i) => { const ok = dStepDone(x); return <li key={x.id} data-done={ok} data-active={i === first}><span className="db-ck">{ok ? <Check size={12} /> : i + 1}</span><span>{x.t} <small>{x.ref}</small>{x.d && (i === first || !ok) ? <Rich className="db-dd" html={x.d} /> : null}</span></li>; })}</ol>
        {M.id === "motors" && <p className="db-hint"><b>Your pin map</b> (goes into the PCB and the firmware): {["M1", "M2", "M3", "M4"].map(k => <span key={k}>{k} → {sim.motors[k]?.pin != null ? "GPIO" + sim.motors[k].pin : "–"}{sim.motors[k]?.why ? <span className="db-bad"> ({sim.motors[k].why})</span> : null} · </span>)}{pm.fromBench ? "complete" : "not complete yet"}</p>}
        {d.completed[M.id] && M.n < 6 && <button className="db-btn primary" onClick={next}>Next mission →</button>}
        {L.every(x => d.completed[x.id]) && <p className="db-hint ok"><b>Bench complete.</b> Next: <button className="db-btn sm primary" onClick={() => onGoPcb ? onGoPcb() : dispatch({ type: "phase", phase: "pcb" })}>PCB design →</button></p>}</>}
      {tab === "motors" && <><h2>Motor test</h2><p className="db-small">The bench firmware drives one GPIO at a time{bl ? " with a 1100 µs pulse" : " at 10 % duty"}. Battery must be on <b>Direct</b>{d.approved ? "" : " (after the smoke stopper check)"}.</p>
        <label className="db-chk"><input type="checkbox" checked={!!d.propsOff} onChange={e => act({ type: "propsOff", v: e.target.checked })} /> Propellers are removed</label>
        <table className="db-table"><thead><tr><th>Output</th><th>Pin</th><th>Want</th><th>Seen</th><th></th></tr></thead><tbody>{["M1", "M2", "M3", "M4"].map(k => { const c = sim.motors[k] || {}, o = d.obs[k];
          return <tr key={k}><td><b>{k}</b> <small>{POSN[MPOS[k]]}</small></td><td>{c.pin != null ? "GPIO" + c.pin : "–"}</td><td>{EXP_DIR[k]}</td><td>{o ? <span className={o === EXP_DIR[k] ? "db-good" : "db-bad"}>{o}</span> : "–"}</td>
            <td><button className="db-btn sm" disabled={!(sim.powered && d.bat === "on")} onClick={() => act({ type: "spin", out: k })}>Spin 10 %</button>{bl && <label className="db-chk"><input type="checkbox" checked={!!d.rev[k]} onChange={e => act({ type: "rev", out: k, v: e.target.checked })} /> reversed</label>}</td></tr>; })}</tbody></table>
        <p className="db-hint">{bl ? <>Wrong way? Tick <b>reversed</b> (the BLHeli_S motor direction setting) and spin it again. Do not swap the plugs.</> : "Wrong way? Switch the battery off, desolder the two motor leads with the Desolder tool and solder them the other way round."}</p></>}
      {tab === "inspect" && (issues.length ? <div className="db-iss">{issues.map((i, n) => <div key={n} className={"db-issue " + i.s}><span>{i.s === "e" ? "ERROR" : "WARN"}</span><div>{i.t}<small>{i.d}</small></div></div>)}</div> : <p className="db-small">No problems found on this bench.</p>)}
      {tab === "part" && <><h2>{part.name}</h2><p className="db-small">{part.info}</p>
        {part.pins.length > 0 && <table className="db-table"><thead><tr><th>Pin</th><th>Net</th></tr></thead><tbody>{part.pins.map(p => { const gid = part.id + "." + p[0], pi = dPinInfo(gid), others = dAllPins().filter(x => x !== gid && sim.N(x) === sim.N(gid) && x.split(".")[0] !== part.id).map(x => dPinInfo(x).label);
          return <tr key={gid}><td><b>{p[1]}</b>{pi.desc && <small> {pi.desc}</small>}</td><td>{others.length ? others.slice(0, 4).join(", ") : <span className="db-muted">not connected</span>}</td></tr>; })}</tbody></table>}
        {d.burnt[part.id] && <button className="db-btn danger" onClick={() => act({ type: "replace", id: part.id })}>Replace the damaged {part.short} (−30)</button>}</>}
    </aside>
    <nav className="db-tabs" aria-label="Electrical panes">{[["rail", "Missions"], ["center", "Bench"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
