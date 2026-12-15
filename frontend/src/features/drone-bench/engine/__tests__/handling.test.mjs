// Unit tests for Drone Bench handling levels (Easy, Medium, Hard, FPV acro) and sensitivity scaling.
import { FlightRun } from "../flight.js";
import { HANDLING, actualRate, effectiveTiltDeg, handlingLabel, handlingTx, rcExpo } from "../handling.js";

let bad = 0;
const ok = (c, m) => {
  console.log(c ? "ok  " : "FAIL", m);
  if (!c) bad++;
};
const seed = s => {
  Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const R2D = 180 / Math.PI;

function fly(opts, script, T = 4) {
  seed(7);
  const r = new FlightRun({ mission: "free", ...opts });
  r.sim.p = [0, 2, 0];
  r.sim.ground = false;
  r.armed = true;
  r.zt = 2;
  r.wasAir = true;
  const out = [];
  for (let k = 0; k < T * 100; k++) {
    const t = k / 100;
    script(r, t);
    r.advance(0.01);
    const e = r.sim.euler();
    out.push({ t, roll: e.roll * R2D, rr: r.sim.rates().roll, y: r.sim.p[1], vx: r.sim.v[0], x: r.sim.p[0] });
  }
  return { r, out };
}
const at = (o, t) => o.out.reduce((b, s) => (Math.abs(s.t - t) < Math.abs(b.t - t) ? s : b));
const maxRoll = o => Math.max(...o.out.filter(s => s.t < 1.0).map(s => Math.abs(s.roll)));

// 1. Easy matches baseline behavior exactly
const keyRight = (r, t) => {
  if (t < 1.5) r.keyDown("arrowright");
  else r.keyUp("arrowright");
};
const a = fly({ assist: "pos" }, keyRight);
const b = fly({ assist: "pos", handling: "easy", sens: 1 }, keyRight);
ok(JSON.stringify(a.r.log) === JSON.stringify(b.r.log) && a.r.log.length > 100, "Easy equals legacy flight log byte-for-byte");
ok(new FlightRun({ handling: "easy", assist: "alt" }).assist === "alt", "Easy respects chosen flight assist");
ok(
  new FlightRun({ handling: "medium" }).assist === "alt" &&
    new FlightRun({ handling: "hard" }).assist === "manual" &&
    new FlightRun({ handling: "fpv" }).assist === "manual",
  "Medium forces Alt-hold; Hard and FPV force manual throttle",
);

// 2. Angle levels & drift
const hold = lvl =>
  fly(
    { handling: lvl, assist: "pos" },
    (r, t) => {
      r.sticks.r = t < 1.0 ? [1, 0] : [0, 0];
      r.sticks.l = [0, lvl === "easy" || lvl === "medium" ? 0 : -0.25];
    },
    2.5,
  );
const E = hold("easy");
const M = hold("medium");
const H = hold("hard");
ok(maxRoll(H) > 48 && maxRoll(H) < 62 && maxRoll(M) > 28 && maxRoll(M) < 40, "Hard leans ~55 deg, Medium ~35 deg");
ok(
  Math.abs(at(M, 2.4).vx) > 0.5 && Math.abs(at(E, 2.4).vx) < Math.abs(at(M, 2.4).vx),
  "Medium keeps drifting after stick release while Easy brakes",
);

// 3. FPV acro (Betaflight Actual rates)
const fp = fly(
  { handling: "fpv" },
  (r, t) => {
    r.sticks.r = t < 0.3 ? [0.5, 0] : [0, 0];
    r.sticks.l = [0, -0.3];
  },
  1.2,
);
const want = actualRate(0.5, HANDLING.fpv.rates.roll);
const peak = Math.max(...fp.out.filter(s => s.t > 0.1 && s.t < 0.3).map(s => s.rr));
ok(Math.abs(peak - want) / want < 0.15, `FPV half stick tracks ~${want.toFixed(0)} deg/s (got ${peak.toFixed(0)})`);
const r1 = at(fp, 0.6).roll;
const r2 = at(fp, 1.1).roll;
ok(Math.abs(r1) > 25 && Math.abs(r2 - r1) < 8, "FPV keeps its tilt after stick release (no self-level)");
ok(
  Math.abs(actualRate(1, HANDLING.fpv.rates.roll) - 670) < 0.01 &&
    Math.abs(actualRate(0.1, HANDLING.fpv.rates.roll) - 22.16) < 0.05 &&
    actualRate(-1, HANDLING.fpv.rates.roll) === -670,
  "Actual rates match Betaflight curve (670 full, ~22.2 at 10%, symmetric)",
);

// 4. Sensitivity slider scaling without early dead-zone clipping
const tx1 = handlingTx(HANDLING.fpv, { roll: 1, pitch: 0, yaw: 0 }, 1);
const tx15 = handlingTx(HANDLING.fpv, { roll: 1, pitch: 0, yaw: 0 }, 1.5);
const tx05 = handlingTx(HANDLING.fpv, { roll: 1, pitch: 0, yaw: 0 }, 0.5);
ok(
  Math.abs(tx15.rates.roll / tx1.rates.roll - 1.5) < 1e-9 && Math.abs(tx05.rates.roll / tx1.rates.roll - 0.5) < 1e-9,
  "Sensitivity scales FPV rates cleanly 50%-150%",
);
const lo = fly({ handling: "hard", sens: 0.6 }, r => {
  r.sticks.r = [0.5, 0];
  r.sticks.l = [0, -0.25];
}, 1);
const hi = fly({ handling: "hard", sens: 1.4 }, r => {
  r.sticks.r = [0.5, 0];
  r.sticks.l = [0, -0.25];
}, 1);
ok(maxRoll(hi) > maxRoll(lo) * 1.8, "Hard sensitivity scales mid-stick lean angle proportionally");
const hi70 = fly({ handling: "hard", sens: 1.5 }, r => {
  r.sticks.r = [0.7, 0];
  r.sticks.l = [0, -0.25];
}, 1);
const hi100 = fly({ handling: "hard", sens: 1.5 }, r => {
  r.sticks.r = [1.0, 0];
  r.sticks.l = [0, -0.25];
}, 1);
ok(maxRoll(hi100) > maxRoll(hi70) + 10 && effectiveTiltDeg(HANDLING.hard, 1.5) === 70, "High sensitivity uses full stick travel without early clipping");
ok(Math.abs(rcExpo(1, 0.3) - 1) < 1e-12 && rcExpo(0.5, 0.3) < 0.5, "rcExpo softens center while preserving full throw");

// 5. Ground-only level switch, locked assist, fallback, analyse metadata
const g = new FlightRun({ handling: "easy" });
ok(g.setHandling("fpv") && g.H.angle === false && g.assist === "manual", "On ground: switching to FPV succeeds");
const air = fly({ handling: "medium" }, () => {}, 0.2).r;
ok(air.setHandling("fpv") === false && air.handling === "medium", "Mid-air: switching handling level is blocked");
air.setAssist("pos");
ok(air.assist === "alt", "On Medium/Hard/FPV flight assist cannot be overridden by H key");
ok(new FlightRun({ handling: "fpv", sens: 9 }).sens === 1.5 && new FlightRun({ handling: "nope" }).handling === "easy", "Bad values clamp/fallback safely");
const res = fly({ handling: "hard", sens: 1.2 }, () => {}, 0.3).r.analyse();
ok(res.handling === "hard" && res.sens === 1.2 && handlingLabel("hard", 1.2) === "Hard (120%)", "Analyse records handling/sens and label avoids middots");

// 6. Regressions: soccer FPV yaw lift spike, 20ms tap roll, manual spring-back collective, R re-arm
seed(7);
const socYaw = new FlightRun({ mission: "soccer", handling: "fpv" });
socYaw.sim.p = [0, 1.5, 0];
socYaw.sim.ground = false;
socYaw.armed = true;
socYaw.inp.thr = socYaw.hoverThrottle();
for (let i = 0; i < 40; i++) socYaw.advance(0.01);
const vyBeforeYaw = socYaw.sim.v[1];
socYaw.keyDown("d");
for (let i = 0; i < 30; i++) socYaw.advance(0.01);
socYaw.keyUp("d");
ok(
  Math.abs(socYaw.sim.v[1] - vyBeforeYaw) < 0.25,
  `Soccer FPV yaw does not spike vertical speed (delta vy=${(socYaw.sim.v[1] - vyBeforeYaw).toFixed(2)} m/s)`,
);

seed(7);
const socTap = new FlightRun({ mission: "soccer", handling: "fpv" });
socTap.sim.p = [0, 1.5, 0];
socTap.sim.ground = false;
socTap.armed = true;
socTap.inp.thr = socTap.hoverThrottle();
socTap.keyDown("arrowright");
for (let i = 0; i < 2; i++) socTap.advance(0.01);
socTap.keyUp("arrowright");
for (let i = 0; i < 40; i++) socTap.advance(0.01);
const tapRollDeg = Math.abs(socTap.sim.euler().roll * R2D);
ok(tapRollDeg < 12, `Soccer FPV 20 ms tap stays crisp (${tapRollDeg.toFixed(1)} deg < 12 deg)`);

seed(7);
const kbColl = new FlightRun({ mission: "soccer", handling: "fpv" });
ok(kbColl.toggleArm() === true, "Keyboard FPV arms on ground");
kbColl.keyDown("w");
for (let i = 0; i < 80; i++) kbColl.advance(0.01);
kbColl.keyUp("w");
const yAtRelease = kbColl.sim.p[1];
for (let i = 0; i < 120; i++) kbColl.advance(0.01);
ok(
  Math.abs(kbColl.inp.thr - kbColl.hoverThrottle()) < 0.03 && kbColl.sim.p[1] < 2.9,
  `Airborne W release returns to hover throttle (${kbColl.inp.thr.toFixed(2)} vs ${kbColl.hoverThrottle().toFixed(2)})`,
);
ok(kbColl.toggleArm() === true && kbColl.armed === false, `R disarms after flight (was at ${yAtRelease.toFixed(2)} m)`);
for (let i = 0; i < 120; i++) kbColl.advance(0.01);
ok(kbColl.toggleArm() === true && kbColl.armed === true, "R cleanly re-arms after disarming (no lockout)");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
