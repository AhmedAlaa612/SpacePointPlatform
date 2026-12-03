/* Flight controller setup, Betaflight Configurator style (ported from dbf.js): the instructor tasks from the manual
   (Table 23): board orientation, ELRS bind, motor map and direction, arm switch, failsafe, then a first hover flown on
   the simulator. State b lives in the bench store (state.bf); ctx says how the board was mounted and what the
   electrical bench measured.  ctx = { rot: 0..3 (AIO arrow), cg: {x,y}|null, dirWrong(k) → bool, airframeDone: bool, accLevel: bool } */
import { RigSim, RigController, rigQP, txFromKeys, R2D } from "./rig.js";
import { EXP_DIR } from "../quad.js";

export function bfFresh() { return { rev: {}, propsOut: false, accCal: false, align: 0, bound: false, phrase: "", chmap: "TAER", seen: {}, armAux: false, angleAux: false, armTested: false, motorsOk: false, mObs: {}, failsafe: null, fsTested: false, flown: false }; }
export const bfAlignOK = (b, ctx) => (((b.align - (ctx.rot || 0) * 90) % 360) + 360) % 360 === 0;
export const BF_ITEMS = [
  { id: "setup", t: "Setup · orientation", sub: "accelerometer, board alignment", done: (b, c) => b.accCal && bfAlignOK(b, c) },
  { id: "rx", t: "Receiver · ELRS", sub: "bind, channel map", done: b => b.bound && b.chmap === "AETR" && ["roll", "pitch", "yaw", "thr"].every(k => b.seen[k]) },
  { id: "modes", t: "Modes · arm switch", sub: "ARM on AUX1, angle mode", done: b => b.armAux && b.angleAux && b.armTested },
  { id: "motors", t: "Motors", sub: "order, direction, props in", done: b => b.motorsOk },
  { id: "fs", t: "Failsafe", sub: "stage 2 · drop", done: b => !!b.failsafe && b.fsTested },
  { id: "fly", t: "First hover", sub: "preflight, then fly", done: b => b.flown },
];
export const bfPreflightOK = (b, ctx) => b.accCal && bfAlignOK(b, ctx) && b.bound && b.chmap === "AETR" && b.armAux && b.motorsOk && !!b.failsafe;
export const bfPreflight = (b, ctx) => [["Accelerometer calibrated", b.accCal], ["Board alignment correct", bfAlignOK(b, ctx)], ["ELRS bound, channel map AETR", b.bound && b.chmap === "AETR"], ["ARM on a switch", b.armAux],
  ["Motor order and direction confirmed", b.motorsOk], ["Failsafe set", !!b.failsafe], ["Airframe built (Mechanical phase)", !!ctx.airframeDone]];
export const BF_GOAL = { setup: "Calibrate the accelerometer on a level surface and set the board alignment so the model copies the frame.", rx: "Bind ELRS, choose AETR, then move every stick to its end and watch its bar.",
  modes: "ARM on AUX1 and ANGLE on AUX2, then flip the arm switch on and off with the throttle low.", motors: "Every motor turns the right way for props in, then confirm.",
  fs: "Choose Drop, then test it: armed, throttle up a little, transmitter off.", fly: "All checks green, then a 5-second hover on the simulator." };
export const ALIGN_TEXT = ["arrow forward", "arrow to the right", "arrow backwards", "arrow to the left"];
export { EXP_DIR };

/* what the model shows when the frame is tilted, for the alignment test */
export function bfTilt(b, ctx, ax) { const off = ((ctx.rot || 0) * 90 - b.align + 360) % 360; const seen = off === 0 ? ax : off === 180 ? ax + " (reversed)" : ax === "pitch" ? "roll" : "pitch";
  return off === 0 ? `The model ${ax === "pitch" ? "pitched nose up" : "rolled right"}, like the frame. Alignment is right.` : `The frame ${ax === "pitch" ? "pitched up" : "rolled right"}, but the model showed ${seen}. Change the yaw alignment to match how the board is mounted.`; }

/* the flight sim behind the configurator: step(dt, b, item, ctx) → events [{kind,msg,award?}] */
export class BFSession {
  constructor(kit = "aio") { this.QP = rigQP(kit); this.sim = new RigSim("free", this.QP); this.ctl = new RigController(); this.fsT = 0; this.armed = false; this.hold = 0; this.msg = ""; }
  step(dt, TX, b, item, ctx) { const ev = [], s = this.sim; if (ctx.cg && !s.cg) s.cg = [ctx.cg.x / 1000, ctx.cg.y / 1000];
    txFromKeys(TX, dt);
    const tx = { ...TX }; if (b.chmap !== "AETR") { tx.roll = TX.thr * 2 - 1; tx.thr = (TX.roll + 1) / 2; }   // with TAER the channels land on the wrong axes
    let seenCh = false; const see = k => { if (b.seen[k] !== (b.chmap === "AETR")) { b.seen[k] = b.chmap === "AETR"; seenCh = true; } };
    if (TX.roll > 0.5) see("roll"); if (TX.pitch > 0.5) see("pitch"); if (TX.yaw > 0.5) see("yaw"); if (TX.thr > 0.6) see("thr"); if (seenCh) ev.push({ kind: "save" });
    if (!TX.on) { this.fsT += dt; if (this.fsT > 1.0 && this.armed) { this.armed = false; this.msg = "FAILSAFE · motors stopped"; if (b.failsafe && item === "fs" && !b.fsTested) { b.fsTested = true; ev.push({ kind: "ok", msg: "Failsafe worked: link lost, guard time over, motors stopped (stage 2: drop).", save: true }); } } } else this.fsT = 0;
    const want = TX.arm && b.armAux && b.bound && TX.on;
    if (want && !this.armed) { const e = s.euler(); const why = !b.accCal ? "accelerometer not calibrated" : Math.abs(e.roll) > 0.44 || Math.abs(e.pitch) > 0.44 ? "too tilted (> 25°)" : tx.thr > 0.05 ? "throttle not low" : item === "fly" && !bfPreflightOK(b, ctx) ? "preflight checklist not complete" : null;
      if (why) { if (this.msg !== why) ev.push({ kind: "warn", msg: `Arming blocked: ${why}.` }); this.msg = why; } else { this.armed = true; this.msg = "ARMED"; } }
    if (!want && this.armed) { this.armed = false; this.msg = "disarmed"; if (item === "modes" && b.armAux && !b.armTested) { b.armTested = true; ev.push({ kind: "save" }); } }
    const t = { ...tx, arm: this.armed, angle: true, on: TX.on };
    const mix = this.armed ? this.ctl.update(s, dt, t) : { M1: 0, M2: 0, M3: 0, M4: 0 };
    let cmd = mix; const rot = (ctx.rot || 0) * 90 - b.align;   // board alignment and ESC direction faults show in flight as on the real quad
    if (this.armed && ((rot % 360) + 360) % 360 !== 0) { s.kick[0] += (Math.random() - .5) * 0.002 * this.QP.kscale; s.kick[2] += (Math.random() - .5) * 0.002 * this.QP.kscale; }
    for (const k of ["M1", "M2", "M3", "M4"]) if (ctx.dirWrong && ctx.dirWrong(k) && this.armed) cmd = { ...cmd, [k]: cmd[k] * 0.3 };
    for (let i = 0; i < Math.max(1, Math.round(dt / 0.002)); i++) { s.cmd = cmd; s.step(Math.min(dt, 0.002)); }
    if (s.crashed) { this.armed = false; this.msg = "CRASH: disarmed"; ev.push({ kind: "err", msg: "Crash. Check alignment, motor direction and the props, then try again." }); s.reset(); }
    if (item === "fly" && this.armed) { if (s.p[1] > 0.3) this.hold += dt; if (this.hold > 5 && !b.flown) { b.flown = true; ev.push({ kind: "ok", msg: "First hover! 5 s in the air. +150", award: ["bf_fly", 150], save: true }); } }
    return ev; }
  status() { return { armed: this.armed, msg: this.msg, alt: this.sim.p[1] }; }
}
export const bfChannels = (TX, b) => { const tx = { ...TX }; if (b.chmap !== "AETR") { tx.roll = TX.thr * 2 - 1; tx.thr = (TX.roll + 1) / 2; }
  return [["Roll", tx.roll], ["Pitch", tx.pitch], ["Yaw", tx.yaw], ["Throttle", tx.thr * 2 - 1], ["AUX1", TX.arm ? 1 : -1]]; };
export { R2D };
