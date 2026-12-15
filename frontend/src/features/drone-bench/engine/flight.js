/* One Flight Lab flight: pilot assists, battery, wind, ground effect, obstacles, mission rules and the
   50 Hz flight log. Ported from dflab.js / dsim.js. Framework-free: React drives it with step() and reads it. */
import { QuadSim, BFController, D2R, R2D } from "./quad.js";
import { kitOf } from "./kits.js";
import { MISSIONS, SPEED, WIND, ASSIST, GATES, PAD_GATES, PAD_LAND, gateObstacles, VIB } from "./missions.js";
import { analyseFlight } from "./analysis.js";
import { HANDLING, handlingOf, assistFor, shapeStick, handlingTx, SENS_MIN, SENS_MAX } from "./handling.js";
import { socKit, socStart, socStep, socRows, SOC_DEFAULT } from "./soccer.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const expo = v => v * 0.55 + 0.45 * v * v * v;                       // RC expo: gentle near the centre
export const ramp = (cur, tgt, dt, up, down) => { const r = (Math.abs(tgt) > Math.abs(cur) && Math.sign(tgt || 1) === Math.sign(cur || tgt || 1)) ? up : down;
  const d = tgt - cur, m = r * dt; return Math.abs(d) <= m ? tgt : cur + Math.sign(d) * m; };
const ocv = soc => { const T = [[0, 3.0], [0.03, 3.3], [0.1, 3.5], [0.2, 3.65], [0.4, 3.75], [0.6, 3.85], [0.85, 4.0], [1, 4.2]]; soc = clamp(soc, 0, 1);
  for (let i = 1; i < T.length; i++) if (soc <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i]; return va + (vb - va) * (soc - a) / (b - a); } return 4.2; };

export class FlightRun {
  constructor({ kit = "aio", mission = "hover", assist = "pos", speed = "slow", wind = "off", pid, alt, vib = "low", glpf = 100, veh, soccer, match, handling = "easy", sens = 1 } = {}) {
    this.handling = HANDLING[handling] ? handling : "easy";
    this.H = handlingOf(this.handling);
    this.sens = clamp(+sens || 1, SENS_MIN, SENS_MAX);
    assist = assistFor(this.handling, assist);
    this.M = MISSIONS[mission] || MISSIONS.hover; this.mission = this.M.id; this.isSoccer = !!this.M.soccer;
    this.kit = this.isSoccer ? socKit(soccer || SOC_DEFAULT) : veh ? { ...kitOf(kit), id: kitOf(kit).id, phys: veh.phys, veh: veh.veh, gain: veh.gain } : kitOf(kit);
    this.pidK = { p: 1, i: 1, d: 1, a: 1, ...(pid || {}) }; this.altK = { p: 1, d: 1, ...(alt || {}) }; this.vibK = VIB[vib] ? vib : "low"; this.glpf = glpf; if (this.isSoccer) wind = "off";
    this.assist = assist; this.speed = speed; this.windKey = wind;
    const s = this.sim = new QuadSim(this.kit.phys); this.tmax0 = s.P.tmax; this.ctl = new BFController({ p: this.pidK.p, i: this.pidK.i, d: this.pidK.d, angle: this.pidK.a, gain: this.kit.gain || 1 });
    this.V = this.kit.veh; this.inp = { thr: 0, roll: 0, pitch: 0, yaw: 0 }; this.keys = {}; this.keyAge = {}; this.sticks = { l: null, r: null };
    Object.assign(this, { t: 0, armed: false, zt: 0, iz: 0, soc: 1, volts: this.V.cells * 4.18, amps: 0, done: null, events: [], log: [], lastLogT: -1,
      gate: 0, gateMiss: 0, holdT: 0, bestHold: 0, touch: null, landedPad: false, wasAir: false, vzPrev: 0, vhPrev: 0, pz: null, hold: null, goal: null,
      pint: [0, 0], auto: null, paused: false, gq: [], gf: { roll: 0, pitch: 0, yaw: 0 }, battWarn: false, lowT: 0, obsT: -9, trail: [],
      maxSat: 0, satT: 0, washT: 0, washMax: 0, washWarn: false, jit: 0, jitN: 0, pmix: null, skid: false, hitObs: false, landing: false, tEnd: null, rollSP: null });
    this.fault = this.mission === "fault" ? { m: ["M1", "M2", "M3", "M4"][Math.floor(Math.random() * 4)], t: 4 + Math.random() * 2, eff: 0.55 } : null;
    if (this.M.auto) { this.armed = true; this.zt = 0; }
    const W = WIND[wind] || WIND.off, dir = Math.random() * Math.PI * 2;
    this.wind = { W, mean: [Math.cos(dir) * W.v, 0, Math.sin(dir) * W.v], g: [0, 0, 0], cur: [0, 0, 0] };
    this.obs = this.mission === "gates" ? gateObstacles() : []; this.rd = Math.max(0.06, s.P.arm * 1.93); this.prop = clamp(s.P.arm * 0.75, 0.025, 0.13);
    if (this.M.start === "air") { s.p = [0, 2, 0]; s.ground = false; this.armed = true; this.zt = 2; this.wasAir = true; if (this.assist === "manual") this.assist = "alt"; }
    this.match = this.M.mp ? match || null : null;
    if (this.isSoccer) socStart(this, soccer || SOC_DEFAULT, this.M.defs || 0, this.match ? { ...this.match.me(), spawn: this.match.spawn(), dur: this.match.duration(), remotes: () => this.match.remotes() } : null);
    this.event("Mission start: " + this.M.name); }

  event(m) { this.events.push({ t: +this.t.toFixed(2), m }); this.onEvent && this.onEvent(m); }
  get sp() { return SPEED[this.speed] || SPEED.slow; }

  /* ---- pilot commands ---- */
  hoverThrottle() {
    const P = this.sim.P;
    const need = Math.min(1, (P.mass * P.g) / (4 * Math.max(0.05, P.tmax)));
    const hoverC = (-0.4 + Math.sqrt(0.16 + 2.4 * need)) / 1.2;
    return clamp((hoverC - 0.06) / 0.7, 0.08, 0.85);
  }
  toggleArm() { const s = this.sim; if (!this.armed) { const e = s.euler(); const blk = this.match && this.match.armBlock(); if (blk) return this.event("Not armed. " + blk), false;
      if (Math.abs(e.roll) > 0.4 || Math.abs(e.pitch) > 0.4) return this.event("Not armed: tilted more than 25°"), false;
      if (!this.sticks.l) this.inp.thr = 0;
      if (this.assist === "manual" && this.inp.thr > 0.05) return this.event("Not armed: throttle not at zero"), false;
      this.armed = true; this.zt = s.p[1]; this.iz = 0; this.event("Armed"); } else { this.armed = false; if (!this.sticks.l) this.inp.thr = 0; this.event("Disarmed"); } return true; }
  autoFly(kind) { if (this.done) return; if (this.assist === "manual") return this.event("Auto take-off and landing need Beginner or Alt-hold");
    if (kind === "takeoff") { if (!this.armed && !this.toggleArm()) return; this.zt = Math.max(this.zt, this.sim.p[1]); this.auto = "takeoff"; this.event("Auto take-off"); }
    else if (this.armed) { this.zt = this.sim.p[1]; this.auto = "land"; this.event("Auto-landing"); } }
  setAssist(a) { if (!ASSIST[a]) return; if (!this.H.legacy) { this.event(`Flight mode is set by the ${this.H.name} handling level`); return; } this.assist = a; this.zt = this.sim.p[1]; this.iz = 0; this.inp.thr = 0; this.hold = null; this.event(ASSIST[a].name + " mode"); }
  setHandling(id) { if (!HANDLING[id] || id === this.handling) return true; if (this.armed && !this.sim.ground) { this.event("Land first to change the handling level"); return false; }
    this.handling = id; this.H = handlingOf(id); this.ctl.i = { roll: 0, pitch: 0, yaw: 0 };
    const a = assistFor(id, this.assist === "manual" && this.H.legacy ? "pos" : this.assist);
    this.assist = a; this.zt = this.sim.p[1]; this.iz = 0; this.inp.thr = 0; this.hold = null;
    this.event(`${this.H.name} handling (${ASSIST[a].name})`); return true; }
  setSens(v) { this.sens = clamp(+v || 1, SENS_MIN, SENS_MAX); }
  setSpeed(v) { if (SPEED[v]) { this.speed = v; this.event(SPEED[v].name + " speed"); } }
  keyDown(k) { if (!this.keys[k] && ["arrowup", "arrowdown", "arrowleft", "arrowright", "a", "d"].includes(k)) this.keyAge[k] = 0; this.keys[k] = true; }
  keyUp(k) { this.keys[k] = false; }
  clearKeys() { for (const k in this.keys) this.keys[k] = false; }

  /* ---- inputs: keys ramp in, a quick tap still counts for 0.25 s; touch sticks give values in −1…1 ---- */
  readInputs(dt) { const k = this.keys, I = this.inp, assist = this.assist !== "manual"; for (const q in this.keyAge) this.keyAge[q] += dt;
    const hk = q => k[q] || (this.keyAge[q] != null && this.keyAge[q] < 0.25); const ax = (p, n) => (hk(p) ? 1 : 0) - (hk(n) ? 1 : 0);
    const H = this.H, { l, r } = this.sticks;
    if (H.legacy) {
      if (assist) I.thr = ramp(I.thr, ax("w", "s"), dt, 2.5, 6); else if (k.w || k.s) I.thr = clamp(I.thr + ax("w", "s") * dt * 0.5, 0, 1);
      I.roll = ramp(I.roll, ax("arrowright", "arrowleft") * 0.6, dt, 2.4, 4); I.pitch = ramp(I.pitch, ax("arrowdown", "arrowup") * 0.6, dt, 2.4, 4); I.yaw = ramp(I.yaw, ax("d", "a") * 0.6, dt, 1.5, 5);
      if (l) { I.yaw = expo(l[0]) * 0.8; I.thr = assist ? expo(-l[1]) : clamp((1 - l[1]) / 2, 0, 1); } if (r) { I.roll = expo(r[0]) * 0.7; I.pitch = expo(r[1]) * 0.7; }
    } else {
      const axNow = (p, n) => (k[p] ? 1 : 0) - (k[n] ? 1 : 0);
      if (assist) {
        I.thr = ramp(I.thr, axNow("w", "s"), dt, 2.5, 6);
      } else if (!l) {
        // Spring-back keyboard collective: W climbs, S descends, releasing holds hover throttle once airborne.
        if (!this.armed) {
          I.thr = 0;
        } else if (k.w && !k.s) {
          const thrCap = Math.min(1, this.hoverThrottle() + 0.35);
          I.thr = ramp(I.thr, thrCap, dt, 1.4, 1.4);
        } else if (k.s && !k.w) {
          I.thr = ramp(I.thr, 0, dt, 1.6, 1.6);
        } else if (this.sim.ground) {
          I.thr = ramp(I.thr, 0, dt, 3.0, 3.0);
        } else {
          I.thr = ramp(I.thr, this.hoverThrottle(), dt, 2.5, 2.5);
        }
      }
      const K = H.key, acro = H.angle === false, g = K.gain, st = x => (acro ? clamp(x, -1, 1) : shapeStick(x, H));
      I.roll = ramp(I.roll, axNow("arrowright", "arrowleft") * g, dt, K.up, K.down);
      I.pitch = ramp(I.pitch, axNow("arrowdown", "arrowup") * g, dt, K.up, K.down);
      I.yaw = ramp(I.yaw, axNow("d", "a") * g, dt, K.up * 0.7, K.down);
      if (l) { I.yaw = st(l[0]); I.thr = assist ? expo(-l[1]) : clamp((1 - l[1]) / 2, 0, 1); }
      if (r) { I.roll = st(r[0]); I.pitch = st(r[1]); }
    }
    if (this.auto && Math.abs(I.thr) > 0.15) { this.auto = null; this.event("Auto take-off/landing cancelled by the pilot"); } }

  /* ---- advance real time; physics runs at 1 kHz ---- */
  advance(dtReal) { if (this.done || this.paused) return; const dt = 0.001; this.readInputs(dtReal); let left = Math.min(0.05, dtReal) * (this.M.fast || 1);
    while (left > 1e-9 && !this.done) { const h = Math.min(dt, left); this.step(h); left -= h; }
    const p = this.sim.p; const L = this.trail[this.trail.length - 1]; if (!L || Math.hypot(p[0] - L[0], p[2] - L[2]) > 0.05) { this.trail.push([p[0], p[1], p[2]]); if (this.trail.length > 600) this.trail.shift(); } }

  step(dt) { const s = this.sim, V = this.V, I = this.inp, M = this.M, P = s.P; this.t += dt; const t = this.t;
    /* battery: open-circuit voltage minus I·R; thrust scales with (V/V_nominal)² */
    let Im = 0; for (const m in s.thr) { const c = clamp(s.thr[m], 0, 1); Im += V.imax * Math.pow(0.6 * c * c + 0.4 * c, 1.5); }
    const Itot = (this.armed ? Im : 0) + V.Iav; const Vl = V.cells * Math.max(2.5, ocv(this.soc) - Itot * V.Rc);
    this.soc = Math.max(0, this.soc - Itot * dt / 3600 / V.Q); this.volts = Vl; this.amps = Itot; P.tmax = this.tmax0 * clamp(Math.pow(Vl / (V.cells * 3.85), 2), 0.3, 1.2);
    const tx = { arm: this.armed, angle: true, roll: 0, pitch: 0, yaw: 0, thr: 0 }; const sp = this.sp;
    /* cascaded height hold: height error → wanted climb rate (capped) → throttle; the I-term trims hover throttle */
    const altHold = climb => { if (climb != null) this.zt = clamp(this.zt + climb * dt, -0.2, 6); const e = this.zt - s.p[1]; const vzd = clamp(1.6 * this.altK.p * e, -0.9, 0.9), ev = vzd - s.v[1];
      if (this.armed && !s.ground) this.iz = clamp(this.iz + ev * dt * 0.35, -0.35, 0.35);
      const e2 = s.euler(); const tilt = Math.max(0.5, Math.cos(e2.roll) * Math.cos(e2.pitch)); return clamp((V.hoverRc + 0.32 * this.altK.d * ev + this.iz) / tilt, 0, 1); };
    /* a tilt wanted in WORLD axes → stick in the drone's own axes, whatever its heading */
    const toBody = (wx, wz, lim) => { const y = s.euler().yaw, c = Math.cos(y), sn = Math.sin(y); tx.roll = clamp(wx * c + wz * sn, -lim, lim); tx.pitch = clamp(-wx * sn + wz * c, -lim, lim); };
    const posHold = (xt, zt) => { const ex = xt - s.p[0], ez = zt - s.p[2], Pi = this.pint;
      if (!s.ground) { Pi[0] = clamp(Pi[0] + ex * dt * 0.35, -0.25, 0.25); Pi[1] = clamp(Pi[1] + ez * dt * 0.35, -0.25, 0.25); }
      toBody(0.55 * ex - 0.45 * s.v[0] + Pi[0], 0.55 * ez - 0.45 * s.v[2] + Pi[1], 0.45); };
    let rollSP = null; const as = this.assist;
    if (M.auto) { const tgt = Math.min(M.alt || 1, t * 0.6); this.zt = this.mission === "endure" && this.landing ? Math.max(-0.2, this.zt - 0.4 * dt) : tgt; tx.thr = altHold(null); posHold(0, 0);
      if (this.mission === "step") { rollSP = 0; if (t >= 4 && t < 4.3) { tx.angle = false; tx.roll = t < 4.15 ? 0.5 : -0.5; rollSP = t < 4.15 ? 200 : -200; tx.pitch = 0; tx.thr = Math.min(1, tx.thr * 1.05); } if (t > 7) this.done = "Step test complete"; }
      if (this.mission === "endure") { const vc = this.volts / V.cells; if (!this.landing && (vc < 3.3 || this.soc < 0.03) && t > 5) { this.landing = true; this.tEnd = t; this.event("Low-voltage cut-off: landing"); } if (this.landing && s.ground && t > this.tEnd + 1) { this.armed = false; this.done = "Landed after the battery cut-off"; } if (t > 3600 * 3) this.done = "Time limit"; }
      if (this.mission === "fault" && t > 14 && !this.done) this.done = "Fault test complete"; }
    else {
    if (this.H.legacy) { tx.roll = I.roll * sp.tilt; tx.pitch = I.pitch * sp.tilt; tx.yaw = I.yaw * sp.yaw; }
    else { Object.assign(tx, handlingTx(this.H, I, this.sens)); }
    if (as === "pos" && this.armed && !s.ground) { const sx = I.roll / 0.6, sz = I.pitch / 0.6;
      if (Math.abs(sx) < 0.05 && Math.abs(sz) < 0.05) { if (!this.hold) { this.hold = this.goal || [s.p[0], s.p[2]]; this.goal = null; } posHold(this.hold[0], this.hold[1]); }
      else { this.hold = null; const yw = s.euler().yaw, fx = Math.sin(yw), fz = -Math.cos(yw);
        const vm = sp.v * (this.isSoccer ? 1.3 : 1), vx = (-sz * fx + sx * Math.cos(yw)) * vm, vz = (-sz * fz + sx * Math.sin(yw)) * vm; this.goal = [s.p[0] + vx * 0.4, s.p[2] + vz * 0.4]; toBody(0.45 * (vx - s.v[0]), 0.45 * (vz - s.v[2]), 0.5); } }
    if (as === "pos" && s.ground) this.hold = null;
    const tgt = this.isSoccer ? 2.0 : 1.0; if (as !== "manual" && this.auto === "takeoff") { this.zt = Math.min(tgt, Math.max(this.zt, s.p[1]) + 0.5 * dt); if (Math.abs(s.p[1] - tgt) < 0.05 && this.zt >= tgt) { this.auto = null; this.event(`Auto take-off: holding ${tgt.toFixed(1)} m`); } }
    if (as !== "manual" && this.auto === "land") { this.zt = Math.max(-0.2, Math.min(this.zt, s.p[1]) - 0.35 * dt); if (s.ground && this.wasAir) { this.auto = null; this.armed = false; this.event("Auto-landed and disarmed"); } }
    tx.thr = as !== "manual" ? (this.auto ? altHold(null) : altHold(I.thr * sp.climb)) : I.thr; const ceil = this.isSoccer ? 2.8 : 3; if (this.zt > ceil) this.zt = ceil; if (as !== "manual" && !this.armed) this.zt = s.p[1]; }
    this.rollSP = rollSP;
    /* the controller sees the gyro through a 4 ms delay and a 100 Hz filter, like a real flight controller */
    const raw = s.rates(); this.noise(raw, s, t); this.gq.push(raw); while (this.gq.length > 4) this.gq.shift(); const old = this.gq[0], a = Math.min(1, dt * 2 * Math.PI * this.glpf); for (const k of ["roll", "pitch", "yaw"]) this.gf[k] += (old[k] - this.gf[k]) * a;
    const mix = this.ctl.update({ euler: () => s.euler(), rates: () => this.gf }, dt, tx); this.mix = mix; this.jitter(mix, s);
    s.cmd = this.fault && t >= this.fault.t ? { ...mix, [this.fault.m]: mix[this.fault.m] * this.fault.eff } : mix; s.step(dt); if (this.isSoccer) socStep(this, dt);
    /* prop wash: dropping straight down faster than 1 m/s puts the props in their own downwash */
    if (!s.ground && this.armed && !this.isSoccer) { const vh = Math.hypot(s.v[0], s.v[2]), vd = -s.v[1], kw = clamp((vd - 1.0) / 1.5, 0, 1) * Math.max(0, 1 - vh / 1.2);
      if (kw > 0) { s.v[1] -= kw * 0.35 * s.totalThrust() / P.mass * dt; if (Math.random() < dt * 25) { const tk = kw * 0.004 * (P.I[0] / 2.6e-4); s.kick[0] += (Math.random() - 0.5) * tk; s.kick[2] += (Math.random() - 0.5) * tk; }
        this.washT += dt; this.washMax = Math.max(this.washMax, vd); if (!this.washWarn && this.washT > 0.3) { this.washWarn = true; this.event("Prop wash: descending into the props' own downwash"); } } }
    /* saturation */ const mxs = Math.max(...Object.values(s.thr)); if (this.armed && mxs > 0.97) { this.satT += dt; this.maxSat = Math.max(this.maxSat, this.satT); } else this.satT = 0;
    /* wind with gusts, ground effect, obstacles */
    const Wd = this.wind; if (Wd.W.v > 0) { const k = Math.exp(-dt / 1.5), sg = Wd.W.g * Math.sqrt(1 - k * k); for (const i of [0, 2]) Wd.g[i] = Wd.g[i] * k + sg * (Math.random() * 2 - 1) * 1.7;
      Wd.cur = [Wd.mean[0] + Wd.g[0], 0, Wd.mean[2] + Wd.g[2]]; if (!s.ground) { const aw = P.drag / P.mass; s.v[0] += aw * Wd.cur[0] * dt; s.v[2] += aw * Wd.cur[2] * dt; } }
    if (!s.ground && s.p[1] < 0.4 && this.armed) { const h = Math.max(0.02, s.p[1] + 0.03), q = this.prop / (4 * h), ge = Math.min(1.25, 1 / Math.max(0.2, 1 - q * q)); if (ge > 1.001) s.v[1] += (ge - 1) * s.totalThrust() / P.mass * dt; }
    for (const o of this.obs) { const ab = o.b.map((v, i) => v - o.a[i]), ap = s.p.map((v, i) => v - o.a[i]); const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1e-9;
      const u = clamp((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / L2, 0, 1); const n = s.p.map((v, i) => v - (o.a[i] + ab[i] * u)); const d = Math.hypot(...n);
      if (d < this.rd + o.r && d > 1e-6) { const nn = n.map(x => x / d), vn = s.v[0] * nn[0] + s.v[1] * nn[1] + s.v[2] * nn[2];
        if (vn < 0) { if (-vn > 1.0 && !this.done) { s.crashed = true; this.hitObs = true; this.done = "Crash: hit a gate frame"; } for (let k = 0; k < 3; k++) s.v[k] -= 1.5 * vn * nn[k];
          if (t - this.obsT > 0.4) { this.obsT = t; this.event("Touched an obstacle"); } } } }
    /* battery warning and failsafe landing */
    if (this.armed && !s.ground) { const vc = Vl / V.cells; if (vc < 3.5 && !this.battWarn) { this.battWarn = true; this.event("Low battery warning"); }
      this.lowT = vc < 3.3 ? this.lowT + dt : 0; if (this.lowT > 1 && this.auto !== "land" && as !== "manual") { this.zt = s.p[1]; this.auto = "land"; this.event("Battery failsafe: landing"); } }
    /* mission rules */ const p = s.p;
    if (this.mission === "hover" && this.armed) { const ok = Math.abs(p[1] - 1) <= 0.15 && Math.hypot(p[0], p[2]) <= 0.3; this.holdT = ok ? this.holdT + dt : 0; this.bestHold = Math.max(this.bestHold, this.holdT); if (this.holdT >= 10 && !this.done) this.done = "Hover held for 10 s"; }
    if (this.mission === "gates" && this.gate < 3) { const G = GATES[this.gate], pz = this.pz ?? p[2];
      if (pz > G[2] && p[2] <= G[2]) { if (Math.abs(p[0] - G[0]) <= 0.5 && Math.abs(p[1] - G[1]) <= 0.5) { this.gate++; this.event(`Gate ${this.gate} passed`); } else { this.gateMiss++; this.event(`Missed gate ${this.gate + 1}`); } } }
    this.pz = p[2];
    if (s.ground && t > 0.5 && this.wasAir && !this.touch) { this.touch = { t, vz: this.vzPrev, vh: this.vhPrev, x: p[0], z: p[2] }; this.event(`Touchdown at ${Math.abs(this.vzPrev).toFixed(2)} m/s`);
      if (this.vhPrev > 1.5 && !this.done && !this.isSoccer) { s.crashed = true; this.skid = true; this.done = `Crash: touched down moving sideways at ${this.vhPrev.toFixed(1)} m/s`; }
      const pad = this.mission === "gates" ? PAD_GATES : this.mission === "land" ? PAD_LAND : null;
      if (pad) { this.landedPad = Math.hypot(p[0] - pad[0], p[2] - pad[2]) <= 0.35; if (this.mission === "land" || (this.mission === "gates" && this.gate >= 3)) this.done = this.done || (this.landedPad ? "Landed on the pad" : "Landed off the pad"); } }
    if (!s.ground) { this.wasAir = true; this.touch = null; } this.vzPrev = s.v[1]; this.vhPrev = Math.hypot(s.v[0], s.v[2]);
    if (s.crashed && !this.done) this.done = this.touch && this.touch.vz < -2.5 ? "Crash: hard landing" : "Crash: tipped over";
    if (!this.isSoccer && (Math.abs(p[0]) > 9 || Math.abs(p[2]) > 12 || p[1] > 8) && !this.done) this.done = "Flew out of the test area";
    if (t > 150 && !this.done && this.mission !== "free" && !this.isSoccer && !M.auto) this.done = "Time limit (150 s)";
    const every = M.fast ? 0.2 : this.mission === "step" && t > 3.95 && t < 4.6 ? 0.001 : 0.02; if (t - this.lastLogT >= every - 1e-9) { this.lastLogT = t; const e = s.euler(), r = s.rates();
      this.log.push({ t: +t.toFixed(3), x: p[0], y: p[1], z: p[2], vx: s.v[0], vy: s.v[1], vz: s.v[2], roll: e.roll * R2D, pitch: e.pitch * R2D, yaw: e.yaw * R2D, rr: r.roll, pr: r.pitch, yr: r.yaw,
        thr: tx.thr, m1: clamp(mix.M1, 0, 1), m2: clamp(mix.M2, 0, 1), m3: clamp(mix.M3, 0, 1), m4: clamp(mix.M4, 0, 1), V: Vl, Vc: Vl / V.cells, I: Itot, zt: this.zt, armed: this.armed ? 1 : 0, wx: Wd.cur[0], wz: Wd.cur[2], soc: this.soc, rollSP: this.rollSP, iR: this.ctl.i.roll, iP: this.ctl.i.pitch }); }
    if (this.done && !this._ended) { this._ended = true; this.event(this.done); } }

  /* gyro noise and frame vibration (what the controller sees), and how much the motor commands jump */
  noise(raw, s, t) { if (!this.armed) return; const Vb = VIB[this.vibK] || VIB.low, th = Object.values(s.thr).reduce((x, y) => x + y, 0) / 4;
    const fq = 120 + 300 * th, w = 2 * Math.PI * fq * t, A = Vb.a * (0.3 + th), g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.4 * Vb.s;
    raw.roll += g() + A * Math.sin(w); raw.pitch += g() + A * Math.sin(w * 1.03 + 1); raw.yaw += g() * 0.5 + A * 0.3 * Math.sin(w * 0.97 + 2); }
  jitter(mix, s) { if (!this.armed || s.ground) { this.pmix = null; return; } if (this.pmix) { let d = 0; for (const k in mix) d += (mix[k] - this.pmix[k]) ** 2; this.jit += d / 4; this.jitN++; } this.pmix = { ...mix }; }

  /* ---- results: the Analyze step (rows, pass, prediction vs flight, anomalies for Diagnose) ---- */
  analyse(preds) { const out = analyseFlight(this, preds || {}); if (this.isSoccer && this.sk.mp && this.match) this.match.analyse(this, out);
    return { mission: this.mission, ...out, crashed: this.sim.crashed, t: this.t, at: Date.now(), kit: this.isSoccer ? "soccer" : this.kit.id, assist: this.assist, handling: this.handling, sens: this.sens, speed: this.speed, wind: this.isSoccer ? "off" : this.windKey, pid: { ...this.pidK }, veh: this.V.name }; }

  csv() { const L = this.log; if (!L.length) return ""; const k = Object.keys(L[0]); return k.join(",") + "\n" + L.map(r => k.map(c => typeof r[c] === "number" ? +r[c].toFixed(4) : r[c]).join(",")).join("\n"); }
}
export { D2R, R2D };
