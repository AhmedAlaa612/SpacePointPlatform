/* Drone soccer (single player): the caged "ball" drone design, the netted arena, the rings, goals, the AI defenders
   and the set's statistics. Ported from dsoccer.js. Plugs into FlightRun (engine/flight.js). */
import { Q } from "./quad.js";

export const SOC_A = { hx: 2.5, hz: 5, h: 3, rz: -4, ry: 2.0, ownZ: 4.0, r: 0.1, startZ: 2.5 };   // half-width, half-length, height (m); ring plane z and centre height; cage radius
export const SOC_MASS_MAX = 110;   // g, Class-20 style limit
export const SOC_FIXED = 16;       // g: AIO with ESCs, receiver, four 2" props, wiring and screws
export const SOC_PARTS = {
  cage: [{ id: "pc", n: "Polycarbonate ball cage (20 cm)", g: 34 }, { id: "cf", n: "Carbon-fibre ball cage (20 cm)", g: 24 }],
  motor: [{ id: "1103", n: "1103 · 11000KV (2S)", g: 3.8, t: 58, i: 4.2, cells: 2 }, { id: "1104", n: "1104 · 7500KV (2S)", g: 4.8, t: 82, i: 6.0, cells: 2 }, { id: "1204", n: "1204 · 5000KV (3S)", g: 6.4, t: 110, i: 6.5, cells: 3 }],
  bat: [{ id: "2s300", n: "2S 300 mAh 75C", g: 19, cells: 2, mah: 300, c: 75 }, { id: "2s450", n: "2S 450 mAh 75C", g: 28, cells: 2, mah: 450, c: 75 }, { id: "3s300", n: "3S 300 mAh 75C", g: 28, cells: 3, mah: 300, c: 75 }, { id: "3s450", n: "3S 450 mAh 75C", g: 40, cells: 3, mah: 450, c: 75 }],
  ring: [{ id: "80", n: "Practice ring · 80 cm opening", d: 0.8 }, { id: "60", n: "Standard ring · 60 cm opening", d: 0.6 }, { id: "40", n: "Expert ring · 40 cm opening", d: 0.4 }],
  level: [{ id: "easy", n: "Rookie defenders", v: 1.1, a: 3, lag: 0.45 }, { id: "mid", n: "Club defenders", v: 1.7, a: 5, lag: 0.3 }, { id: "hard", n: "Pro defenders", v: 2.4, a: 7, lag: 0.18 }],
};
export const SOC_DEFAULT = { cage: "pc", motor: "1104", bat: "2s450", ring: "80", level: "easy" };
export const socPart = (k, id) => SOC_PARTS[k].find(p => p.id === id) || SOC_PARTS[k][0];
export const SOC_HOME = [[-0.7, 1.8, -2.9], [0.7, 2.2, -2.9], [0, 1.3, -2.0]];
const SOC_DD = [0.7, 1.2, 1.7], SOC_OFF = [0, -0.45, 0.45];

/* design maths: mass, thrust (∝ voltage²), thrust-to-weight, hover throttle and current, flight time */
export function socCalc(d) { const cg = socPart("cage", d.cage), mo = socPart("motor", d.motor), ba = socPart("bat", d.bat);
  const mass = cg.g + 4 * mo.g + ba.g + SOC_FIXED, vr = ba.cells / mo.cells, tg = mo.t * Math.min(1.7, vr * vr), T = 4 * tg, tw = T / mass, need = mass / 4 / tg;
  const hoverC = (-0.4 + Math.sqrt(0.16 + 2.4 * Math.min(1, need))) / 1.2, fh = Math.min(1, need), imax = mo.i * Math.min(1.7, vr), Ihov = 4 * imax * Math.pow(fh, 1.5) + 0.35, ft = 0.8 * ba.mah / 1000 / Ihov * 60;
  const checks = []; if (mass > SOC_MASS_MAX) checks.push({ s: "e", t: `Over the ${SOC_MASS_MAX} g limit by ${(mass - SOC_MASS_MAX).toFixed(0)} g: not legal for this arena.` });
  if (vr > 1.2) checks.push({ s: "w", t: `${ba.cells}S battery on ${mo.cells}S motors: lots of thrust, but the motors run hot (current ×${vr.toFixed(1)}).` });
  if (vr < 0.9) checks.push({ s: "w", t: `${ba.cells}S battery on ${mo.cells}S motors: only ${Math.round(vr * vr * 100)} % of the rated thrust.` });
  if (tw < 2) checks.push({ s: "e", t: `Thrust-to-weight ${tw.toFixed(1)}: barely flies. Soccer needs ≥ 3.` }); else if (tw < 3) checks.push({ s: "w", t: `Thrust-to-weight ${tw.toFixed(1)}: flyable but slow to accelerate.` });
  return { d, cg, mo, ba, mass, tg, T, tw, hoverC, Ihov, imax, ft, legal: mass <= SOC_MASS_MAX, checks }; }
/* the airframe physics and battery numbers FlightRun needs, in the same shape as a kit */
export function socKit(d) { const c = socCalc(d), m = c.mass / 1000, mc = c.cg.g / 1000, arm = 0.04, tmax = c.tg * 9.81 / 1000;
  const Ixx = (m - mc) * arm * arm * 0.62 + 0.667 * mc * 0.1 * 0.1, Q_ = c.ba.mah / 1000;
  return { id: "soccer", c, phys: { mass: m, arm, tmax, km: 0.009, tau: 0.018, I: [Ixx, Ixx * 1.4, Ixx], drag: 0.7 * m * 1.8, adrag: Ixx * 3.5 },
    gain: Math.max(0.3, Math.min(15, (2.6 * 0.0672 / 2.6e-4) / (tmax * arm / Ixx))),
    veh: { name: `Soccer drone · ${c.mo.id} · ${c.ba.n.split(" ").slice(0, 2).join(" ")}`, cells: c.ba.cells, mah: c.ba.mah, Q: Q_, Rc: Math.max(0.004, Math.min(0.3, 0.15 / (Q_ * c.ba.c / 10))), Iav: 0.35, imax: c.imax, hoverRc: Math.max(0.05, Math.min(0.95, (c.hoverC - 0.06) / 0.7)) } }; }

/* mp (online match): { team: "A"|"B", role: "S"|"D", spawn: [x,y,z], dur: s, remotes: () => [{p, v, mass, team, live}] } */
export function socStart(run, design, defs, mp) { const s = run.sim, ri = socPart("ring", design.ring).d / 2, dir = mp && mp.team === "B" ? 1 : -1;
  s.p = mp ? [...mp.spawn] : [0, 0, SOC_A.startZ]; if (dir > 0) s.q = Q.fromEuler(0, 0, Math.PI);
  run.sk = { mp: !!mp, dir, team: mp ? mp.team : "A", role: mp ? mp.role : "S", remotes: mp ? mp.remotes : null, hitsP: 0, rz: dir * Math.abs(SOC_A.rz), rings: [{ z: dir * Math.abs(SOC_A.rz), ri }, { z: -dir * SOC_A.ownZ, ri }],
    goals: 0, shots: 0, rim: 0, rimT: -9, hitsD: 0, wall: 0, wallT: -9, ready: true, setT: mp ? mp.dur : 180, topV: 0,
    goalT: [], pz: s.p[2], ri, lv: socPart("level", design.level), hist: [], histT: 0, defs: mp ? [] : Array.from({ length: defs }, (_, i) => ({ p: [...SOC_HOME[i]], v: [0, 0, 0], hitT: -9, i })) }; }

export function socStep(run, dt) { const A = SOC_A, K = run.sk, s = run.sim, t = run.t, p = s.p, v = s.v, r = A.r; if (!K) return; s.crashed = false;
  let bump = false;   // net walls and ceiling: the cage bounces off
  if (Math.abs(p[0]) > A.hx - r) { p[0] = Math.sign(p[0]) * (A.hx - r); if (v[0] * Math.sign(p[0]) > 0) { v[0] *= -0.4; bump = true; } }
  if (Math.abs(p[2]) > A.hz - r) { p[2] = Math.sign(p[2]) * (A.hz - r); if (v[2] * Math.sign(p[2]) > 0) { v[2] *= -0.4; bump = true; } }
  if (p[1] > A.h - r) { p[1] = A.h - r; if (v[1] > 0) { v[1] *= -0.3; bump = true; } }
  if (bump && t - K.wallT > 0.4) { K.wall++; K.wallT = t; s.w = s.w.map(w => w + (Math.random() - 0.5) * 3); }
  const cy = A.ry;   // the rings: a 25 mm tube; the cage can bounce off the rim
  for (const RG of K.rings) { const R = K.ri + 0.0125, dz = p[2] - RG.z, dx = p[0], dyy = p[1] - cy, dIn = Math.hypot(dx, dyy);
    if (Math.abs(dz) < r + 0.02 && dIn > 1e-4) { const rp = [dx / dIn * R, cy + dyy / dIn * R, RG.z], n = p.map((q, k) => q - rp[k]), L = Math.hypot(...n);
      if (L < r + 0.0125 && L > 1e-6) { const u = n.map(q => q / L), vn = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; if (vn < 0) for (let k = 0; k < 3; k++) v[k] -= 1.5 * vn * u[k];
        for (let k = 0; k < 3; k++) p[k] = rp[k] + u[k] * (r + 0.0126); if (t - K.rimT > 0.4) { K.rim++; K.rimT = t; run.event("Hit the ring's rim"); s.w = s.w.map(w => w + (Math.random() - 0.5) * 4); } } } }
  const crossed = K.dir < 0 ? K.pz > K.rz && p[2] <= K.rz : K.pz < K.rz && p[2] >= K.rz;   // goal: the centre crosses the ring plane from the front, fully inside
  if (crossed) { const d = Math.hypot(p[0], p[1] - cy);
    if (K.role !== "S") { if (d < K.ri) run.event("Through the ring, but only the striker can score"); }
    else if (d < 1.0) { K.shots++; if (d <= K.ri - r + 0.015) { if (K.ready) { K.goals++; K.ready = false; K.goalT.push(t); run.event(`GOAL ${K.goals}`); run.onGoal && run.onGoal(K.goals); }
        else run.event("Through the ring, but not counted: return to your half first"); } else run.event("Shot missed the opening"); } }
  K.pz = p[2]; if (!K.ready && p[2] * K.dir < 0) { K.ready = true; run.event("Back in your half: strike ready"); }
  K.histT += dt; if (K.histT >= 0.01) { K.histT = 0; K.hist.push([t, [...p]]); while (K.hist.length && K.hist[0][0] < t - 1) K.hist.shift(); }
  const old = (K.hist.find(h => h[0] >= t - K.lv.lag) || [0, p])[1];   // defenders react to where you were a moment ago
  for (const D of K.defs) { let tgt; const i = D.i;
    if (old[2] < 1.2) { const c = [0, cy, K.rz], to = old.map((q, k) => q - c[k]), l = Math.max(0.01, Math.hypot(...to)), u = to.map(q => q / l), dd = Math.min(SOC_DD[i], l * 0.8), side = [u[2], 0, -u[0]], sl = Math.hypot(...side) || 1;
      tgt = [c[0] + u[0] * dd + side[0] / sl * SOC_OFF[i], c[1] + u[1] * dd, c[2] + u[2] * dd + side[2] / sl * SOC_OFF[i]]; } else tgt = SOC_HOME[i];
    tgt = [Math.max(-A.hx + r, Math.min(A.hx - r, tgt[0])), Math.max(0.3, Math.min(A.h - 0.3, tgt[1])), Math.max(-A.hz + r, Math.min(-0.3, tgt[2]))];
    const a = [0, 1, 2].map(k => 6 * (tgt[k] - D.p[k]) - 3.5 * D.v[k]), am = Math.hypot(...a); if (am > K.lv.a) for (let k = 0; k < 3; k++) a[k] *= K.lv.a / am;
    for (let k = 0; k < 3; k++) D.v[k] += a[k] * dt; const vm = Math.hypot(...D.v); if (vm > K.lv.v) for (let k = 0; k < 3; k++) D.v[k] *= K.lv.v / vm; for (let k = 0; k < 3; k++) D.p[k] += D.v[k] * dt;
    const n = p.map((q, k) => q - D.p[k]), dist = Math.hypot(...n);   // two 20 cm balls: momentum exchange, e = 0.6
    if (dist < 2 * r && dist > 1e-6) { const u = n.map(q => q / dist), ms = s.P.mass, md = 0.105, vr = (v[0] - D.v[0]) * u[0] + (v[1] - D.v[1]) * u[1] + (v[2] - D.v[2]) * u[2];
      if (vr < 0) { const j = -1.6 * vr / (1 / ms + 1 / md); for (let k = 0; k < 3; k++) { v[k] += j / ms * u[k]; D.v[k] -= j / md * u[k]; } s.w = s.w.map(w => w + (Math.random() - 0.5) * Math.min(8, j * 40));
        if (t - D.hitT > 0.4) { K.hitsD++; D.hitT = t; run.event("Blocked by a defender"); } }
      const ov = 2 * r - dist, fs = md / (ms + md); for (let k = 0; k < 3; k++) { p[k] += u[k] * ov * fs; D.p[k] -= u[k] * ov * (1 - fs); } } }
  if (K.mp && K.remotes) for (const o of K.remotes()) { if (!o.live) continue;   // other players: each player resolves the bump on their own drone
    const n = p.map((q, k) => q - o.p[k]), dist = Math.hypot(...n);
    if (dist < 2 * r && dist > 1e-6) { const u = n.map(q => q / dist), ms = s.P.mass, mo = o.mass || 0.1, vr = (v[0] - o.v[0]) * u[0] + (v[1] - o.v[1]) * u[1] + (v[2] - o.v[2]) * u[2];
      if (vr < 0) { const j = -1.6 * vr / (1 / ms + 1 / mo); for (let k = 0; k < 3; k++) v[k] += j / ms * u[k]; s.w = s.w.map(w => w + (Math.random() - 0.5) * Math.min(8, j * 40));
        K.hitT = K.hitT || {}; if (t - (K.hitT[o.id] ?? -9) > 0.4) { K.hitsP++; K.hitT[o.id] = t; run.event(`Bumped ${o.team === K.team ? "a team-mate" : "an opponent"}`); } }
      const ov = 2 * r - dist; for (let k = 0; k < 3; k++) p[k] += u[k] * ov * 0.5; } }
  const sp = Math.hypot(...v); if (run.armed && sp > K.topV) K.topV = sp;
  if (!K.mp && t >= K.setT && !run.done) run.done = `Full time: ${K.goals} goal${K.goals === 1 ? "" : "s"}`; }

export function socCoach(run, touch, match) { const K = run.sk, s = run.sim, A = SOC_A; if (!K) return null; const p = s.p, yaw = s.euler().yaw;
  if (K.mp && match) { const m = match.coach(); if (m) return m; }
  if (K.role !== "S") return { h: "Defender", t: "Only strikers score. Stay between the other team’s striker and your own ring and block their path. Bumping is allowed." };
  const fwd = [Math.sin(yaw), -Math.cos(yaw)], toRing = [-p[0], K.rz - p[2]];
  if (fwd[0] * toRing[0] + fwd[1] * toRing[1] < 0) return { h: "Turn", t: touch ? "The ring is behind you: turn with the left stick until it is in front." : "The ring is behind you: turn with A or D until it is in front." };
  if (!K.ready) return { h: "Return", t: "Goal! Now fly back over the white centre line into your half to re-arm your strike." };
  const dy = A.ry - p[1]; if (Math.abs(dy) > 0.25) return { h: "Height", t: dy > 0 ? "Climb to the ring’s height: about 2 m, level with the ring." : "Come down to the ring’s height: about 2 m." };
  if (Math.abs(p[0]) > Math.max(0.08, K.ri - 0.15)) { const right = (-p[0]) * Math.cos(yaw) > 0; return { h: "Line up", t: `Slide ${right ? "right" : "left"} until the ring is straight ahead.` }; }
  if (K.defs.some(D => Math.hypot(D.p[0] - p[0], D.p[2] - p[2]) < 0.7)) return { h: "Defender!", t: "A defender is in your path: dodge up, down or sideways, then line up again." };
  return { h: "Shoot", t: touch ? "Lined up: push the right stick forward through the ring." : "Lined up: fly straight forward (↑) through the ring." }; }

export function socRows(run, c, mission) { const K = run.sk, L = run.log, acc = K.shots ? K.goals / K.shots * 100 : 0, air = L.filter(q => q.armed && q.y > 0.2);
  const vmean = air.length ? air.reduce((a, q) => a + Math.hypot(q.vx, q.vy, q.vz), 0) / air.length : NaN;
  const rows = [["Result", run.done || "Stopped by the pilot"], ["Goals", String(K.goals)], ["Shots (within 1 m of the ring)", String(K.shots)], ["Accuracy", acc.toFixed(0) + " %"], ["Rim hits", String(K.rim)]];
  if (K.defs.length) rows.push(["Collisions with defenders", String(K.hitsD)]); rows.push(["Wall / ceiling bumps", String(K.wall)], ["Top speed", K.topV.toFixed(2) + " m/s"]);
  if (isFinite(vmean)) rows.push(["Mean speed in the air", vmean.toFixed(2) + " m/s"]); if (K.goalT.length) rows.push(["Time to first goal", K.goalT[0].toFixed(1) + " s"]);
  rows.push(["Drone mass", c.mass.toFixed(0) + " g"], [`Legal (≤ ${SOC_MASS_MAX} g)`, c.legal ? "yes" : "NO"], ["Thrust : weight", c.tw.toFixed(1) + " : 1"], ["Battery used", ((1 - run.soc) * 100).toFixed(0) + " %"]);
  if (run.t < K.setT - 0.01) rows.push(["Note", "Set ended early: only a full 3-minute set can pass."]);
  const need = mission === "soccer" ? 3 : 2; return { rows, pass: K.goals >= need && c.legal && run.t >= K.setT - 0.01, key: `${K.goals} goal${K.goals === 1 ? "" : "s"} · ${acc.toFixed(0)} % · ${K.topV.toFixed(1)} m/s` }; }
export { Q };
