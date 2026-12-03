/* The Electrical bench in 3D: the CrazyF411 AIO with its solder pads, the harness leads, the four motors, the
   camera, the battery and the smoke stopper. The scene follows the React state; clicks are reported upward as
   { pin } / { plug } / { sock } / { wire } / { part } hits. Ported from the scene half of delec.js. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { G3D, GEO, TX, MAT, norm, scl, hex3, grp, grpWorld, gBox, texOnce, buildAIO, buildMotor, buildMT30, buildXT30, buildJST2, buildStopper, buildLipo, buildCam } from "../engine/render3d.js";
import { ES, ESA, EL, LEADS, MOTORS, PLUGS, SOCKS, POSN, WIRE_HEX } from "../engine/elec.js";

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tagTex = (g, label) => texOnce(g, "tag" + label, () => { const [c, x] = TX.canvas(180, 80); x.fillStyle = "#f3f5f8"; x.fillRect(0, 0, 180, 80); x.fillStyle = "#111"; x.font = TX.fontS(54); x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(label, 90, 42); return c; });
const bezier = (a, mid, b, n) => { const pts = []; for (let i = 0; i <= n; i++) { const t = i / n; pts.push([0, 1, 2].map(q => (1 - t) * (1 - t) * a[q] + 2 * (1 - t) * t * mid[q] + t * t * b[q])); } return pts; };

function buildStatic(S) { const g = S.g;
  g.add({ geo: GEO.plane(6000, 6000), pos: [700, -14, 470], color: "#2b2621", rough: 0.75, noShadow: true });
  g.add({ geo: GEO.rbox(1460, 12, 1060, 18, 3), pos: [700, -12, 470], color: "#24404a", tex: g.texture(TX.mat(3, "#2c4a55")), texTop: true, rough: 0.82, noShadow: true, occlude: true });
  g.add({ geo: GEO.rbox(210, 22, 190, 8, 2), pos: [EL.aio[0], 0, EL.aio[2]], color: "#3a3d44", rough: 0.95 });
  const GA = grp(EL.aio, 0, ESA); const A = buildAIO(g, GA, {}); S.aio = A; GA.parts.forEach(m => m.pick ||= { part: "aio" });
  for (const [k, p] of Object.entries(A.pads)) pin(S, "aio." + k, grpWorld(GA, p.pos), "AIO " + k, "aio");
  for (const [id, L] of Object.entries(LEADS)) { const [sx, sz, yaw] = L.sock; const G = grp([sx, 4, sz], yaw, ES); const part = id === "xt" ? "xt" : id === "cam" ? "camlead" : "lead";
    if (L.type === "mt30") buildMT30(g, G, true); else if (L.type === "xt30") buildXT30(g, G, true); else buildJST2(g, G); G.parts.forEach(m => m.pick = { part, sock: id });
    gBox(g, G, 6, 2, 3, [0, 4.2, 2], { color: "#f3f5f8", rough: 0.6 }, { r: 0.4, bev: 0 });
    for (const [p, [px, pz]] of Object.entries(L.pins)) { const end = [px, 10, pz], col = (L.cols || {})[p] || "#2a2b30";
      g.add({ geo: GEO.tube(bezier([sx, 10, sz], [(sx + px) / 2, 26, (sz + pz) / 2], end, 16), 2.6, 8), pos: [0, 0, 0], color: col, rough: 0.4, clear: 0.2, pick: { part } });
      g.add({ geo: GEO.cyl(1.4, 1.4, 7, 10), pos: [px, 6, pz], ...MAT.tin }); pin(S, `${id}.${p}`, [px, 13, pz], `${L.label} ${p}`, id); } }
  for (const [k, m] of Object.entries(MOTORS)) { const G = grp([m.pos[0], 0, m.pos[1]], 0, ES); const M = buildMotor(g, G); G.parts.forEach(x => x.pick = { part: "motor", motor: k }); S.spin[k] = { bell: M.bell, ang: 0 };
    gBox(g, G, 9, 0.4, 4, [0, 0.05, 13], { color: "#f3f5f8" }, { r: 0.4, bev: 0, tex: tagTex(g, m.label), texTop: true }); }
  const GC = grp([175, 6, 430], 1.57, ES); buildCam(g, GC); GC.parts.forEach(m => m.pick = { part: "cam" });
  const GB = grp([700, 0, 935], 0, ES); buildLipo(g, GB); GB.parts.forEach(m => m.pick = { part: "bat" });
  const GS = grp([985, 0, 890], 0, ES); const St = buildStopper(g, GS); S.bulb = St.bulb; GS.parts.forEach(m => m.pick = { part: "ss" });
  const GI = grp(SOCKS.ssIn.pos, 1.57, ES); buildXT30(g, GI, true); GI.parts.forEach(m => m.pick = { part: "ss", sock: "ssIn" }); }
function pin(S, id, pos, label, comp) { const g = S.g; g.add({ geo: GEO.cyl(9, 9, 16, 10), pos: [pos[0], pos[1] - 6, pos[2]], pickOnly: true, pick: { pin: id } });
  const hl = g.add({ geo: GEO.cyl(6, 6, 1.2, 16), pos: [pos[0], pos[1] + 0.4, pos[2]], color: "#ffffff", alpha: 0, noShadow: true }); S.pins[id] = { pos, label, comp, hl }; }

function plugPlace(e, pid) { const P = PLUGS[pid], m = e.mates[pid]; if (!m) return { pos: [P.home[0], 4, P.home[1]], to: null };
  const S = SOCKS[m]; const fx = P.from[0] - S.pos[0], fz = P.from[1] - S.pos[1], L = Math.hypot(fx, fz) || 1; return { pos: [S.pos[0] + fx / L * 30, 4, S.pos[1] + fz / L * 30], to: [S.pos[0], S.pos[1]] }; }
function drawPlugs(S, e, selPlug) { const g = S.g; g.remove(m => m.role === "plug");
  for (const pid in PLUGS) { const P = PLUGS[pid], pl = plugPlace(e, pid);
    const dx = (pl.to ? pl.to[0] : P.home[0] + (P.home[0] - P.from[0])) - pl.pos[0], dz = (pl.to ? pl.to[1] : P.home[1] + (P.home[1] - P.from[1])) - pl.pos[2];
    const G = grp(pl.pos, Math.atan2(-dx, -dz), ES); if (P.type === "mt30") buildMT30(g, G, false); else if (P.type === "xt30") buildXT30(g, G, false); else buildJST2(g, G);
    for (const m of G.parts) { m.role = "plug"; m.pick = { plug: pid }; if (selPlug === pid) m.emis = [0.3, 0.2, 0.6]; }
    const from = [P.from[0], P.motor ? 14 : 8, P.from[1]], to = [pl.pos[0], 10, pl.pos[2]], pts = bezier(from, [(from[0] + to[0]) / 2, 40, (from[2] + to[2]) / 2], to, 18);
    const cols = P.motor ? ["#24252a"] : ["#d0262f", "#1c1d21"];
    cols.forEach((c, i) => g.add({ geo: GEO.tube(pts.map(p => [p[0] + (i - (cols.length - 1) / 2) * 5, p[1], p[2]]), 2.4, 8), pos: [0, 0, 0], color: c, rough: 0.4, role: "plug", pick: { plug: pid } }));
    if (P.motor) { const tp = pts[12]; g.add({ geo: GEO.rbox(30, 10, 14, 2, 1), pos: [tp[0], tp[1] - 5, tp[2]], color: "#f3f5f8", rough: 0.6, role: "plug", pick: { plug: pid }, tex: tagTex(g, MOTORS[P.motor].label), texTop: true }); } } }
function drawWires(S, e, selWire) { const sig = JSON.stringify(e.wires) + "|" + selWire; if (sig === S.wireSig) return; S.wireSig = sig; const g = S.g; g.remove(m => m.role === "wire");
  for (const w of e.wires) { const A = S.pins[w.a]?.pos, B = S.pins[w.b]?.pos; if (!A || !B) continue;
    if (w.bridge) { g.add({ geo: GEO.rbox(Math.abs(B[0] - A[0]) + 6, 1.6, 5, 1, 0.6), pos: [(A[0] + B[0]) / 2, A[1], (A[2] + B[2]) / 2], ...MAT.tin, role: "wire", pick: { wire: w.id } }); continue; }
    const lift = Math.min(60, 10 + Math.hypot(B[0] - A[0], B[2] - A[2]) * 0.12), pts = [];
    for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t + Math.sin(Math.PI * t) * lift, A[2] + (B[2] - A[2]) * t]); }
    g.add({ geo: GEO.tube(pts, 2.4, 8), pos: [0, 0, 0], color: w.color === "black" ? [0.13, 0.14, 0.16] : hex3(WIRE_HEX[w.color] || "#888"), rough: 0.4, clear: 0.15, emis: selWire === w.id ? [0.35, 0.25, 0.6] : [0, 0, 0], role: "wire", pick: { wire: w.id } });
    for (const P of [A, B]) g.add({ geo: GEO.cyl(4.2, 2.6, 3.2, 14), pos: [P[0], P[1] - 1.2, P[2]], ...MAT.tin, role: "wire", pick: { wire: w.id } }); } }

const ElecView3D = forwardRef(function ElecView3D({ e, sim, ui, onHit, onHover }, ref) {
  const host = useRef(null), ov = useRef(null), tip = useRef(null);
  const S = useRef({ g: null, pins: {}, spin: {}, wireSig: "", aio: null, bulb: null, running: {} });
  const live = useRef({}); live.current = { e, sim, ui, onHit, onHover };
  const camera = kind => { const g = S.current.g; if (!g) return; const r = g.cv.getBoundingClientRect(), ar = r.width / Math.max(1, r.height); Object.assign(g.cam, { target: [700, 0, 470], theta: 0, phi: kind === "top" ? 0.06 : 0.66 });
    g.cam.dist = Math.max(1240 / ar, 940) / 2 / Math.tan(g.cam.fov / 2) * (kind === "top" ? 1.0 : 1.12); g.dirty = true; };
  const overlay = g => { const el = ov.current; if (!el) return; const { e, sim, ui } = live.current; const items = [];
    const lab = (p, t, cls = "zone") => { const q = g.project(p); if (q) items.push(`<span class="db-lbl ${cls}" style="left:${q.x}px;top:${q.y}px">${t}</span>`); };
    if (e.completed.id || e.mission !== "id") for (const L of Object.values(LEADS)) lab([L.sock[0], 40, L.sock[1]], esc(L.label), "tag");
    for (const [k, m] of Object.entries(MOTORS)) lab([m.pos[0], 70, m.pos[1]], `${m.label} · ${POSN[k]}`);
    if (e.completed.id) { lab([700, 90, 935], "3S LiPo"); lab([985, 80, 890], "Smoke stopper"); lab([175, 40, 430], "ESP32-CAM"); lab([700, 70, 330], "CrazyF411 AIO · front ↑"); }
    if (sim.lamp >= 1) lab([985, 120, 880], "BULB LIT · UNPLUG", "tag err");
    for (const k of ["aio", "cam", "bat"]) if (e.burnt[k]) lab(k === "aio" ? [700, 60, 420] : k === "cam" ? [175, 60, 430] : [700, 80, 935], "DAMAGED", "tag err");
    if (ui.selPlug) lab([PLUGS[ui.selPlug].home[0], 60, PLUGS[ui.selPlug].home[1]], "Now click a matching socket", "tag warn");
    for (const [k, r] of Object.entries(ui.running || {})) lab([MOTORS[k].pos[0], 95, MOTORS[k].pos[1]], r === "CW" ? "↻ turning" : "↺ turning", "tag ok");
    el.innerHTML = items.join(""); };
  const sync = () => { const s = S.current, g = s.g; if (!g) return; const { e, sim, ui } = live.current; drawWires(s, e, ui.selWire); drawPlugs(s, e, ui.selPlug);
    if (s.bulb) s.bulb.emis = sim.lamp ? scl([1, 0.75, 0.35], 0.4 + sim.lamp * 2.4) : [0, 0, 0];
    const A = s.aio, on = sim.powered && !e.burnt.aio; if (A) { for (const r of ["ledB", "ledG", "ledR"]) A[r].emis = on && r !== "ledR" ? scl(A[r].ledCol, 2) : [0, 0, 0]; A.board.emis = e.burnt.aio ? [-0.2, -0.2, -0.2] : [0, 0, 0]; }
    for (const m of g.meshes) if (m.role === "camled") m.emis = sim.cam === "ok" ? [2, 0.3, 0.2] : [0, 0, 0];
    const comp = id => s.pins[id]?.comp || id.split(".")[0];
    for (const [id, P] of Object.entries(s.pins)) { const hl = ui.pending === id ? [0.6, 0.4, 1] : ui.hover === id ? [1, 1, 1] : e.probe?.r === id ? [1, 0.3, 0.3] : e.probe?.b === id ? [0.85, 0.85, 0.9] : null;
      const cand = !hl && ui.pending && id !== ui.pending && comp(id) !== comp(ui.pending) && !e.wires.some(w => (w.a === ui.pending && w.b === id) || (w.a === id && w.b === ui.pending));
      P.hl.alpha = hl ? 0.75 : cand ? 0.4 : 0; if (hl) P.hl.color = hl; else if (cand) P.hl.color = [0.2, 0.85, 0.95]; }
    g.remove(m => m.role === "probe");
    for (const [k, col] of [["r", "#ff4d4d"], ["b", "#cfd3dc"]]) { const id = e.probe?.[k]; if (!id || !s.pins[id]) continue; const p = s.pins[id].pos;
      g.add({ geo: GEO.cyl(0.8, 0.8, 12, 8), pos: [p[0], p[1], p[2]], ...MAT.steel, role: "probe" }); g.add({ geo: GEO.cyl(6, 7.5, 50, 20), pos: [p[0], p[1] + 12, p[2]], color: col, rough: 0.35, clear: 0.4, role: "probe" }); }
    const run = ui.running || {}; g.anim = Object.keys(run).length ? () => { for (const [k, sp] of Object.entries(s.spin)) { const r = run[k]; if (!r) continue; sp.ang += (r === "CW" ? -1 : 1) * 0.35; for (const m of sp.bell) m.rotY = sp.ang; } return true; } : null;
    g.dirty = true; g.shDirty = true; };
  useEffect(() => { const cv = document.createElement("canvas"); host.current.prepend(cv); let g; const s = S.current;
    try { g = new G3D(cv, { bg: "#0b0f15", onClick: ev => { const hit = g.pickAt(ev.clientX, ev.clientY); live.current.onHit(hit || null); },
      onHover: ev => { const hit = g.pickAt(ev.clientX, ev.clientY), id = hit?.pin || null; live.current.onHover(id);
        const t = tip.current; if (t) { if (id) { const r = host.current.getBoundingClientRect(); t.hidden = false; t.style.left = (ev.clientX - r.left + 14) + "px"; t.style.top = (ev.clientY - r.top + 10) + "px"; t.textContent = s.pins[id]?.label || id; } else t.hidden = true; }
        cv.style.cursor = hit ? "pointer" : "grab"; }, onFrame: overlay }); }
    catch (err) { cv.remove(); host.current.dataset.error = "3D is not available in this browser."; return; }
    Object.assign(g.env, { sky: [0.42, 0.45, 0.52], gnd: [0.10, 0.09, 0.085], sun: 3.8, light: norm([-0.5, 0.66, 0.56]), fog: "#0b0f15", fogD: 1 / 4200, bgTop: "#1b2431", bgBot: "#06080b" }); g.shadow = { c: [700, 0, 470], r: 760 };
    s.g = g; buildStatic(s); sync(); requestAnimationFrame(() => { g.resize(); camera("iso"); });
    /* test hook (only with ?dbtest in the address): screen position of a pin, for automated click tests */
    if (/[?&]dbtest\b/.test(location.search)) window.__dbElecPin = id => { const P = s.pins[id]; if (!P) return null; const q = g.project(P.pos), r = cv.getBoundingClientRect(); return q ? { x: r.left + q.x, y: r.top + q.y } : null; };
    return () => { g.destroy(); cv.remove(); s.g = null; s.pins = {}; s.wireSig = ""; }; }, []);   // eslint-disable-line
  useEffect(() => { sync(); });
  useImperativeHandle(ref, () => ({ zoom(f) { const g = S.current.g; if (g) { g.cam.dist *= f; g.dirty = true; } }, camera, pinLabel: id => S.current.pins[id]?.label || id,
    snapshot() { const g = S.current.g; return g ? g.cv : null; } }), []);
  return <div className="db-3d db-bench" ref={host}><div className="db-ov" ref={ov} /><div className="db-tip" ref={tip} hidden /></div>;
});
export default ElecView3D;
