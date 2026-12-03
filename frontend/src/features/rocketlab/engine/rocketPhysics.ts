import { avStatus } from "./avionicsEngine";
import type {
  ComponentSpec,
  FlightAnalysis,
  FlightAnomaly,
  FlightRecord,
  FlightResult,
  MassItem,
  MotorSimulator,
  RocketClass,
  RocketDerived,
  RocketDesign,
} from "./types";

export const G0 = 9.80665;
export const PA = 101325;
export const RW = 1000;
export const GAM = 1.4;
export const RAIR = 287.05;
export const DEG = Math.PI / 180;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const fmt = (v: number | null | undefined, n = 1) =>
  v == null || !Number.isFinite(v) ? "-" : Number(v).toFixed(n);
export const deepCopy = <T,>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

export function mulberry32(seed: number) {
  let a = seed | 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussFrom(rnd: () => number) {
  let s = 0;
  for (let i = 0; i < 6; i++) s += rnd();
  return (s - 3) * 1.414;
}

export const vadd = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vsub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vsc = (a: number[], s: number) => [a[0] * s, a[1] * s, a[2] * s];
export const vdot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a: number[], b: number[]) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const vlen = (a: number[]) => Math.hypot(a[0], a[1], a[2]);
export const vnorm = (a: number[]) => {
  const l = vlen(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export const qmul = (a: number[], b: number[]) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

export const qnorm = (q: number[]) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

export function qrot(q: number[], v: number[]) {
  const p = qmul(qmul(q, [0, v[0], v[1], v[2]]), [q[0], -q[1], -q[2], -q[3]]);
  return [p[1], p[2], p[3]];
}

export function qrotInv(q: number[], v: number[]) {
  return qrot([q[0], -q[1], -q[2], -q[3]], v);
}

export function qFromTo(aIn: number[], bIn: number[]) {
  const a = vnorm(aIn);
  const b = vnorm(bIn);
  const d = vdot(a, b);
  if (d < -0.99999) return [0, 0, 0, 1];
  const c = vcross(a, b);
  return qnorm([1 + d, c[0], c[1], c[2]]);
}

export function qslerp(a: number[], bIn: number[], t: number) {
  let b = bIn;
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) {
    b = b.map((x) => -x);
    d = -d;
  }
  return qnorm(a.map((x, i) => x + (b[i] - x) * t));
}

export function atmos(h: number, tempOff = 0) {
  const T0 = 288.15 + tempOff;
  const hh = Math.max(0, h);
  let T: number;
  let p: number;
  if (hh < 11000) {
    T = T0 - 0.0065 * hh;
    p = PA * Math.pow(T / T0, 5.2559);
  } else {
    const T11 = T0 - 71.5;
    const p11 = PA * Math.pow(T11 / T0, 5.2559);
    T = T11;
    p = p11 * Math.exp((-G0 * (hh - 11000)) / (RAIR * T11));
  }
  const rho = p / (RAIR * T);
  return {
    T,
    p,
    rho,
    a: Math.sqrt(GAM * RAIR * T),
    nu: (1.458e-6 * Math.pow(T, 1.5)) / (T + 110.4) / rho,
  };
}

export function parseOpenRocketCSV(text: string) {
  const lines = text.split(/\r?\n/);
  let header: string[] | null = null;
  const rows: number[][] = [];
  for (const ln of lines) {
    if (!ln.trim()) continue;
    if (ln.startsWith("#")) {
      if (/time/i.test(ln) && ln.includes(",")) {
        header = ln
          .replace(/^#\s*/, "")
          .split(",")
          .map((s) => s.trim());
      }
      continue;
    }
    const v = ln.split(",").map(Number);
    if (v.some(Number.isNaN)) continue;
    rows.push(v);
  }
  if (!header && rows.length) header = ["Time (s)", "Altitude (m)", "Vertical velocity (m/s)"];
  if (!rows.length || !header) {
    throw new Error('No numeric rows found. Export from OpenRocket with "Include field descriptions" enabled.');
  }
  const find = (re: RegExp) => header!.findIndex((h) => re.test(h));
  const it = find(/^time/i);
  const ia = find(/^altitude/i);
  const iv = find(/total velocity/i) >= 0 ? find(/total velocity/i) : find(/vertical velocity/i);
  const iacc =
    find(/total acceleration/i) >= 0 ? find(/total acceleration/i) : find(/vertical acceleration/i);
  if (it < 0 || ia < 0) throw new Error("Could not find Time and Altitude columns in header.");
  const series = rows.map((r) => ({
    t: r[it],
    alt: r[ia],
    v: iv >= 0 ? r[iv] : null,
    a: iacc >= 0 ? r[iacc] : null,
  }));
  let apo = 0;
  let tApo = 0;
  let vmax = 0;
  series.forEach((s) => {
    if (s.alt > apo) {
      apo = s.alt;
      tApo = s.t;
    }
    if (s.v != null) vmax = Math.max(vmax, Math.abs(s.v));
  });
  return { series, summary: { apogee: apo, tApogee: tApo, vmax, flightTime: series[series.length - 1].t } };
}

export const VCLASS: Record<
  RocketClass,
  {
    name: string;
    tag: string;
    desc: string;
    props: RocketDesign["prop"]["type"][];
    deploys: string[];
    noseRange: [number, number];
    bayRange: [number, number];
  }
> = {
  water: {
    name: "Water rocket",
    tag: "Workshop baseline",
    desc: "PET bottle as pressure vessel and airframe. Compressed air is the energy store, water the reaction mass.",
    props: ["water"],
    deploys: ["apogee", "timer", "none"],
    noseRange: [0.04, 0.25],
    bayRange: [0.04, 0.3],
  },
  model: {
    name: "Model rocket",
    tag: "NAR / UKROC classes A-G",
    desc: "Cardboard body tube, balsa fins, single-use or reloadable solid motor. Recovery by motor ejection or electronics.",
    props: ["solid"],
    deploys: ["motor", "apogee", "timer"],
    noseRange: [0.05, 0.3],
    bayRange: [0.05, 0.4],
  },
  hpr: {
    name: "University high-power rocket",
    tag: "Spaceport America Cup class",
    desc: "Fibreglass airframe with solid H-M, hybrid or liquid propulsion, dual-deploy recovery and a flight computer.",
    props: ["solid", "hybrid", "liquid"],
    deploys: ["dual", "apogee", "motor"],
    noseRange: [0.2, 0.9],
    bayRange: [0.15, 0.8],
  },
};

export const TUBES: Record<
  string,
  { d: number; lin: number; label: string; maxMotor: number; cls: RocketClass }
> = {
  bt50: { d: 0.0249, lin: 0.022, label: "BT-50 (24.8 mm)", maxMotor: 24, cls: "model" },
  bt60: { d: 0.0416, lin: 0.035, label: "BT-60 (41.6 mm)", maxMotor: 29, cls: "model" },
  bt80: { d: 0.066, lin: 0.065, label: "BT-80 (66 mm)", maxMotor: 38, cls: "model" },
  fg98: { d: 0.098, lin: 0.85, label: "98 mm fibreglass", maxMotor: 75, cls: "hpr" },
  fg157: { d: 0.157, lin: 1.6, label: "157 mm (6 in) fibreglass", maxMotor: 98, cls: "hpr" },
};

export const CHUTES: Record<string, { cd: number; label: string }> = {
  flat: { cd: 0.8, label: "Flat sheet / parasheet (Cd 0.8)" },
  hemi: { cd: 1.5, label: "Hemispherical / elliptical (Cd 1.5)" },
};

export const BOTTLES: Record<string, { V: number; d: number; m: number; label: string }> = {
  "1.0": { V: 0.001, d: 0.08, m: 0.03, label: "1.0 L PET" },
  "1.5": { V: 0.0015, d: 0.09, m: 0.04, label: "1.5 L PET" },
  "2.0": { V: 0.002, d: 0.1, m: 0.048, label: "2.0 L PET" },
  "2.5": { V: 0.0025, d: 0.105, m: 0.056, label: "2.5 L PET" },
};

export const NOSES: Record<string, { label: string; kcp: number; cdp: number | null; sw: number }> = {
  ogive: { label: "Tangent ogive", kcp: 0.466, cdp: 0.01, sw: 0.72 },
  parabolic: { label: "Parabolic", kcp: 0.5, cdp: 0.012, sw: 0.7 },
  vonk: { label: "Von Karman (Haack)", kcp: 0.5, cdp: 0.008, sw: 0.7 },
  conical: { label: "Conical", kcp: 0.666, cdp: null, sw: 0.55 },
  blunt: { label: "Blunt / hemispherical", kcp: 0.5, cdp: 0.2, sw: 0.8 },
};

export const FIN_MAT: Record<string, { label: string; rho: number }> = {
  coro: { label: "Corrugated plastic", rho: 160 },
  balsa: { label: "Balsa", rho: 160 },
  ply: { label: "Aircraft plywood", rho: 680 },
  petg: { label: "3D-printed PETG", rho: 1270 },
  g10: { label: "G10 fibreglass", rho: 1850 },
  cf: { label: "Carbon fibre plate", rho: 1550 },
};

export const FIN_PROFILE: Record<string, { label: string; le: number }> = {
  square: { label: "Square edges", le: 0.6 },
  rounded: { label: "Rounded edges", le: 0.25 },
  airfoil: { label: "Airfoiled", le: 0.06 },
};

export const FINISH: Record<string, { label: string; Rs: number }> = {
  smooth: { label: "Smooth / polished", Rs: 2e-6 },
  paint: { label: "Regular paint", Rs: 20e-6 },
  rough: { label: "Unfinished / tape", Rs: 80e-6 },
};

export const LUGS: Record<string, { label: string; cd: number; m: number }> = {
  none: { label: "Tower / none", cd: 0, m: 0 },
  buttons: { label: "Rail buttons", cd: 0.008, m: 0.006 },
  lug: { label: "Launch lug", cd: 0.025, m: 0.004 },
};

export const SOLID = "ABCDEFGHIJKLM".split("").map((c, i) => {
  const dims = [
    [18, 70],
    [18, 70],
    [18, 70],
    [24, 70],
    [24, 95],
    [29, 124],
    [29, 150],
    [38, 200],
    [38, 300],
    [54, 330],
    [54, 570],
    [75, 530],
    [75, 790],
  ][i];
  const tb = [0.7, 0.9, 1.6, 1.6, 2.2, 2.0, 1.8, 1.8, 2.0, 2.5, 3.0, 3.5, 4.0][i];
  const I = 2.5 * Math.pow(2, i) * 0.8;
  const isp = i < 4 ? 82 : 195;
  const mp = I / (isp * G0);
  return {
    cls: c,
    i,
    I,
    dia: dims[0],
    len: dims[1] / 1000,
    isp,
    mp,
    tb,
    caseM: i < 4 ? 0.008 + 0.7 * mp : 0.015 + 0.85 * mp,
    bp: i < 4,
  };
});

export const CURVES: Record<string, { label: string; f: (t: number) => number; k: number }> = {
  neutral: { label: "Neutral (flat)", f: (t) => (t < 0.05 ? t / 0.05 : t > 0.85 ? (1 - t) / 0.15 : 1), k: 1 },
  regressive: {
    label: "Regressive",
    f: (t) => (t < 0.04 ? t / 0.04 : 1) * (1.7 - 1.2 * t) * (t > 0.9 ? (1 - t) / 0.1 : 1),
    k: 1,
  },
  progressive: {
    label: "Progressive",
    f: (t) => (t < 0.05 ? t / 0.05 : 1) * (0.5 + 1.0 * t) * (t > 0.92 ? (1 - t) / 0.08 : 1),
    k: 1,
  },
  boost: {
    label: "Boost-sustain (black powder)",
    f: (t) =>
      t < 0.03
        ? (t / 0.03) * 3
        : t < 0.18
          ? 3 - ((t - 0.03) / 0.15) * 2.3
          : t > 0.93
            ? (0.7 * (1 - t)) / 0.07
            : 0.7,
    k: 1,
  },
};

Object.values(CURVES).forEach((c) => {
  let s = 0;
  const N = 400;
  for (let i = 0; i < N; i++) s += c.f((i + 0.5) / N) / N;
  c.k = 1 / s;
});

const REAL_RAW: [string, string, number, number, number, number, number, number, "bp" | "comp"][] = [
  ["est_a8", "Estes A8", 18, 70, 2.5, 3.2, 9.7, 0.7, "bp"],
  ["est_b6", "Estes B6", 18, 70, 4.3, 5.0, 12.1, 0.9, "bp"],
  ["est_c6", "Estes C6", 18, 70, 8.8, 4.7, 14.1, 1.9, "bp"],
  ["est_c11", "Estes C11", 24, 70, 8.8, 10.9, 21.7, 0.8, "bp"],
  ["est_d12", "Estes D12", 24, 70, 16.8, 10.2, 29.7, 1.7, "bp"],
  ["est_e16", "Estes E16", 29, 114, 33.4, 16.0, 26.4, 2.1, "comp"],
  ["est_f15", "Estes F15", 29, 114, 49.6, 14.4, 25.3, 3.5, "bp"],
  ["est_f26", "Estes F26", 29, 114, 62.2, 27.0, 39.2, 2.3, "comp"],
  ["est_g40", "Estes G40", 29, 124, 97.1, 40.9, 84.5, 2.4, "comp"],
  ["at_f39t", "AeroTech F39T", 24, 124, 49.7, 37.3, 59.5, 1.3, "comp"],
  ["at_g64w", "AeroTech G64W", 29, 124, 118.8, 56.8, 98.3, 2.1, "comp"],
  ["at_g80t", "AeroTech G80T", 29, 124, 136.6, 77.6, 108.5, 1.7, "comp"],
  ["at_h128w", "AeroTech H128W", 29, 194, 172.9, 128.0, 168.7, 1.3, "comp"],
  ["at_h180w", "AeroTech H180W", 29, 238, 217.7, 180.0, 228.5, 1.3, "comp"],
  ["ct_h143", "Cesaroni H143", 38, 186, 247.0, 142.4, 167.0, 1.7, "comp"],
  ["at_i161w", "AeroTech I161W", 38, 240, 328.7, 161.0, 266.6, 1.8, "comp"],
  ["ct_i216", "Cesaroni I216", 38, 367, 636.1, 216.1, 379.5, 2.9, "comp"],
  ["at_i284w", "AeroTech I284W", 38, 370, 607.3, 284.0, 570.6, 1.9, "comp"],
  ["ct_j285", "Cesaroni J285", 38, 367, 648.0, 287.5, 369.3, 2.3, "comp"],
  ["at_j350w", "AeroTech J350W", 38, 370, 700.0, 445.0, 822.5, 1.5, "comp"],
  ["ct_j360", "Cesaroni J360", 54, 404, 1015.9, 362.3, 559.3, 2.8, "comp"],
  ["at_j415w", "AeroTech J415W", 54, 410, 1231.7, 415.0, 732.8, 2.9, "comp"],
  ["ct_k445", "Cesaroni K445", 54, 572, 1636.3, 445.0, 664.8, 3.7, "comp"],
  ["at_k550w", "AeroTech K550W", 54, 568, 1539.1, 396.8, 655.3, 3.9, "comp"],
  ["ct_k660", "Cesaroni K660", 54, 707, 2437.0, 659.0, 1078.9, 3.7, "comp"],
  ["at_k1100t", "AeroTech K1100T", 54, 568, 1472.0, 1100.0, 1245.0, 1.6, "comp"],
  ["ct_l1355", "Cesaroni L1355", 75, 621, 4025.5, 1355.7, 1792.2, 3.0, "comp"],
  ["at_l850w", "AeroTech L850W", 75, 665, 3646.2, 850.0, 1866.2, 4.4, "comp"],
  ["at_m1297w", "AeroTech M1297W", 75, 1040, 5416.6, 1297.0, 2049.0, 4.2, "comp"],
  ["ct_m1450", "Cesaroni M1450", 98, 702, 9955.0, 1456.0, 2416.4, 6.9, "comp"],
];

export const REAL_MOTORS = REAL_RAW.map(([id, name, dia, len, I, Fa, Fx, _tb, kind]) => {
  const isp = kind === "bp" ? 80 : 195;
  const mp = I / (isp * G0);
  const tbr = I / Fa;
  const P = Math.max(1.05, Fx / Fa);
  const shape = (tau: number, s: number) => {
    if (tau < 0.04) return (tau / 0.04) * P;
    const k = kind === "bp" ? 14 : 6;
    const base = s + (P - s) * Math.exp(-k * (tau - 0.04));
    return tau > 0.9 ? (base * (1 - tau)) / 0.1 : base;
  };
  let lo = 0.05;
  let hi = P;
  for (let it = 0; it < 40; it++) {
    const s = (lo + hi) / 2;
    let m = 0;
    for (let i = 0; i < 400; i++) m += shape((i + 0.5) / 400, s) / 400;
    if (m > 1) hi = s;
    else lo = s;
  }
  const s = (lo + hi) / 2;
  let cl = 0;
  while (cl < 12 && 2.5 * Math.pow(2, cl) < I * 0.9999) cl++;
  return {
    id,
    name,
    cls: "ABCDEFGHIJKLM"[cl],
    i: cl,
    I,
    Favg: Fa,
    Fmax: Fx,
    tb: tbr,
    dia,
    len: len / 1000,
    isp,
    mp,
    bp: kind === "bp",
    caseM: kind === "bp" ? 0.008 + 0.7 * mp : 0.015 + 0.85 * mp,
    f: (tau: number) => shape(tau, s),
    real: true,
  };
});

export const REAL_BY_ID = Object.fromEntries(REAL_MOTORS.map((m) => [m.id, m]));

export const LCOMBO: Record<
  string,
  { label: string; ibase: number; ofOpt: number; rhoO: number; rhoF: number; cstar: number; cryo: boolean }
> = {
  etoh_lox: { label: "Ethanol / LOX", ibase: 335, ofOpt: 1.4, rhoO: 1141, rhoF: 789, cstar: 1550, cryo: true },
  rp1_lox: { label: "RP-1 / LOX", ibase: 350, ofOpt: 2.3, rhoO: 1141, rhoF: 810, cstar: 1650, cryo: true },
  etoh_n2o: { label: "Ethanol / N2O", ibase: 300, ofOpt: 4.0, rhoO: 750, rhoF: 789, cstar: 1450, cryo: false },
};

const AV_SEL_STD = {
  mcu: "stm32",
  imu: "mpu6050",
  baro: "bmp280",
  temp: "tmp102",
  pmon: "ina219",
  gps: "none",
  bat: "s300",
  mem: "w25q128",
  tlm: "rfm95",
  pyro: "pyro2",
  can: "none",
};

const AV_SEL_HPR = {
  mcu: "stm32",
  imu: "icm",
  baro: "ms5611",
  temp: "tmp102",
  pmon: "ina219",
  gps: "neom8n",
  bat: "s850",
  mem: "sd",
  tlm: "rfm95",
  pyro: "pyro2",
  can: "sn65",
};

export const AV_DEFAULT = () => ({
  sel: { ...AV_SEL_STD },
  mounted: {},
  wires: [] as [string, string][],
  baud: {},
  canTerm: { a: false, b: false },
  rate: 100,
  integrated: false,
  skipped: false,
  tested: false,
  pos: 0.5,
  padWait: 45,
});

export const ENV_DEFAULT = (wind: number, rail: number) => ({
  wind,
  windDir: 0,
  gust: 0.25,
  angle: -2,
  rail,
  siteAlt: 20,
  temp: 28,
  seed: 7,
});

export const DESIGNS: Record<RocketClass, () => RocketDesign> = {
  water: () => ({
    name: "Baseline 2 L",
    vclass: "water",
    tube: null,
    bottle: "2.0",
    nose: { installed: true, shape: "ogive", L: 0.14, ballast: 0.08 },
    payload: { L: 0.1 },
    body: { extra: 0 },
    fins: {
      installed: true,
      n: 3,
      root: 0.12,
      tip: 0.05,
      span: 0.13,
      sweep: 0.06,
      offset: 0.0,
      material: "coro",
      thick: 4,
      profile: "square",
      cant: 0,
    },
    recovery: {
      installed: true,
      type: "flat",
      pos: 0.25,
      deploy: "timer",
      delay: 3.0,
      chuteD: 0.5,
      drogueD: 0.2,
      mainAlt: 100,
    },
    prop: {
      type: "water",
      water: { fill: 0.33, pressure: 5.0, nozzle: 21.5 },
      solid: { cls: 3, burn: 1.6, curve: "boost", delay: 5 },
      hybrid: { ox: 2.5, flow: 1.0, fuel: "htpb" },
      liquid: { thrust: 1500, burn: 6, combo: "etoh_lox", of: 1.4, pc: 20, eps: 4 },
    },
    aft: { extra: 0 },
    thrustMis: 0,
    lug: "none",
    finish: "rough",
    av: AV_DEFAULT(),
    env: ENV_DEFAULT(2, 1.0),
  }),
  model: () => ({
    name: "Baseline BT-60 · F motor",
    vclass: "model",
    tube: "bt60",
    bottle: "2.0",
    nose: { installed: true, shape: "ogive", L: 0.13, ballast: 0 },
    payload: { L: 0.18 },
    body: { extra: 0.3 },
    fins: {
      installed: true,
      n: 3,
      root: 0.085,
      tip: 0.035,
      span: 0.05,
      sweep: 0.045,
      offset: 0.0,
      material: "balsa",
      thick: 3,
      profile: "rounded",
      cant: 0,
    },
    recovery: {
      installed: true,
      type: "flat",
      pos: 0.4,
      deploy: "motor",
      delay: 6,
      chuteD: 0.3,
      drogueD: 0.2,
      mainAlt: 150,
    },
    prop: {
      type: "solid",
      water: { fill: 0.33, pressure: 5.0, nozzle: 21.5 },
      solid: { cls: 5, burn: 2.0, curve: "regressive", delay: 6 },
      hybrid: { ox: 2.5, flow: 1.0, fuel: "htpb" },
      liquid: { thrust: 1500, burn: 6, combo: "etoh_lox", of: 1.4, pc: 20, eps: 4 },
    },
    aft: { extra: 0 },
    thrustMis: 0,
    lug: "lug",
    finish: "paint",
    av: AV_DEFAULT(),
    env: ENV_DEFAULT(3, 1.0),
  }),
  hpr: () => ({
    name: "Baseline 98 mm · K motor",
    vclass: "hpr",
    tube: "fg98",
    bottle: "2.0",
    nose: { installed: true, shape: "vonk", L: 0.45, ballast: 0 },
    payload: { L: 0.45 },
    body: { extra: 0.35 },
    fins: {
      installed: true,
      n: 4,
      root: 0.2,
      tip: 0.07,
      span: 0.07,
      sweep: 0.15,
      offset: 0.0,
      material: "g10",
      thick: 3,
      profile: "airfoil",
      cant: 0,
    },
    recovery: {
      installed: true,
      type: "hemi",
      pos: 0.5,
      deploy: "dual",
      delay: 12,
      chuteD: 1.8,
      drogueD: 0.45,
      mainAlt: 300,
    },
    prop: {
      type: "solid",
      water: { fill: 0.33, pressure: 5.0, nozzle: 21.5 },
      solid: { cls: 10, burn: 3.0, curve: "neutral", delay: 14 },
      hybrid: { ox: 3.0, flow: 1.2, fuel: "htpb" },
      liquid: { thrust: 2000, burn: 7, combo: "etoh_lox", of: 1.4, pc: 22, eps: 4 },
    },
    aft: { extra: 0 },
    thrustMis: 0,
    lug: "buttons",
    finish: "paint",
    av: { ...AV_DEFAULT(), sel: { ...AV_SEL_HPR } },
    env: ENV_DEFAULT(4, 6.0),
  }),
};

export function classOf(I: number) {
  let i = 0;
  while (i < 12 && 2.5 * Math.pow(2, i) < I) i++;
  return "ABCDEFGHIJKLMNO"[i];
}

export function solidSpec(D: RocketDesign) {
  const r = D.prop.solid.real && REAL_BY_ID[D.prop.solid.real];
  if (r) return { ...r, f: r.f };
  const s = SOLID[D.prop.solid.cls] || SOLID[0];
  return { ...s, tb: D.prop.solid.burn, real: false as const, f: undefined as ((t: number) => number) | undefined };
}

export function liquidPerf(D: RocketDesign) {
  const L = D.prop.liquid;
  const C = LCOMBO[L.combo];
  const fOF = 1 - 0.09 * Math.pow((L.of - C.ofOpt) / C.ofOpt, 2) * 4;
  const ivac = C.ibase * clamp(fOF, 0.6, 1) * (1 - 0.5 * Math.pow(L.eps, -0.8)) * (1 + 0.03 * Math.log(L.pc / 20));
  const pc = L.pc * 1e5;
  const cstar = C.cstar * Math.sqrt(clamp(fOF, 0.6, 1));
  const mdot = L.thrust / (ivac * G0 - (PA * L.eps * cstar) / pc);
  const At = (mdot * cstar) / pc;
  const Ae = At * L.eps;
  const pe = pc * 0.2 * Math.pow(L.eps, -1.25);
  const mp = mdot * L.burn * 1.03;
  const mo = (mp * L.of) / (1 + L.of);
  const mf = mp / (1 + L.of);
  const isl = L.thrust / (mdot * G0);
  return { ivac, isl, mdot, At, Ae, pe, mp, mo, mf, sep: pe < 0.35 * PA, Fvac: mdot * ivac * G0 };
}

export function liquidDry(D: RocketDesign) {
  const L = D.prop.liquid;
  const C = LCOMBO[L.combo];
  const q = liquidPerf(D);
  const Pt = 1.6 * L.pc * 1e5;
  const Vo = (q.mo / C.rhoO) * 1.1;
  const Vf = (q.mf / C.rhoF) * 1.1;
  const tank = (V: number) => (2.0 * 1.5 * Pt * V * 2700) / 150e6 + 0.35;
  return {
    tankO: tank(Vo),
    tankF: tank(Vf),
    press: 0.6 + 0.35 * (tank(Vo) + tank(Vf)),
    engine: 0.6 + L.thrust / 1500 + 0.15 * L.eps,
    plumbing: 1.2,
  };
}

export function motorGeometry(D: RocketDesign, d: number) {
  const p = D.prop;
  const ri = d / 2 - 0.003;
  if (p.type === "water") return { len: 0 };
  if (p.type === "solid") {
    const s = solidSpec(D);
    return { len: s.len + 0.03, parts: [{ id: "motor", l: s.len }] };
  }
  if (p.type === "hybrid") {
    const h = p.hybrid;
    const Vt = h.ox / 750 / 0.85;
    const Lt = Vt / (Math.PI * ri * ri) + 0.08;
    const Lc = 0.35 + h.flow * 0.12;
    return {
      len: Lt + Lc + 0.12,
      parts: [
        { id: "oxtank", l: Lt },
        { id: "valve", l: 0.12 },
        { id: "chamber", l: Lc },
      ],
      Lt,
      Lc,
    };
  }
  const L = p.liquid;
  const C = LCOMBO[L.combo];
  const lq = liquidPerf(D);
  const Vo = (lq.mo / C.rhoO) * 1.1;
  const Vf = (lq.mf / C.rhoF) * 1.1;
  const Lo = Vo / (Math.PI * ri * ri) + 0.06;
  const Lf = Vf / (Math.PI * ri * ri) + 0.06;
  const Le = 0.25 + Math.sqrt(L.eps) * 0.04;
  return {
    len: Lo + Lf + Le + 0.15,
    parts: [
      { id: "oxtank", l: Lo },
      { id: "fueltank", l: Lf },
      { id: "press", l: 0.15 },
      { id: "engine", l: Le },
    ],
    Lo,
    Lf,
    Le,
  };
}

export function makeMotor(
  D: RocketDesign,
  geo: { d: number; xT: number; Lps?: number; xPS0?: number },
): RocketDerived["motor"] {
  const p = D.prop;
  const type = p.type;
  if (type === "water") {
    const B = BOTTLES[D.bottle] || BOTTLES["2.0"];
    const W = p.water;
    const f = clamp(W.fill, 0, 0.95);
    const An = Math.PI * Math.pow(W.nozzle / 2000, 2);
    const Cdn = 0.92;
    const P0 = W.pressure * 1e5 + PA;
    const Va0 = B.V * (1 - f);
    const xT = geo.xT;
    const A = (Math.PI * B.d * B.d) / 4;
    const Lb = geo.Lps ?? B.V / (A * 0.9) + 0.04;
    const waterX = (mw: number) => {
      const col = Math.min(Lb, mw / RW / (A * 0.9) + (mw > 0 ? 0.03 : 0));
      return xT - col / 2 - 0.005;
    };
    const stats = {
      label: `${B.label} - ${fmt(f * 100, 0)}% water - ${fmt(W.pressure, 1)} bar`,
      mp: B.V * f * RW,
      Ae: An,
    };
    const sim = (): MotorSimulator => {
      const st = {
        phase: f > 0 ? "water" : "air",
        P: P0,
        Va: Va0,
        Vw: B.V * f,
        mAir: 0,
        Pend: 0,
        Tend: 0,
        mEnd: 0,
        stranded: false,
      };
      if (st.phase === "air") {
        st.Pend = P0;
        st.Tend = 293;
        st.mAir = (P0 * B.V) / (RAIR * 293);
        st.mEnd = st.mAir;
      }
      return {
        st,
        Ae: An,
        step(dt: number, pa: number) {
          let F = 0;
          let mdot = 0;
          if (st.phase === "water") {
            if (st.P <= pa * 1.0005) {
              st.phase = "done";
              st.stranded = st.Vw > 1e-6;
            } else {
              const ve = Math.sqrt((2 * (st.P - pa)) / RW);
              const qv = Cdn * An * ve;
              F = RW * qv * ve;
              mdot = RW * qv;
              let dV = qv * dt;
              if (dV > st.Vw) dV = st.Vw;
              st.Vw -= dV;
              st.Va += dV;
              st.P = P0 * Math.pow(Va0 / st.Va, GAM);
              if (st.Vw <= 1e-7) {
                st.Vw = 0;
                st.phase = "air";
                st.Pend = st.P;
                st.Tend = 293 * Math.pow(st.P / P0, (GAM - 1) / GAM);
                st.mAir = (st.P * B.V) / (RAIR * st.Tend);
                st.mEnd = st.mAir;
              }
            }
          } else if (st.phase === "air") {
            if (st.P <= pa * 1.002) st.phase = "done";
            else {
              const T = st.Tend * Math.pow(st.P / st.Pend, (GAM - 1) / GAM);
              if (st.P / pa > 1.893) {
                mdot = Cdn * An * st.P * Math.sqrt(GAM / (RAIR * T)) * 0.5787;
                const Te = T * 0.8333;
                const ve = Math.sqrt(GAM * RAIR * Te);
                F = mdot * ve + (0.5283 * st.P - pa) * An;
              } else {
                const rho = st.P / (RAIR * T);
                const ve = Math.sqrt((2 * (st.P - pa)) / rho);
                mdot = Cdn * An * rho * ve;
                F = mdot * ve;
              }
              st.mAir = Math.max(1e-6, st.mAir - mdot * dt);
              st.P = st.Pend * Math.pow(st.mAir / st.mEnd, GAM);
            }
          }
          const mw = st.Vw * RW;
          return {
            F,
            mdot,
            done: st.phase === "done",
            items: [{ m: mw, x: waterX(mw), r: (B.d / 2) * 0.8 }],
            P: (st.P - PA) / 1e5,
            frac: B.V * f > 0 ? st.Vw / (B.V * f) : 0,
          };
        },
      };
    };
    return { stats, sim, waterX };
  }

  if (type === "solid") {
    const s = solidSpec(D);
    const cv = s.real && s.f ? { k: 1, f: s.f } : CURVES[p.solid.curve] || CURVES.neutral;
    const xc = geo.xT - s.len / 2 - 0.01;
    const Favg = s.I / s.tb;
    const stats = {
      label: s.real
        ? `${"name" in s ? s.name : (s as { cls: string }).cls}-${p.solid.delay} (${s.dia}x${Math.round(s.len * 1000)} mm)`
        : `${s.cls}${Math.round(Favg)}-${p.solid.delay} (${s.dia}x${Math.round(s.len * 1000)} mm)`,
      real: Boolean(s.real),
      cls: s.cls,
      I: s.I,
      tb: s.tb,
      isp: s.isp,
      mp: s.mp,
      Favg,
      caseM: s.caseM,
      dia: s.dia,
      len: s.len,
      xc,
      Ae: Math.PI * Math.pow((s.dia / 2000) * 0.6, 2),
    };
    const sim = (): MotorSimulator => {
      let t = 0;
      let J = 0;
      return {
        Ae: stats.Ae,
        step(dt: number) {
          const tau = t / s.tb;
          let F = 0;
          if (tau < 1) F = Favg * cv.k * cv.f(tau);
          t += dt;
          J += F * dt;
          const mp = Math.max(0, s.mp * (1 - J / s.I));
          return {
            F,
            mdot: F / (s.isp * G0),
            done: tau >= 1,
            items: [{ m: mp, x: xc, r: s.dia / 2000 }],
            P: null,
            frac: mp / s.mp,
          };
        },
      };
    };
    return { stats, sim };
  }

  if (type === "hybrid") {
    const h = p.hybrid;
    const mg = motorGeometry(D, geo.d);
    const a = h.fuel === "paraffin" ? 0.17 : 0.115;
    const xTank = (geo.xPS0 ?? 1) + 0.02;
    const Lc = mg.Lc || 0.4;
    const Lt = mg.Lt || 0.4;
    const xCh = geo.xT - Lc / 2 - 0.05;
    const tankAft = xTank + Lt;
    const ri = geo.d / 2 - 0.003;
    const oxX = (m: number) => {
      const col = m / 750 / (Math.PI * ri * ri);
      return tankAft - col / 2;
    };
    const At = (h.flow * 1.15 * 1500) / 30e5;
    const Ae = At * 4;
    const est = (() => {
      let mo = h.ox;
      let t = 0;
      let I = 0;
      let mfu = 0;
      const dt = 0.01;
      while (mo > h.ox * 0.04 && t < 60) {
        const mox = h.flow * Math.pow(mo / h.ox, 0.55);
        const mf = a * Math.pow(mox, 0.6);
        const of = mox / mf;
        const isp = Math.max(150, 252 - 1.6 * Math.pow(of - 7, 2));
        I += ((mox + mf) * isp * G0 - PA * Ae) * dt;
        mo -= mox * dt;
        mfu += mf * dt;
        t += dt;
      }
      return { tb: t, I, mfu };
    })();
    const grain = est.mfu * 1.15;
    const stats = {
      label: `N2O / ${h.fuel === "paraffin" ? "paraffin" : "HTPB"} hybrid (${fmt(est.I, 0)} Ns)`,
      I: est.I,
      tb: est.tb,
      mp: h.ox + est.mfu,
      isp: est.I / ((h.ox * 0.96 + est.mfu) * G0),
      Favg: est.I / est.tb,
      cls: classOf(est.I),
      grain,
      Ae,
    };
    const sim = (): MotorSimulator => {
      let mo = h.ox;
      let mg2 = grain;
      let done = false;
      return {
        Ae,
        step(dt: number, pa: number) {
          let F = 0;
          let mdotT = 0;
          let of = 0;
          if (!done && mo > h.ox * 0.04) {
            const mox = h.flow * Math.pow(mo / h.ox, 0.55);
            const mf = a * Math.pow(mox, 0.6);
            of = mox / mf;
            const isp = Math.max(150, 252 - 1.6 * Math.pow(of - 7, 2));
            F = Math.max(0, (mox + mf) * isp * G0 - pa * Ae);
            mo -= mox * dt;
            mg2 = Math.max(0, mg2 - mf * dt);
            mdotT = mox + mf;
          } else {
            done = true;
          }
          return {
            F,
            mdot: mdotT,
            done,
            items: [
              { m: Math.max(0, mo), x: oxX(Math.max(0, mo)), r: ri * 0.7 },
              { m: mg2, x: xCh, r: ri * 0.8 },
            ],
            P: 50 * Math.pow(Math.max(0, mo) / h.ox, 0.6),
            frac: mo / h.ox,
            of,
          };
        },
      };
    };
    return { stats, sim, oxX, xTank, xCh };
  }

  const L = p.liquid;
  const C = LCOMBO[L.combo];
  const q = liquidPerf(D);
  const mg = motorGeometry(D, geo.d);
  const ri = geo.d / 2 - 0.003;
  const Lo = mg.Lo || 0.3;
  const Lf = mg.Lf || 0.3;
  const xO0 = (geo.xPS0 ?? 1) + 0.02;
  const xF0 = xO0 + Lo + 0.08;
  const colX = (m: number, rho: number, x0: number, Lt: number) => {
    const c = m / rho / (Math.PI * ri * ri);
    return x0 + Lt - Math.min(c, Lt) / 2;
  };
  const stats = {
    label: `${C.label} (${fmt(L.thrust / 1000, 2)} kN, ${fmt(L.burn, 1)} s)`,
    I: q.mdot * L.burn * q.ivac * G0 - PA * q.Ae * L.burn * 0.5,
    tb: L.burn,
    mp: q.mp,
    isp: q.isl,
    ivac: q.ivac,
    Favg: L.thrust,
    mdot: q.mdot,
    Ae: q.Ae,
    sep: q.sep,
    pe: q.pe,
    cls: "O",
  };
  stats.cls = classOf(stats.I);
  const sim = (): MotorSimulator => {
    let mo = q.mo;
    let mf = q.mf;
    let t = 0;
    return {
      Ae: q.Ae,
      step(dt: number, pa: number) {
        let F = 0;
        const done = t >= L.burn;
        if (!done) {
          F = q.Fvac - pa * q.Ae;
          mo -= ((q.mdot * L.of) / (1 + L.of)) * dt;
          mf -= (q.mdot / (1 + L.of)) * dt;
        }
        t += dt;
        return {
          F,
          mdot: done ? 0 : q.mdot,
          done,
          items: [
            { m: Math.max(0, mo), x: colX(Math.max(0, mo), C.rhoO, xO0, Lo), r: ri * 0.7 },
            { m: Math.max(0, mf), x: colX(Math.max(0, mf), C.rhoF, xF0, Lf), r: ri * 0.7 },
          ],
          P: L.pc * (done ? 0 : 1),
          frac: Math.max(0, mo) / q.mo,
        };
      },
    };
  };
  return { stats, sim, xO0, xF0 };
}

export function massProps(items: MassItem[]) {
  let m = 0;
  let mx = 0;
  let Ixx = 0;
  let Iown = 0;
  let mxx = 0;
  items.forEach((c) => {
    if (!(c.m > 0)) return;
    m += c.m;
    mx += c.m * c.x;
    mxx += c.m * c.x * c.x;
    Ixx += c.m * (c.r || 0.02) * (c.r || 0.02) * 0.6;
    Iown += c.m * (((c.len || 0.02) * (c.len || 0.02)) / 12 + ((c.r || 0.02) * (c.r || 0.02)) / 4);
  });
  const cg = mx / Math.max(1e-9, m);
  return { m, cg, Ixx, Iyy: Iown + mxx - m * cg * cg, sums: { m, mx, mxx, Ixx, Iown } };
}

export function finCNa1(g: { F: RocketDesign["fins"]; A: number; Af: number; cosGc: number }, M: number) {
  const s = g.F.span;
  const Aref = g.A;
  const Af = g.Af;
  const sub = (Mm: number) => {
    const b = Math.sqrt(Math.max(0.0001, 1 - Mm * Mm));
    return (
      (2 * Math.PI * s * s) /
      Aref /
      (1 + Math.sqrt(1 + Math.pow((b * s * s) / Math.max(1e-9, Af * g.cosGc), 2)))
    );
  };
  const sup = (Mm: number) => (4 / Math.sqrt(Mm * Mm - 1)) * (Af / Aref);
  if (M < 0.9) return sub(M);
  if (M > 1.25) return Math.min(sup(M), sub(0.9) * 1.2);
  return lerp(sub(0.9), Math.min(sup(1.25), sub(0.9) * 1.2), (M - 0.9) / 0.35);
}

export function aeroAt(
  g: {
    finOn: boolean;
    F: RocketDesign["fins"];
    r: number;
    Xn: number;
    xT: number;
    xF: number;
    macLE: number;
    mac: number;
    A: number;
    Af: number;
    cosGc: number;
    Aplan: number;
    CNt: number;
    Xt: number;
    xplan: number;
    Rs: number;
    L: number;
    d: number;
    SwetB: number;
    SwetF: number;
    tF: number;
    noseOn: boolean;
    noseHalf: number;
    Abase: number;
    lugCd: number;
    vc: RocketClass;
  },
  D: RocketDesign,
  M: number,
  Re: number,
  alpha: number,
  thrusting: boolean,
  Ae?: number,
) {
  const N = g.finOn ? g.F.n : 0;
  const r = g.r;
  const CNn = 2;
  const Xn = g.Xn;
  let CNf = 0;
  let Xf = g.xT;
  if (g.finOn) {
    CNf = finCNa1(g, M) * (N / 2) * (1 + r / (g.F.span + r));
    const Cr = g.F.root;
    const Ct = g.F.tip;
    const Xr = g.F.sweep;
    const Xsub =
      g.xF + (Xr * (Cr + 2 * Ct)) / (3 * (Cr + Ct)) + (1 / 6) * (Cr + Ct - (Cr * Ct) / (Cr + Ct));
    const Xsup = g.xF + g.macLE + 0.5 * g.mac;
    Xf = lerp(Xsub, Xsup, smooth(0.9, 1.5, M));
  }
  const sa = Math.sin(alpha);
  const CNb = 1.1 * (g.Aplan / g.A) * sa * sa;
  const CNt = g.CNt || 0;
  const Xt = g.Xt || g.xT;
  const lin = (CNn + CNf + CNt) * sa;
  const xcp = (CNn * Xn * sa + CNf * Xf * sa + CNt * Xt * sa + CNb * g.xplan) / Math.max(1e-9, lin + CNb);

  let Cf = Re < 5e5 ? 1.328 / Math.sqrt(Math.max(Re, 1e3)) : 1 / Math.pow(1.5 * Math.log(Re) - 5.6, 2);
  const Cfr = 0.032 * Math.pow(g.Rs / g.L, 0.2);
  if (Re > 5e5) Cf = Math.max(Cf, Cfr);
  Cf *= M < 1 ? 1 - 0.1 * M * M : 1 / Math.pow(1 + 0.15 * M * M, 0.58);
  const fB = g.L / g.d;
  const fric =
    (Cf * ((1 + 1 / (2 * fB)) * g.SwetB + (1 + (2 * g.tF) / Math.max(0.01, g.mac)) * g.SwetF)) / g.A;
  const rise = 1 + 2.2 * smooth(0.75, 1.05, M) - 0.9 * smooth(1.05, 2.2, M);
  let nose: number;
  if (!g.noseOn) nose = 0.8;
  else if (D.nose.shape === "conical") nose = 0.8 * Math.pow(Math.sin(g.noseHalf), 2);
  else nose = NOSES[D.nose.shape].cdp ?? 0.02;
  nose *= rise;
  if (M > 1) {
    nose +=
      (D.nose.shape === "blunt" || !g.noseOn ? 0.6 : 0.08 * Math.sin(g.noseHalf) * 2) * smooth(1, 1.3, M);
  }
  const finP = g.finOn ? (FIN_PROFILE[D.fins.profile].le * (N * g.tF * g.F.span) * rise * 1.4) / g.A : 0;
  let base = M < 1 ? 0.12 + 0.13 * M * M : 0.25 / M;
  const Ab = g.Abase || g.A;
  base *= Ab / g.A;
  if (thrusting) base *= Math.max(0, 1 - (Ae || 0) / Ab);
  const misc = g.lugCd + (g.vc === "water" ? 0.02 : 0) + 0.006 * Math.abs(D.fins.cant);
  const Cd0 = (fric + nose + finP + base + misc) * (D.cdK && D.cdK > 0 ? D.cdK : 1);
  return { CNn, CNf, CNt, Xf, xcp, CNb, Cd0, parts: { friction: fric, nose, fins: finP, base, misc } };
}

export function derive(D: RocketDesign): RocketDerived {
  const water = D.prop.type === "water";
  const vc = D.vclass;
  const d = water ? BOTTLES[D.bottle].d : TUBES[D.tube || "bt60"].d;
  const r = d / 2;
  const A = Math.PI * r * r;
  const noseOn = D.nose.installed;
  const Ln = noseOn ? D.nose.L : 0.012;
  const Lp = D.payload.L;
  const mgeo = water ? { len: 0 } : motorGeometry(D, d);
  const Lps = water ? BOTTLES[D.bottle].V / (A * 0.9) + 0.04 : mgeo.len + (D.body.extra || 0);
  const L = Ln + Lp + Lps;
  const xP0 = Ln;
  const xPS0 = Ln + Lp;
  const xT = L;
  const geo = { d, r, A, L, Ln, Lp, Lps, xP0, xPS0, xT };
  const motor = makeMotor(D, geo);
  const comps: ComponentSpec[] = [];
  const add = (id: string, name: string, m: number, x: number, len: number, rr: number, color: string) => {
    if (m > 0) comps.push({ id, name, m, x, len, r: rr, color });
  };
  const areal = { water: 0.4, model: 0.9, hpr: 4.5 }[vc];
  add(
    "nose",
    noseOn ? `Nose cone (${NOSES[D.nose.shape].label})` : "Flat cap (no nose cone)",
    noseOn ? areal * Math.PI * d * Ln * 0.55 + 0.004 + (water ? 0.012 : 0) : 0.006,
    noseOn ? 0.62 * Ln : 0.006,
    Ln,
    r * 0.7,
    "#e6e9ee",
  );
  add("ballast", "Nose ballast", D.nose.ballast, noseOn ? 0.55 * Ln : xP0 + 0.01, 0.03, r * 0.4, "#7c3aed");
  const lin = water ? 0.11 : TUBES[D.tube || "bt60"].lin;
  const bulk = { water: 0.004, model: 0.006, hpr: 0.3 }[vc];
  add(
    "payload",
    vc === "hpr" ? "Avionics & recovery bay" : "Payload bay tube",
    lin * Lp + bulk,
    xP0 + Lp / 2,
    Lp,
    r,
    "#52525b",
  );
  const AS = avStatus(D);
  const bayIn = vc === "hpr" ? 0.05 : 0.015;
  if (AS.integ && AS.mass > 0) {
    add(
      "avionics",
      `Avionics sled (${Object.keys(D.av.mounted).length} parts)`,
      AS.mass,
      xP0 + bayIn + D.av.pos * Math.max(0, Lp - 2 * bayIn),
      0.06,
      r * 0.5,
      "#16a34a",
    );
  }
  if (D.recovery.installed) {
    const chute =
      0.06 * ((Math.PI * Math.pow(D.recovery.chuteD, 2)) / 4) * 1.2 +
      { water: 0.008, model: 0.012, hpr: 0.25 }[vc] +
      (D.recovery.deploy === "dual" ? (0.06 * Math.PI * Math.pow(D.recovery.drogueD, 2)) / 4 + 0.05 : 0);
    add(
      "recovery",
      D.recovery.deploy === "dual" ? "Recovery (drogue + main)" : "Recovery (parachute)",
      chute,
      xP0 + bayIn + D.recovery.pos * Math.max(0, Lp - 2 * bayIn),
      0.05,
      r * 0.7,
      "#e11d48",
    );
  }
  if (water) {
    add("bottle", `Pressure vessel (${BOTTLES[D.bottle].label})`, BOTTLES[D.bottle].m, xPS0 + Lps * 0.52, Lps, r, "#71717a");
  } else {
    add("body", "Propulsion airframe", lin * Lps + (vc === "hpr" ? 0.35 : 0.012), xPS0 + Lps / 2, Lps, r, "#52525b");
    const t = D.prop.type;
    const s = motor.stats;
    if (t === "solid") {
      add("motor", `Motor case (${s.cls})`, s.caseM || 0, s.xc || xT - 0.1, s.len || 0.1, (s.dia || 24) / 2000, "#3f3f46");
    }
    if (t === "hybrid") {
      const Lt = mgeo.Lt || 0.4;
      const Lc = mgeo.Lc || 0.4;
      add("oxtank", "N2O tank", 0.5 + 0.9 * D.prop.hybrid.ox, (motor.xTank || xPS0) + Lt / 2, Lt, r * 0.9, "#a1a1aa");
      add("chamber", "Combustion chamber & nozzle", 1.2 + 0.6 * D.prop.hybrid.flow + 0.4, motor.xCh || xT - 0.2, Lc, r * 0.8, "#52525b");
    }
    if (t === "liquid") {
      const ld = liquidDry(D);
      const Lo = mgeo.Lo || 0.3;
      const Lf = mgeo.Lf || 0.3;
      const Le = mgeo.Le || 0.3;
      add("oxtank", "Oxidizer tank", ld.tankO, (motor.xO0 || xPS0) + Lo / 2, Lo, r * 0.9, "#a1a1aa");
      add("fueltank", "Fuel tank", ld.tankF, (motor.xF0 || xPS0 + 0.4) + Lf / 2, Lf, r * 0.9, "#71717a");
      add("press", "Pressurant & valves", ld.press + ld.plumbing, (motor.xF0 || xPS0 + 0.4) + Lf + 0.1, 0.2, r * 0.7, "#52525b");
      add("engine", "Engine & nozzle", ld.engine, xT - Le / 2, Le, r * 0.5, "#3f3f46");
    }
  }
  add(
    "aft",
    water ? `Nozzle & collar${D.aft.extra > 0 ? " + aft hardware" : ""}` : "Aft hardware",
    (water ? 0.012 : 0) + D.aft.extra,
    xT - 0.025,
    0.04,
    r,
    "#6d28d9",
  );
  add("lug", LUGS[D.lug].label, LUGS[D.lug].m, xT - L * 0.3, 0.05, r, "#71717a");

  const F = D.fins;
  const finOn = F.installed && F.n > 0;
  const Af = ((F.root + F.tip) / 2) * F.span;
  const xF = xT - F.offset - F.root;
  const macLE = (F.sweep * (F.root + 2 * F.tip)) / (3 * (F.root + F.tip));
  const mac = (2 / 3) * (F.root + F.tip - (F.root * F.tip) / (F.root + F.tip));
  const xFc =
    xF + (F.root * F.root + F.root * F.tip + F.tip * F.tip + F.sweep * (F.root + 2 * F.tip)) / (3 * (F.root + F.tip));
  const ymac = ((F.span / 3) * (F.root + 2 * F.tip)) / (F.root + F.tip);
  if (finOn) {
    add("fins", `${F.n} fins (${FIN_MAT[F.material].label})`, (F.n * Af * F.thick) / 1000 * FIN_MAT[F.material].rho, xFc, F.root, r + ymac, "#d4d4d8");
  }

  const MEAS = D.meas || {};
  const hwIds = new Set(["motor"]);
  let compsM: MassItem[] = comps;
  let measInfo: { est: number; k: number; dx: number } | null = null;
  if ((MEAS.dry && MEAS.dry > 0) || (MEAS.cg && MEAS.cg > 0)) {
    const af = comps.filter((c) => !hwIds.has(c.id));
    const m0 = af.reduce((a, c) => a + c.m, 0);
    const k = MEAS.dry && MEAS.dry > 0 ? MEAS.dry / m0 : 1;
    const scaled = comps.map((c) => (hwIds.has(c.id) ? c : { ...c, m: c.m * k }));
    const afS = scaled.filter((c) => !hwIds.has(c.id));
    const mS = afS.reduce((a, c) => a + c.m, 0);
    const cgS = afS.reduce((a, c) => a + c.m * c.x, 0) / mS;
    const dx = MEAS.cg && MEAS.cg > 0 ? clamp(MEAS.cg, 0.02, L) - cgS : 0;
    compsM = scaled.map((c) => (hwIds.has(c.id) ? c : { ...c, x: c.x + dx }));
    comps.forEach((c, i) => {
      if (!hwIds.has(c.id)) c.m = scaled[i].m;
    });
    measInfo = { est: m0, k, dx };
  }

  const dryMP = massProps(compsM);
  const sim0 = motor.sim();
  const it0 = sim0.step(0, PA).items;
  const wetMP = massProps(compsM.concat(it0));
  const propMass = it0.reduce((s, i) => s + i.m, 0);
  const waterInfo = water
    ? { m: it0[0].m, x: it0[0].x, col: Math.min(Lps, it0[0].m / RW / (A * 0.9) + (it0[0].m > 0 ? 0.03 : 0)) }
    : null;
  const tanG = (F.sweep + F.tip / 2 - F.root / 2) / Math.max(1e-6, F.span);

  let CNt = 0;
  let Xt = xT;
  let Abase = A;
  let dNeck: number | undefined;
  let xShoulder: number | undefined;
  let Lsh: number | undefined;
  if (water) {
    const dn = 0.022;
    Lsh = 0.65 * d;
    const x0 = xT - 0.02 - Lsh;
    const k = dn / d;
    dNeck = dn;
    Abase = (Math.PI * dn * dn) / 4;
    CNt = 2 * (k * k - 1);
    Xt = x0 + (Lsh / 3) * (1 + (1 - k) / (1 - k * k));
    xShoulder = x0;
  }

  const Aplan = d * (L - Ln) + (noseOn ? 0.667 * d * Ln : 0);
  const xplan = (d * (L - Ln) * (Ln + (L - Ln) / 2) + (noseOn ? 0.667 * d * Ln * 0.6 * Ln : 0)) / Aplan;
  const nsurf = noseOn ? Math.PI * r * Math.sqrt(r * r + Ln * Ln) * (NOSES[D.nose.shape].sw / 0.55) : A;
  const SwetB = Math.PI * d * (L - Ln) + nsurf;
  const SwetF = finOn ? 2 * F.n * Af : 0;
  const tF = F.thick / 1000;
  const Rs = FINISH[D.finish].Rs;
  const lugCd = LUGS[D.lug].cd;
  const noseHalf = Math.atan(r / Math.max(Ln, 1e-3));
  const Xn = noseOn ? NOSES[D.nose.shape].kcp * Ln : 0.002;
  const cosGc = Math.cos(Math.atan(tanG));

  const aeroArgs = {
    finOn,
    F,
    r,
    Xn,
    xT,
    xF,
    macLE,
    mac,
    A,
    Af,
    cosGc,
    Aplan,
    CNt,
    Xt,
    xplan,
    Rs,
    L,
    d,
    SwetB,
    SwetF,
    tF,
    noseOn,
    noseHalf,
    Abase,
    lugCd,
    vc,
  };
  const a0 = aeroAt(aeroArgs, D, 0.3, 3e6, 1e-4, false);
  const cp = a0.xcp;
  const SML = (cp - wetMP.cg) / d;
  const SMD = (cp - dryMP.cg) / d;

  let SMmin: number;
  let SMmax: number;
  let SMrail: number;
  let vRail: number;
  let tRail: number | null;
  {
    const ms = motor.sim();
    const dtb = water ? 0.0005 : 0.004;
    const ca = Math.cos(clamp(D.env.angle || 0, -20, 20) * DEG);
    let t = 0;
    let v = 0;
    let s = 0;
    let tR: number | null = null;
    let vR: number | null = null;
    let mn = Infinity;
    let mx = -Infinity;
    let smR: number | null = null;
    for (let i = 0; i < 40000; i++) {
      const o = ms.step(dtb, PA);
      const mpi = massProps(compsM.concat(o.items));
      t += dtb;
      if (tR == null) {
        const acc = o.F / mpi.m - G0 * ca;
        if (acc > 0 || v > 0) {
          v = Math.max(0, v + acc * dtb);
          s += v * dtb;
        }
        if (s >= D.env.rail) {
          tR = t;
          vR = v;
        }
      }
      const sm = (cp - mpi.cg) / d;
      if (tR != null) {
        if (smR == null) smR = sm;
        mn = Math.min(mn, sm);
        mx = Math.max(mx, sm);
      }
      if (o.done) break;
    }
    if (tR == null) {
      SMmin = Math.min(SML, SMD);
      SMmax = Math.max(SML, SMD);
      SMrail = SML;
      vRail = 0;
      tRail = null;
    } else {
      SMmin = Math.min(mn, SMD);
      SMmax = Math.max(mx, SMD);
      SMrail = smR ?? SML;
      vRail = vR ?? 0;
      tRail = tR;
    }
  }

  return {
    ...geo,
    motor,
    mgeo,
    comps,
    dryMP,
    wetMP,
    dry: dryMP.m,
    cgDry: dryMP.cg,
    mL: wetMP.m,
    cgL: wetMP.cg,
    propMass,
    water: waterInfo,
    Xn,
    finOn,
    F,
    Af,
    xF,
    xFc,
    macLE,
    mac,
    ymac,
    cosGc,
    Aplan,
    noseOn,
    vc,
    finArea: finOn ? F.n * Af : 0,
    Vb: water ? BOTTLES[D.bottle].V : 0,
    dNeck,
    Abase,
    CNt,
    Xt,
    xShoulder,
    Lsh,
    xplan,
    SwetB,
    SwetF,
    tF,
    Rs,
    lugCd,
    noseHalf,
    CNn: a0.CNn,
    CNf: a0.CNf,
    CNa: a0.CNn + a0.CNf + a0.CNt,
    Xf: a0.Xf,
    cp,
    Cd: a0.Cd0,
    cdParts: a0.parts,
    SML,
    SMD,
    SMmin,
    SMmax,
    SMrail,
    vRail,
    tRail,
    AS,
    meas: measInfo,
  };
}

export function staticTest(D: RocketDesign) {
  const g = derive(D);
  const m = g.motor.sim();
  const out: { t: number; F: number; P: number | null; frac: number }[] = [];
  let t = 0;
  let peak = 0;
  let J = 0;
  let waterEnd: number | null = null;
  const dt = D.prop.type === "water" ? 0.0002 : 0.002;
  let n = 0;
  while (t < 120) {
    const ph = m.st?.phase;
    const r = m.step(dt, PA);
    if (ph === "water" && m.st && m.st.phase !== "water" && waterEnd == null) waterEnd = t;
    peak = Math.max(peak, r.F);
    J += r.F * dt;
    if (n++ % (D.prop.type === "water" ? 10 : 5) === 0) out.push({ t, F: r.F, P: r.P, frac: r.frac });
    t += dt;
    if (r.done) break;
  }
  return {
    curve: out,
    burn: t,
    waterEnd,
    impulse: J,
    peak,
    stranded: Boolean(m.st?.stranded),
    strandedMass: m.st?.Vw ? m.st.Vw * RW : 0,
  };
}

export function stabilityClass(sm: number) {
  if (sm < 0) return { id: "unstable", label: "UNSTABLE", cls: "nogo" as const };
  if (sm < 1) return { id: "marginal", label: "MARGINAL", cls: "caution" as const };
  if (sm <= 2.5) return { id: "stable", label: "STABLE", cls: "go" as const };
  return { id: "overstable", label: "OVERSTABLE", cls: "caution" as const };
}

export function simulate(D: RocketDesign, dtScale = 1): FlightResult {
  const g = derive(D);
  const E = D.env;
  const AS = g.AS;
  const rnd = mulberry32((E.seed || 1) * 7919);
  const tOff = (E.temp ?? 15) - 15;
  const motor = g.motor.sim();
  const d = g.d;
  const Aref = g.A;
  const th0 = clamp(E.angle, -20, 20) * DEG;
  const railDir = [Math.sin(th0), 0, Math.cos(th0)];
  let q = qFromTo([1, 0, 0], railDir);
  let w = [0, 0, 0];
  const cg0 = g.cgL;
  let p = vadd(vsc(railDir, g.L - cg0), [0, 0, 0.05]);
  const p0 = p.slice();
  let v = [0, 0, 0];
  const wd = (E.windDir || 0) * DEG;
  const wUnit = [Math.cos(wd), Math.sin(wd), 0];
  const gs = { x: 0, y: 0, z: 0 };
  const gSig = Math.max(0, E.gust || 0) * Math.max(0.5, E.wind);
  const tauG = 1.8;
  const windAt = (z: number) => {
    const m = E.wind * Math.pow(clamp(z, 0.5, 2000) / 10, 0.14);
    return [m * wUnit[0] + gs.x, m * wUnit[1] + gs.y, gs.z];
  };
  const chuteCd = (CHUTES[D.recovery.type] || CHUTES.flat).cd;
  const cant = D.fins.cant * DEG;
  const mis = (D.thrustMis || 0) * DEG;
  const N = g.finOn ? D.fins.n : 0;
  const rec: FlightRecord[] = [];
  const ev: FlightResult["ev"] = {
    apogee: { t: 0, z: 0, x: 0, y: 0 },
    land: { t: 0, v: 0, x: 0, y: 0 },
    det: null,
    openForce: 0,
  };
  let hasApogee = false;
  let hasLand = false;
  let t = 0;
  let phase = "RAIL";
  let onRail = true;
  let burnout = false;
  let apogee = false;
  let landed = false;
  let chute = 0;
  let chuteT = 0;
  let mainT: number | null = null;
  let maxQ = 0;
  let maxV = 0;
  let maxA = 0;
  let maxM = 0;
  let roll = 0;
  let nextRec = 0;
  let maxOpen = 0;
  let cur: { Dc: number } | null = null;
  const det = {
    next: 0,
    dt: AS.rate ? 1 / AS.rate : 1,
    bF: 0,
    maxB: -1e9,
    vEst: 0,
    aEst: 0,
    apo: null as number | null,
    main: false,
  };
  const deployMode = !D.recovery.installed
    ? "none"
    : D.recovery.deploy === "motor" && D.prop.type !== "solid"
      ? "timer"
      : D.recovery.deploy;
  const dm = g.dryMP.sums;
  const sfBody = { v: [0, 0, 0] };

  function props(items: MassItem[]) {
    let m = dm.m;
    let mx = dm.mx;
    let mxx = dm.mxx;
    let Ixx = dm.Ixx;
    let Iown = dm.Iown;
    items.forEach((c) => {
      if (c.m > 0) {
        m += c.m;
        mx += c.m * c.x;
        mxx += c.m * c.x * c.x;
        Ixx += c.m * (c.r || 0.02) * (c.r || 0.02) * 0.5;
        Iown += (c.m * (c.r || 0.02) * (c.r || 0.02)) / 4;
      }
    });
    const cg = mx / m;
    return { m, cg, Ixx, Iyy: Iown + mxx - m * cg * cg };
  }

  function forces(
    _P: number[],
    V: number[],
    Q: number[],
    W: number[],
    mp: { m: number; cg: number; Ixx: number; Iyy: number },
    F: number,
    Ae: number,
    wind: number[],
    at: { rho: number; a: number; nu: number },
    mdot: number,
  ) {
    const va = vsub(V, wind);
    const vb = qrotInv(Q, va);
    const Vm = vlen(va);
    const qd = 0.5 * at.rho * Vm * Vm;
    const M = Vm / at.a;
    const lat = Math.hypot(vb[1], vb[2]);
    const alpha = Math.atan2(lat, vb[0]);
    const ae = aeroAt(g, D, M, Math.max(1e3, (Vm * g.L) / at.nu), Math.max(alpha, 1e-6), F > 0, Ae);
    const sa = Math.sin(alpha);
    const CN = (ae.CNn + ae.CNf + ae.CNt) * sa + ae.CNb;
    const Nf = qd * Aref * CN;
    const n1 = lat > 1e-9 ? -vb[1] / lat : 0;
    const n2 = lat > 1e-9 ? -vb[2] / lat : 0;
    const FA = -qd * Aref * ae.Cd0 * Math.cos(alpha);
    const fb = [FA + F * Math.cos(mis), Nf * n1 + F * Math.sin(mis), Nf * n2];
    let Mx = 0;
    let My = 0;
    let Mz = 0;
    if (cant && g.finOn && vb[0] > 0) {
      const Fc = qd * Aref * finCNa1(g, M) * 0.5 * cant;
      fb[2] += Fc;
      Mx += (g.ymac + g.r) * Fc;
      My += -(mp.cg - ae.Xf) * Fc;
    }
    const rcp = mp.cg - ae.xcp;
    My += -rcp * (Nf * n2);
    Mz += rcp * (Nf * n1);
    Mz += (mp.cg - g.L) * F * Math.sin(mis);
    const Cdp =
      0.5 * at.rho * Vm * Aref * (ae.CNn * Math.pow(g.Xn - mp.cg, 2) + ae.CNf * Math.pow(ae.Xf - mp.cg, 2)) +
      mdot * Math.pow(g.L - mp.cg, 2);
    My -= Cdp * W[1];
    Mz -= Cdp * W[2];
    if (g.finOn) {
      Mx -= 0.5 * at.rho * Vm * Aref * finCNa1(g, M) * (N / 2) * Math.pow(g.ymac + g.r, 2) * W[0] + 1e-5 * W[0];
    }
    const fw = qrot(Q, fb);
    return { fw, fb, M: [Mx, My, Mz], alpha, Mach: M, qd, Cd: ae.Cd0, xcp: ae.xcp, Nf, FA };
  }

  interface StateTuple {
    p: number[];
    v: number[];
    q: number[];
    w: number[];
  }

  function deriv(
    S: StateTuple,
    mp: { m: number; cg: number; Ixx: number; Iyy: number },
    F: number,
    Ae: number,
    wind: number[],
    at: { rho: number; a: number; nu: number },
    mdot: number,
  ) {
    const fr = forces(S.p, S.v, S.q, S.w, mp, F, Ae, wind, at, mdot);
    const a = vadd(vsc(fr.fw, 1 / mp.m), [0, 0, -G0]);
    const I = [mp.Ixx, mp.Iyy, mp.Iyy];
    const Iw = [I[0] * S.w[0], I[1] * S.w[1], I[2] * S.w[2]];
    const gyro = vcross(S.w, Iw);
    const wdArr = [(fr.M[0] - gyro[0]) / I[0], (fr.M[1] - gyro[1]) / I[1], (fr.M[2] - gyro[2]) / I[2]];
    const qd = qmul(S.q, [0, S.w[0], S.w[1], S.w[2]]).map((x) => x * 0.5);
    return { dp: S.v, dv: a, dq: qd, dw: wdArr, fr };
  }

  const addS = (S: StateTuple, k: { dp: number[]; dv: number[]; dq: number[]; dw: number[] }, h: number): StateTuple => ({
    p: vadd(S.p, vsc(k.dp, h)),
    v: vadd(S.v, vsc(k.dv, h)),
    q: S.q.map((x, i) => x + k.dq[i] * h),
    w: vadd(S.w, vsc(k.dw, h)),
  });

  let mo: { F: number; items: MassItem[]; done: boolean; P: number | null; frac: number; mdot: number } = {
    F: 0,
    items: [],
    done: false,
    P: 0,
    frac: 1,
    mdot: 0,
  };
  let lastFr: ReturnType<typeof forces> | null = null;
  let mp: { m: number; cg: number; Ixx: number; Iyy: number };

  while (t < 900) {
    const thrusting = !mo.done;
    const dt =
      (onRail || (thrusting && D.prop.type === "water")
        ? D.prop.type === "water"
          ? 0.0002
          : 0.001
        : thrusting
          ? 0.002
          : chute
            ? 0.01
            : 0.004) * dtScale;
    const alt = p[2] - p0[2];
    const at = atmos(E.siteAlt + Math.max(0, alt), tOff);
    mo = motor.step(dt, at.p);
    const F = mo.F;
    if (!burnout && mo.done) {
      burnout = true;
      ev.burnout = { t, z: alt, v: vlen(v) };
      if (motor.st && motor.st.stranded) ev.stranded = { m: mo.items[0].m };
    }
    mp = props(mo.items);
    if (gSig > 0) {
      const k = Math.sqrt((2 * dt) / tauG);
      gs.x += (-gs.x / tauG) * dt + gSig * k * gaussFrom(rnd);
      gs.y += (-gs.y / tauG) * dt + gSig * k * gaussFrom(rnd);
      gs.z += (-gs.z / tauG) * dt + 0.4 * gSig * k * gaussFrom(rnd);
    }
    const wind = windAt(alt);

    if (onRail) {
      const fr = forces(p, v, q, [0, 0, 0], mp, F, motor.Ae, wind, at, mo.mdot);
      lastFr = fr;
      let aAx = vdot(vadd(vsc(fr.fw, 1 / mp.m), [0, 0, -G0]), railDir);
      const vAx = vdot(v, railDir);
      if (vAx <= 0 && aAx < 0) aAx = 0;
      v = vsc(railDir, vAx + aAx * dt);
      p = vadd(p, vsc(v, dt));
      sfBody.v = vsc(fr.fb, 1 / mp.m);
      if (vdot(vsub(p, p0), railDir) >= E.rail) {
        onRail = false;
        phase = burnout ? "COAST" : "POWERED";
        ev.rail = { t, v: vlen(v) };
      }
      if ((t > 4 && vdot(vsub(p, p0), railDir) < 0.01) || (burnout && t > 0.3 && vdot(v, railDir) <= 1e-6)) {
        ev.noLiftoff = true;
        ev.railStall = vdot(vsub(p, p0), railDir);
        break;
      }
    } else if (!chute) {
      const S = { p, v, q, w };
      const k1 = deriv(S, mp, F, motor.Ae, wind, at, mo.mdot);
      const k2 = deriv(addS(S, k1, dt / 2), mp, F, motor.Ae, wind, at, mo.mdot);
      const k3 = deriv(addS(S, k2, dt / 2), mp, F, motor.Ae, wind, at, mo.mdot);
      const k4 = deriv(addS(S, k3, dt), mp, F, motor.Ae, wind, at, mo.mdot);
      const comb = (fn: (k: typeof k1) => number[]) =>
        fn(k1).map((x, i) => ((x + 2 * fn(k2)[i] + 2 * fn(k3)[i] + fn(k4)[i]) * dt) / 6);
      p = vadd(p, comb((k) => k.dp));
      v = vadd(v, comb((k) => k.dv));
      w = vadd(w, comb((k) => k.dw));
      const dq = comb((k) => k.dq);
      q = qnorm(q.map((x, i) => x + dq[i]));
      lastFr = k1.fr;
      sfBody.v = vsc(k1.fr.fb, 1 / mp.m);
      w = w.map((x) => clamp(x, -200, 200));
    } else {
      const fr = forces(p, v, q, [0, 0, 0], mp, 0, 0, wind, at, 0);
      lastFr = fr;
      const va = vsub(v, wind);
      const Vm = vlen(va);
      const Ac =
        (Math.PI * Math.pow(D.recovery.deploy === "dual" && mainT == null ? D.recovery.drogueD : D.recovery.chuteD, 2)) /
          4 +
        (D.recovery.deploy === "dual" && mainT != null ? (Math.PI * Math.pow(D.recovery.drogueD, 2)) / 4 : 0);
      const tInf = clamp((8 * Math.sqrt((4 * Ac) / Math.PI)) / Math.max(5, Vm), 0.15, 2.5);
      const infl = clamp((t - (mainT != null ? mainT : chuteT)) / tInf, 0, 1);
      const Dc = 0.5 * at.rho * Vm * Vm * chuteCd * Ac * Math.max(infl, mainT != null ? 0.15 : 0);
      if (infl < 1) maxOpen = Math.max(maxOpen, 1.6 * 0.5 * at.rho * Vm * Vm * chuteCd * Ac * infl);
      const fw = vadd(vsc(fr.fw, 0.3), Vm > 1e-6 ? vsc(va, -Dc / Vm) : [0, 0, 0]);
      const a = vadd(vsc(fw, 1 / mp.m), [0, 0, -G0]);
      v = vadd(v, vsc(a, dt));
      p = vadd(p, vsc(v, dt));
      q = qslerp(q, qFromTo([1, 0, 0], [0.15 * Math.cos(t), 0.15 * Math.sin(t), 1]), Math.min(1, dt * 1.2));
      w = [w[0] * 0.98, 0, 0];
      sfBody.v = qrotInv(q, vsc(fw, 1 / mp.m));
      cur = { Dc };
    }

    roll += w[0] * dt;
    const altN = p[2] - p0[2];
    const Vn = vlen(v);
    if (!onRail && phase === "POWERED" && burnout) phase = "COAST";
    if (!apogee && !onRail && v[2] < 0 && t > 0.1) {
      apogee = true;
      hasApogee = true;
      ev.apogee = { t, z: altN, x: p[0], y: p[1] };
      if (!chute) phase = "DESCENT";
    }

    if (AS.functional && t >= det.next) {
      det.next += det.dt;
      if (AS.baro && AS.baroP) {
        const n = AS.baroP.noise;
        const b =
          altN +
          n * gaussFrom(rnd) +
          (lastFr && lastFr.Mach > 0.85 ? 8 * gaussFrom(rnd) * smooth(0.85, 1.05, lastFr.Mach) : 0);
        det.bF += (b - det.bF) * Math.min(1, det.dt / 0.06);
        if (altN + E.siteAlt > AS.baroP.ceil) det.bF = Math.min(det.bF, AS.baroP.ceil - E.siteAlt);
        det.maxB = Math.max(det.maxB, det.bF);
      }
      if (AS.imu) {
        const sf = sfBody.v.map((x) => clamp(x, -AS.imuG * G0, AS.imuG * G0));
        const sw = qrot(q, sf);
        det.vEst += (sw[2] - G0 + 0.02 * G0) * det.dt;
        det.aEst += det.vEst * det.dt;
      }
      const lock = lastFr && lastFr.Mach > 0.7;
      if (det.apo == null && burnout && !lock && t > 0.3) {
        const hit = AS.baro ? det.maxB - det.bF > (g.vc === "hpr" ? 2 : 0.8) : AS.imu && det.vEst < 0;
        if (hit) det.apo = t;
      }
      if (det.apo != null && !det.main && D.recovery.deploy === "dual") {
        const hAlt = AS.baro ? det.bF : det.aEst;
        if (hAlt < D.recovery.mainAlt && t > det.apo + 1) det.main = true;
      }
    }

    if (!chute && !onRail) {
      let fire = false;
      if (deployMode === "timer" && t >= D.recovery.delay) fire = true;
      if (deployMode === "motor" && t >= (g.motor.stats.tb || 1) + D.prop.solid.delay) fire = true;
      if ((deployMode === "apogee" || deployMode === "dual") && AS.canDeploy && det.apo != null) fire = true;
      if (fire) {
        chute = 1;
        chuteT = t;
        phase = "RECOVERY";
        ev.deploy = { t, v: Vn, z: altN, kind: deployMode === "dual" ? "drogue" : "main" };
        if (deployMode === "dual") phase = "DESCENT";
      }
    } else if (chute && deployMode === "dual" && mainT == null && AS.canDeploy && det.main) {
      mainT = t;
      phase = "RECOVERY";
      ev.main = { t, v: Vn, z: altN };
    }

    if (!onRail && altN <= 0 && t > 0.2 && v[2] < 0) {
      landed = true;
      hasLand = true;
      ev.land = { t, v: Vn, x: p[0], y: p[1] };
    }
    if (lastFr) {
      maxQ = Math.max(maxQ, lastFr.qd);
      maxM = Math.max(maxM, lastFr.Mach);
    }
    maxV = Math.max(maxV, Vn);

    if (t >= nextRec || landed) {
      nextRec = t + (onRail || !burnout ? 0.01 : chute ? 0.05 : 0.02);
      const fr = lastFr || { alpha: 0, Mach: 0, qd: 0, Cd: g.Cd, xcp: g.cp, Nf: 0, FA: 0 };
      const xb = qrot(q, [1, 0, 0]);
      const aw = vadd(qrot(q, sfBody.v), [0, 0, -G0]);
      maxA = Math.max(maxA, vlen(aw));
      rec.push({
        t,
        x: p[0],
        y: p[1],
        z: altN,
        vx: v[0],
        vy: v[1],
        vz: v[2],
        V: Vn,
        acc: vlen(aw),
        az: aw[2],
        sfAx: sfBody.v[0],
        sf: vlen(sfBody.v),
        th: Math.acos(clamp(xb[2], -1, 1)),
        hd: Math.atan2(xb[1], xb[0]),
        alpha: fr.alpha,
        roll,
        p: w[0],
        om: Math.hypot(w[1], w[2]),
        wy: w[1],
        wz: w[2],
        F: mo.F,
        D: Math.abs(fr.FA),
        N: Math.abs(fr.Nf),
        Dc: chute && cur ? cur.Dc : 0,
        m: mp.m,
        frac: mo.frac,
        cg: mp.cg,
        cp: fr.xcp,
        sm: (fr.xcp - mp.cg) / d,
        M: fr.Mach,
        Cd: fr.Cd,
        q: fr.qd,
        phase,
        phaseLbl: phase,
        chute: Boolean(chute),
        main: mainT != null,
        wx: wind[0],
        wy2: wind[1],
        P: mo.P,
        qw: q[0],
        qx: q[1],
        qy: q[2],
        qz: q[3],
        xbx: xb[0],
        xby: xb[1],
        xbz: xb[2],
      });
    }
    if (landed) break;
    t += dt;
  }

  if (!hasApogee && rec.length) {
    let b = rec[0];
    rec.forEach((r) => {
      if (r.z > b.z) b = r;
    });
    ev.apogee = { t: b.t, z: b.z, x: b.x, y: b.y };
  }
  if (!hasLand && rec.length) {
    const L = rec[rec.length - 1];
    ev.land = { t: L.t, v: L.V, x: L.x, y: L.y };
  }
  ev.det = det.apo;
  ev.openForce = maxOpen;
  rec.forEach((r) => {
    r.phaseLbl =
      Math.abs(r.t - ev.apogee.t) < Math.max(0.12, ev.apogee.t * 0.02)
        ? "APOGEE"
        : r.phase === "RAIL"
          ? "LAUNCH"
          : r.phase;
  });
  if (rec.length) rec[rec.length - 1].phaseLbl = "LANDED";
  return { D: deepCopy(D), g, rec, ev, maxV, maxA, maxQ, maxM, flightTime: ev.land.t, AS, deployMode };
}

export function sampleAt(res: FlightResult, t: number): FlightRecord | null {
  const r = res.rec;
  if (!r.length) return null;
  if (t <= r[0].t) return r[0];
  if (t >= r[r.length - 1].t) return r[r.length - 1];
  let lo = 0;
  let hi = r.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (r[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = r[lo];
  const b = r[hi];
  const k = (t - a.t) / (b.t - a.t || 1);
  const o: Record<string, unknown> = { ...a };
  const interpKeys: (keyof FlightRecord)[] = [
    "x",
    "y",
    "z",
    "vx",
    "vy",
    "vz",
    "V",
    "acc",
    "th",
    "roll",
    "F",
    "D",
    "N",
    "Dc",
    "m",
    "alpha",
    "om",
    "p",
    "sf",
    "sfAx",
    "q",
    "M",
    "Cd",
    "cg",
    "cp",
    "sm",
    "frac",
    "wx",
    "wy2",
    "az",
  ];
  interpKeys.forEach((kk) => {
    o[kk] = lerp(Number(a[kk]), Number(b[kk]), k);
  });
  const qq = qslerp([a.qw, a.qx, a.qy, a.qz], [b.qw, b.qx, b.qy, b.qz], k);
  o.qw = qq[0];
  o.qx = qq[1];
  o.qy = qq[2];
  o.qz = qq[3];
  return o as unknown as FlightRecord;
}

export const CAUSES: Record<string, { t: string; fix: string }> = {
  cg_aft: {
    t: "Centre of gravity too far aft (CG sits behind or too close to CP)",
    fix: "Add nose ballast, move avionics forward, or reduce aft propellant/hardware mass.",
  },
  fins_small: {
    t: "Fins too small (insufficient area/span to pull CP aft)",
    fix: "Increase fin span first (CNalpha grows with span^2), then root chord; keep fins aft.",
  },
  no_fins: { t: "No fins installed (zero restoring moment)", fix: "Install at least three fins at the tail." },
  overstable: {
    t: "Excess static margin in crosswind (weathercocking)",
    fix: "Reduce fin area or ballast toward 1 - 2 calibers, or launch in lighter wind.",
  },
  asym: {
    t: "Asymmetric geometry (misaligned fin creates roll and coning)",
    fix: "Keep every fin within +/-0.5 deg of the body axis.",
  },
  thrust_mis: {
    t: "Thrust misalignment (thrust vector misses CG)",
    fix: "Ensure concentric motor mount centering.",
  },
  drag: {
    t: "Excessive aerodynamic drag (blunt nose, thick fins, or rough finish)",
    fix: "Use an ogive or Von Karman nose, airfoiled fin edges, smooth paint, and rail buttons.",
  },
  mass: { t: "Excessive vehicle dry mass", fix: "Trim dead weight, shorten bays, or switch to lighter materials." },
  twr: {
    t: "Thrust-to-weight ratio too low",
    fix: "Select a motor with higher average thrust or trim mass. Target T/W >= 5.",
  },
  rail_speed: {
    t: "Low rail-exit velocity",
    fix: "Use a longer rail, higher initial thrust, or lighter vehicle (target >= 15 m/s).",
  },
  water_low: { t: "Water fill fraction too low", fix: "Increase water fill toward 30 - 40% of bottle volume." },
  water_high: { t: "Water fill too high (stranded propellant)", fix: "Reduce water fill toward 30 - 40%." },
  pressure_low: { t: "Launch pressure too low", fix: "Increase gauge pressure within safe PET operating limits." },
  nozzle: { t: "Nozzle throat restriction", fix: "Use standard 21 - 22 mm PET neck." },
  nozzle_sep: { t: "Over-expanded nozzle (sea-level flow separation)", fix: "Reduce expansion ratio or raise pc." },
  of_off: { t: "Mixture ratio off optimum", fix: "Adjust O/F toward propellant combination peak Isp." },
  no_recovery: { t: "No recovery system (ballistic return)", fix: "Install a parachute sized for <= 6 m/s descent." },
  deploy_early: {
    t: "Early deployment during high-speed ascent",
    fix: "Set delay to predicted time-to-apogee or use avionics detection.",
  },
  deploy_late: {
    t: "Late deployment after acceleration downward",
    fix: "Shorten delay or enable avionics apogee detection.",
  },
  av_missing: {
    t: "Recovery needs avionics, but flight computer was not integrated",
    fix: "Integrate avionics bay or switch deployment mode to timer/motor.",
  },
  av_pyro: { t: "Deployment driver not wired (MCU -> PYRO)", fix: "Wire pyro driver channel to MCU GPIO." },
  av_power: {
    t: "Avionics power failure or insufficient endurance",
    fix: "Wire BAT -> REG_IN/MCU and size battery for pad wait + flight.",
  },
  av_sensor: { t: "No working altitude sensor", fix: "Wire BMP280/MS5611 barometer or IMU to MCU." },
  imu_sat: { t: "Accelerometer saturated during boost", fix: "Use a high-g accelerometer (+/-200 g) or barometer." },
  main_high: {
    t: "Main parachute deployed too high (long wind drift)",
    fix: "Use dual deploy with drogue at apogee and main at 150 - 300 m AGL.",
  },
  wind: { t: "Strong crosswind", fix: "Wait for lower wind or reduce excess static margin." },
};

export const TRAJ_LABELS: Record<string, string> = {
  nominal: "Near-vertical, straight, stable ascent",
  weathercock: "Turns into the wind (weathercocking)",
  drift: "Straight ascent, drifts downwind on descent",
  wobble: "Wobbling / corkscrew / arcing ascent",
  tumble: "Pitches over and tumbles shortly after launch",
  noliftoff: "Does not leave the launcher",
};

export function classifyTrajectory(A: FlightAnomaly[], obs: FlightAnalysis["obs"], D: RocketDesign) {
  if (A.find((a) => a.id === "noliftoff")) return "noliftoff";
  if (A.find((a) => a.id === "tumble")) return "tumble";
  if (A.find((a) => a.id === "weathercock")) return "weathercock";
  if (A.find((a) => a.id === "wobble" || a.id === "roll" || a.id === "tmis")) return "wobble";
  if (obs.drift > 8 && D.env.wind > 1) return "drift";
  return "nominal";
}

export function analyzeFlight(res: FlightResult): FlightAnalysis {
  const { D, g, rec, ev } = res;
  const AS = res.AS;
  const asc = rec.filter((r) => r.t > (ev.rail ? ev.rail.t : 0) && r.t < ev.apogee.t && !r.chute);
  const vPeak = Math.max(1, ...asc.map((r) => r.V));
  let maxAoA = 0;
  let tMaxAoA = 0;
  let peaks = 0;
  let prev = 0;
  let rising = false;
  let minUp = 0;
  const wd = (D.env.windDir || 0) * DEG;
  const wu = [Math.cos(wd), Math.sin(wd)];
  asc.forEach((r) => {
    if (r.V < Math.max(4, 0.12 * vPeak)) return;
    const a = r.alpha / DEG;
    if (a > maxAoA) {
      maxAoA = a;
      tMaxAoA = r.t;
    }
    if (a > prev) rising = true;
    else if (rising && prev > 2.5) {
      peaks++;
      rising = false;
    }
    prev = a;
    if (r.V > 0.45 * vPeak) {
      const up = -(r.xbx * wu[0] + r.xby * wu[1]) / Math.max(1e-6, Math.hypot(r.xbx, r.xby, r.xbz));
      minUp = Math.max(minUp, Math.asin(clamp(up, -1, 1)) / DEG);
    }
  });
  const maxRoll = Math.max(0, ...rec.map((r) => Math.abs(r.p)));
  const obs = {
    maxAoA,
    tMaxAoA,
    peaks,
    upwind: minUp,
    maxRoll,
    apogee: ev.apogee.z,
    drift: Math.hypot(ev.land.x, ev.land.y),
  };
  const A: FlightAnomaly[] = [];
  const cgRel = g.cgDry / g.L;

  if (ev.noLiftoff) {
    A.push({
      id: "noliftoff",
      title: "No lift-off",
      sev: "nogo",
      observed: "The vehicle never cleared the launch rail.",
      cause: D.prop.type === "water" ? "pressure_low" : "twr",
      chart: "alt",
      t: 0,
    });
  }
  const tumble = maxAoA > 30 && g.SMmin < 1;
  if (tumble) {
    const cause = !g.finOn
      ? "no_fins"
      : cgRel > 0.62 || D.aft.extra > (0.04 * g.dry) / 0.25 || (D.nose.ballast < 0.005 && D.av.pos > 0.7 && g.vc === "water")
        ? "cg_aft"
        : "fins_small";
    A.push({
      id: "tumble",
      title: "Loss of stability - vehicle tumbled",
      sev: "nogo",
      cause,
      chart: "ori",
      t: tMaxAoA,
      observed: `AoA diverged to ${fmt(maxAoA, 0)} deg at T+${fmt(tMaxAoA, 2)} s; apogee only ${fmt(ev.apogee.z, 1)} m.`,
      evidence: `Minimum SM ${fmt(g.SMmin, 2)} cal (rail exit ${fmt(g.SMrail, 2)}, burnout ${fmt(g.SMD, 2)}).`,
    });
  } else if (maxAoA > 7 && peaks >= 2 && g.SMmin < 1.2) {
    A.push({
      id: "wobble",
      title: "Pitch/yaw oscillation (marginal stability)",
      sev: "caution",
      cause: g.CNf < 6 ? "fins_small" : "cg_aft",
      chart: "ori",
      t: tMaxAoA,
      observed: `AoA oscillated through ${peaks} peaks up to ${fmt(maxAoA, 0)} deg.`,
      evidence: `Minimum SM ${fmt(g.SMmin, 2)} cal (below 1 cal guideline).`,
    });
  }
  if (!tumble && ev.rail && ev.rail.v < 15 && g.vc !== "water" && !ev.noLiftoff) {
    const tw = (g.motor.stats.Favg || 0) / (g.mL * G0);
    A.push({
      id: "railv",
      title: "Low rail-exit velocity",
      sev: ev.rail.v < 10 ? "nogo" : "caution",
      cause: tw < 5 ? "twr" : "rail_speed",
      chart: "vel",
      t: ev.rail.t,
      observed: `Cleared ${fmt(D.env.rail, 1)} m rail at ${fmt(ev.rail.v, 1)} m/s.`,
      evidence: `Average T/W ${fmt(tw, 1)} : 1.`,
    });
  }
  if (!tumble && D.env.wind > 2.5 && g.SMmax > 2.2 && obs.upwind > 10) {
    A.push({
      id: "weathercock",
      title: "Weathercocking into crosswind",
      sev: "caution",
      cause: "overstable",
      chart: "ori",
      t: tMaxAoA,
      observed: `Tilted ${fmt(obs.upwind, 0)} deg upwind against ${fmt(D.env.wind, 1)} m/s wind.`,
      evidence: `Static margin peaked at ${fmt(g.SMmax, 2)} cal.`,
    });
  }
  if (Math.abs(D.fins.cant) >= 2) {
    A.push({
      id: "roll",
      title: "Uncommanded roll and coning",
      sev: "caution",
      cause: "asym",
      chart: "ori",
      t: tMaxAoA,
      observed: `Roll rate reached ${fmt(maxRoll / (2 * Math.PI), 1)} rev/s.`,
      evidence: `Fin 0 cant set to ${fmt(D.fins.cant, 1)} deg.`,
    });
  }
  if (Math.abs(D.thrustMis || 0) >= 0.5 && !tumble) {
    A.push({
      id: "tmis",
      title: "Trajectory deviation under thrust",
      sev: "caution",
      cause: "thrust_mis",
      chart: "ori",
      t: ev.burnout ? ev.burnout.t : 0,
      observed: "Vehicle arced away from rail axis during burn.",
      evidence: `Thrust line offset ${fmt(D.thrustMis, 1)} deg.`,
    });
  }

  const perf: { cause: string; obs: string }[] = [];
  if (ev.stranded) perf.push({ cause: "water_high", obs: `${fmt(ev.stranded.m * 1000, 0)} g water stranded.` });
  if (D.prop.type === "water" && D.prop.water.fill < 0.15) {
    perf.push({ cause: "water_low", obs: `Thrust lasted ${fmt(ev.burnout?.t ?? 0, 2)} s.` });
  }
  if (D.prop.type === "liquid" && g.motor.stats.sep) {
    perf.push({ cause: "nozzle_sep", obs: `Nozzle exit pressure ${fmt((g.motor.stats.pe || 0) / 1e5, 2)} bar.` });
  }
  if (D.prop.type === "liquid") {
    const C = LCOMBO[D.prop.liquid.combo];
    if (Math.abs(D.prop.liquid.of - C.ofOpt) / C.ofOpt > 0.35) {
      perf.push({ cause: "of_off", obs: `O/F ${fmt(D.prop.liquid.of, 2)} vs optimum ${C.ofOpt}.` });
    }
  }
  const cdLim = { water: 0.62, model: 0.7, hpr: 0.65 }[g.vc];
  if (g.Cd > cdLim && !tumble) perf.push({ cause: "drag", obs: `Cd ${fmt(g.Cd, 2)} at Mach 0.3.` });
  if (g.vc === "water") {
    const lim = 0.14 + 125 * g.Vb;
    if (g.dry > lim) perf.push({ cause: "mass", obs: `Dry mass ${fmt(g.dry * 1000, 0)} g.` });
  } else {
    const tw = (g.motor.stats.Favg || 0) / (g.mL * G0);
    if (tw < 5 && !A.find((a) => a.id === "railv")) perf.push({ cause: "twr", obs: `Average T/W ${fmt(tw, 1)} : 1.` });
  }
  if (D.prop.type === "water" && D.prop.water.pressure < 2.5) {
    perf.push({ cause: "pressure_low", obs: `Gauge pressure ${fmt(D.prop.water.pressure, 1)} bar.` });
  }
  if (D.prop.type === "water" && D.prop.water.nozzle < 12) {
    perf.push({ cause: "nozzle", obs: `Nozzle throat ${fmt(D.prop.water.nozzle, 1)} mm.` });
  }
  if (perf.length && !ev.noLiftoff) {
    A.push({
      id: "perf",
      title: "Apogee shortfall",
      sev: "caution",
      cause: perf[0].cause,
      chart: "alt",
      t: ev.apogee.t,
      observed: `Apogee ${fmt(ev.apogee.z, 1)} m. ${perf[0].obs}`,
      evidence: perf.slice(1).map((p) => p.obs).join(" "),
      others: perf.slice(1).map((p) => p.cause),
    });
  }

  const needsAv = (res.deployMode === "apogee" || res.deployMode === "dual") && D.recovery.installed;
  if (needsAv && !ev.deploy) {
    const cause = !AS.integ
      ? "av_missing"
      : !AS.power || !AS.budgetOK
        ? "av_power"
        : !(AS.baro || AS.imu)
          ? "av_sensor"
          : !AS.pyro
            ? "av_pyro"
            : "av_sensor";
    A.push({
      id: "nodeploy",
      title: "Recovery system did not deploy",
      sev: "nogo",
      cause,
      chart: "vel",
      t: ev.apogee.t,
      observed: `Apogee passed at T+${fmt(ev.apogee.t, 1)} s without recovery deployment.`,
      evidence: `Deployment mode "${res.deployMode}" depends on flight computer.`,
    });
  }
  if (ev.deploy && ev.deploy.v > (g.vc === "hpr" ? 35 : 16)) {
    const early = ev.deploy.t < ev.apogee.t;
    let cause = early ? "deploy_early" : "deploy_late";
    if ((res.deployMode === "apogee" || res.deployMode === "dual") && early && AS.imu && !AS.baro) cause = "imu_sat";
    A.push({
      id: "deploy",
      title: "High-speed recovery deployment",
      sev: "nogo",
      cause,
      chart: "vel",
      t: ev.deploy.t,
      observed: `Deployed at ${fmt(ev.deploy.v, 1)} m/s (T+${fmt(ev.deploy.t, 2)} s). Peak load ~${fmt(ev.openForce, 0)} N.`,
      evidence: `Mode: ${res.deployMode}.`,
    });
  }
  if (ev.land && ev.land.v > 9) {
    A.push({
      id: "impact",
      title: "Hard landing",
      sev: "nogo",
      cause: !D.recovery.installed
        ? "no_recovery"
        : needsAv && !ev.deploy
          ? A.find((a) => a.id === "nodeploy")?.cause || "av_missing"
          : "deploy_late",
      chart: "vel",
      t: ev.land.t,
      observed: `Impact velocity ${fmt(ev.land.v, 1)} m/s.`,
    });
  }
  if (g.vc === "hpr" && obs.drift > 1200 && D.env.wind > 4 && (res.deployMode !== "dual" || D.recovery.mainAlt > 500)) {
    A.push({
      id: "drift",
      title: "Excessive recovery drift",
      sev: "caution",
      cause: "main_high",
      chart: "alt",
      t: ev.deploy ? ev.deploy.t : ev.apogee.t,
      observed: `Landed ${fmt(obs.drift / 1000, 2)} km from pad.`,
      evidence: `Main canopy open at ${fmt((ev.main || ev.deploy || { z: 0 }).z, 0)} m AGL.`,
    });
  }

  return {
    obs,
    anomalies: A.filter((a, i) => A.findIndex((b) => b.id === a.id) === i),
    trajectory: classifyTrajectory(A, obs, D),
  };
}

export function pickOptions(cause: string, others: string[] = []) {
  const related: Record<string, string[]> = {
    cg_aft: ["fins_small", "drag", "wind"],
    fins_small: ["cg_aft", "overstable", "rail_speed"],
    no_fins: ["cg_aft", "drag", "wind"],
    overstable: ["fins_small", "asym", "cg_aft"],
    asym: ["thrust_mis", "overstable", "wind"],
    thrust_mis: ["asym", "cg_aft", "wind"],
    drag: ["mass", "twr", "water_high"],
    mass: ["drag", "twr", "water_low"],
    twr: ["mass", "drag", "rail_speed"],
    rail_speed: ["twr", "fins_small", "overstable"],
    water_high: ["water_low", "mass", "pressure_low"],
    water_low: ["water_high", "nozzle", "drag"],
    pressure_low: ["mass", "nozzle", "water_high"],
    nozzle: ["pressure_low", "water_low", "drag"],
    nozzle_sep: ["of_off", "drag", "mass"],
    of_off: ["nozzle_sep", "mass", "drag"],
    deploy_early: ["deploy_late", "imu_sat", "no_recovery"],
    deploy_late: ["deploy_early", "mass", "wind"],
    no_recovery: ["deploy_late", "av_missing", "deploy_early"],
    av_missing: ["av_pyro", "av_power", "deploy_late"],
    av_pyro: ["av_sensor", "av_power", "av_missing"],
    av_power: ["av_pyro", "av_sensor", "av_missing"],
    av_sensor: ["av_pyro", "av_power", "imu_sat"],
    imu_sat: ["deploy_early", "av_sensor", "av_pyro"],
    main_high: ["wind", "deploy_late", "overstable"],
  };
  const out = [cause];
  (related[cause] || []).forEach((k) => {
    if (out.length < 4 && !out.includes(k) && !others.includes(k)) out.push(k);
  });
  Object.keys(CAUSES).forEach((k) => {
    if (out.length < 4 && !out.includes(k) && !others.includes(k)) out.push(k);
  });
  let seed = cause.length * 7 + 3;
  for (let i = out.length - 1; i > 0; i--) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
