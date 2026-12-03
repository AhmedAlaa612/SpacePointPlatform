/* Phase 3 · Mechanical for the ESP32 micro, in React: the PCB from the PCB phase is the airframe. Inspect it, press the
   motors into the arm holders (CW/CCW), solder the leads, hang and balance the 1S pack, fit props A/B, preflight.
   Model: engine/micro/micro.js. The board in 3D is the student's own (engine/pcb/model.js pcbBuild3D). */
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { G3D, GEO, TX, MAT, norm, grp, grpChild, grpUpdate, gAdd, gBox, gCyl, gTube, texOnce, buildProp } from "../engine/render3d.js";
import * as P from "../engine/pcb/model.js";
import { UCORN, USTEPS, UPRE, microFresh, microAct, uCG, uCur } from "../engine/micro/micro.js";
import { POSN, OUT_POS } from "../engine/elec.js";
import { EXP_DIR } from "../engine/quad.js";
import { useToasts } from "../components/Toasts.jsx";

function build(g, m, pcb, diy) {
  g.remove(() => true);
  g.add({ geo: GEO.plane(3000, 3000), pos: [0, -0.5, 0], color: "#24404a", tex: texOnce(g, "umat", () => TX.mat(5, "#2c4a55")), texTop: true, uvScale: [6, 6], rough: 0.85, noShadow: true });
  const lift = m.bat ? 7 : 2, G = grp([0, lift, 0], 0, 1);
  try { P.pcbUse("br", JSON.parse(JSON.stringify(pcb || P.pcbFreshFor("br"))), diy || null); P.pcbBuild3D(g, G, { useRef: true }); } catch (e) { console.warn(e); }
  for (const it of g.meshes) if (it.group === G) it.pick = { part: "pcb" };
  for (const [k, [sx, sz]] of Object.entries(UCORN)) { const x = 32 * sx, z = 32 * sz, mt = m.motors[k];
    if (mt) { gCyl(g, G, 4.6, 9, [x, -4, z], { color: "#1b1c20", rough: 0.6 }, { seg: 20 }); gCyl(g, G, 3.6, 16, [x, -3, z], MAT.steel, { seg: 20, pick: { corner: k } }); gCyl(g, G, 0.5, 4, [x, 13, z], MAT.steel, { seg: 8 });
      const cols = mt === "CW" ? ["#d0262f", "#2f6fe0"] : ["#eceef2", "#1c1d21"]; if (m.leads[k]) cols.forEach((c, i) => gTube(g, G, [[x - sx * 3, 2, z - sz * 1], [x - sx * 5, 4, z - sz * (3 + i)], [x - sx * 3.5, 1.7, z - sz * (3.5 + i * 0.4)]], 0.5, { color: c, rough: 0.4 }));
      const pr = m.props[k]; if (pr) { const GP = grpChild(G, [x, 14, z], 0); GP.s = 0.6; grpUpdate(GP); buildProp(g, GP, pr === "CW"); } }
    else gAdd(g, G, { geo: GEO.cyl(5, 5, 6, 20), pos: [x, -2, z], color: "#a880ff", alpha: 0.35, noShadow: true, pick: { corner: k } }); }
  if (m.bat) { gBox(g, G, 30, 7, 13, [0, -8, m.batY], { color: "#2b3440", rough: 0.5, clear: 0.3 }, { r: 2, bev: 0.8, pick: { part: "bat" } }); if (m.strap) gBox(g, G, 4, 9.4, 15, [0, -9, m.batY], { color: "#111318", rough: 0.8 }, { r: 0.6, bev: 0.2 }); }
  for (const [x, z] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) gCyl(g, G, 1.4, m.bat ? 7 : 2, [x, -(m.bat ? 7 : 2), z], { color: "#e8e8e2", rough: 0.6 }, { seg: 10 });
  g.dirty = true; g.shDirty = true;
}

export default function Micro({ state, dispatch }) {
  const notify = useToasts(), m = state.micro?.br || microFresh(), cur = uCur(m), host = useRef(null), G = useRef(null), live = useRef({});
  const [sel, setSel] = useState("CW"), [lead, setLead] = useState("+"), [pane, setPane] = useState("center");
  const act = a => { const r = microAct(m, a); r.msgs.forEach(x => notify(x.t, x.k, x.ms)); r.penalties.forEach(x => dispatch({ type: "penalty", pts: x.p, why: x.why }));
    for (const s of USTEPS) if (s.done(r.m)) dispatch({ type: "award", key: "u_" + s.id, pts: 40, why: "Micro assembly: " + s.t }); dispatch({ type: "micro", m: r.m }); };
  live.current = { act, sel, lead };
  useEffect(() => { const cv = document.createElement("canvas"); host.current.prepend(cv); let g;
    try { g = new G3D(cv, { bg: "#0b0f15", onClick: ev => { const hit = g.pickAt(ev.clientX, ev.clientY), L = live.current; if (hit?.part === "pcb") L.act({ type: "inspect" }); if (hit?.corner) L.act({ type: "corner", k: hit.corner, sel: L.sel, lead: L.lead }); } }); g.cam.near = 1; }
    catch (e) { cv.remove(); host.current.dataset.error = "3D is not available in this browser."; return; }
    Object.assign(g.env, { sky: [0.42, 0.45, 0.53], gnd: [0.10, 0.09, 0.085], sun: 3.8, light: norm([-0.48, 0.7, 0.52]), fog: "#0b0f15", fogD: 1 / 1200, bgTop: "#1b2431", bgBot: "#06080b" }); g.shadow = { c: [0, 10, 0], r: 120 };
    Object.assign(g.cam, { target: [0, 6, 0], theta: -0.55, phi: 0.85, dist: 230 }); G.current = g; requestAnimationFrame(() => g.resize());
    return () => { g.destroy(); cv.remove(); G.current = null; }; }, []);
  useEffect(() => { if (G.current) build(G.current, m, state.pcb?.br, state.diy?.br); }, [m, state.pcb?.br, state.diy?.br]);
  const cg = uCG(m), all = USTEPS.every(s => s.done(m));
  return <div className="db-main db-mech db-micro" data-pane={pane}>
    <nav className="db-rail" aria-label="Assembly steps">
      <h3>ESP32 micro <small>the PCB is the frame</small></h3>
      <ol className="db-list">{USTEPS.map(s => { const d = s.done(m); return <li key={s.id}><button aria-current={s === cur}><span className={"db-ck" + (d ? " ok" : "")}>{d ? <Check size={12} /> : s.n}</span><span><b>{s.t}</b></span></button></li>; })}</ol>
      {(cur.id === "motors" || cur.id === "props") && <><h3>{cur.id === "motors" ? "Motor" : "Propeller"} in hand</h3><div className="db-seg sm">{["CW", "CCW"].map(x => <button key={x} aria-pressed={sel === x} onClick={() => setSel(x)}>{cur.id === "motors" ? (x === "CW" ? "CW · red/blue" : "CCW · white/black") : (x === "CW" ? "A · CW" : "B · CCW")}</button>)}</div><p className="db-small">Then click an arm tip.</p>
        <div className="db-tray">{Object.keys(UCORN).map(k => <div className="db-titem" key={k}><span>{k} · {POSN[OUT_POS[k]]} · wants {EXP_DIR[k]}</span><button className="db-btn sm" onClick={() => act({ type: "corner", k, sel, lead })}>Fit here</button></div>)}</div></>}
      {cur.id === "leads" && <><h3>Lead to the square + pad</h3><div className="db-seg sm"><button aria-pressed={lead === "+"} onClick={() => setLead("+")}>red / white</button><button aria-pressed={lead === "-"} onClick={() => setLead("-")}>blue / black</button></div><p className="db-small">Then click a motor.</p>
        <div className="db-tray">{Object.keys(UCORN).map(k => <div className="db-titem" key={k}><span>{k} · {POSN[OUT_POS[k]]}</span><button className="db-btn sm" onClick={() => act({ type: "corner", k, sel, lead })}>Solder</button></div>)}</div></>}
      {cur.id === "bat" && <><h3>Battery</h3><div className="db-row"><button className="db-btn sm" disabled={m.bat} onClick={() => act({ type: "bat" })}>{m.bat ? "on the frame" : "Hang the 1S pack"}</button><button className="db-btn sm" disabled={!m.bat || m.strap} onClick={() => act({ type: "strap" })}>{m.strap ? "strapped" : "Strap it"}</button></div>
        {m.bat && <label className="db-rng">fore ↔ aft <input type="range" min="-10" max="10" step="0.5" value={m.batY} onChange={e => act({ type: "batY", v: +e.target.value })} /> <b>{m.batY} mm</b></label>}</>}
      {cur.id === "inspect" && <div className="db-row"><button className="db-btn sm" onClick={() => act({ type: "inspect" })}>Inspect the board</button></div>}
    </nav>
    <div className="db-center db-stage"><div className="db-3d db-bench" ref={host} /><div className="db-hintbar"><b>{cur.t}</b> · drag to orbit, wheel to zoom.</div></div>
    <aside className="db-note" aria-label="Assembly notebook">
      <p className="db-eyebrow">Step {cur.n} · ESP32 micro</p><h2>{cur.t}</h2><p className="db-small">{cur.d}</p>
      {(cur.id === "bat" || m.bat) && <table className="db-table"><thead><tr><th>Item</th><th>g</th><th>y mm</th></tr></thead><tbody>{cg.items.map(i => <tr key={i[0]}><td>{i[0]}</td><td>{i[1].toFixed(1)}</td><td>{i[3].toFixed(1)}</td></tr>)}
        <tr><td><b>Total · CG</b></td><td><b>{cg.M.toFixed(1)}</b></td><td><b className={Math.abs(cg.y) <= 1.5 ? "db-good" : "db-bad"}>{cg.y.toFixed(2)}</b></td></tr></tbody></table>}
      {cur.id === "pre" && UPRE.map(([k, t]) => <label key={k} className="db-chk"><input type="checkbox" checked={!!m.pre[k]} onChange={e => act({ type: "pre", k, v: e.target.checked })} /> {t}</label>)}
      {!state.pcb?.br?.exported && <p className="db-hint">The frame shown is {state.pcb?.br && Object.keys(state.pcb.br.parts || {}).length ? "your PCB" : "the reference layout"}. Finish the PCB phase to fly the board you designed.</p>}
      {all && <p className="db-hint ok"><b>Airframe ready.</b> Next: <button className="db-btn sm primary" onClick={() => dispatch({ type: "phase", phase: "soft" })}>Software →</button></p>}
    </aside>
    <nav className="db-tabs" aria-label="Mechanical panes">{[["rail", "Steps"], ["center", "Frame"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
