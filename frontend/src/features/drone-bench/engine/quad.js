/* Quadcopter physics and a Betaflight-style controller, ported from the Drone Bench (dflight.js).
   World axes: y up, −z forward, x right. Units: metres, seconds, newtons. Pure functions and classes:
   no DOM, no globals, so it runs in React, in a Web Worker or in Node tests. */

export const D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const MOTOR_POS = { M1: [1, 1], M2: [1, -1], M3: [-1, 1], M4: [-1, -1] };   // x, z sign (body)
export const MOTOR_SPIN = { M1: -1, M2: 1, M3: 1, M4: -1 };                        // +1 = CCW seen from above
export const EXP_DIR = { M1: "CW", M2: "CCW", M3: "CCW", M4: "CW" };               // Betaflight Quad X, props in
export const MOTOR_POSITION = { M1: "rear right", M2: "front right", M3: "rear left", M4: "front left" };

/* quaternion helpers [w,x,y,z]; aviation angles: roll + = right side down, pitch + = nose up, yaw + = nose right */
export const Q = {
  mul: (a, b) => [a[0]*b[0]-a[1]*b[1]-a[2]*b[2]-a[3]*b[3], a[0]*b[1]+a[1]*b[0]+a[2]*b[3]-a[3]*b[2], a[0]*b[2]-a[1]*b[3]+a[2]*b[0]+a[3]*b[1], a[0]*b[3]+a[1]*b[2]-a[2]*b[1]+a[3]*b[0]],
  norm: q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l); },
  conj: q => [q[0], -q[1], -q[2], -q[3]],
  rot: (q, v) => { const r = Q.mul(Q.mul(q, [0, ...v]), Q.conj(q)); return [r[1], r[2], r[3]]; },
  axis: (ax, a) => { const s = Math.sin(a / 2); return [Math.cos(a / 2), ax[0]*s, ax[1]*s, ax[2]*s]; },
  fromEuler: (roll, pitch, yaw) => Q.mul(Q.axis([0, 1, 0], -yaw), Q.mul(Q.axis([1, 0, 0], pitch), Q.axis([0, 0, 1], -roll))),
  toEuler: q => { const f = Q.rot(q, [0, 0, -1]), r = Q.rot(q, [1, 0, 0]), u = Q.rot(q, [0, 1, 0]);
    return { roll: Math.atan2(-r[1], u[1]), pitch: Math.asin(Math.max(-1, Math.min(1, f[1]))), yaw: Math.atan2(f[0], -f[2]) }; },
};

/* Physical parameters of one airframe. tmax: max thrust per motor (N); km: yaw torque per newton; tau: motor lag (s). */
export const DEFAULT_PHYS = { mass: 0.165, arm: 0.0672, tmax: 2.6, km: 0.016, tau: 0.025, I: [2.6e-4, 4.4e-4, 2.6e-4], drag: 0.12, adrag: 0.0009, g: 9.81 };

export class QuadSim {
  constructor(phys = DEFAULT_PHYS) { this.P = { ...DEFAULT_PHYS, ...phys }; this.reset(); }
  reset() { this.p = [0, 0, 0]; this.v = [0, 0, 0]; this.q = [1, 0, 0, 0]; this.w = [0, 0, 0];
    this.cmd = { M1: 0, M2: 0, M3: 0, M4: 0 }; this.thr = { M1: 0, M2: 0, M3: 0, M4: 0 }; this.t = 0; this.ground = true; this.kick = [0, 0, 0]; this.crashed = false; this.acc = [0, 0, 0]; }
  euler() { return Q.toEuler(this.q); }
  rates() { return { roll: -this.w[2] * R2D, pitch: this.w[0] * R2D, yaw: -this.w[1] * R2D }; }   // deg/s
  thrustOf(c) { const P = this.P; return P.tmax * c * c * 0.6 + P.tmax * c * 0.4; }
  totalThrust() { let T = 0; for (const m in this.thr) T += this.thrustOf(Math.max(0, Math.min(1, this.thr[m]))); return T; }
  step(dt) { const P = this.P; this.t += dt;
    for (const m in this.cmd) { const c = Math.max(0, Math.min(1, this.cmd[m] || 0)); this.thr[m] += (c - this.thr[m]) * Math.min(1, dt / P.tau); }
    let T = 0, tq = [0, 0, 0];
    for (const m in this.thr) { const f = this.thrustOf(this.thr[m]); T += f; const [sx, sz] = MOTOR_POS[m]; const x = sx * P.arm, z = sz * P.arm;
      tq[0] += -z * f; tq[2] += x * f; tq[1] += -MOTOR_SPIN[m] * P.km * f; }       // reaction torque opposes the prop's spin
    tq = tq.map((v, i) => v + this.kick[i] - P.adrag * this.w[i]); this.kick = this.kick.map(v => v * 0.9);
    if (!this.ground && this.cg) { tq[0] += -P.mass * P.g * this.cg[1]; tq[2] += -P.mass * P.g * this.cg[0]; }   // CG off the thrust centre
    const I = P.I, w = this.w, Iw = [I[0]*w[0], I[1]*w[1], I[2]*w[2]];
    const gyro = [w[1]*Iw[2]-w[2]*Iw[1], w[2]*Iw[0]-w[0]*Iw[2], w[0]*Iw[1]-w[1]*Iw[0]];
    this.w = this.w.map((v, i) => v + (tq[i] - gyro[i]) / I[i] * dt);
    const dq = Q.mul(this.q, [0, ...this.w]); this.q = Q.norm(this.q.map((v, i) => v + 0.5 * dq[i] * dt));
    const up = Q.rot(this.q, [0, 1, 0]);
    let a = [up[0]*T/P.mass, up[1]*T/P.mass - P.g, up[2]*T/P.mass].map((v, i) => v - P.drag * this.v[i] / P.mass);
    if (this.ground && a[1] <= 0) { a = [0, 0, 0]; this.v = [0, 0, 0]; this.w = this.w.map(v => v * 0.8); const e = this.euler(); if (Math.abs(e.roll) > 1.2 || Math.abs(e.pitch) > 1.2) this.crashed = true; }
    else { this.ground = false; this.v = this.v.map((v, i) => v + a[i] * dt); this.p = this.p.map((v, i) => v + this.v[i] * dt);
      if (this.p[1] <= 0) { const hard = this.v[1] < -2.5; this.p[1] = 0; this.v = [0, 0, 0]; this.ground = true; const e = this.euler();
        if (hard || Math.abs(e.roll) > 0.9 || Math.abs(e.pitch) > 0.9) this.crashed = true; this.q = Q.fromEuler(0, 0, e.yaw); this.w = [0, 0, 0]; } }
    this.acc = a; }
}

/* Quad X mixer, props in. roll + = right side down, pitch + = nose up, yaw + = nose right */
export const mixQuadX = (t, roll, pitch, yaw) => ({ M1: t - roll - pitch - yaw, M2: t - roll + pitch + yaw, M3: t + roll - pitch + yaw, M4: t + roll + pitch - yaw });

/* Betaflight-style angle/acro controller: a self-level loop on top of a rate PID. */
export class BFController {
  constructor({ p = 1, i = 1, d = 1, angle = 1, gain = 1 } = {}) { this.gain = gain; this.i = { roll: 0, pitch: 0, yaw: 0 }; this.prev = { roll: 0, pitch: 0, yaw: 0 }; this.ang = 5 * angle;
    this.pid = { roll: [0.0016*p, 0.0012*i, 0.00003*d], pitch: [0.0016*p, 0.0012*i, 0.00003*d], yaw: [0.003, 0.002, 0] }; }
  update(view, dt, tx) { const e = view.euler(), r = view.rates();
    if (!tx.arm) { this.i = { roll: 0, pitch: 0, yaw: 0 }; return { M1: 0, M2: 0, M3: 0, M4: 0 }; }
    const sp = tx.rates
      ? { ...tx.rates }
      : { roll: tx.angle ? (tx.roll*35 - e.roll*R2D) * this.ang : tx.roll*400, pitch: tx.angle ? (tx.pitch*35 - e.pitch*R2D) * this.ang : tx.pitch*400, yaw: tx.yaw*200 };
    const out = {}; for (const ax of ["roll", "pitch", "yaw"]) { const err = sp[ax] - r[ax]; this.i[ax] = Math.max(-150, Math.min(150, this.i[ax] + err*dt));
      const dd = (r[ax] - this.prev[ax]) / dt; this.prev[ax] = r[ax]; const [P, I, D] = this.pid[ax]; out[ax] = (P*err + I*this.i[ax] - D*dd) * this.gain; }
    const baseThr = 0.06 + tx.thr * 0.7;
    if (tx.airmode) {
      // Cap yaw authority and proportionally scale mixer deltas to motor headroom so turning never creates fake lift spikes.
      out.yaw = Math.max(-0.18, Math.min(0.18, out.yaw));
      const raw = mixQuadX(0, out.roll, out.pitch, out.yaw);
      const maxDelta = Math.max(Math.abs(raw.M1), Math.abs(raw.M2), Math.abs(raw.M3), Math.abs(raw.M4));
      const headroom = Math.max(0.05, Math.min(baseThr, 1 - baseThr));
      if (maxDelta > headroom) {
        const sc = headroom / maxDelta;
        out.roll *= sc;
        out.pitch *= sc;
        out.yaw *= sc;
      }
    }
    return mixQuadX(baseThr, out.roll, out.pitch, out.yaw); }   // throttle stick → motor command range, as on the transmitter
}
