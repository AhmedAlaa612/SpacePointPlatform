/* The 3D flight view: the Drone Bench WebGL engine and the real CAD quadcopter, owned by a React component.
   The parent calls ref.current.update(run, camMode, dt) once per animation frame. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { FlightView, GEO, setModelKit, gAdd, grp, grpUpdate } from "../engine/render3d.js";
import { SOC_A, SOC_HOME, socPart } from "../engine/soccer.js";
import { PAD_GATES, PAD_LAND, gateObstacles } from "../engine/missions.js";
import { MP_TEAM } from "../engine/match.js";

const mm = v => v * 1000;

const socRing = (R, r) => { const pts = []; for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2; pts.push([R * Math.cos(a), R * Math.sin(a), 0]); } return GEO.tube(pts, r, 8); };
const socCircle = (R, plane) => { const pts = []; for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, c = R * Math.cos(a), s = R * Math.sin(a); pts.push(plane === "xy" ? [c, s, 0] : plane === "yz" ? [0, c, s] : [c, 0, s]); } return GEO.tube(pts, 3, 5); };
/* the netted soccer arena (ported from socArena): halves, centre line, posts and nets, both rings, the cage and the defenders */
function buildSoccer(view, add, socd, defs, team) { const A = SOC_A, g = view.g, ri = socPart("ring", socd.ring).d / 2, H = mm(A.h), X = mm(A.hx), Z = mm(A.hz);
  add({ geo: GEO.box(2 * X, 2, Z), pos: [0, 0.6, Z / 2], color: team ? "#4b3a73" : "#2f6b5a", alpha: 0.35 }); add({ geo: GEO.box(2 * X, 2, Z), pos: [0, 0.6, -Z / 2], color: team ? "#6b4a2f" : "#6b2f3a", alpha: 0.3 });
  add({ geo: GEO.box(2 * X, 3, 40), pos: [0, 1.2, 0], color: "#f2ede6" });
  for (const x of [-X, X]) for (const z of [-Z, Z]) add({ geo: GEO.box(30, H, 30), pos: [x, 0, z], color: "#c9cfd8" });
  for (const x of [-X, X]) add({ geo: GEO.box(30, 30, 2 * Z), pos: [x, H, 0], color: "#c9cfd8" }); for (const z of [-Z, Z]) add({ geo: GEO.box(2 * X, 30, 30), pos: [0, H, z], color: "#c9cfd8" });
  for (const x of [-X, X]) add({ geo: GEO.box(4, H, 2 * Z), pos: [x, 0, 0], color: "#8fa3bf", alpha: 0.07 }); for (const z of [-Z, Z]) add({ geo: GEO.box(2 * X, H, 4), pos: [0, 0, z], color: "#8fa3bf", alpha: 0.07 });
  const ringAt = (z, col) => { add({ geo: socRing(mm(ri + 0.0125), 12.5), pos: [0, 60 + mm(A.ry), mm(z)], color: col }); add({ geo: GEO.box(30, mm(A.ry - ri) - 12, 30), pos: [0, 0, mm(z)], color: "#9aa1ad" }); add({ geo: GEO.cyl(220, 220, 10, 24), pos: [0, 0.5, mm(z)], color: "#3a3f48" }); };
  if (team) { ringAt(A.ownZ, MP_TEAM.A.c); ringAt(-A.ownZ, MP_TEAM.B.c);
    view.labels = [{ p: [0, 60 + mm(A.ry + ri) + 160, mm(A.ownZ)], t: `${MP_TEAM.A.n} ring (${Math.round(ri * 200)} cm)` }, { p: [0, 60 + mm(A.ry + ri) + 160, -mm(A.ownZ)], t: `${MP_TEAM.B.n} ring (${Math.round(ri * 200)} cm)` }, { p: [X - 300, 80, mm(2.2)], t: `${MP_TEAM.A.n} half` }, { p: [X - 300, 80, -mm(2.2)], t: `${MP_TEAM.B.n} half` }, { p: [-X + 300, 80, 0], t: "Centre line" }]; }
  else { ringAt(A.rz, "#a880ff"); ringAt(A.ownZ, "#10B981");
  view.labels = [{ p: [0, 60 + mm(A.ry + ri) + 160, mm(A.rz)], t: `Opponent ring (${Math.round(ri * 200)} cm)` }, { p: [0, 60 + mm(A.ry + ri) + 160, mm(A.ownZ)], t: "Your ring" }, { p: [X - 300, 80, mm(2.2)], t: "Your half" }, { p: [X - 300, 80, -mm(2.2)], t: "Defending half" }, { p: [-X + 300, 80, 0], t: "Centre line" }]; }
  view.baseLabels = [...view.labels];
  const D = view.D; if (D) { D.parts = D.parts.filter(m => m.role !== "cage"); g.remove(m => m.role === "cage"); for (const pl of ["xy", "yz", "xz"]) gAdd(g, D, { geo: socCircle(105, pl), pos: [0, 30, 0], color: team ? MP_TEAM[team].c : "#f2ede6", role: "cage", noShadow: true }); }
  view.sdefs = []; for (let i = 0; i < defs; i++) { const P = SOC_HOME[i], G = grp([mm(P[0]), 90 + mm(P[1]), mm(P[2])], 0, 1);
    for (const pl of ["xy", "yz", "xz"]) gAdd(g, G, { geo: socCircle(105, pl), pos: [0, 0, 0], color: "#ff5e5e", role: "arena", noShadow: true });
    gAdd(g, G, { geo: GEO.box(70, 22, 70), pos: [0, -11, 0], color: "#2a1d1d", role: "arena", noShadow: true }); view.sdefs.push(G); } }
/* the other players' drones in a team match: a team-coloured cage, a dark body and the striker's yellow band */
function mpModel(g, o) { const G = grp([0, 0, 0], 0, 1), col = MP_TEAM[o.team].c, ms = [];
  for (const pl of ["xy", "yz", "xz"]) ms.push(gAdd(g, G, { geo: socCircle(105, pl), pos: [0, 0, 0], color: col, role: "mp", noShadow: true }));
  ms.push(gAdd(g, G, { geo: GEO.box(80, 24, 80), pos: [0, -12, 0], color: "#24202c", role: "mp", noShadow: true }));
  if (o.role === "S") ms.push(gAdd(g, G, { geo: socCircle(112, "xz"), pos: [0, 0, 0], color: "#f5c518", role: "mp", noShadow: true }));
  return { G, ms, team: o.team, role: o.role }; }
function mpDrop(view, k) { const M = view.mp.get(k); if (M) { const set = new Set(M.ms); view.g.remove(m => set.has(m)); } view.mp.delete(k); }
function mpDraw(view, match) { const g = view.g, seen = new Set(), labels = [];
  for (const o of match ? match.remotes() : []) { seen.add(o.id); let M = view.mp.get(o.id); if (!M || M.team !== o.team || M.role !== o.role) { mpDrop(view, o.id); M = mpModel(g, o); view.mp.set(o.id, M); }
    const [w, x, y, z] = o.q, P = [mm(o.p[0]), 90 + mm(o.p[1]), mm(o.p[2])];
    M.G.M = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0, 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0, 2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0, P[0], P[1], P[2], 1];
    labels.push({ p: [P[0], P[1] + 190, P[2]], t: `${o.name}${o.role === "S" ? " (S)" : ""}`, cls: "c3zone db-mpl-" + o.team }); }
  for (const k of [...view.mp.keys()]) if (!seen.has(k)) mpDrop(view, k);
  view.labels = (view.baseLabels || []).concat(labels); }
function buildArena(view, mission, socd, defs, team) {
  const g = view.g; g.remove(m => m.role === "arena" || m.role === "cage" || m.role === "mp"); if (view.D) view.D.parts = view.D.parts.filter(m => m.role !== "cage"); view.labels = []; view.baseLabels = []; view.sdefs = []; view.mp = new Map();
  const add = m => g.add({ ...m, role: "arena" });
  if (socd) buildSoccer(view, add, socd, defs, team);
  if (mission === "hover" || mission === "free") add({ geo: GEO.cyl(300, 300, 3, 48), pos: [0, 0.5, 0], color: "#1f9e8f", rough: 0.6, noShadow: true });
  const pad = mission === "gates" ? PAD_GATES : mission === "land" ? PAD_LAND : null;
  if (pad) { add({ geo: GEO.cyl(350, 350, 4, 48), pos: [mm(pad[0]), 0.5, mm(pad[2])], color: "#e8873a", rough: 0.55, noShadow: true });
    add({ geo: GEO.cyl(150, 150, 5, 40), pos: [mm(pad[0]), 0.6, mm(pad[2])], color: "#f6d7b8", rough: 0.6, noShadow: true }); }
  if (mission === "gates") for (const o of gateObstacles()) add({ geo: GEO.tube([o.a.map(mm), o.b.map(mm)], 22, 10), color: "#3b82f6", rough: 0.4 });
  view.hLine = add({ geo: GEO.cyl(3, 3, 1, 8), pos: [0, 0, 0], scale: [1, 1, 1], color: "#f2b441", noShadow: true });
  view.hRing = add({ geo: GEO.cyl(110, 110, 1.5, 32), pos: [0, 1, 0], color: "#f2b441", alpha: 0.55, noShadow: true });
  g.dirty = true; g.shDirty = true;
}

const FlightView3D = forwardRef(function FlightView3D({ kit, mission, socd, defs = 0, team = null, match = null }, ref) {
  const matchRef = useRef(match); matchRef.current = match; const teamRef = useRef(team); teamRef.current = team;
  const host = useRef(null), view = useRef(null);
  useEffect(() => { setModelKit(kit); let v; try { v = new FlightView(host.current, { room: "lab" }); } catch (e) { host.current.dataset.error = "WebGL is not available in this browser."; return; }
    v.follow = false; view.current = v; if (/[?&]dbtest\b/.test(location.search)) window.__dbView = v; buildArena(v, mission, socd, defs, team);
    return () => { try { v.g.destroy(); } catch (e) {} host.current && (host.current.innerHTML = ""); view.current = null; }; }, []);   // eslint-disable-line
  const sk = socd ? JSON.stringify(socd) + defs : "";
  useEffect(() => { const v = view.current; if (!v) return; setModelKit(kit); v.rebuild(); buildArena(v, mission, socd, defs, team); }, [kit]);   // eslint-disable-line
  useEffect(() => { const v = view.current; if (v) buildArena(v, mission, socd, defs, team); }, [mission, sk, team]);   // eslint-disable-line

  useImperativeHandle(ref, () => ({
    update(run, camMode, dt) { const v = view.current; if (!v || !run) return; const s = run.sim; v.show(s, s.thr);
      const P = [mm(s.p[0]), 60 + mm(s.p[1]), mm(s.p[2])], c = v.g.cam;
      if (run.sk && v.sdefs) run.sk.defs.forEach((D, i) => { const G = v.sdefs[i]; if (!G) return; G.pos = [mm(D.p[0]), 90 + mm(D.p[1]), mm(D.p[2])]; G.yaw += 0.05; grpUpdate(G); });
      if (teamRef.current && v.mp) mpDraw(v, matchRef.current);
      if (v.hLine) { v.hLine.pos = [P[0], 0, P[2]]; v.hLine.scale = [1, Math.max(1, P[1] - 30), 1]; v.hRing.pos = [P[0], 1, P[2]]; }
      if (camMode === "chase") { let d = -s.euler().yaw - c.theta; d = Math.atan2(Math.sin(d), Math.cos(d)); c.theta += d * Math.min(1, dt * 3); c.phi = 1.2; c.dist = run.isSoccer ? 1300 : 1100; c.target = [P[0], Math.max(150, P[1]), P[2]]; }
      else if (camMode === "orbit") { c.target = [P[0], Math.max(60, P[1]), P[2]]; if (!v._orbitSet) { c.dist = 2600; c.phi = 1.1; v._orbitSet = true; } }
      else if (camMode === "stands") { c.theta = Math.PI / 2 * 0.85; c.phi = 1.08; c.dist = 11500; c.target = [0, 900, -200]; }
      else if (camMode === "top") { c.theta = 0; c.phi = 0.12; c.dist = 7000; c.target = [P[0], 0, P[2]]; }
      if (camMode !== "orbit") v._orbitSet = false; v.g.dirty = true; },
    reset(run) { const v = view.current; if (!v) return; if (run) this.update(run, "chase", 1); },
  }), []);
  return <div className="db-3d" ref={host} />;
});
export default FlightView3D;
