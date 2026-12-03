import { PA } from "./rocketPhysics";

export const N2O = { Tc: 309.57, Pc: 72.51e5, rhoc: 452, M: 0.044013 };
const N2O_CPL = 2400;
const G0 = 9.80665;

export function n2oPvap(T: number) {
  const th = 1 - T / N2O.Tc;
  if (th <= 0) return N2O.Pc;
  const b = [-6.71893, 1.35966, -1.3779, -4.051];
  return N2O.Pc * Math.exp((N2O.Tc / T) * (b[0] * th + b[1] * Math.pow(th, 1.5) + b[2] * Math.pow(th, 2.5) + b[3] * Math.pow(th, 5)));
}

export function n2oRhoL(T: number) {
  const th = Math.max(1e-4, 1 - T / N2O.Tc);
  const b = [1.72328, -0.8395, 0.5106, -0.10412];
  return N2O.rhoc * Math.exp(b[0] * Math.pow(th, 1 / 3) + b[1] * Math.pow(th, 2 / 3) + b[2] * th + b[3] * Math.pow(th, 4 / 3));
}

export function n2oRhoV(T: number) {
  const P = n2oPvap(T);
  const Z = 1 - 0.62 * (P / N2O.Pc);
  return (P * N2O.M) / (Math.max(0.3, Z) * 8.314 * T);
}

export function n2oHv(T: number) {
  const th = Math.max(0, 1 - T / N2O.Tc);
  return 376e3 * Math.pow(th, 0.31);
}

export const R2S_FUELS: Record<string, { n: string; rho: number; a: number; nexp: number; cs: number; ofo: number; note: string }> = {
  paraffin: { n: "Paraffin wax", rho: 900, a: 0.155, nexp: 0.5, cs: 1600, ofo: 7.5, note: "Liquefying fuel: fast regression rate allows compact cylindrical grains." },
  htpb: { n: "HTPB rubber", rho: 930, a: 0.198, nexp: 0.325, cs: 1550, ofo: 7.0, note: "Polymer fuel: structurally tough, slower regression." },
};

export const R2S_MATS: Record<string, { n: string; sy: number; su: number }> = {
  al6061: { n: "Aluminium 6061-T6", sy: 276e6, su: 310e6 },
  ss316: { n: "Stainless 316", sy: 205e6, su: 515e6 },
  cfrp: { n: "Carbon-fibre wrap (hoop)", sy: 600e6, su: 800e6 },
};

export interface R2SDesign {
  fuel: string;
  mox: number;
  Vt: number;
  Tt: number;
  tankD: number;
  tankT: number;
  tankMEOP: number;
  tankMat: string;
  nInj: number;
  dInj: number;
  Cd: number;
  dpLine: number;
  Lg: number;
  Dp0: number;
  Dg: number;
  prepost: boolean;
  Dt: number;
  De: number;
  chMEOP: number;
  caseD: number;
  caseT: number;
  caseMat: string;
  seq: string;
  relief: boolean;
}

export interface R2SRequirements {
  official: boolean;
  Fmax: number;
  tbMax: number;
  moxMax: number;
  pcMax: number;
  sfBurst: number;
  sfProof: number;
  stiff: number;
  gMax: number;
  Tday: number;
  standoff: number;
}

export function r2sDefault(): R2SDesign {
  return {
    fuel: "paraffin",
    mox: 5.0,
    Vt: 8.0,
    Tt: 20,
    tankD: 120,
    tankT: 4.0,
    tankMEOP: 70,
    tankMat: "al6061",
    nInj: 10,
    dInj: 1.5,
    Cd: 0.65,
    dpLine: 2,
    Lg: 300,
    Dp0: 40,
    Dg: 100,
    prepost: true,
    Dt: 24,
    De: 46,
    chMEOP: 40,
    caseD: 110,
    caseT: 3.0,
    caseMat: "al6061",
    seq: "ign",
    relief: true,
  };
}

export function r2sReqDefault(): R2SRequirements {
  return {
    official: false,
    Fmax: 5000,
    tbMax: 10,
    moxMax: 10,
    pcMax: 40,
    sfBurst: 2.0,
    sfProof: 1.5,
    stiff: 15,
    gMax: 600,
    Tday: 25,
    standoff: 50,
  };
}

export function r2sCstar(f: string, of: number) {
  const F = R2S_FUELS[f] || R2S_FUELS.paraffin;
  const x = Math.log(Math.max(0.3, of) / F.ofo);
  return F.cs * Math.max(0.55, 1 - 0.33 * x * x);
}

function peRatio(eps: number, g = 1.24) {
  const f = (M: number) =>
    (1 / M) * Math.pow((2 / (g + 1)) * (1 + ((g - 1) / 2) * M * M), (g + 1) / (2 * (g - 1))) - eps;
  let lo = 1.0001;
  let hi = 20;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid;
    else lo = mid;
  }
  const M = (lo + hi) / 2;
  return Math.pow(1 + ((g - 1) / 2) * M * M, -g / (g - 1));
}

export function thrustCoef(eps: number, pc: number, pa: number, g = 1.24) {
  const pr = peRatio(eps, g);
  const mom = Math.sqrt(
    ((2 * g * g) / (g - 1)) * Math.pow(2 / (g + 1), (g + 1) / (g - 1)) * (1 - Math.pow(pr, (g - 1) / g)),
  );
  return { CF: mom + (pr - pa / pc) * eps, pe: pr * pc };
}

export function r2sClass(I: number) {
  if (!(I > 0)) return "-";
  const n = Math.max(0, Math.ceil(Math.log2(I / 2.5)));
  return String.fromCharCode(65 + n) + Math.round((I / (2.5 * Math.pow(2, n))) * 100);
}

export function r2sVessel(Dmm: number, tmm: number, matKey: string) {
  const M = R2S_MATS[matKey] || R2S_MATS.al6061;
  const r = Dmm / 2000;
  const t = tmm / 1000;
  return { burst: (M.su * t) / Math.max(1e-6, r), yieldP: (M.sy * t) / Math.max(1e-6, r), M };
}

export interface R2SSimResult {
  t: number[];
  F: number[];
  Pc: number[];
  Pt: number[];
  mo: number[];
  mf: number[];
  OF: number[];
  G: number[];
  Dp: number[];
  T: number[];
  fault: { kind: string; t: number } | null;
  notes: string[];
  G0: number;
  stiff0: number;
  pe0: number;
  I: number;
  tb: number;
  Fmax: number;
  Favg: number;
  PcMax: number;
  prop: number;
  Isp: number;
  moxUsed: number;
  mfUsed: number;
  eps: number;
  At: number;
  Ae: number;
  ull: number;
  OFavg: number;
  webLeft: number;
  Pt0: number;
}

export function r2sSim(D: R2SDesign, opts: { Tday?: number; aK?: number; etaK?: number } = {}): R2SSimResult {
  const F = R2S_FUELS[D.fuel] || R2S_FUELS.paraffin;
  const pa = PA;
  const dt = 0.01;
  const At = Math.PI * Math.pow(D.Dt / 2000, 2);
  const Ae = Math.PI * Math.pow(D.De / 2000, 2);
  const eps = Ae / At;
  const Ainj = D.nInj * Math.PI * Math.pow(D.dInj / 2000, 2);
  const Lg = D.Lg / 1000;
  const Dg = D.Dg / 1000;
  const eta = (D.prepost ? 0.92 : 0.84) * (opts.etaK ?? 1);
  const etaF = 0.95;
  const aK = opts.aK ?? 1;
  let T = 273.15 + (opts.Tday ?? D.Tt);
  let mL = D.mox;
  let Dp = D.Dp0 / 1000;
  let t = 0;
  let mf = 0;
  let mo = 0;
  const rhoL0 = n2oRhoL(T);
  const Vliq0 = mL / rhoL0;
  const ull = 1 - Vliq0 / (D.Vt / 1000);
  const tArr: number[] = [];
  const FArr: number[] = [];
  const PcArr: number[] = [];
  const PtArr: number[] = [];
  const moArr: number[] = [];
  const mfArr: number[] = [];
  const OFArr: number[] = [];
  const GArr: number[] = [];
  const DpArr: number[] = [];
  const TArr: number[] = [];
  let fault: { kind: string; t: number } | null = null;
  const notes: string[] = [];
  if (ull < 0.05) notes.push("overfill");

  const solve = (Pt: number, rhoL: number) => {
    let lo = pa;
    let hi = Math.max(pa * 1.01, Pt - D.dpLine * 1e5);
    let mox = 0;
    let mfu = 0;
    let of = 0;
    let G = 0;
    let dP = 0;
    const f = (Pc: number) => {
      dP = Math.max(0, Pt - D.dpLine * 1e5 - Pc);
      mox = D.Cd * Ainj * Math.sqrt(2 * rhoL * dP);
      const Ap = (Math.PI * Dp * Dp) / 4;
      G = mox / Ap;
      const r = (aK * F.a * Math.pow(Math.max(G, 1e-6), F.nexp)) / 1000;
      mfu = F.rho * r * Math.PI * Dp * Lg;
      of = mfu > 0 ? mox / mfu : 99;
      const cs = r2sCstar(D.fuel, of) * eta;
      return Pc - ((mox + mfu) * cs) / At;
    };
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) > 0) hi = mid;
      else lo = mid;
    }
    const Pc = (lo + hi) / 2;
    f(Pc);
    return { mox, mfu, of, G, dP, Pc };
  };

  let burnout: number | null = null;
  let b0 = { Pc: pa, F: 0, Pt: n2oPvap(T) };
  let peakPc = 0;
  let peakF = 0;
  let G0val = 0;
  let stiff0 = 0;
  let pe0 = pa;

  for (let i = 0; i < 4000; i++) {
    const Pt = n2oPvap(T);
    const rhoL = n2oRhoL(T);
    const s = mL > 0 ? solve(Pt, rhoL) : null;
    if (!s) {
      if (burnout == null) {
        burnout = t;
        b0 = {
          Pc: PcArr[PcArr.length - 1] || pa,
          F: FArr[FArr.length - 1] || 0,
          Pt: PtArr[PtArr.length - 1] || Pt,
        };
      }
      const k = Math.exp(-(t - burnout) / 0.25);
      const Pc = pa + (b0.Pc - pa) * k;
      const Fz = b0.F * k;
      tArr.push(t);
      FArr.push(Fz);
      PcArr.push(Pc);
      PtArr.push(b0.Pt * (0.35 + 0.65 * k));
      moArr.push(0);
      mfArr.push(0);
      OFArr.push(OFArr[OFArr.length - 1] || 7);
      GArr.push(0);
      DpArr.push(Dp * 1000);
      TArr.push(T - 273.15);
      t += dt;
      if (k < 0.02) break;
      continue;
    }
    const pr = thrustCoef(Math.max(1.05, eps), s.Pc, pa, 1.24);
    const Fn = Math.max(0, pr.CF * s.Pc * At * etaF);
    if (i === 0) {
      G0val = s.G;
      stiff0 = s.dP / s.Pc;
      pe0 = pr.pe;
    }
    peakPc = Math.max(peakPc, s.Pc);
    peakF = Math.max(peakF, Fn);
    tArr.push(t);
    FArr.push(Fn);
    PcArr.push(s.Pc);
    PtArr.push(Pt);
    moArr.push(s.mox);
    mfArr.push(s.mfu);
    OFArr.push(s.of);
    GArr.push(s.G);
    DpArr.push(Dp * 1000);
    TArr.push(T - 273.15);
    const dmo = s.mox * dt;
    mL -= dmo;
    mo += dmo;
    mf += s.mfu * dt;
    const Ap = (Math.PI * Dp * Dp) / 4;
    const reg = (aK * F.a * Math.pow(Math.max(s.mox / Ap, 1e-6), F.nexp)) / 1000;
    Dp += 2 * reg * dt;
    const mEv = (dmo * n2oRhoV(T)) / rhoL;
    if (mL > 0) T -= (mEv * n2oHv(T)) / (Math.max(0.2, mL) * N2O_CPL);
    if (Dp >= Dg - 0.002 && !fault) {
      fault = { kind: "burnthrough", t };
      notes.push("web");
      break;
    }
    t += dt;
  }

  let I = 0;
  for (let k = 1; k < tArr.length; k++) I += 0.5 * (FArr[k] + FArr[k - 1]) * (tArr[k] - tArr[k - 1]);
  const fMax = Math.max(0, ...FArr);
  const th = 0.1 * fMax;
  const on = tArr.filter((_, k) => FArr[k] >= th);
  const tb = on.length ? on[on.length - 1] - on[0] : 0;
  const prop = mo + mf;
  return {
    t: tArr,
    F: FArr,
    Pc: PcArr,
    Pt: PtArr,
    mo: moArr,
    mf: mfArr,
    OF: OFArr,
    G: GArr,
    Dp: DpArr,
    T: TArr,
    fault,
    notes,
    G0: G0val,
    stiff0,
    pe0,
    I,
    tb,
    Fmax: peakF,
    Favg: tb > 0 ? I / tb : 0,
    PcMax: peakPc,
    prop,
    Isp: prop > 0 ? I / (prop * G0) : 0,
    moxUsed: mo,
    mfUsed: mf,
    eps,
    At,
    Ae,
    ull,
    OFavg: mf > 0 ? mo / mf : 0,
    webLeft: (Dg - Dp) * 500,
    Pt0: n2oPvap(273.15 + (opts.Tday ?? D.Tt)),
  };
}

export const R2S_PID: { id: string; n: string; req: boolean; why: string; g: string }[] = [
  { id: "supply", n: "N2O supply cylinder (with siphon/dip tube)", req: true, why: "Draws liquid N2O to fill run tank.", g: "fill" },
  { id: "fillv", n: "Remotely actuated fill valve", req: true, why: "Required so operators stay beyond standoff during load.", g: "fill" },
  { id: "qd", n: "Fill quick-disconnect", req: false, why: "Disconnects fill line to avoid drag error on load cell.", g: "fill" },
  { id: "vent", n: "Remotely actuated vent / dump valve", req: true, why: "Safely vents run tank on abort.", g: "tank" },
  { id: "relief", n: "Pressure-relief valve / burst disc on run tank", req: true, why: "Prevents thermal over-pressurization rupture.", g: "tank" },
  { id: "mainv", n: "Fail-closed main oxidizer valve", req: true, why: "Starts and terminates motor burn.", g: "feed" },
  { id: "check", n: "Purge check valve", req: false, why: "Prevents oxidizer backflow into N2 line.", g: "feed" },
  { id: "purge", n: "Nitrogen purge line", req: true, why: "Extinguishes smouldering grain after shutdown.", g: "feed" },
  { id: "igniter", n: "Igniter with range arming key", req: true, why: "Prevents pooling and uncommanded ignition.", g: "motor" },
  { id: "ptTank", n: "Run-tank pressure transducer", req: true, why: "Tracks N2O fill & thermal state.", g: "sensors" },
  { id: "ptInj", n: "Injector manifold pressure transducer", req: false, why: "Measures real injector pressure drop.", g: "sensors" },
  { id: "ptCh", n: "Chamber pressure transducer", req: true, why: "Computes c* and detects over-pressure/chugging.", g: "sensors" },
  { id: "load", n: "Thrust load cell", req: true, why: "Measures thrust, total impulse, and Isp.", g: "sensors" },
  { id: "tankScale", n: "Run-tank load cell", req: false, why: "Measures oxidizer mass loaded and consumed.", g: "sensors" },
  { id: "tc", n: "Tank & case thermocouples", req: false, why: "Monitors N2O temperature and wall burn-through.", g: "sensors" },
  { id: "estop", n: "Hardware E-stop (closes main, opens vent)", req: true, why: "Single-action safe abort.", g: "control" },
  { id: "daq", n: "DAQ (>= 500 Hz) & remote bunker box", req: true, why: "Records test channels and commands stand safely.", g: "control" },
  { id: "camera", n: "Range video camera", req: false, why: "Records visual plume anomalies.", g: "control" },
];

export interface R2SCheckRow {
  id: string;
  group: string;
  label: string;
  ok: boolean;
  val: string;
  need: string;
  sev: "ok" | "warn" | "fail";
  why: string;
}

export function r2sChecks(
  D: R2SDesign,
  Q: R2SRequirements,
  sim: R2SSimResult,
  pid?: Record<string, number>,
): R2SCheckRow[] {
  const C: R2SCheckRow[] = [];
  const add = (id: string, group: string, label: string, ok: boolean, val: string, need: string, sev: "warn" | "fail" = "fail", why = "") =>
    C.push({ id, group, label, ok, val, need, sev: ok ? "ok" : sev, why });
  const fmt = (v: number, d = 1) => Number(v).toFixed(d);
  const Tmax = Q.Tday + 5;
  const PtMax = n2oPvap(273.15 + Tmax);
  const tank = r2sVessel(D.tankD, D.tankT, D.tankMat);
  const ch = r2sVessel(D.caseD, D.caseT, D.caseMat);

  add("tankMEOP", "Pressure vessels", "Run-tank MEOP covers hottest day (+5 C)", D.tankMEOP * 1e5 >= PtMax, `${fmt(D.tankMEOP, 0)} bar`, `>= ${fmt(PtMax / 1e5, 1)} bar`);
  add("tankBurst", "Pressure vessels", `Run-tank burst >= ${Q.sfBurst} x MEOP`, tank.burst >= Q.sfBurst * D.tankMEOP * 1e5, `${fmt(tank.burst / 1e5, 0)} bar`, `>= ${fmt(Q.sfBurst * D.tankMEOP, 0)} bar`);
  add("tankProof", "Pressure vessels", `Run-tank yield >= proof (${Q.sfProof} x MEOP)`, tank.yieldP >= Q.sfProof * D.tankMEOP * 1e5, `${fmt(tank.yieldP / 1e5, 0)} bar`, `>= ${fmt(Q.sfProof * D.tankMEOP, 0)} bar`);
  add("chMEOP", "Pressure vessels", "Chamber MEOP above peak chamber pressure", D.chMEOP * 1e5 >= sim.PcMax * 1.1, `${fmt(D.chMEOP, 0)} bar`, `>= ${fmt((sim.PcMax * 1.1) / 1e5, 1)} bar`);
  add("chBurst", "Pressure vessels", `Case burst >= ${Q.sfBurst} x chamber MEOP`, ch.burst >= Q.sfBurst * D.chMEOP * 1e5, `${fmt(ch.burst / 1e5, 0)} bar`, `>= ${fmt(Q.sfBurst * D.chMEOP, 0)} bar`);
  add("ullage", "Oxidizer", "Run tank >= 10% ullage at fill temp", sim.ull >= 0.1, `${fmt(sim.ull * 100, 0)}%`, ">= 10%");
  add("moxMax", "Oxidizer", "N2O load within competition limit", D.mox <= Q.moxMax, `${fmt(D.mox, 1)} kg`, `<= ${Q.moxMax} kg`);
  add("stiff", "Combustion", `Injector stiffness >= ${Q.stiff}% Pc`, sim.stiff0 * 100 >= Q.stiff, `${fmt(sim.stiff0 * 100, 0)}%`, `>= ${Q.stiff}%`, sim.stiff0 * 100 >= 8 ? "warn" : "fail");
  add("gox", "Combustion", "Initial oxidizer flux G_ox <= limit", sim.G0 <= Q.gMax, `${fmt(sim.G0, 0)} kg/m^2s`, `<= ${Q.gMax} kg/m^2s`, sim.G0 <= Q.gMax * 1.2 ? "warn" : "fail");
  add("web", "Combustion", "Fuel web remains at burnout", !sim.fault || sim.fault.kind !== "burnthrough", sim.fault?.kind === "burnthrough" ? "burn-through" : `${fmt(sim.webLeft, 1)} mm left`, "> 2 mm");
  add("fit", "Geometry", "Fuel grain + liner fits case ID", D.Dg + 4 <= D.caseD - 2 * D.caseT + 1e-9, `${fmt(D.Dg + 4, 0)} mm`, `<= ${fmt(D.caseD - 2 * D.caseT, 0)} mm`);
  add("noz", "Geometry", "Nozzle exit wider than throat", D.De > D.Dt * 1.05, `eps ${fmt(sim.eps, 2)}`, "eps > 1.1");
  add("pc", "Performance", "Peak Pc <= limit", sim.PcMax <= Q.pcMax * 1e5, `${fmt(sim.PcMax / 1e5, 1)} bar`, `<= ${Q.pcMax} bar`);
  add("fmax", "Performance", "Peak thrust <= class limit", sim.Fmax <= Q.Fmax, `${fmt(sim.Fmax, 0)} N`, `<= ${Q.Fmax} N`);
  add("tb", "Performance", "Burn time <= limit", sim.tb <= Q.tbMax, `${fmt(sim.tb, 1)} s`, `<= ${Q.tbMax} s`);
  add("sep", "Performance", "Exit pressure avoids flow separation", sim.pe0 >= 0.35 * PA, `${fmt(sim.pe0 / 1e3, 0)} kPa`, ">= 35 kPa", "warn");
  if (pid) {
    R2S_PID.filter((c) => c.req).forEach((c) =>
      add(`pid_${c.id}`, "P&ID", c.n, Boolean(pid[c.id]), pid[c.id] ? "fitted" : "missing", "required", "fail", c.why),
    );
  }
  add("seq", "Procedure", "Igniter confirmed before main valve", D.seq === "ign", D.seq === "ign" ? "agreed" : "not verified", "igniter -> confirm -> main");
  return C;
}

export const R2S_HAZ = [
  { h: "Run tank over-pressure on a hot test day", c: "N2O vapour pressure climbs ~1.5 bar per C near 25 C.", o: ["Fit a relief valve/burst disc, rate MEOP above max temp pressure, keep tank shaded", "Fill tank to 99% to reduce vapour space", "Increase feed-line diameter"] },
  { h: "Hard start from oxidizer pooling", c: "Cold liquid N2O soaks the grain before ignition.", o: ["Confirm igniter is burning before opening main oxidizer valve", "Pre-fill chamber with oxidizer before ignition", "Open main valve before arming igniter"] },
  { h: "Motor case burn-through", c: "Regressing fuel port reaches structural metal casing.", o: ["Maintain >= 2 mm fuel web margin + phenolic liner + case thermocouple", "Use thinner case walls for cooling", "Paint the exterior black"] },
  { h: "Chugging combustion instability", c: "Chamber pressure oscillations couple back into injector mass flow.", o: ["Size injector for delta-P >= 15-20% of Pc", "Drop injector pressure ratio below 5%", "Remove post-combustion chamber"] },
];

export const R2S_PROC = [
  "Range clear: verify perimeter beyond standoff and arm DAQ/cameras",
  "Remote-fill N2O run tank while monitoring mass and pressure",
  "Close fill valve and actuate fill quick-disconnect",
  "Insert bunker arming key and arm pyrotechnic igniter",
  "Fire igniter and confirm steady chamber light-off",
  "Open fail-closed main oxidizer valve",
  "Close main valve at planned burn end (or E-stop)",
  "Actuate N2 purge, vent run tank to safe pressure before approach",
];

export function r2sRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function r2sColdTest(D: R2SDesign, Tday: number, seed = 42) {
  const rnd = r2sRng(seed + 17);
  const realCd = 0.57 + (seed % 11) * 0.011;
  const A = D.nInj * Math.PI * Math.pow(D.dInj / 2000, 2);
  let T = Tday + 273.15;
  let m = D.mox;
  const rows: { t: number; mass: number; pManifoldBar: number }[] = [];
  for (let i = 0; i <= 40; i++) {
    const tt = i * 0.1;
    const open = tt >= 0.3 && m > 0.15;
    const P = n2oPvap(T);
    const rho = n2oRhoL(T);
    const pman = open ? P - D.dpLine * 1e5 : 1.01325e5;
    if (i % 5 === 0) {
      rows.push({
        t: Number(tt.toFixed(1)),
        mass: Number((m + (rnd() - 0.5) * 0.004).toFixed(3)),
        pManifoldBar: Number((pman / 1e5 + (rnd() - 0.5) * 0.05).toFixed(2)),
      });
    }
    if (open) {
      const md = realCd * A * Math.sqrt(2 * rho * Math.max(0, P - 1.01325e5 - D.dpLine * 1e5));
      const dm = md * 0.1;
      m -= dm;
      T -= (((dm * n2oRhoV(T)) / rho) * n2oHv(T)) / (Math.max(0.2, m) * N2O_CPL);
    }
  }
  const mdotMeasured = (rows[1].mass - rows[rows.length - 1].mass) / Math.max(0.5, rows[rows.length - 1].t - rows[1].t);
  return { rows, realCd, mdotMeasured };
}

export function r2sHotRun(D: R2SDesign, Q: R2SRequirements, coldCd: number | null, seed = 42) {
  const rnd = r2sRng(seed + 99);
  const sim = r2sSim({ ...D, Cd: coldCd ?? D.Cd }, { Tday: Q.Tday, aK: 0.96 + (seed % 7) * 0.015, etaK: 0.98 });
  const ch = r2sVessel(D.caseD, D.caseT, D.caseMat);
  const tank = r2sVessel(D.tankD, D.tankT, D.tankMat);
  const Pt = n2oPvap(273.15 + Q.Tday);
  let outcome = "Nominal burn";
  let passed = true;
  if (Pt > tank.burst || sim.ull < 0.03) {
    outcome = "Tank over-pressure failure";
    passed = false;
  } else if (sim.PcMax > ch.burst) {
    outcome = "Motor case burst";
    passed = false;
  } else if (sim.fault?.kind === "burnthrough") {
    outcome = "Case burn-through";
    passed = false;
  } else if (sim.stiff0 < 0.1) {
    outcome = "Burn with chugging oscillation";
  } else if (sim.G0 > Q.gMax * 1.2) {
    outcome = "Flame flooded / blowout";
    passed = false;
  }
  const telemetry = sim.t
    .filter((_, idx) => idx % 5 === 0)
    .map((t, j) => {
      const i = j * 5;
      return {
        t: Number(t.toFixed(2)),
        F: Number((sim.F[i] + (rnd() - 0.5) * 15).toFixed(1)),
        Pc: Number((sim.Pc[i] / 1e5).toFixed(2)),
        Pt: Number((sim.Pt[i] / 1e5).toFixed(2)),
      };
    });
  return { outcome, passed, sim, telemetry };
}

export function r2sGenerateCsv(telemetry: { t: number; F: number; Pc: number; Pt: number }[]) {
  const header = "time_s,thrust_N,chamber_bar,tank_bar\n";
  return header + telemetry.map((r) => `${r.t},${r.F},${r.Pc},${r.Pt}`).join("\n");
}
