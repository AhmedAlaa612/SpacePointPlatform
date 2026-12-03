/* Phase 1 · Electrical (CrazyF411 AIO report build), in React: missions and tools on the left, the 3D bench and the
   multimeter in the centre, the notebook (Mission · Motor test · Inspect · Part) on the right. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import ElecView3D from "../components/ElecView3D.jsx";
import Multimeter, { MeterIcon } from "../components/Multimeter.jsx";
import { useToasts } from "../components/Toasts.jsx";
import { EXP_DIR } from "../engine/quad.js";
import { EMISSIONS, EFAULTS, MOTORS, PLUGS, SOCKS, POSN, OUT_POS, PARTS_INFO, WIRE_COLORS, elecFresh, elecAct, simulate, measure, inspect, missionSteps, missionOf, stepDone, faultDone } from "../engine/elec.js";

const TOOLS = [["select", "Hand", "S"], ["wire", "Solder", "W"], ["probe", "Probe", "P"], ["cut", "Desolder", "X"]];
let actx = null; function tone(kind) { try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); const f = { beep: 2600, solder: 1800, click: 1200, warn: 400, bang: 180 }[kind]; if (!f) return;
  const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; o.type = "square"; g.gain.value = 0.035; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + ({ beep: 0.16, bang: 0.5, warn: 0.3 }[kind] || 0.04)); } catch (e) {} }

function MotorTest({ e, sim, ui, setUi, act, view }) {
  const ready = sim.powered && sim.via === "direct"; const [sel, setSel] = useState({}); const camRef = useRef(null);
  const spin = out => { if (ui.testOut === out) return setUi(u => ({ ...u, testOut: null, running: {} }));
    const running = {}; for (const x of sim.motors[out] || []) running[x.motor] = x.full ? x.dir : Math.random() < 0.5 ? "CW" : "CCW"; setUi(u => ({ ...u, testOut: out, running })); };
  const showCam = () => { act({ type: "camSeen" }); requestAnimationFrame(() => { const c = camRef.current, src = view.current?.snapshot(); if (!c || !src) return; const x = c.getContext("2d");
    try { x.drawImage(src, 0, 0, src.width, src.height, 0, 0, 320, 240); } catch (err) {} x.fillStyle = "rgba(0,0,0,.5)"; x.fillRect(0, 0, 320, 22); x.fillStyle = "#fff"; x.font = "12px ui-monospace, monospace"; x.fillText("OV2640 · 320×240 · LIVE", 8, 15); }); };
  return <>
    <p className="db-small">The instructor test from the manual. Spin one output at a time at very low power. <b>Only the expected motor may turn.</b> Wrong motor: stop and check the plug labels. Wrong direction: tick <b>reversed</b> for that output (an ESC setting) and test again.</p>
    <label className="db-chk"><input type="checkbox" checked={e.propsOff} onChange={ev => { act({ type: "propsOff", v: ev.target.checked }); if (!ev.target.checked) setUi(u => ({ ...u, testOut: null, running: {} })); }} /> Propellers are removed</label>
    {!sim.powered ? <p className="db-hint">The AIO is not powered. Connect the battery straight to BATTERY XT30 (after the first power-up has passed).</p>
      : sim.via === "ss" ? <p className="db-hint">The smoke stopper is still in line: it limits the current, so the motors would only twitch. Remove it for the motor test.</p> : null}
    <table className="db-table db-mt"><tbody>{["M1", "M2", "M3", "M4"].map(m => { const o = e.obs[m], run = ui.testOut === m; return <tr key={m}>
      <td><b>{m}</b><br /><small>{POSN[OUT_POS[m]]} · {EXP_DIR[m]}</small></td>
      <td><button className={"db-btn sm" + (run ? " primary" : "")} disabled={!(ready && e.propsOff)} onClick={() => spin(m)}>{run ? "Stop" : "Spin 8%"}</button></td>
      <td>{run ? <div className="db-col"><select value={sel[m]?.pos || ""} onChange={ev => setSel(s => ({ ...s, [m]: { ...s[m], pos: ev.target.value } }))} aria-label="Which motor turned?"><option value="">Which motor turned?</option>{Object.keys(MOTORS).map(k => <option key={k} value={k}>{POSN[k]}</option>)}<option value="none">none / stutters</option></select>
          <select value={sel[m]?.dir || ""} onChange={ev => setSel(s => ({ ...s, [m]: { ...s[m], dir: ev.target.value } }))} aria-label="Which way?"><option value="">Which way?</option><option>CW</option><option>CCW</option></select>
          <button className="db-btn sm" onClick={() => { const v = sel[m] || {}; if (!v.pos || (!v.dir && v.pos !== "none")) return act({ type: "_say", text: "Choose the motor and the direction you saw." }); act({ type: "observe", out: m, pos: v.pos, dir: v.dir }); setUi(u => ({ ...u, testOut: null, running: {} })); }}>Record</button></div>
        : o ? <><span className={"db-pf " + (o.ok ? "p" : "f")}>{o.ok ? "OK" : "CHECK"}</span> <small>{o.posTxt}</small></> : null}</td>
      <td title="ESC direction reversed"><label className="db-chk inline"><input type="checkbox" checked={!!e.rev[m]} onChange={ev => act({ type: "rev", out: m, v: ev.target.checked })} /> rev.</label></td></tr>; })}</tbody></table>
    <svg className="db-quadx" viewBox="0 0 200 150" role="img" aria-label="Betaflight Quad X, props in: M4 front left CW, M2 front right CCW, M3 rear left CCW, M1 rear right CW">
      {[["M4", 40, 30, "CW"], ["M2", 160, 30, "CCW"], ["M3", 40, 120, "CCW"], ["M1", 160, 120, "CW"]].map(([m, x, y, d]) => <g key={m}><circle cx={x} cy={y} r="24" fill="none" stroke={d === "CW" ? "#e86a2b" : "#2b8ae8"} strokeWidth="3" /><text x={x} y={y + 4} textAnchor="middle" fontSize="12" fill="currentColor">{m}</text><text x={x} y={y + 38} textAnchor="middle" fontSize="9" fill="#7f8aa3">{d}</text></g>)}
      <path d="M60 45L140 105M140 45L60 105" stroke="#7f8aa3" strokeOpacity=".5" strokeWidth="5" /><path d="M100 18l-8 12h16z" fill="#a880ff" /></svg>
    <h3>Camera</h3><div className="db-row"><button className="db-btn sm" disabled={sim.cam !== "ok"} onClick={showCam}>Show camera view</button><small className="db-muted">{sim.cam === "ok" ? "Camera powered from 5 V." : "Camera not powered."}</small></div>
    {e.camSeen && <canvas ref={camRef} width="320" height="240" className="db-camimg" />}
  </>;
}

export default function Electrical({ state, dispatch }) {
  const notify = useToasts(); const e = state.elec || null; const view = useRef(null);
  const [ui, setUi] = useState({ pending: null, hover: null, selPlug: null, selWire: null, testOut: null, running: {} });
  const [tab, setTab] = useState("mission"), [pane, setPane] = useState("center"), [meterOpen, setMeterOpen] = useState(false), [part, setPart] = useState("aio"), [armReset, setArmReset] = useState(false);
  const undo = useRef([]);
  useEffect(() => { if (!e) dispatch({ type: "elec", e: elecFresh() }); }, [e, dispatch]);
  const sim = useMemo(() => e ? simulate(e) : null, [e]);
  const act = useCallback(a => { if (!e) return; if (a.type === "_say") return notify(a.text, "info");
    if (a.type === "solder" || a.type === "cut") undo.current.push(e.wires);
    const r = elecAct(e, a); r.msgs.forEach(m => notify(m.text, m.kind, m.kind === "err" ? 6500 : 3400)); r.penalties.forEach(([pts, why]) => dispatch({ type: "penalty", pts, why })); if (r.sound) tone(r.sound);
    const s = simulate(r.e); const ne = r.e;
    for (const m of EMISSIONS) { const steps = missionSteps(m, ne, s); if (m.id === "fault" && !ne.faults.length) continue;
      for (const st of steps) if (stepDone(st, ne, s)) dispatch({ type: "award", key: "es_" + st.id, pts: 20, why: "Step: " + st.t });
      if (steps.length && steps.every(st => stepDone(st, ne, s)) && !ne.completed[m.id]) { ne.completed = { ...ne.completed, [m.id]: true }; dispatch({ type: "award", key: "e_" + m.id, pts: 100, why: "Electrical mission done: " + m.title }); notify(`${m.title} complete. +100`, "ok", 3600); } }
    if (a.type === "tool") { setUi(u => ({ ...u, pending: null, selPlug: null })); if (a.tool === "probe") setMeterOpen(true); }
    dispatch({ type: "elec", e: ne }); }, [e, dispatch, notify]);

  const onHit = useCallback(hit => { if (!e) return; const t = e.tool;
    if (hit?.plug) { if (e.mates[hit.plug]) { setUi(u => ({ ...u, selPlug: null })); return act({ type: "unplug", pid: hit.plug }); }
      if (hit.plug === "bat" && !e.wires.length) notify("Nothing to power yet: prepare the harness first.");
      return setUi(u => ({ ...u, selPlug: u.selPlug === hit.plug ? null : hit.plug })); }
    if (hit?.sock && (ui.selPlug || t === "select")) { if (!ui.selPlug) return; const pid = ui.selPlug; setUi(u => ({ ...u, selPlug: null })); return act({ type: "mate", pid, sid: hit.sock }); }
    if (hit?.pin) { const id = hit.pin;
      if (t === "probe") return act({ type: "probe", id });
      if (t === "wire") { if (!ui.pending) return setUi(u => ({ ...u, pending: id })); if (ui.pending === id) return setUi(u => ({ ...u, pending: null })); const a = ui.pending; setUi(u => ({ ...u, pending: null })); return act({ type: "solder", a, b: id }); } }
    if (hit?.wire) { if (t === "cut") return act({ type: "cut", id: hit.wire }); return setUi(u => ({ ...u, selWire: u.selWire === hit.wire ? null : hit.wire })); }
    if (hit?.part) { act({ type: "identify", part: hit.part }); setPart(PARTS_INFO[hit.part] ? hit.part : "aio"); setTab("part"); return; }
    if (ui.selPlug) setUi(u => ({ ...u, selPlug: null })); }, [e, ui, act, notify]);

  useEffect(() => { const k = ev => { if (ev.target.closest && ev.target.closest("input,textarea,select") || ev.ctrlKey || ev.metaKey) return; const key = ev.key.toLowerCase();
      const tool = { s: "select", w: "wire", p: "probe", x: "cut" }[key]; if (tool) return act({ type: "tool", tool });
      if (key === "escape") setUi(u => ({ ...u, pending: null, selPlug: null }));
      if ((key === "delete" || key === "backspace") && ui.selWire) { act({ type: "cut", id: ui.selWire }); setUi(u => ({ ...u, selWire: null })); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [act, ui.selWire]);

  if (!e || !sim) return <div className="db-main" />;
  const M = missionOf(e), steps = missionSteps(M, e, sim), first = steps.findIndex(st => !stepDone(st, e, sim));
  const hunt = e.mission === "fault" && e.faults.length && !e.faults.every(f => faultDone(f, e, sim));
  const issues = hunt ? [] : inspect(e, sim), nErr = issues.filter(i => i.s === "e").length, nWarn = issues.length - nErr;
  const reading = measure(e, sim); const lbl = id => id ? (view.current?.pinLabel(id) || id) : null;
  const hint = ui.selPlug ? <><b>Plug:</b> click the socket for {PLUGS[ui.selPlug].label}.</> : e.tool === "wire" ? <><b>Solder:</b> click a lead end, then the AIO pad it goes to. Colour: <b>{e.color}</b>.</>
    : e.tool === "probe" ? <><b>Probe:</b> click a pad or lead end. First click = red probe, second = black.</> : e.tool === "cut" ? <><b>Desolder:</b> click a wire to remove it.</> : <><b>Hand:</b> click a part to read about it, or a plug to connect it.</>;

  return <div className="db-main db-elec" data-pane={pane}>
    <nav className="db-rail" aria-label="Missions and tools">
      <h3>Missions <small>Task 10</small></h3>
      <ol className="db-list">{EMISSIONS.map(m => { const st = missionSteps(m, e, sim), d = st.filter(x => stepDone(x, e, sim)).length, done = !!e.completed[m.id];
        return <li key={m.id}><button aria-current={e.mission === m.id} onClick={() => { act({ type: "mission", id: m.id }); setTab("mission"); }}>
          <span className={"db-ck" + (done ? " ok" : "")}>{done ? <Check size={12} /> : m.n}</span><span><b>{m.title}</b><small>{m.short}</small></span><small className="db-cnt">{done ? "done" : `${d}/${st.length}`}</small></button></li>; })}</ol>
      <h3>Tools</h3><div className="db-tools" role="toolbar" aria-label="Bench tools">{TOOLS.map(([id, n, k]) => <button key={id} aria-pressed={e.tool === id} onClick={() => act({ type: "tool", tool: id })}>{n}<kbd>{k}</kbd></button>)}</div>
      <h3>Wire colour</h3><div className="db-swatches">{WIRE_COLORS.map(([id, hex, l]) => <button key={id} aria-pressed={e.color === id} onClick={() => act({ type: "color", color: id })}><i style={{ background: hex }} />{l}</button>)}</div>
      <h3>Bench</h3><div className="db-row">
        <button className="db-btn sm" disabled={!undo.current.length} onClick={() => { const w = undo.current.pop(); if (w) act({ type: "wires", wires: w }); }}>Undo</button>
        <button className="db-btn sm" onClick={() => act({ type: "harness" })}>Load prepared harness</button>
        <button className="db-btn sm danger" onClick={() => { if (!armReset) { setArmReset(true); setTimeout(() => setArmReset(false), 3000); return; } setArmReset(false); undo.current = []; setUi(u => ({ ...u, testOut: null, running: {}, pending: null, selPlug: null })); act({ type: "reset" }); }}>{armReset ? "Click again to reset" : "Reset bench"}</button></div>
      <p className="db-hint"><b>Safety:</b> propellers stay off on the bench. The first power-up always goes through the smoke stopper.</p>
    </nav>
    <div className="db-center db-stage">
      <ElecView3D ref={view} e={e} sim={sim} ui={ui} onHit={onHit} onHover={id => setUi(u => u.hover === id ? u : { ...u, hover: id })} />
      <div className="db-hintbar">{hint}</div>
      <div className="db-stagectl"><button aria-label="Zoom in" onClick={() => view.current?.zoom(0.8)}>+</button><button aria-label="Zoom out" onClick={() => view.current?.zoom(1.25)}>−</button>
        <button aria-label="Fit the bench" onClick={() => view.current?.camera("iso")}>FIT</button><button aria-label="Top view" onClick={() => view.current?.camera("top")}>TOP</button>
        <button className="db-meterbtn" aria-label="Multimeter" aria-pressed={meterOpen} title={meterOpen ? "Hide the multimeter" : "Show the multimeter"} onClick={() => setMeterOpen(o => !o)}><MeterIcon /></button></div>
      <div className="db-dock" role="toolbar" aria-label="Bench tools">{TOOLS.map(([id, n]) => <button key={id} aria-pressed={e.tool === id} onClick={() => act({ type: "tool", tool: id })}>{n}</button>)}</div>
      <Multimeter open={meterOpen} onClose={() => setMeterOpen(false)} reading={reading} mode={e.meter || "v"} onMode={m => act({ type: "meter", mode: m })} onClear={() => act({ type: "clearProbe" })} red={lbl(e.probe?.r)} black={lbl(e.probe?.b)} />
    </div>
    <aside className="db-note" aria-label="Engineering notebook">
      <div className="db-tabbar" role="tablist">{[["mission", "Mission"], ["motors", "Motor test"], ["inspect", "Inspect"], ["part", "Part"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{n}{k === "inspect" && (nErr || nWarn) ? <span className={"db-dot " + (nErr ? "e" : "w")}>{nErr || nWarn}</span> : null}</button>)}</div>
      {tab === "mission" && <><p className="db-eyebrow">Mission {M.n} · {M.short}</p><h2>{M.title}</h2><p className="db-small">{M.brief}</p>
        <ol className="db-steps">{steps.map((st, i) => { const d = stepDone(st, e, sim); return <li key={st.id} data-done={d} data-active={i === first}><span className="db-ck">{d ? <Check size={12} /> : i + 1}</span><span>{st.t} <small>{st.ref}</small>{i === first && st.d ? <span className="db-dd">{st.d}</span> : null}</span></li>; })}</ol>
        {M.id === "power" && e.mates.bat && <div className="db-row"><button className="db-btn sm" onClick={() => act({ type: "unplug", pid: "bat" })}>Unplug the battery</button></div>}
        {M.id === "fault" && <div className="db-row"><button className={"db-btn sm" + (e.faults.length ? "" : " primary")} onClick={() => { setUi(u => ({ ...u, testOut: null, running: {} })); act({ type: "faultHunt" }); }}>{e.faults.length ? "New fault hunt" : "Start fault hunt"}</button></div>}
        <h3>Plugs</h3><div className="db-tray">{Object.entries(PLUGS).map(([pid, P]) => <div className="db-titem" key={pid}><span>{P.label}</span>{e.mates[pid] ? <button className="db-btn sm" onClick={() => act({ type: "unplug", pid })}>in {SOCKS[e.mates[pid]].label} · unplug</button>
          : <select aria-label={`Plug ${P.label} into`} value="" onChange={ev => ev.target.value && act({ type: "mate", pid, sid: ev.target.value })}><option value="">Plug into…</option>{Object.entries(SOCKS).filter(([, S]) => S.type === P.type).map(([sid, S]) => <option key={sid} value={sid}>{S.label}</option>)}</select>}</div>)}</div></>}
      {tab === "motors" && <MotorTest e={e} sim={sim} ui={ui} setUi={setUi} act={act} view={view} />}
      {tab === "inspect" && (hunt ? <p className="db-small">The automatic inspection is switched off during the fault hunt. Find the faults the way a technician would: the meter, a close look at the joints and the motor test.</p>
        : issues.length ? <div className="db-iss">{issues.map((i, n) => <div key={n} className={"db-issue " + i.s}><span>{i.s === "e" ? "ERROR" : "WARN"}</span><div>{i.t}<small>{i.d}</small></div></div>)}</div>
        : <p className="db-small">No problems found. Every wire follows the colour code and no rail is shorted.</p>)}
      {tab === "part" && <><h2>{PARTS_INFO[part].n}</h2><p className="db-small">{PARTS_INFO[part].d}</p>
        {e.burnt[part] && <><p><span className="db-pf f">DAMAGED</span></p><button className="db-btn sm danger" onClick={() => act({ type: "replace", part })}>Replace with a spare (−50)</button></>}
        <p className="db-hint">Specifications from the SpacePoint quadcopter report, Table 19 and Table 25.</p></>}
      {e.mission === "fault" && e.faults.length > 0 && e.faults.every(f => faultDone(f, e, sim)) && <p className="db-hint">All three faults fixed: {e.faults.map(f => EFAULTS[f].t).join("; ")}.</p>}
    </aside>
    <nav className="db-tabs" aria-label="Electrical panes">{[["rail", "Missions"], ["center", "Bench"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
