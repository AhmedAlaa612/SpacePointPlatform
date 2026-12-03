/* The Mechanical bench in 3D: the real V2 CAD parts laid out on a mat and assembled from the React state.
   Clicks are turned into actions ({ type, … }) and handed to onAction; the parent owns all state. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { G3D, GEO, TX, MAT, PETG, norm, grp, grpUpdate, grpChild, grpWorld, gAdd, gBox, gCyl, gTube, texOnce, stlGeo,
  buildAIO, buildMotor, buildMT30, buildXT30, buildLipo, buildCam, buildProp, buildFCStack, MOTOR_C } from "../engine/render3d.js";
import { CORNERS, POSN, GEAR_HOLES, cgCalc, curStep } from "../engine/mech.js";

const SPOT = { arm: { FR: [95, 4, -95], FL: [-95, 4, -95], RL: [-95, 4, 105], RR: [95, 4, 105], spare: [175, 4, 10] }, gear: { L: [-175, 0, 30], R: [-150, 0, 30] },
  motor: { FR: [70, 0, -150], FL: [-70, 0, -150], RL: [-70, 0, 160], RR: [70, 0, 160] }, bat: [0, 0, 165], cam: [175, 0, 120] };
const spot = (kind, k) => (Array.isArray(SPOT[kind]) ? SPOT[kind] : SPOT[kind][k]).slice();

/* rebuilds the whole scene from the state (ported from mBuild in dmech.js) */
function buildScene(g, m, ctx, S) { g.remove(() => true); S.labels = []; S.bells = {}; const cur = curStep(m, ctx).id, kit = ctx.kit;
  g.add({ geo: GEO.plane(6000, 6000), pos: [0, -0.6, 0], color: "#2b2621", rough: 0.75, noShadow: true });
  g.add({ geo: GEO.rbox(620, 3, 440, 10, 1), pos: [0, -3, 40], color: "#24404a", tex: texOnce(g, "mat", () => TX.mat(5, "#2c4a55")), texTop: true, uvScale: [3, 3], rough: 0.82, noShadow: true, occlude: true });
  const geared = m.gear.L && m.gear.R && !m.flip; const AF = grp([0, m.flip ? 9.4 : (geared ? 54 : 0), 0], 0, 1); AF.rx = m.flip ? Math.PI : 0; grpUpdate(AF);
  if (m.balance) { AF.rx = -Math.max(-0.35, Math.min(0.35, (cgCalc(m, ctx).y - 3.5) * 0.03)); AF.pos = [0, 64, 0]; grpUpdate(AF);
    for (const z of [-40, 40]) g.add({ geo: GEO.cyl(2, 4, 60, 16), pos: [0, 0, z], color: "#c9ced8", metal: 1, rough: 0.3 }); }
  const pet = { color: PETG, rough: 0.62, clear: 0.1 };
  gAdd(g, AF, { geo: stlGeo("frame"), pos: [0, 0, 0], ...pet, pick: { part: "frame" } });
  if (m.aio.adapter && kit !== "bl") gBox(g, AF, 36, 1.6, 36, [0, 9, 0], { color: "#5a4a8a", rough: 0.65 }, { r: 3, bev: 0.4, pick: { part: "adapter" } });
  if (m.aio.placed) { const GA = grpChild(AF, [0, m.aio.adapter && kit !== "bl" ? 10.6 : 9, 0], m.aio.rot * Math.PI / 2); if (kit === "bl") buildFCStack(g, GA); else buildAIO(g, GA, { antenna: true });
    GA.parts.forEach(p => p.pick = { part: "aio" });
    if (m.aio.screws) for (const [x, z] of (kit === "bl" ? [[-15.25, -15.25], [15.25, -15.25], [-15.25, 15.25], [15.25, 15.25]] : [[-12.75, -12.75], [12.75, -12.75], [-12.75, 12.75], [12.75, 12.75]]).slice(0, m.aio.screws)) gCyl(g, GA, 1.9, 1.2, [x, 1, z], MAT.steel, { seg: 16 }); }
  if (m.top.placed) { for (const [x, z] of [[-23, -23], [23, -23], [-23, 23], [23, 23]]) gCyl(g, AF, 3, 22, [x, 4, z], { color: "#c9a046", metal: 1, rough: 0.3 }, { seg: 6 });
    gBox(g, AF, 60, 2, 60, [0, 26, 0], { color: PETG, rough: 0.6, alpha: 0.6 }, { r: 2.5, bev: 0.4, pick: { part: "top" } }); }
  for (const [k, c] of Object.entries(CORNERS)) { const placed = m.arms[k]; const G = placed ? grpChild(AF, [0, 0, 0], c.yaw) : grp(spot("arm", k), c.yaw + 0.3, 1);
    gAdd(g, G, { geo: stlGeo("arm"), pos: [0, 0, 0], ...pet, pick: { part: k }, emis: (m.inspected[k] && k === m.crack && !m.spare) ? [0.35, 0.02, 0.02] : [0, 0, 0] });
    if (k === m.crack && !m.spare && m.inspected[k]) gBox(g, G, 0.6, 0.5, 9, [52, 4, -52], { color: "#0a0a0a" }, { rotY: Math.PI / 4, r: 0.2, bev: 0 });
    if (m.motors[k]) { const GM = grpChild(G, [MOTOR_C, 4, -MOTOR_C], 0); const Mo = buildMotor(g, GM); GM.parts.forEach(p => p.pick = { bell: k }); S.bells[k] = Mo.bell;
      if (m.props[k]) { const GP = grpChild(GM, [0, 13.8, 0], 0); buildProp(g, GP, m.props[k] === "CW"); GP.parts.forEach(p => p.pick = { bell: k }); }
      if (m.mscrew[k]) for (const [dx, dz] of [[6.35, 0], [-6.35, 0], [0, 6.35], [0, -6.35]]) gCyl(g, GM, 1.9, 1.2, [dx, -5.2, dz], m.mscrew[k] === 6 ? MAT.steel : { ...MAT.steel, emis: [0.6, 0.05, 0.05] }, { seg: 16 });
      const wireTo = placed && m.plugs[k] ? [28, 9.5, -28] : [40, 5, -40];
      gTube(g, G, [[MOTOR_C, 6, -MOTOR_C], [58, 5.2, -58], [46, 5, -46], wireTo], 1.4, { color: "#24252a", rough: 0.45 });
      const GP = grpChild(G, wireTo, Math.PI / 4); buildMT30(g, GP, false); GP.parts.forEach(p => p.pick = { plug: k }); }
    if (placed) { gBox(g, G, 8, 0.4, 5, [42, 4.05, -42], { color: "#f3f5f8" }, { rotY: Math.PI / 4, r: 0.4, bev: 0, texTop: true, tex: texOnce(g, "tag" + c.label, () => { const [cv, x] = TX.canvas(180, 80);
        x.fillStyle = "#f3f5f8"; x.fillRect(0, 0, 180, 80); x.fillStyle = "#111"; x.font = TX.fontS(54); x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(c.label, 90, 42); return cv; }) });
      if (m.ascrew[k]) for (const r of [44.55, 49.64]) { const d = r / Math.SQRT2; gCyl(g, G, 1.9, 1.2, [d, 4, -d], MAT.steel, { seg: 16 }); } }
    if (!placed && m.sel === k && cur === "arms") g.add({ geo: GEO.rbox(16, 4, 16, 3, 1), pos: grpWorld(AF, [c.x * 37, 2, c.z * 37]), color: "#a880ff", emis: [0.3, 0.2, 0.6], alpha: 0.5, noShadow: true, pick: { slot: "arm:" + k } });
    if (!placed && cur === "arms") S.labels.push({ p: grpWorld(AF, [c.x * 37, 10, c.z * 37]), t: `${c.label} · ${POSN[k]}`, cls: "zone" }); }
  if (!m.spare) { const G = grp(spot("arm", "spare"), 0.6, 1); gAdd(g, G, { geo: stlGeo("arm"), pos: [0, 0, 0], ...pet, pick: { part: "spare" } }); S.labels.push({ p: [175, 14, 10], t: "spare arm", cls: "zone" }); }
  for (const side of ["L", "R"]) { const placed = m.gear[side]; const G = placed ? grpChild(AF, [0, 0, 0], 0) : grp(spot("gear", side), 0, 1);
    if (!placed) { G.rx = Math.PI / 2; G.pos[1] = 16; grpUpdate(G); }
    gAdd(g, G, { geo: stlGeo("gearL", side === "R"), pos: [0, 0, 0], ...pet, pick: { part: "gear" + side } });
    if (!placed && m.flip && cur === "gear") g.add({ geo: GEO.rbox(10, 2, 80, 2, 0.5), pos: grpWorld(AF, [side === "L" ? -27 : 27, -1, 0]), color: "#a880ff", emis: [0.3, 0.2, 0.6], alpha: 0.45, noShadow: true, pick: { slot: "gear:" + side } }); }
  if (m.gear.L || m.gear.R) for (const [k, [x, z]] of Object.entries(GEAR_HOLES)) { if (!m.gear[k[0]]) continue; const s = m.gs[k] || 0;
    if (s) gCyl(g, AF, 1.9, s === 2 ? 1 : 3, [x, s === 2 ? -4.2 : -6.2, z], MAT.steel, { seg: 16, pick: { hole: k } });
    g.add({ geo: GEO.cyl(4, 4, 8, 10), pos: grpWorld(AF, [x, -8, z]), pickOnly: true, pick: { hole: k } });
    if (m.flip && cur === "gear") S.labels.push({ p: grpWorld(AF, [x, -12, z]), t: s === 2 ? "tight" : s === 1 ? "started" : "M2", cls: "tag " + (s === 2 ? "ok" : "") }); }
  if (m.cam.placed) { gBox(g, AF, 32, 22, 6, [0, -6, -50], { color: PETG, rough: 0.6 }, { r: 2, bev: 0.6, pick: { part: "cammount" } }); const GC = grpChild(AF, [0, 4, -54], 0); GC.rx = -Math.PI / 2; grpUpdate(GC); buildCam(g, GC); GC.parts.forEach(p => p.pick = { part: "cam" });
    if (m.cam.plug) gTube(g, AF, [[-8, 3, -40], [-10, 8, -26], [-15, 10.5, -6]], 1.2, { color: "#d0262f" }); }
  else if (cur === "cam") { const G = grp(spot("cam"), 0, 1); buildCam(g, G); G.parts.forEach(p => p.pick = { part: "cam" }); }
  if (m.bat.placed) { const GB = grpChild(AF, [m.bat.x, -23, m.bat.y ? -m.bat.y : 0], Math.PI / 2); buildLipo(g, GB); GB.parts.forEach(p => p.pick = { part: "bat" });
    if (m.bat.strap) for (const z of [-10, 10]) gBox(g, AF, 36, 1.2, 8, [m.bat.x, -24, z - m.bat.y], { color: "#111318", rough: 0.8 }, { r: 0.6, bev: 0.2 });
    gTube(g, AF, [[m.bat.x + 6, -2, -m.bat.y + 24], [8, 2, 26], [4, 8, 14]], 1.6, { color: "#d0262f" }); const GX = grpChild(AF, [6, 4, 18], 0); buildXT30(g, GX, !m.xt); }
  else if (cur !== "xt" && cur !== "props") { const G = grp(spot("bat"), 0, 1); buildLipo(g, G); G.parts.forEach(p => p.pick = { part: "bat" }); }
  for (const k of Object.keys(CORNERS)) if (!m.motors[k]) { const G = grp(spot("motor", k), 0, 1); buildMotor(g, G); G.parts.forEach(p => p.pick = { part: "motor:" + k }); }
  if (S.calA) S.labels.push({ p: grpWorld(AF, [0, 40, 0]), t: `caliper on ${POSN[S.calA]}: now the opposite motor`, cls: "tag warn" });
  S.labels.push({ p: grpWorld(AF, [0, m.flip ? -20 : 30, -60]), t: "FRONT ↑", cls: "zone" });
  g.shDirty = true; g.dirty = true; }

const MechView3D = forwardRef(function MechView3D({ m, ctx, onAction, calOn }, ref) {
  const host = useRef(null), ov = useRef(null), S = useRef({ g: null, labels: [], bells: {}, calA: null, camKey: "" });
  const live = useRef({}); live.current = { m, ctx, onAction, calOn };
  const frameCam = force => { const s = S.current, g = s.g; if (!g) return; const mm = live.current.m; const key = mm.flip + "|" + !!mm.balance; if (!force && s.camKey === key) return; s.camKey = key;
    const asp = g.cv.clientWidth / Math.max(1, g.cv.clientHeight); Object.assign(g.cam, { target: [0, mm.balance ? 60 : 25, 10], theta: -0.5, phi: 0.92, dist: 430 * Math.max(1, 1.1 / asp) }); g.dirty = true; };
  const click = ev => { const s = S.current, hit = s.g.pickAt(ev.clientX, ev.clientY); if (!hit) return; const { m, ctx, onAction, calOn } = live.current; const cur = curStep(m, ctx).id; const act = a => onAction(a);
    if (hit.part && cur === "inspect" && hit.part !== "adapter" && hit.part !== "top" && !hit.part.startsWith("motor:") && hit.part !== "bat" && hit.part !== "cam") return act({ type: "inspect", part: hit.part });
    if (hit.slot) { const [kind, k] = hit.slot.split(":"); return act(kind === "gear" ? { type: "gear", side: k } : { type: "placeArm", k }); }
    if (hit.part && hit.part.startsWith("gear") && cur === "gear" && !m.gear[hit.part.slice(4)]) return act({ type: "gear", side: hit.part.slice(4) });
    if (hit.hole && cur === "gear") return act({ type: "gearScrew", hole: hit.hole });
    if (hit.bell && calOn) { if (!s.calA) { s.calA = hit.bell; buildScene(s.g, m, ctx, s); return; } const a = s.calA; s.calA = null; return act({ type: "diag", a, b: hit.bell }); }
    if (hit.bell && cur === "motors") { act({ type: "bell", k: hit.bell }); const parts = s.bells[hit.bell] || []; let n = 0; const tick = () => { n++; for (const p of parts) p.rotY = (p.rotY || 0) + 0.25 * (1 - n / 60); s.g.dirty = true; if (n < 60) requestAnimationFrame(tick); }; tick(); return; }
    if (hit.part && ["FR", "FL", "RL", "RR"].includes(hit.part) && cur === "arms") return act({ type: "selectArm", k: hit.part }); };
  const overlay = g => { const el = ov.current; if (!el) return; el.innerHTML = S.current.labels.map(l => { const p = g.project(l.p); return p ? `<span class="db-lbl ${l.cls}" style="left:${p.x}px;top:${p.y}px">${l.t}</span>` : ""; }).join(""); };
  useEffect(() => { const cv = document.createElement("canvas"); host.current.prepend(cv); let g;
    try { g = new G3D(cv, { bg: "#0b0f15", onClick: click, onHover: ev => { const h = g.pickAt(ev.clientX, ev.clientY); cv.style.cursor = h ? "pointer" : "grab"; }, onFrame: overlay }); }
    catch (e) { cv.remove(); host.current.dataset.error = "3D is not available in this browser."; return; }
    g.cam.near = 1; Object.assign(g.env, { sky: [0.42, 0.45, 0.53], gnd: [0.10, 0.09, 0.085], sun: 3.8, light: norm([-0.48, 0.7, 0.52]), fog: "#0b0f15", fogD: 1 / 1600, bgTop: "#1b2431", bgBot: "#06080b" });
    g.shadow = { c: [0, 30, 0], r: 240 }; S.current.g = g; frameCam(true); buildScene(g, live.current.m, live.current.ctx, S.current);
    return () => { g.destroy(); cv.remove(); S.current.g = null; }; }, []);   // eslint-disable-line
  useEffect(() => { const s = S.current; if (!s.g) return; if (!calOn) s.calA = null; buildScene(s.g, m, ctx, s); frameCam(false); }, [m, ctx.kit, ctx.motorTestOk, ctx.propsOut, calOn]);   // eslint-disable-line
  useImperativeHandle(ref, () => ({ zoom(f) { const g = S.current.g; if (g) { g.cam.dist *= f; g.dirty = true; } }, fit() { frameCam(true); } }), []);
  return <div className="db-3d db-bench" ref={host}><div className="db-ov" ref={ov} /></div>;
});
export default MechView3D;
