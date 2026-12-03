/* The Flight Lab's Analyze step (ported from flAnalyse in dflab.js, flAnalyseExtra in dsim2.js and socAnalyse in
   dsoccer.js): the flight-log table, pass/fail, the student's predictions against the flight, and the anomalies
   that Diagnose asks about. analyseFlight(run, preds) → { rows:[[name, value, unit]], pass, key, pred, anoms, summary } */
import { MISSIONS, PAD_GATES, PAD_LAND, VIB, MPOS_NAME } from "./missions.js";
import { SOC_MASS_MAX } from "./soccer.js";

export function analyseFlight(R, preds) {
  const L = R.log, V = R.V, mis = R.mission, M = MISSIONS[mis], out = { rows: [], pass: false, key: "", anoms: [], pred: [], summary: "" }, air = L.filter(q => q.armed && q.y > 0.15);
  const row = (k, v, u = "") => out.rows.push([k, String(v), u]);
  const mean = (a, k) => a.length ? a.reduce((s, q) => s + q[k], 0) / a.length : NaN;
  const lastEv = R.events[R.events.length - 1]?.m || "";
  row("Mission", M.name); row("Vehicle", V.name); row("Result", R.done || lastEv); row("Flight time", R.t.toFixed(1), "s"); row("Max altitude", Math.max(0, ...L.map(q => q.y)).toFixed(2), "m");
  row("Battery used", Math.round((1 - R.soc) * 100), "%"); if (L.length) row("Min cell voltage (loaded)", Math.min(...L.map(q => q.Vc)).toFixed(2), "V");
  const hoverRows = L.filter(q => q.armed && Math.abs(q.vy) < 0.15 && q.y > 0.4 && Math.abs(q.roll) < 5 && Math.abs(q.pitch) < 5);
  const hThr = mean(hoverRows, "m1") / 4 + mean(hoverRows, "m2") / 4 + mean(hoverRows, "m3") / 4 + mean(hoverRows, "m4") / 4, hI = mean(hoverRows, "I");
  if (hoverRows.length > 20) { row("Hover motor command", (hThr * 100).toFixed(0), "%"); row("Hover current", hI.toFixed(2), "A"); }
  const cmp = (k, name, meas, u) => { const pv = parseFloat(preds[k]); out.pred.push({ name, pred: isNaN(pv) ? null : pv, meas, u, err: isNaN(pv) || !isFinite(meas) || meas === 0 ? null : (pv - meas) / Math.abs(meas) * 100 }); };
  if (mis === "hover") { out.pass = R.bestHold >= 10; row("Best continuous hold", R.bestHold.toFixed(1), "s"); const inb = air.filter(q => q.t > 2); const rms = Math.sqrt(mean(inb.map(q => ({ e: (q.y - 1) ** 2 })), "e")); if (isFinite(rms)) row("Altitude RMS error (after 2 s)", rms.toFixed(3), "m");
    const drift = Math.max(0, ...air.map(q => Math.hypot(q.x, q.z))); row("Max horizontal drift", drift.toFixed(2), "m"); out.key = `hold ${R.bestHold.toFixed(1)} s`; cmp("thr", "Hover throttle", hThr * 100, "%"); cmp("amps", "Hover current", hI, "A");
    const windy = R.wind && R.wind.W.v > 0;
    if (drift > 0.3) out.anoms.push({ id: "drift", title: "Drifted out of the circle", ev: `Max drift ${drift.toFixed(2)} m from the centre (limit 0.30 m).`, cause: windy && R.assist === "manual" ? "wind" : "drift", opts: windy ? ["drift", "wind", "cg"] : ["drift", "cg", "osc"], t: air.find(q => Math.hypot(q.x, q.z) > 0.3)?.t }); }
  if (mis === "step") { const st0 = 4, A = L.filter(q => q.t >= st0 && q.t < st0 + 0.15), B = L.filter(q => q.t >= st0 + 0.15 && q.t < st0 + 0.3);
    const peakA = Math.max(...A.map(q => q.rr)), peakB = -Math.min(...B.map(q => q.rr)), os = Math.max(Math.max(0, (peakA - 200) / 2), Math.max(0, (peakB - 200) / 2));
    const rA = A.find(q => q.rr >= 180), rB = B.find(q => q.rr <= -180), riseA = rA ? (rA.t - st0) * 1000 : NaN, riseB = rB ? (rB.t - st0 - 0.15) * 1000 : NaN, rise = Math.max(riseA, riseB);
    const tailA = A.filter(q => q.t > st0 + 0.08).map(q => q.rr), ring = tailA.length ? (Math.max(...tailA) - Math.min(...tailA)) / 2 : 0;
    const trackA = A.filter(q => q.t > st0 + 0.08), terr = trackA.length ? trackA.reduce((s, q) => s + Math.abs(q.rr - 200), 0) / trackA.length : NaN;
    row("Peak roll rate (+ step)", peakA.toFixed(0), "°/s"); row("Peak roll rate (− step)", (-peakB).toFixed(0), "°/s"); row("Overshoot (worst)", os.toFixed(1), "%");
    row("Rise time to 90 % (worst)", isFinite(rise) ? rise.toFixed(0) : "never reached", "ms"); row("Ringing after 80 ms (± amplitude)", ring.toFixed(0), "°/s"); row("Mean tracking error after 80 ms", isFinite(terr) ? terr.toFixed(0) : "—", "°/s");
    const RL = (V.auw || 0) > 600 ? 120 : 70; row("Rise-time limit for this size of drone", RL, "ms"); out.pass = os <= 15 && isFinite(rise) && rise <= RL && ring <= 20; out.key = `OS ${os.toFixed(0)} % · rise ${isFinite(rise) ? rise.toFixed(0) + " ms" : "—"}`; cmp("os", "Overshoot", os, "%"); if (isFinite(rise)) cmp("rise", "Rise time", rise, "ms");
    if (ring > 20) out.anoms.push({ id: "osc", title: "The roll rate rings (oscillates) around the command", ev: `±${ring.toFixed(0)} °/s of ringing 80 ms after the step; peak ${peakA.toFixed(0)} °/s.`, cause: R.pidK.d > 1.8 ? "dhigh" : "osc", opts: ["osc", "dhigh", "slow"], t: st0 });
    else if (os > 15) out.anoms.push({ id: "os", title: "Overshoot above 15 %", ev: `Peak ${Math.max(peakA, peakB).toFixed(0)} °/s for a 200 °/s command (${os.toFixed(0)} %).`, cause: "overshoot", opts: ["overshoot", "slow", "power"], t: st0 });
    if (!isFinite(rise) || rise > RL) out.anoms.push({ id: "slow", title: "Slow rise to the commanded rate", ev: isFinite(rise) ? `Rise time ${rise.toFixed(0)} ms (target ≤ ${RL} ms for this size).` : "The roll rate never reached 90 % of the command.", cause: R.pidK.d > 1.8 && R.pidK.p >= 0.8 ? "dhigh" : "slow", opts: ["slow", "dhigh", "sag"], t: st0 }); }
  if (mis === "gates") { row("Gates passed", `${R.gate} / 3`); row("Missed gate attempts", R.gateMiss); row("Landed on the pad", R.landedPad ? "yes" : "no"); out.pass = R.gate >= 3 && R.landedPad; out.key = `${R.gate}/3 gates · ${R.t.toFixed(1)} s`; if (out.pass) cmp("time", "Course time", R.t, "s");
    if (R.gateMiss) out.anoms.push({ id: "gate", title: "Passed outside a gate", ev: `${R.gateMiss} crossing(s) of a gate plane outside the 1 m opening.`, cause: "gate", opts: ["gate", "drift", "power"] }); }
  if (mis === "land" || mis === "gates") { const T = R.touch; if (T) { const pad = mis === "land" ? PAD_LAND : PAD_GATES, d = Math.hypot(T.x - pad[0], T.z - pad[2]); row("Touchdown speed", Math.abs(T.vz).toFixed(2), "m/s"); row("Distance from pad centre", (d * 100).toFixed(0), "cm");
      if (mis === "land") { out.pass = Math.abs(T.vz) <= 0.5 && d <= 0.15; out.key = `${Math.abs(T.vz).toFixed(2)} m/s · ${(d * 100).toFixed(0)} cm`; cmp("vz", "Touchdown speed", Math.abs(T.vz), "m/s"); cmp("err", "Distance from centre", d * 100, "cm"); }
      if (Math.abs(T.vz) > 0.5) out.anoms.push({ id: "hard", title: "Fast touchdown", ev: `Touched down at ${Math.abs(T.vz).toFixed(2)} m/s (target ≤ 0.5).`, cause: "hard", opts: ["hard", "power", "sag"], t: T.t }); }
    else if (mis === "land") out.key = "no touchdown"; }
  if (mis === "endure") { const ft = (R.tEnd || R.t) / 60; row("Flight time to cut-off", ft.toFixed(1), "min"); if (V.ftEst) row("Estimate in Real builds", V.ftEst.toFixed(1), "min"); out.pass = true; out.key = `${ft.toFixed(1)} min`; cmp("ft", "Flight time", ft, "min"); }
  if (mis === "free") { out.pass = !R.sim.crashed; out.key = R.sim.crashed ? "crashed" : "logged"; }
  if (M.soccer && R.sk) socAnalyse(R, out, row, cmp, mean);
  /* second realism pass: motor jitter, prop wash, the motor fault */
  if (R.jitN > 200) { const j = Math.sqrt(R.jit / R.jitN) * 100, vb = (VIB[R.vibK] || VIB.low).name; row("Motor command jitter (RMS step)", j.toFixed(2), "%"); row("Gyro noise / vibration", vb); row("Gyro filter cutoff", R.glpf, "Hz");
    if (j > 10) out.anoms.push({ id: "noise", title: "Noisy motor commands", ev: `The motor commands jump by ${j.toFixed(1)} % from one millisecond to the next (vibration: ${vb}, D ${Math.round(R.pidK.d * 100)} %, filter ${R.glpf} Hz). Real motors would run hot.`, cause: "dnoise", opts: ["dnoise", "osc", "sat"] }); }
  if (mis === "step" && R.glpf < 70) for (const a of out.anoms) if (a.id === "osc") { a.cause = "delay"; a.opts = ["delay", "osc", "dnoise"]; }
  if (R.washT > 0.3) out.anoms.push({ id: "wash", title: "Wobbly, fast vertical descent", ev: `Descended at up to ${R.washMax.toFixed(1)} m/s with little forward speed for ${R.washT.toFixed(1)} s; thrust dropped and the attitude wobbled.`, cause: "wash", opts: ["wash", "sag", "osc"] });
  if (mis === "fault" && R.fault) { const F = R.fault, ms = ["M1", "M2", "M3", "M4"], pre = L.filter(q => q.t > 2 && q.t < F.t), post = L.filter(q => q.t > F.t + 1.5);
    for (const m of ms) { const k = m.toLowerCase(); row(`${m} (${MPOS_NAME[m]}) command`, `${Math.round(mean(pre, k) * 100)} % → ${Math.round(mean(post, k) * 100)} %`); }
    const y0 = pre.length ? pre[pre.length - 1].yaw : 0; let yaw = 0; for (const q of L.filter(q => q.t > F.t)) { let d = q.yaw - y0; d = ((d + 540) % 360) - 180; yaw = Math.max(yaw, Math.abs(d)); }
    row("Largest yaw drift after the fault", yaw.toFixed(0), "°"); cmp("yaw", "Largest yaw drift", yaw, "°"); out.pass = !R.sim.crashed; out.key = R.sim.crashed ? "crashed" : `yaw drift ${yaw.toFixed(0)}°`;
    out.anoms.unshift({ id: "fault", title: `The drone lost its balance at ${F.t.toFixed(1)} s`, ev: "From that moment one motor's command rose and stayed higher than the others, and the nose turned. Look at the motor plot: which motor is weak?", cause: "f" + F.m, opts: ["fM1", "fM2", "fM3", "fM4"], t: F.t }); }
  /* generic checks */
  if (R.sim.crashed && !M.soccer) { const tip = !(R.touch && R.touch.vz < -2.5); out.anoms.push({ id: "crash", title: R.hitObs ? "Hit an obstacle" : tip ? "Tipped over" : "Crash", ev: R.events.filter(e => /Crash|Touched/.test(e.m)).slice(-1)[0]?.m || lastEv,
    cause: R.hitObs ? "obstacle" : R.skid ? "skid" : tip ? "tip" : "hard", opts: R.hitObs ? ["obstacle", "drift", "power"] : R.skid ? ["skid", "hard", "tip"] : ["tip", "hard", "power"] }); out.pass = false; }
  if (R.wind && R.wind.W.v > 0) row("Wind", `${R.wind.W.name} (mean ${R.wind.W.v.toFixed(1)} m/s, gusts)`);
  if (R.maxSat > 0.3) out.anoms.push({ id: "sat", title: "A motor was at 100 % for too long", ev: `Longest saturation ${R.maxSat.toFixed(2)} s.`, cause: "sat", opts: ["sat", "sag", "osc"] });
  if (hoverRows.length > 20 && hThr > 0.7 && !M.soccer) out.anoms.push({ id: "pow", title: "Very high hover throttle", ev: `Hover needs ${(hThr * 100).toFixed(0)} % motor command; thrust-to-weight ${(V.tw || 0).toFixed(1)} : 1.`, cause: "power", opts: ["power", "sag", "integ"] });
  const armedL = L.filter(q => q.armed); const vmin = armedL.length ? Math.min(...armedL.map(q => q.Vc)) : 9; if (mis !== "endure" && vmin < 3.45) out.anoms.push({ id: "sag", title: "Deep voltage sag under load", ev: `Cell voltage fell to ${vmin.toFixed(2)} V while ${Math.round((1 - R.soc) * 100)} % of the pack was used.`, cause: "sag", opts: ["sag", "power", "cg"] });
  const iMean = mean(air.filter(q => q.t > 3), "iR"), pMean = mean(air.filter(q => q.t > 3), "iP"); if (!M.soccer && isFinite(iMean) && (Math.abs(iMean) > 25 || Math.abs(pMean) > 25)) out.anoms.push({ id: "cg", title: "The I-term carried a steady correction", ev: `Mean integral roll ${iMean.toFixed(0)}, pitch ${pMean.toFixed(0)}: something pushes the drone to one side all the time.`, cause: "cg", opts: ["cg", "integ", "drift"] });
  out.summary = `${M.name}: ${out.pass ? "pass" : "not passed"} (${out.key})`; return out;
}

function socAnalyse(R, out, row, cmp, mean) { const K = R.sk, c = R.kit.c, L = R.log, mis = R.mission;
  out.rows = out.rows.filter(r => !/Hover motor|Hover current/.test(r[0]));
  const acc = K.shots ? K.goals / K.shots * 100 : 0, air = L.filter(q => q.armed && q.y > 0.2), vmean = mean(air.map(q => ({ v: Math.hypot(q.vx, q.vy, q.vz) })), "v");
  row("Goals", K.goals); row("Shots (ring-plane crossings within 1 m)", K.shots); row("Accuracy", acc.toFixed(0), "%"); row("Rim hits", K.rim); if (K.defs.length) row("Collisions with defenders", K.hitsD); row("Wall / ceiling bumps", K.wall);
  row("Top speed", K.topV.toFixed(2), "m/s"); if (isFinite(vmean)) row("Mean speed in the air", vmean.toFixed(2), "m/s");
  if (K.goalT.length) { row("Time to first goal", K.goalT[0].toFixed(1), "s"); if (K.goalT.length > 1) row("Mean time between goals", ((K.goalT[K.goalT.length - 1] - K.goalT[0]) / (K.goalT.length - 1)).toFixed(1), "s"); }
  row("Drone mass", c.mass.toFixed(0), "g"); row(`Legal (≤ ${SOC_MASS_MAX} g)`, c.legal ? "yes" : "NO"); row("Thrust : weight", c.tw.toFixed(1), ": 1");
  const need = mis === "soccer" ? 3 : 2; out.pass = K.goals >= need && c.legal && R.t >= K.setT - 0.01; out.key = `${K.goals} goal${K.goals === 1 ? "" : "s"} · ${acc.toFixed(0)} % · ${K.topV.toFixed(1)} m/s`;
  if (!K.mp && R.t < K.setT - 0.01) row("Note", "Set ended early: only a full 3-minute set can pass.");
  out.pred = []; cmp("goals", "Goals", K.goals, ""); if (mis === "soccer") cmp("vmax", "Top speed", K.topV, "m/s"); else cmp("hits", K.mp ? "Your collisions" : "Defender collisions", K.mp ? K.hitsP : K.hitsD, "");
  if (!c.legal) out.anoms.push({ id: "legal", title: "Drone over the mass limit", ev: `${c.mass.toFixed(0)} g; the arena limit is ${SOC_MASS_MAX} g. Goals do not count in a match.`, cause: "legal", opts: ["legal", "heavy", "power"] });
  if (K.rim >= 2) out.anoms.push({ id: "rim", title: "Shots bounced off the rim", ev: `${K.rim} rim hits for ${K.goals} goal(s).`, cause: "aim", opts: ["aim", "heavy", "sag"] });
  else if (K.shots - K.goals >= 3) out.anoms.push({ id: "miss", title: "Many shots missed the opening", ev: `${K.shots - K.goals} of ${K.shots} shots missed.`, cause: "aim", opts: ["aim", "timid", "power"] });
  if (K.defs.length && K.hitsD >= 4) out.anoms.push({ id: "block", title: "Blocked by defenders again and again", ev: `${K.hitsD} collisions in the set.`, cause: "evade", opts: ["evade", "heavy", "aim"] });
  if (K.topV < 1.6 && R.t > 30) out.anoms.push({ id: "slow", title: "Low top speed", ev: `Fastest moment ${K.topV.toFixed(2)} m/s; thrust-to-weight ${c.tw.toFixed(1)} : 1.`, cause: c.tw < 3 ? "heavy" : "timid", opts: ["heavy", "timid", "sag"] }); }

/* "My drone": a vehicle from the student's own measurements (ported from flMyVehicle in dsim2.js) */
export function myVehicle(my, base) { const b = base.veh; const mass = Math.max(30, +my.mass || b.auw), tg = Math.max(10, +my.thrust || b.T / 4), diag = Math.max(40, +my.diag || 190);
  const cells = Math.max(1, Math.min(6, +my.cells || b.cells)), mah = Math.max(100, +my.mah || b.mah), C = Math.max(5, +my.C || b.C);
  const m = mass / 1000, arm = diag / 2000 / Math.SQRT2, tmax = tg * 9.81 / 1000, Ixx = m * arm * arm * 0.62, Iyy = Ixx * 1.7, need = m * 9.81 / 4 / tmax, cH = (-0.4 + Math.sqrt(0.16 + 2.4 * Math.min(1, need))) / 1.2;
  const hoverRc = Math.max(0.05, Math.min(0.95, (cH - 0.06) / 0.7)), gk = Math.max(0.3, Math.min(15, (2.6 * 0.0672 / 2.6e-4) / (tmax * arm / Ixx)));
  const T = 4 * tg, tw = T / mass, Q = mah / 1000, Rc = Math.max(0.004, Math.min(0.3, 0.15 / (Q * C / 10))), fh = Math.min(1, mass / T);
  const imax = b.imax * (tg / (b.T / 4)) * (b.cells / cells), Ihov = 4 * imax * Math.pow(fh, 1.5) + b.Iav, ft = 0.8 * Q / Ihov * 60;
  return { phys: { mass: m, arm, tmax, km: 0.012, tau: 0.03, I: [Ixx, Iyy, Ixx], drag: 0.7 * m, adrag: Ixx * 3.5 }, gain: gk,
    veh: { ...b, name: "My drone (measured)", cells, mah, C, Q, Rc, imax, hoverRc, auw: mass, T, tw, ftEst: ft, hoverThrEst: fh, IhovEst: Ihov }, checks: tw < 1.6 ? [`Thrust-to-weight ${tw.toFixed(1)} : 1 is too low to fly safely.`] : [] }; }
