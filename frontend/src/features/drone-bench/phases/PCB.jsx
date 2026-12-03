/* Phase 2 · PCB, in React: schematic from the bench wiring with ERC, board outline and IPC-2221 rules, placement,
   two-layer routing with vias, autoroute, pours, DRC against JLCPCB rules, 3D preview, Gerber/drill/BOM/CPL export.
   Model and renderers: engine/pcb/model.js (the board is drawn on the canvas React owns, PV.cv). */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Check } from "lucide-react";
import * as P from "../engine/pcb/model.js";
import { G3D, GEO, norm, grp } from "../engine/render3d.js";
import { KITS } from "../engine/kits.js";
import { makeZip } from "../engine/soft/zip.js";
import { saveFile } from "../util/download.js";
import { useToasts } from "../components/Toasts.jsx";

const VIEW_OF = { sch: "sch", rules: "brd", place: "brd", route: "brd", pour: "brd", fab: "3d" };
const TOOLS = [["move", "Move", "M"], ["route", "Route", "T"], ["del", "Delete", "D"]];
const PV = P.PV;
const strip = s => String(s).replace(/<[^>]+>/g, "");

function Issues({ list }) { return <ul className="db-isslist">{list.map((e, i) => <li key={i} className={e.sev}><b>{e.t}</b></li>)}</ul>; }

function RulesForm({ p, changed }) {
  const r = p.rules, nets = Object.keys(P.pcbDesign().nets).map(n => ({ n, I: P.pcbNetMaxI(n) })).sort((a, b) => b.I - a.I).slice(0, 8);
  const sel = (k, opts, fmt) => <select value={r[k]} onChange={e => { r[k] = +e.target.value; if (k === "sigW") r.minW = Math.min(0.15, +e.target.value); changed(); }}>{opts.map(v => <option key={v} value={v}>{fmt(v)}</option>)}</select>;
  return <>
    <div className="db-rulesf"><label>Copper {sel("oz", [1, 2], v => v === 1 ? "1 oz (35 µm)" : "2 oz (70 µm)")}</label><label>Temperature rise {sel("dT", [10, 20, 30], v => `ΔT ${v} °C`)}</label>
      <label>Clearance {sel("clr", [0.15, 0.2, 0.25], v => `${v} mm`)}</label><label>Signal track {sel("sigW", [0.15, 0.2, 0.25], v => `${v} mm`)}</label></div>
    <table className="db-table"><thead><tr><th>Net</th><th>Current</th><th>IPC-2221 width</th></tr></thead><tbody>{nets.map(x => <tr key={x.n}><td style={{ color: P.NETCOL(x.n) }}><b>{x.n}</b></td><td>{x.I.toFixed(2)} A</td><td>{P.pcbNeedW(x.I).toFixed(2)} mm{p.pour.F === x.n || p.pour.B === x.n ? " (pour)" : ""}</td></tr>)}</tbody></table>
    <p className="db-hint"><b>IPC-2221, outer layer:</b> I = 0.048 · ΔT<sup>0.44</sup> · A<sup>0.725</sup> (A in mil²). Width = A ÷ copper thickness. Twice the copper, half the width.</p>
    <table className="db-table"><thead><tr><th>JLCPCB 2-layer</th><th>minimum</th><th>you use</th></tr></thead><tbody>
      <tr><td>Track width</td><td>{P.JLC.minW} mm</td><td>{r.minW} mm</td></tr><tr><td>Clearance</td><td>{P.JLC.minClr} mm</td><td>{r.clr} mm</td></tr>
      <tr><td>Via drill / pad</td><td>{P.JLC.viaDrill} / {(P.JLC.viaDia - 0.1).toFixed(2)} mm</td><td>{P.JLC.viaDrill} / {P.JLC.viaDia} mm</td></tr><tr><td>Copper to edge</td><td>{P.JLC.edge} mm</td><td>{r.edge} mm</td></tr><tr><td>Hole to hole</td><td>{P.JLC.holeHole} mm</td><td>{P.JLC.holeHole} mm</td></tr></tbody></table></>;
}

/* the board editor canvas: wheel zoom, pan, drag parts, route, delete (ported from pcbBindCanvas) */
function Board({ p, onChanged, notify }) {
  const cv = useRef(null);
  useEffect(() => { const c = cv.current; PV.cv = c; let pan = null;
    const pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const resize = () => { const r = c.getBoundingClientRect(); PV.W = r.width; PV.H = r.height; if (!PV.fitted) { PV.fitted = true; P.pcbFit(); } else P.pcbDraw(); };
    const wheel = e => { e.preventDefault(); const [sx, sy] = pos(e), [bx, by] = P.S2B(sx, sy), f = Math.exp(-e.deltaY * 0.0015); PV.z = Math.max(2, Math.min(160, PV.z * f)); const [ax, ay] = P.S2B(sx, sy); PV.cx += bx - ax; PV.cy += by - ay; P.pcbDraw(); };
    const down = e => { const [sx, sy] = pos(e), [bx, by] = P.S2B(sx, sy); PV.mx = bx; PV.my = by; const p = P.PC(); c.setPointerCapture(e.pointerId);
      if (e.button === 1 || e.button === 2) { if (e.button === 2 && PV.rt) { PV.rt = null; P.pcbDraw(); P.H.ui(); return; } pan = { sx, sy, cx: PV.cx, cy: PV.cy }; return; }
      const h = P.pcbHit(bx, by);
      if (p.tool === "move") { if (h && (h.k === "part" || h.k === "pad")) { const q = P.pcbDesign().pmap[h.ref], bin = P.pcbBin()[q.ref], px = q.placed ? q.x : bin[0], py = q.placed ? q.y : bin[1]; PV.drag = { ref: q.ref, ox: bx - px, oy: by - py, x: px, y: py, rot: q.rot, moved: false }; P.pcbDraw(); return; } pan = { sx, sy, cx: PV.cx, cy: PV.cy }; return; }
      if (p.tool === "del") { if (h && (h.k === "seg" || h.k === "via")) { P.pcbPush(); if (e.shiftKey) { p.tracks = p.tracks.filter(t => t.net !== h.net); p.vias = p.vias.filter(v => v.net !== h.net); } else if (h.k === "seg") p.tracks = p.tracks.filter(t => t.id !== h.id); else p.vias = p.vias.filter(v => v.id !== h.id); PV.hover = null; P.pcbChanged(); } else pan = { sx, sy, cx: PV.cx, cy: PV.cy }; return; }
      if (p.tool === "route") P.pcbRouteClick(bx, by, h); };
    const move = e => { const [sx, sy] = pos(e), [bx, by] = P.S2B(sx, sy); PV.mx = bx; PV.my = by;
      if (pan) { PV.cx = pan.cx - (sx - pan.sx) / PV.z; PV.cy = pan.cy - (sy - pan.sy) / PV.z; P.pcbDraw(); return; }
      if (PV.drag) { PV.drag.x = Math.round((bx - PV.drag.ox) / P.RG) * P.RG; PV.drag.y = Math.round((by - PV.drag.oy) / P.RG) * P.RG; PV.drag.moved = true; P.pcbDraw(); return; }
      const h = P.pcbHit(bx, by), key = h ? h.k + (h.ref || "") + (h.pad || "") + (h.id || "") : null; if (key !== PV.hoverKey) { PV.hoverKey = key; PV.hover = h; P.H.ui(); P.pcbDraw(); } else if (PV.rt) P.pcbDraw(); else P.H.ui("status"); };
    const up = () => { if (pan) { pan = null; return; } if (PV.drag) { const d = PV.drag; PV.drag = null; if (d.moved || !P.pcbDesign().pmap[d.ref].placed) { P.pcbPush(); P.PC().parts[d.ref] = { x: +d.x.toFixed(3), y: +d.y.toFixed(3), rot: d.rot }; P.pcbChanged(); } else P.pcbDraw(); } };
    const ctx = e => e.preventDefault();
    c.addEventListener("wheel", wheel, { passive: false }); c.addEventListener("pointerdown", down); c.addEventListener("pointermove", move); c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up); c.addEventListener("contextmenu", ctx);
    const ro = new ResizeObserver(resize); ro.observe(c); requestAnimationFrame(resize);
    return () => { ro.disconnect(); c.removeEventListener("wheel", wheel); c.removeEventListener("pointerdown", down); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up); c.removeEventListener("contextmenu", ctx); if (PV.cv === c) PV.cv = null; }; }, []);
  return <canvas ref={cv} className="db-pcv" />;
}
function Hint({ p }) { const h = PV.hover, t = p.tool;
  let s = t === "move" ? <><b>Move:</b> drag a part, <kbd>R</kbd> rotates it. Drag empty space to pan, wheel to zoom.</> : t === "route" ? (PV.rt ? <><b>Routing {PV.rt.net}</b> · {PV.rt.w.toFixed(2)} mm on {PV.rt.L}.Cu · click to add a corner, <kbd>V</kbd> via, click a {PV.rt.net} pad to finish, <kbd>Esc</kbd> stop.</> : <><b>Route:</b> click a pad to start a track.</>) : <><b>Delete:</b> click a track or via. Shift-click removes every track of that net.</>;
  let x = null; if (h && h.k === "pad") { const q = P.pcbDesign().pmap[h.ref]; x = `${h.ref}.${h.pad} ${P.pinName(q, h.pad)} · ${h.net || "no net"}${h.net ? ` · net ≤ ${P.pcbNetMaxI(h.net).toFixed(2)} A → ≥ ${P.pcbNeedW(P.pcbNetMaxI(h.net)).toFixed(2)} mm` : ""}`; }
  else if (h && h.k === "seg") { const c = P.pcbDrcNow()?.I?.[h.id]; x = `${h.net} track ${h.w.toFixed(2)} mm${c !== undefined ? ` · ${c.toFixed(2)} A` : ""}`; }
  else if (h && h.k === "part") { const q = P.pcbDesign().pmap[h.ref]; x = `${h.ref} ${q.val} · ${q.fpd.n}`; }
  return <div className="db-hintbar">{s}{x && <span className="db-hpin"> · {x}</span>}</div>; }
function Status({ p }) { const R = P.pcbRatsQ(), D = P.pcbDrcNow(), cur = D && D.rev === P.pcbRev();
  return <div className="db-pstat">{PV.mx.toFixed(2)}, {PV.my.toFixed(2)} mm · layer <b className={p.layer === "F" ? "lf" : "lb"}>{p.layer}.Cu</b> · <b>{R.unrouted}</b> unrouted{cur ? <> · DRC <b className={D.errs ? "db-bad" : "db-good"}>{D.errs} errors</b></> : " · DRC not run"}</div>; }
function Board3D({ kit, ver }) { const host = useRef(null), G = useRef(null);
  useEffect(() => { const cv = document.createElement("canvas"); host.current.appendChild(cv); let g; try { g = new G3D(cv, { bg: "#0b0f15" }); } catch (e) { host.current.dataset.error = "3D needs WebGL."; return; }
    Object.assign(g.env, { sky: [0.45, 0.48, 0.56], gnd: [0.1, 0.09, 0.085], sun: 3.6, light: norm([-0.4, 0.75, 0.5]), fog: "#0b0f15", fogD: 1 / 2000, bgTop: "#1b2431", bgBot: "#06080b" }); g.cam.near = 1; G.current = g;
    return () => { g.destroy(); cv.remove(); G.current = null; }; }, []);
  useEffect(() => { const g = G.current; if (!g) return; g.remove(() => true); g.add({ geo: GEO.plane(2000, 2000), pos: [0, -0.2, 0], color: "#24404a", rough: 0.85, noShadow: true }); P.pcbBuild3D(g, grp([0, 0, 0], 0, 1));
    const B = P.PCB_BOARD[kit]; g.shadow = { c: [0, 0, 0], r: B.w * 0.8 }; Object.assign(g.cam, { target: [0, 0, 0], theta: -0.5, phi: 0.9, dist: B.w * 2.6 }); g.resize(); g.dirty = true; g.shDirty = true; }, [kit, ver]);
  return <div ref={host} className="db-pv3d" />; }

export default function PCB({ state, dispatch }) {
  const notify = useToasts(), kit = state.kit, diy = kit === "bl" || kit === "br"; const [ver, bump] = useReducer(x => x + 1, 0);
  /* the working board for this build: mutable while editing, saved to the store after each change */
  const work = useRef({}); if (diy && !work.current[kit]) work.current[kit] = JSON.parse(JSON.stringify(state.pcb?.[kit] || P.pcbFreshFor(kit)));
  const p = diy ? work.current[kit] : P.pcbFreshFor("bl"); const d = state.diy?.[kit];
  if (diy) P.pcbUse(kit, p, d);
  const saveT = useRef(0); const save = useCallback(() => { clearTimeout(saveT.current); saveT.current = setTimeout(() => dispatch({ type: "pcb", kit, p: JSON.parse(JSON.stringify(p)) }), 250); }, [dispatch, kit, p]);
  const after = useCallback(() => { for (const s of P.PSTEPS) if (P.pcbStepDone(s)) dispatch({ type: "award", key: `p_${kit}_${s.id}`, pts: s.id === "fab" ? 0 : 80, why: `PCB: ${s.t}` }); save(); bump(); }, [dispatch, kit, save]);
  useEffect(() => { P.H.toast = (m, k, ms) => notify(strip(m), k === "err" ? "warn" : k, ms); P.H.log = (k, m) => dispatch({ type: "log", k, m }); P.H.changed = () => { P.pcbDraw(); after(); }; P.H.ui = () => bump(); }, [notify, dispatch, after]);
  useEffect(() => { PV.fitted = false; PV.undo = []; PV.rt = null; PV.hover = null; P.pcbResetDrc(); bump(); }, [kit]);
  const view = diy ? p.view || "sch" : "sch";
  const [tab, setTab] = useState("step"), [pane, setPane] = useState("center"), [routing, setRouting] = useState(false), [showDrc, setShowDrc] = useState(true);
  PV.showDrcEl = { checked: showDrc };
  useEffect(() => { if (view === "brd") P.pcbDraw(); }, [showDrc, view, ver]);
  const changed = full => P.pcbChanged(full);
  const setView = v => { p.view = v; if (v === "brd") PV.fitted = false; save(); bump(); };
  const setTool = t => { p.tool = t; PV.rt = null; save(); P.pcbDraw(); bump(); };

  /* keys: M T D tools, V via, L layer, R rotate, F fit, Esc stop, Ctrl+Z undo */
  useEffect(() => { const down = e => { if (!diy || e.target.closest && e.target.closest("input,textarea,select")) return; const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); const u = PV.undo.pop(); if (u) { Object.assign(p, JSON.parse(u)); PV.rt = null; changed(); } return; }
      if (e.ctrlKey || e.metaKey) return; if (k === "escape") { PV.rt = null; PV.drag = null; P.pcbDraw(); bump(); return; } if (p.view !== "brd") return;
      if (k === "m") setTool("move"); else if (k === "t") setTool("route"); else if (k === "d") setTool("del");
      else if (k === "v" && PV.rt) P.pcbViaHere(); else if (k === "l") { if (PV.rt) P.pcbViaHere(); else { p.layer = p.layer === "F" ? "B" : "F"; P.pcbDraw(); bump(); } }
      else if (k === "r") { if (PV.drag) { PV.drag.rot = (PV.drag.rot + 1) & 3; PV.drag.moved = true; P.pcbDraw(); } else if (PV.hover && (PV.hover.k === "part" || PV.hover.k === "pad") && P.pcbDesign().pmap[PV.hover.ref].placed) { const s = p.parts[PV.hover.ref]; P.pcbPush(); s.rot = (s.rot + 1) & 3; changed(); } }
      else if (k === "f") P.pcbFit(); };
    window.addEventListener("keydown", down); return () => window.removeEventListener("keydown", down); });

  const place = () => { P.pcbPush(); P.pcbAutoPlace(); PV.fitted = false; changed(true); if (p.view !== "brd") setView("brd"); else P.pcbFit(); notify("Reference placement loaded. Check it against the placement rules, move what you like.", "info", 3200); };
  const route = () => { if (P.pcbUnplaced().length) { notify("Place every part first.", "warn", 2600); return; } if (p.view !== "brd") setView("brd"); setRouting(true);
    setTimeout(() => { P.pcbPush(); const r = P.pcbAutoroute(); changed(); setRouting(false); const left = P.pcbRatsQ().unrouted; dispatch({ type: "log", k: left ? "warn" : "ok", m: `Autoroute: ${r.routed} connections in ${r.ms} ms, ${left} left` });
      notify(left ? `Autorouted ${r.routed} connections. ${left} could not be routed: move parts apart or route them by hand.` : `Autorouted ${r.routed} connections in ${(r.ms / 1000).toFixed(1)} s. Now check the result with DRC.`, left ? "warn" : "ok", 4200); }, 30); };
  const unroute = () => { if (!window.confirm("Remove every track and via? Placement stays. Ctrl+Z brings them back.")) return; P.pcbPush(); p.tracks = []; p.vias = []; changed(); };
  const drc = () => { P.pcbResetDrc(); const r = P.pcbDRCq(); P.pcbDraw(); if (tab === "step" && p.step !== "pour" && p.step !== "fab") setTab("drc"); dispatch({ type: "log", k: r.errs ? "warn" : "ok", m: `DRC: ${r.errs} errors, ${r.warns} warnings` });
    notify(r.errs ? `DRC: ${r.errs} errors, ${r.warns} warnings.` : `DRC clean: 0 errors, ${r.warns} warnings.`, r.errs ? "warn" : "ok", 3000); after(); };
  const exportFab = async () => { const r = P.pcbDRCq(); if (r.errs) { notify(`DRC shows ${r.errs} error${r.errs > 1 ? "s" : ""}. A board house would build exactly what you send: fix them first.`, "warn", 4500); setTab("drc"); return; }
    const { files, name } = P.pcbGerbers(); await saveFile(`${name}-gerbers.zip`, makeZip(files)); p.exported = true; dispatch({ type: "award", key: "pcb_fab_" + kit, pts: 150, why: `Exported Gerbers for ${name}` }); after(); };
  const goStep = id => { p.step = id; setTab("step"); setView(VIEW_OF[id]); setPane("center"); };
  const R = diy ? P.pcbRatsQ() : null, D0 = P.pcbDrcNow(), D = D0 && D0.rev === P.pcbRev() ? D0 : null;

  /* ---------- notebook ---------- */
  let note;
  if (!diy) note = <><h4>PCB design is for the DIY builds</h4><p className="db-small">The CrazyF411 AIO is a finished, mass-produced PCB: flight controller, four ESCs and the receiver on 32 × 28 mm. Choose one of the ESP32 builds to design your own board from your bench wiring.</p>
    <div className="db-row">{["bl", "br"].map(k => <button key={k} className="db-btn" onClick={() => dispatch({ type: "kit", kit: k })}>{KITS[k].name}</button>)}</div></>;
  else if (tab === "step") { const s = P.PSTEPS.find(x => x.id === p.step) || P.pcbCur(), done = P.pcbStepDone(s); let body = null;
    if (s.id === "sch") { const E = P.pcbERC(), bench = d && Object.keys(d.completed || {}).length >= 6;
      body = <><div className="db-seg sm">{[["bench", "My bench wiring"], ["ref", "Reference wiring"]].map(([k, t]) => <button key={k} aria-pressed={p.src === k} onClick={() => { p.src = k; P.pcbInvalidate(true); changed(true); }}>{t}</button>)}</div>
        {p.src === "bench" && !bench && <p className="db-hint err">Your bench is not finished yet, so some nets are missing. Finish it in Electrical, or design from the reference wiring.</p>}
        <h5>ERC · {E.filter(e => e.sev === "e").length} errors, {E.filter(e => e.sev === "w").length} warnings</h5>{E.length ? <Issues list={E} /> : <p className="db-hint ok">No electrical-rule errors.</p>}
        <p className="db-small">{Object.keys(P.pcbDesign().nets).length} nets, {P.pcbDesign().parts.length} parts. Open the Nets tab to see what joins what.</p>
        <button className={"db-btn" + (p.schSeen ? "" : " primary")} onClick={() => { p.schSeen = true; after(); }}>{p.schSeen ? "Reviewed" : "I checked the schematic"}</button></>; }
    if (s.id === "rules") body = <><p className="db-small"><b>Board:</b> {P.PCB_BOARD[kit].t}.</p><RulesForm p={p} changed={() => changed()} />
      <button className={"db-btn" + (p.rulesOk ? "" : " primary")} onClick={() => { p.rulesOk = true; after(); }}>{p.rulesOk ? "Rules confirmed" : "Confirm the rules"}</button></>;
    if (s.id === "place") { const PR = P.pcbPlaceRules(), pe = P.pcbDRCq().E.filter(e => e.cat === "place");
      body = <><ol className="db-steps">{PR.map((r, i) => <li key={i} data-done={r.ok}><span className="db-ck">{r.ok ? <Check size={12} /> : i + 1}</span><div><b>{r.t}</b><p className="db-small">{r.d}</p></div></li>)}</ol>
        {pe.length > 0 && <Issues list={pe.slice(0, 6).map(e => ({ ...e, sev: "e" }))} />}<div className="db-row"><button className="db-btn" onClick={place}>Auto-place (reference layout)</button></div></>; }
    if (s.id === "route") body = <><p className="db-small"><b>{R.unrouted}</b> connection{R.unrouted === 1 ? "" : "s"} left to route{R.unrouted ? ": the white dashed lines" : ""}.</p>
      <p className="db-hint">Keys: <kbd>T</kbd> route · <kbd>V</kbd> via · <kbd>L</kbd> layer · <kbd>D</kbd> delete · <kbd>Esc</kbd> stop · <kbd>Ctrl</kbd>+<kbd>Z</kbd> undo. Width is set from the net's current (IPC-2221).</p>
      <div className="db-row"><button className="db-btn primary" disabled={routing} onClick={route}>{routing ? "Routing…" : "Autoroute the rest"}</button><button className="db-btn" onClick={unroute}>Clear all tracks</button></div></>;
    if (s.id === "pour") { const nets = ["GND", "VBAT"].filter(n => P.pcbDesign().nets[n]);
      body = <><div className="db-rulesf">{["F", "B"].map(L => <label key={L}>{L === "F" ? "Top pour (F.Cu)" : "Bottom pour (B.Cu)"} <select value={p.pour[L] || ""} onChange={e => { P.pcbPush(); p.pour[L] = e.target.value || null; changed(); }}><option value="">none</option>{nets.map(n => <option key={n}>{n}</option>)}</select></label>)}</div>
        <p className="db-hint">{kit === "br" ? "Six amps flow through VBAT and GND when all four motors are at full throttle. Two pours (VBAT on top, GND on the bottom) carry that far better than any trace." : "On this board only signals and the 5 V/3.3 V rails flow: the 12 A motor currents stay on the PDB. A GND pour on the bottom is the return path for every signal."}</p>
        <div className="db-row"><button className="db-btn primary" onClick={drc}>Run DRC</button></div>{D && <p className="db-small">DRC: <b className={D.errs ? "db-bad" : "db-good"}>{D.errs} errors</b>, {D.warns} warnings. Details in the DRC tab.</p>}</>; }
    if (s.id === "fab") body = <><p className="db-small">{D ? (D.errs ? <b className="db-bad">{D.errs} DRC errors: fix them before ordering.</b> : <b className="db-good">DRC clean. Ready for fabrication.</b>) : "Run DRC first."}</p>
      <div className="db-row"><button className="db-btn primary" disabled={!(D && !D.errs)} onClick={exportFab}>Download Gerbers + drill + BOM (.zip)</button><button className="db-btn" onClick={drc}>Run DRC</button></div>
      <table className="db-table"><thead><tr><th>File</th><th>What it is</th></tr></thead><tbody><tr><td>*-F_Cu.gtl · *-B_Cu.gbl</td><td>Copper, with the pours</td></tr><tr><td>*-F_Mask.gts · *-B_Mask.gbs</td><td>Solder-mask openings</td></tr><tr><td>*-F_Paste.gtp</td><td>Stencil for SMD assembly</td></tr><tr><td>*-F_Silkscreen.gto</td><td>Labels, IMU axes</td></tr><tr><td>*-Edge_Cuts.gm1</td><td>Board outline</td></tr><tr><td>*-PTH.drl{kit === "bl" ? " · *-NPTH.drl" : ""}</td><td>Excellon drill files</td></tr><tr><td>*-BOM.csv · *-CPL.csv</td><td>Parts list and pick-and-place</td></tr></tbody></table>
      <p className="db-hint">On jlcpcb.com: Order now → Add gerber file, upload the zip. 2 layers, FR-4, 1.6 mm, {p.rules.oz} oz copper. The viewer there should look like the 3D view here.</p></>;
    note = <><p className="db-eyebrow">Step {s.n} ({s.s})</p><h2>{s.t} {done && <Check size={16} className="inline text-[#16A34A]" />}</h2><p className="db-small">{s.d}</p>{body}
      {done && s.n < 6 && <button className="db-btn primary" onClick={() => goStep(P.PSTEPS[Math.min(5, P.PSTEPS.findIndex(x => x.id === s.id) + 1)].id)}>Next step →</button>}
      {P.PSTEPS.every(P.pcbStepDone) && <p className="db-hint ok"><b>Board done.</b> Next: <button className="db-btn sm primary" onClick={() => dispatch({ type: "phase", phase: "mech" })}>Mechanical →</button></p>}</>; }
  else if (tab === "nets") { const Dd = P.pcbDesign(), L = Object.values(Dd.nets).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    note = <><h4>Netlist · {L.length} nets</h4><p className="db-small">Generated from {p.src === "ref" ? "the reference wiring" : "your bench wiring"}. Unconnected pins: {Dd.singles.length}.</p>
      <table className="db-table db-nets"><thead><tr><th>Net</th><th>Pads</th><th>A</th><th /></tr></thead><tbody>{L.map(n => <tr key={n.name} onClick={() => { PV.hover = { net: n.name, k: "net" }; if (p.view !== "brd") setView("brd"); P.pcbDraw(); }}>
        <td style={{ color: P.NETCOL(n.name) }}><b>{n.name}</b></td><td><small>{n.pads.join(" ")}</small></td><td>{P.pcbNetMaxI(n.name).toFixed(2)}</td><td>{R.per[n.name] ? <span className="db-bad">{R.per[n.name]} open</span> : <Check size={13} className="inline text-[#16A34A]" />}</td></tr>)}</tbody></table></>; }
  else if (tab === "drc") { const E = D ? D.E.filter(e => !e.hidden) : [];
    note = <><h4>Design-rule check</h4><div className="db-row"><button className="db-btn primary" onClick={drc}>Run DRC</button><label className="db-chk"><input type="checkbox" checked={showDrc} onChange={e => setShowDrc(e.target.checked)} /> markers</label></div>
      {D ? <><p className="db-small"><b className={D.errs ? "db-bad" : "db-good"}>{D.errs} errors</b> · {D.warns} warnings</p>{E.length ? <ul className="db-isslist">{E.slice(0, 120).map((e, i) => <li key={i} className={e.sev} onClick={() => { if (e.x === null) return; if (p.view !== "brd") setView("brd"); PV.cx = e.x; PV.cy = e.y; PV.z = Math.max(PV.z, 30); PV.selErr = e; P.pcbDraw(); }}><b>{e.t}</b></li>)}</ul> : <p className="db-hint ok">No problems.</p>}</>
        : <p className="db-small">{D0 ? "The board changed since the last run." : "Not run yet."}</p>}</>; }
  else note = <><h4>Rules</h4><RulesForm p={p} changed={() => changed()} /></>;

  return <div className="db-main db-pcb" data-pane={pane}>
    <nav className="db-rail" aria-label="PCB steps and tools">
      <h3>PCB design <small>JLCPCB 2-layer</small></h3>
      <ul className="db-list">{P.PSTEPS.map(s => { const dn = diy && P.pcbStepDone(s); return <li key={s.id}><button aria-current={diy && p.step === s.id} disabled={!diy} onClick={() => goStep(s.id)}><span className={"db-ck" + (dn ? " ok" : "")}>{dn ? <Check size={12} /> : s.n}</span><span><b>{s.t}</b><small>{s.s}</small></span></button></li>; })}</ul>
      {diy && <><h3>Tools</h3><div className="db-tools">{TOOLS.map(([k, n, key]) => <button key={k} aria-pressed={p.tool === k} onClick={() => setTool(k)}>{n}<kbd>{key}</kbd></button>)}</div>
        <div className="db-seg sm">{[["F", "F.Cu · top"], ["B", "B.Cu · bottom"]].map(([L, t]) => <button key={L} aria-pressed={p.layer === L} onClick={() => { p.layer = L; if (PV.rt) P.pcbViaHere(); P.pcbDraw(); bump(); }}>{t}</button>)}</div>
        <h3>Board</h3><div className="db-row"><button className="db-btn sm" onClick={place}>Auto-place</button><button className="db-btn sm" disabled={routing} onClick={route}>{routing ? "Routing…" : "Autoroute"}</button><button className="db-btn sm" onClick={unroute}>Clear tracks</button><button className="db-btn sm primary" onClick={drc}>Run DRC</button></div>
        <h3>Show</h3><div className="db-showg">{[["F", "F.Cu"], ["B", "B.Cu"], ["pour", "pours"], ["silk", "silkscreen"], ["rats", "ratsnest"]].map(([k, t]) => <label key={k} className="db-chk"><input type="checkbox" checked={!!p.show[k]} onChange={e => { p.show[k] = e.target.checked; save(); P.pcbDraw(); bump(); }} /> {t}</label>)}</div></>}
    </nav>
    <div className="db-center db-pstage" data-view={view}>
      {view === "sch" && (diy ? <div className="db-schv" dangerouslySetInnerHTML={{ __html: P.pcbSchematic() }} />
        : <div className="db-pcbempty"><h3>This build has no PCB to design</h3><p>The CrazyF411 AIO is a finished flight controller with its ESCs and receiver on one 32 × 28 mm board. Choose an ESP32 build to turn your bench wiring into your own PCB.</p>
          <div className="db-row">{["bl", "br"].map(k => <button key={k} className="db-btn primary" onClick={() => dispatch({ type: "kit", kit: k })}>{KITS[k].name}</button>)}</div></div>)}
      {diy && view === "brd" && <><Board key={kit} p={p} /><Hint p={p} /><Status p={p} />
        <div className="db-zoom"><button aria-label="Zoom in" onClick={() => { PV.z *= 1.25; P.pcbDraw(); }}>+</button><button aria-label="Zoom out" onClick={() => { PV.z /= 1.25; P.pcbDraw(); }}>−</button><button aria-label="Fit" onClick={() => P.pcbFit()}>FIT</button></div></>}
      {diy && view === "3d" && <Board3D kit={kit} ver={ver} />}
      {diy && <div className="db-viewtabs" role="tablist" aria-label="PCB view">{[["sch", "Schematic"], ["brd", "Board"], ["3d", "3D"]].map(([k, t]) => <button key={k} role="tab" aria-pressed={view === k} onClick={() => setView(k)}>{t}</button>)}</div>}
    </div>
    <aside className="db-note" aria-label="PCB notebook">
      {diy && <div className="db-ntabs" role="tablist">{[["step", "Step"], ["nets", "Nets"], ["drc", "DRC" + (D && D.errs ? ` ${D.errs}` : "")], ["rules", "Rules"]].map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>}
      {note}
    </aside>
    <nav className="db-tabs" aria-label="PCB panes">{[["rail", "Steps"], ["center", "Board"], ["note", "Notebook"]].map(([k, n]) => <button key={k} aria-current={pane === k} onClick={() => setPane(k)}>{n}</button>)}</nav>
  </div>;
}
