import {
  atmos,
  clamp,
  DEG,
  DESIGNS,
  fmt,
  G0,
  lerp,
  liquidDry,
  liquidPerf,
  makeMotor,
  PA,
  RW,
  SOLID,
  staticTest,
  BOTTLES,
} from "./rocketPhysics";

export type DynPhase = "powered" | "coast" | "apogee" | "descent";
export type DynCtrl = "passive" | "tvc" | "canards" | "rcs";

export const DYN_PHASES: Record<DynPhase, { t: string; d: string; net: string }> = {
  powered: {
    t: "Powered ascent",
    d: "Thrust exceeds weight + drag. The vehicle accelerates upward strongly (~0.1 s water, 1 - 4 s solid, longer liquid).",
    net: "T - D - W > 0  -> accelerating",
  },
  coast: {
    t: "Coast",
    d: "Zero thrust. Gravity and drag both oppose motion, so deceleration exceeds 1 g.",
    net: "-D - W < 0  -> decelerating (> 1 g)",
  },
  apogee: {
    t: "Apogee",
    d: "Vertical velocity passes zero. Dynamic pressure vanishes, making aerodynamic restoring moment minimal.",
    net: "v ~= 0, D ~= 0  -> only W acts",
  },
  descent: {
    t: "Descent under parachute",
    d: "Canopy drag grows with v^2 until it balances weight at steady terminal velocity.",
    net: "D = W  -> constant descent rate",
  },
};

export const DYN_CTRLS: Record<DynCtrl, { t: string; d: string }> = {
  passive: {
    t: "Passive fins",
    d: "Fixed fins restore angle of attack to zero along the velocity vector without active steering.",
  },
  tvc: {
    t: "Thrust vector control",
    d: "Gimbaled nozzle creates tail side force during powered flight. Primary attitude actuator on orbital boosters.",
  },
  canards: {
    t: "Canards / movable fins",
    d: "Actuated aerodynamic surfaces create control moments requiring airspeed and a closed-loop controller.",
  },
  rcs: {
    t: "Reaction control",
    d: "Small cold-gas or biprop thrusters operate without airflow above the atmosphere.",
  },
};

export const PCATS = [
  "Rocket Propulsion",
  "Spacecraft Propulsion",
  "Aircraft & UAV Propulsion",
  "Spacecraft Attitude Control",
];

export interface PropParamDef {
  k: string;
  l: string;
  min: number;
  max: number;
  st: number;
  d: number;
  u: string;
}

const P = (k: string, l: string, min: number, max: number, st: number, d: number, u: string): PropParamDef => ({
  k,
  l,
  min,
  max,
  st,
  d,
  u,
});

interface SysModelOut {
  T: number;
  isp: number;
  mp: number;
  mdry: number;
  P: number;
  burn?: number;
  I?: number;
  note?: string;
  sail?: boolean;
  air?: "elec" | "shaft" | "thrust";
  Wh?: number;
  Mmin?: number;
  Mmax?: number;
  eta?: (V: number) => number;
  fuel?: number;
  bsfc?: number;
  tsfc?: (M: number) => number;
  staticZero?: boolean;
  tau?: number;
  H?: number;
  dump?: boolean;
  mtqOnly?: boolean;
  arm?: number;
  A?: number;
}

const thrustSys = (T: number, isp: number, mp: number, mdry: number, Pw: number): SysModelOut => ({
  T,
  isp,
  mp,
  mdry,
  P: Pw,
  burn: Number.isFinite(isp) && mp > 0 ? (mp * isp * G0) / Math.max(T, 1e-12) : Infinity,
  I: Number.isFinite(isp) ? mp * isp * G0 : Infinity,
});

export interface PropSystemDef {
  id: string;
  cat: number;
  name: string;
  kind: "thrust" | "drag" | "air" | "torque";
  cmp: Record<string, string>;
  params: PropParamDef[];
  model: (p: Record<string, number>) => SysModelOut;
}

export const SYS: PropSystemDef[] = [
  {
    id: "water",
    cat: 0,
    name: "Water / pneumatic",
    kind: "thrust",
    cmp: { thrust: "50-400 N peak", isp: "5-10 s", power: "None", prop: "Water + air", adv: "Safe & cheap", lim: "Low total impulse" },
    params: [P("pressure", "Pressure", 2, 6, 0.1, 5, "bar"), P("fill", "Water fill", 0.1, 0.8, 0.01, 0.33, ""), P("vol", "Bottle volume", 1, 2.5, 0.5, 2, "L")],
    model(p) {
      const D = DESIGNS.water();
      D.bottle = (+p.vol).toFixed(1);
      D.prop.water.pressure = p.pressure;
      D.prop.water.fill = p.fill;
      const st = staticTest(D);
      const bKey = D.bottle as keyof typeof BOTTLES;
      const mp = BOTTLES[bKey].V * p.fill * RW;
      return { T: st.impulse / Math.max(0.01, st.burn), I: st.impulse, burn: st.burn, isp: st.impulse / Math.max(1e-3, mp * G0), mp, mdry: BOTTLES[bKey].m + 0.03, P: 0 };
    },
  },
  {
    id: "solid",
    cat: 0,
    name: "Solid rocket motor",
    kind: "thrust",
    cmp: { thrust: "5 N - 3 MN", isp: "80-250 s", power: "None", prop: "Cast grain", adv: "Simple & high thrust", lim: "No throttle or shutdown" },
    params: [P("cls", "Motor class", 0, 12, 1, 7, "cls"), P("burn", "Burn time", 0.5, 6, 0.1, 1.6, "s")],
    model(p) {
      const s = SOLID[Math.round(p.cls)] || SOLID[7];
      return { ...thrustSys(s.I / p.burn, s.isp, s.mp, s.caseM, 0), burn: p.burn };
    },
  },
  {
    id: "hybrid",
    cat: 0,
    name: "Hybrid rocket",
    kind: "thrust",
    cmp: { thrust: "0.1 - 300 kN", isp: "230-300 s", power: "Valves", prop: "Solid grain + N2O", adv: "Stoppable & safe", lim: "O/F drift" },
    params: [P("ox", "N2O load", 0.5, 10, 0.1, 3, "kg"), P("flow", "Initial oxidizer flow", 0.2, 3, 0.05, 1.2, "kg/s"), P("fuel", "Fuel (0 HTPB / 1 paraffin)", 0, 1, 1, 0, "sel2")],
    model(p) {
      const D = DESIGNS.hpr();
      D.prop.type = "hybrid";
      D.prop.hybrid = { ox: p.ox, flow: p.flow, fuel: p.fuel ? "paraffin" : "htpb" };
      const m = makeMotor(D, { d: 0.157, xT: 3, xPS0: 1 });
      const s = m.stats;
      return { ...thrustSys(s.Favg || 500, s.isp || 220, s.mp, 0.5 + 0.9 * p.ox + 1.6 + 0.6 * p.flow, 5), burn: s.tb, I: s.I };
    },
  },
  {
    id: "liquid",
    cat: 0,
    name: "Liquid rocket engine",
    kind: "thrust",
    cmp: { thrust: "0.5 kN - 7 MN", isp: "250-350 s", power: "Pumps/heaters", prop: "Liquid biprop", adv: "Highest chemical Isp", lim: "Heavy plumbing small-scale" },
    params: [P("T", "Sea-level thrust", 200, 5000, 50, 1500, "N"), P("burn", "Burn time", 1, 25, 0.5, 6, "s"), P("of", "Mixture ratio O/F", 0.6, 2.4, 0.05, 1.4, "")],
    model(p) {
      const D = DESIGNS.hpr();
      D.prop.type = "liquid";
      D.prop.liquid = { ...D.prop.liquid, thrust: p.T, burn: p.burn, of: p.of };
      const q = liquidPerf(D);
      const ld = liquidDry(D);
      return { ...thrustSys(p.T, q.isl, q.mp, ld.tankO + ld.tankF + ld.press + ld.engine + ld.plumbing, 20), burn: p.burn };
    },
  },
  {
    id: "coldgas",
    cat: 1,
    name: "Cold-gas thruster",
    kind: "thrust",
    cmp: { thrust: "10 mN - 1 N", isp: "50-75 s", power: "2 W", prop: "N2 gas", adv: "Clean & simple", lim: "Lowest Isp" },
    params: [P("pbar", "Tank pressure", 50, 300, 10, 200, "bar"), P("vol", "Tank volume", 0.2, 4, 0.1, 1, "L"), P("T", "Thrust", 0.01, 1, 0.01, 0.1, "N")],
    model(p) {
      const mp = (((p.pbar * 1e5 * p.vol) / 1000) * 0.028) / (8.314 * 293);
      return thrustSys(p.T, 70, mp, 0.35 + p.pbar * p.vol * 0.0045, 2);
    },
  },
  {
    id: "monoprop",
    cat: 1,
    name: "Monopropellant thruster",
    kind: "thrust",
    cmp: { thrust: "0.1 - 400 N", isp: "220-250 s", power: "10-20 W", prop: "N2H4 / AF-M315E", adv: "Single propellant", lim: "Catalyst heaters" },
    params: [P("T", "Thrust", 0.1, 22, 0.1, 1, "N"), P("mp", "Propellant load", 0.1, 4, 0.05, 1, "kg"), P("green", "Propellant (0 N2H4 / 1 green)", 0, 1, 1, 1, "sel")],
    model(p) {
      return thrustSys(p.T, p.green ? 235 : 220, p.mp, 0.9 + 0.25 * p.mp + 0.01 * p.T, p.green ? 20 : 10);
    },
  },
  {
    id: "biprop",
    cat: 1,
    name: "Bipropellant thruster",
    kind: "thrust",
    cmp: { thrust: "10 - 500 N", isp: "290-320 s", power: "30 W", prop: "MMH / NTO", adv: "High storable Isp", lim: "Toxic two-tank mass" },
    params: [P("T", "Thrust", 10, 440, 5, 22, "N"), P("mp", "Propellant load", 0.5, 8, 0.1, 2, "kg")],
    model(p) {
      return thrustSys(p.T, 312, p.mp, 2.5 + 0.2 * p.mp + 0.004 * p.T, 30);
    },
  },
  {
    id: "ion",
    cat: 1,
    name: "Gridded ion thruster",
    kind: "thrust",
    cmp: { thrust: "1 - 250 mN", isp: "1500 - 4000 s", power: "25 - 35 W/mN", prop: "Xenon", adv: "10x chemical Isp", lim: "Very low thrust" },
    params: [P("P", "Electrical power", 20, 300, 5, 120, "W"), P("isp", "Specific impulse", 1000, 3500, 50, 2500, "s"), P("mp", "Xenon load", 0.1, 5, 0.05, 1.5, "kg")],
    model(p) {
      return thrustSys((2 * 0.6 * p.P) / (p.isp * G0), p.isp, p.mp, 1.3 + 0.012 * p.P + 0.15 * p.mp, p.P);
    },
  },
  {
    id: "hall",
    cat: 1,
    name: "Hall-effect thruster",
    kind: "thrust",
    cmp: { thrust: "10 mN - 1 N", isp: "1200 - 2500 s", power: "0.2 - 50 kW", prop: "Xenon", adv: "Higher thrust/watt", lim: "Lower Isp than ion" },
    params: [P("P", "Electrical power", 100, 1500, 25, 300, "W"), P("isp", "Specific impulse", 1000, 2400, 50, 1600, "s"), P("mp", "Xenon load", 0.2, 6, 0.1, 1.5, "kg")],
    model(p) {
      return thrustSys((2 * 0.5 * p.P) / (p.isp * G0), p.isp, p.mp, 1.5 + 0.01 * p.P + 0.15 * p.mp, p.P);
    },
  },
  {
    id: "electrospray",
    cat: 1,
    name: "Electrospray micropropulsion",
    kind: "thrust",
    cmp: { thrust: "1 uN - 1 mN", isp: "500 - 5000 s", power: "1 - 20 W", prop: "Ionic liquid", adv: "Tiny & precise", lim: "Micro-newton thrust" },
    params: [P("P", "Electrical power", 1, 20, 0.5, 8, "W"), P("isp", "Specific impulse", 500, 4000, 50, 1500, "s"), P("mp", "Propellant load", 0.02, 0.6, 0.01, 0.15, "kg")],
    model(p) {
      return thrustSys((2 * 0.7 * p.P) / (p.isp * G0), p.isp, p.mp, 0.25 + 0.02 * p.P + 0.2 * p.mp, p.P);
    },
  },
  {
    id: "resistojet",
    cat: 1,
    name: "Resistojet",
    kind: "thrust",
    cmp: { thrust: "0.05 - 0.5 N", isp: "150 - 350 s", power: "50 - 600 W", prop: "Water", adv: "Simple electrothermal", lim: "Heater wall cap" },
    params: [P("P", "Heater power", 20, 600, 10, 150, "W"), P("Th", "Chamber temp", 500, 2200, 50, 1400, "K"), P("mp", "Water load", 0.1, 4, 0.05, 1, "kg")],
    model(p) {
      const ve = 0.85 * Math.sqrt(((2 * 1.33) / 0.33) * (8.314 / 0.018) * p.Th);
      const isp = ve / G0;
      return { ...thrustSys((2 * 0.7 * p.P) / ve, isp, p.mp, 0.6 + 0.002 * p.P + 0.15 * p.mp, p.P), note: `Exhaust ${fmt(ve, 0)} m/s.` };
    },
  },
  {
    id: "arcjet",
    cat: 1,
    name: "Arcjet",
    kind: "thrust",
    cmp: { thrust: "0.2 - 1 N", isp: "450 - 800 s", power: "0.3 - 3 kW", prop: "NH3 / H2", adv: "Higher Isp than chem", lim: "Erosion & power" },
    params: [P("P", "Arc power", 300, 3000, 50, 1000, "W"), P("isp", "Specific impulse", 450, 800, 10, 550, "s"), P("mp", "Propellant load", 0.2, 6, 0.1, 2, "kg")],
    model(p) {
      return thrustSys((2 * 0.35 * p.P) / (p.isp * G0), p.isp, p.mp, 1.5 + 0.004 * p.P + 0.2 * p.mp, p.P);
    },
  },
  {
    id: "solarsail",
    cat: 1,
    name: "Solar sail",
    kind: "thrust",
    cmp: { thrust: "~8 uN/m^2 at 1 AU", isp: "Infinite", power: "None", prop: "Photons", adv: "Zero propellant", lim: "Tiny accel" },
    params: [P("A", "Sail area", 5, 150, 5, 80, "m^2"), P("au", "Solar distance", 0.5, 3, 0.1, 1, "AU"), P("ang", "Sun incidence", 0, 70, 5, 20, "deg")],
    model(p) {
      const c = Math.cos(p.ang * DEG);
      return { ...thrustSys((9.08e-6 * 0.9 * p.A * c * c) / (p.au * p.au), Infinity, 0, 0.5 + 0.02 * p.A, 0), burn: Infinity, sail: true };
    },
  },
  {
    id: "dragsail",
    cat: 1,
    name: "Drag sail",
    kind: "drag",
    cmp: { thrust: "Aerodynamic drag only", isp: "None", power: "None", prop: "None", adv: "Passive deorbit", lim: "Cannot boost" },
    params: [P("A", "Sail area", 0.5, 20, 0.5, 6, "m^2")],
    model(p) {
      return { T: 0, isp: 0, mp: 0, mdry: 0.2 + 0.1 * p.A, P: 0, A: p.A, burn: Infinity };
    },
  },
  {
    id: "eprop",
    cat: 2,
    name: "Electric motor + fixed-pitch prop",
    kind: "air",
    cmp: { thrust: "1 - 100 N", isp: "Air-breathing", power: "Battery", prop: "Air", adv: "Quiet & simple", lim: "Battery density" },
    params: [P("Wh", "Battery energy", 20, 800, 10, 150, "Wh"), P("dia", "Prop diameter", 0.15, 0.8, 0.01, 0.3, "m"), P("P", "Motor power", 50, 2000, 10, 300, "W"), P("Vd", "Design speed", 8, 50, 1, 18, "m/s")],
    model(p) {
      const A = (Math.PI * p.dia * p.dia) / 4;
      return { air: "elec", T: Math.pow(2 * 1.225 * A, 1 / 3) * Math.pow(0.7 * p.P, 2 / 3), P: p.P, Wh: p.Wh, mp: 0, isp: Infinity, mdry: p.Wh / 200 + 0.0015 * p.P + 0.06, Mmin: 0, Mmax: 0.18, eta: (V) => 0.75 * Math.exp(-1.2 * Math.pow((V - p.Vd) / p.Vd, 2)), burn: (p.Wh * 3600) / p.P };
    },
  },
  {
    id: "vprop",
    cat: 2,
    name: "Variable-pitch piston prop",
    kind: "air",
    cmp: { thrust: "0.1 - 50 kN", isp: "BSFC 0.28", power: "Shaft", prop: "Fuel + air", adv: "Long endurance", lim: "Mach cap" },
    params: [P("P", "Engine power", 500, 20000, 100, 3000, "W"), P("fuel", "Fuel load", 0.2, 20, 0.1, 2, "kg"), P("dia", "Prop diameter", 0.3, 1.5, 0.05, 0.6, "m")],
    model(p) {
      const A = (Math.PI * p.dia * p.dia) / 4;
      return { air: "shaft", T: Math.pow(2 * 1.225 * A, 1 / 3) * Math.pow(0.75 * p.P, 2 / 3), P: p.P, fuel: p.fuel, bsfc: 0.28, mp: p.fuel, isp: Infinity, mdry: 0.4 + p.P / 1200, Mmin: 0, Mmax: 0.55, eta: (V) => 0.82 * (V < 200 ? 1 : Math.max(0, 1 - (V - 200) / 60)) };
    },
  },
  {
    id: "ductedfan",
    cat: 2,
    name: "Electric ducted fan",
    kind: "air",
    cmp: { thrust: "1 N - 10 kN", isp: "Electric", power: "100 - 5000 W", prop: "Air", adv: "Compact fast rotor", lim: "Duct drag" },
    params: [P("Wh", "Battery energy", 20, 800, 10, 200, "Wh"), P("dia", "Fan diameter", 0.05, 0.3, 0.01, 0.09, "m"), P("P", "Motor power", 100, 5000, 50, 1500, "W")],
    model(p) {
      const A = (Math.PI * p.dia * p.dia) / 4;
      return { air: "elec", T: Math.pow(2 * 1.225 * A * 1.26, 1 / 3) * Math.pow(0.7 * p.P, 2 / 3), P: p.P, Wh: p.Wh, mp: 0, isp: Infinity, mdry: p.Wh / 200 + 0.002 * p.P + 0.1, Mmin: 0, Mmax: 0.4, eta: (V) => 0.6 * Math.min(1, 0.35 + V / 60) * (V > 130 ? Math.max(0, 1 - (V - 130) / 40) : 1), burn: (p.Wh * 3600) / p.P };
    },
  },
  {
    id: "turbojet",
    cat: 2,
    name: "Turbojet",
    kind: "air",
    cmp: { thrust: "0.1 - 100 kN", isp: "TSFC 0.15", power: "Self", prop: "Jet fuel + air", adv: "Mach 2+ capability", lim: "Thirsty subsonic" },
    params: [P("T", "Max thrust", 50, 3000, 10, 400, "N"), P("fuel", "Fuel load", 0.5, 40, 0.5, 8, "kg")],
    model(p) {
      return { air: "thrust", T: p.T, fuel: p.fuel, mp: p.fuel, tsfc: (M) => 0.15 * (1 + 0.25 * M), isp: Infinity, mdry: 0.3 + p.T / 55, P: 15, Mmin: 0, Mmax: 2.2 };
    },
  },
  {
    id: "turbofan",
    cat: 2,
    name: "Turbofan",
    kind: "air",
    cmp: { thrust: "0.5 - 500 kN", isp: "TSFC 0.065", power: "Self", prop: "Fuel + air", adv: "Best subsonic jet SFC", lim: "Mach < 0.9" },
    params: [P("T", "Max thrust", 200, 5000, 50, 800, "N"), P("fuel", "Fuel load", 1, 60, 1, 10, "kg")],
    model(p) {
      return { air: "thrust", T: p.T, fuel: p.fuel, mp: p.fuel, tsfc: (M) => 0.065 * (1 + 0.5 * M), isp: Infinity, mdry: 1 + p.T / 35, P: 30, Mmin: 0, Mmax: 0.9 };
    },
  },
  {
    id: "turboprop",
    cat: 2,
    name: "Turboprop",
    kind: "air",
    cmp: { thrust: "5 - 200 kW", isp: "BSFC 0.30", power: "Self", prop: "Fuel + air", adv: "Efficient < Mach 0.6", lim: "Prop tip speed" },
    params: [P("P", "Shaft power", 5000, 200000, 1000, 30000, "W"), P("fuel", "Fuel load", 2, 200, 1, 20, "kg")],
    model(p) {
      return { air: "shaft", T: Math.pow(2 * 1.225 * 1.2, 1 / 3) * Math.pow(0.8 * p.P, 2 / 3), P: p.P, fuel: p.fuel, bsfc: 0.3, mp: p.fuel, isp: Infinity, mdry: 3 + p.P / 3000, Mmin: 0, Mmax: 0.62, eta: (V) => 0.8 * (V < 190 ? 1 : Math.max(0, 1 - (V - 190) / 40)) };
    },
  },
  {
    id: "ramjet",
    cat: 2,
    name: "Ramjet",
    kind: "air",
    cmp: { thrust: "Mach 1.5 - 5", isp: "TSFC 0.25", power: "Self", prop: "Fuel + ram air", adv: "No compressor/turbine", lim: "Zero static thrust" },
    params: [P("T", "Design thrust (Mach 3)", 200, 20000, 100, 3000, "N"), P("fuel", "Fuel load", 2, 200, 1, 40, "kg")],
    model(p) {
      return { air: "thrust", T: p.T, fuel: p.fuel, mp: p.fuel, tsfc: () => 0.25, isp: Infinity, mdry: 2 + p.T / 120, P: 20, Mmin: 1.5, Mmax: 5, staticZero: true };
    },
  },
  {
    id: "scramjet",
    cat: 2,
    name: "Scramjet",
    kind: "air",
    cmp: { thrust: "Mach 5+", isp: "TSFC 0.35", power: "Self", prop: "Supersonic air", adv: "Hypersonic efficiency", lim: "Needs Mach 5 boost" },
    params: [P("T", "Design thrust (Mach 6)", 500, 30000, 100, 5000, "N"), P("fuel", "Fuel load", 2, 200, 1, 30, "kg")],
    model(p) {
      return { air: "thrust", T: p.T, fuel: p.fuel, mp: p.fuel, tsfc: () => 0.35, isp: Infinity, mdry: 5 + p.T / 80, P: 50, Mmin: 5, Mmax: 12, staticZero: true };
    },
  },
  {
    id: "rw",
    cat: 3,
    name: "Reaction wheels",
    kind: "torque",
    cmp: { thrust: "1 - 20 mNm", isp: "0 prop", power: "3 - 20 W", prop: "None", adv: "Fine pointing", lim: "Saturates without dump" },
    params: [P("H", "Momentum capacity", 0.005, 0.5, 0.005, 0.03, "Nms"), P("tau", "Max torque", 0.001, 0.02, 0.001, 0.004, "Nm"), P("mtq", "Magnetorquer dump (0/1)", 0, 1, 1, 0, "sel3")],
    model(p) {
      return { T: 0, tau: p.tau, H: p.H, dump: Boolean(p.mtq), isp: 0, mp: 0, mdry: 0.15 + 2.2 * p.H + (p.mtq ? 0.12 : 0), P: 3 + 300 * p.tau + (p.mtq ? 0.8 : 0), burn: Infinity };
    },
  },
  {
    id: "magnetorquer",
    cat: 3,
    name: "Magnetorquers",
    kind: "torque",
    cmp: { thrust: "uNm range", isp: "0 prop", power: "0.2 - 2 W", prop: "None", adv: "Never saturates", lim: "Weak slew torque" },
    params: [P("dip", "Magnetic dipole", 0.05, 1.5, 0.05, 0.2, "A*m^2")],
    model(p) {
      return { T: 0, tau: 0.7 * 3e-5 * p.dip, H: Infinity, mtqOnly: true, isp: 0, mp: 0, mdry: 0.05 + 0.15 * p.dip, P: 0.2 + 1.2 * p.dip, burn: Infinity };
    },
  },
  {
    id: "cmg",
    cat: 3,
    name: "Control-moment gyroscopes",
    kind: "torque",
    cmp: { thrust: "Nm - kNm", isp: "0 prop", power: "10-100 W", prop: "None", adv: "Agile slews", lim: "Mass & complexity" },
    params: [P("H", "Rotor momentum", 0.2, 5, 0.1, 1, "Nms"), P("rate", "Gimbal rate", 0.2, 2, 0.1, 1, "rad/s")],
    model(p) {
      return { T: 0, tau: p.H * p.rate, H: p.H * 1.5, dump: false, isp: 0, mp: 0, mdry: 1.5 + 2.5 * p.H, P: 10 + 3 * p.H, burn: Infinity };
    },
  },
  {
    id: "rcs",
    cat: 3,
    name: "RCS cold-gas thrusters",
    kind: "torque",
    cmp: { thrust: "10 mN - 1 N", isp: "65 s", power: "2 W", prop: "N2 gas", adv: "High torque anywhere", lim: "Consumes propellant" },
    params: [P("T", "Thrust/thruster", 0.01, 1, 0.01, 0.05, "N"), P("arm", "Moment arm", 0.05, 0.3, 0.01, 0.15, "m"), P("mp", "Gas load", 0.05, 0.6, 0.01, 0.2, "kg")],
    model(p) {
      return { T: p.T, tau: 2 * p.T * p.arm, arm: p.arm, isp: 65, mp: p.mp, mdry: 0.5 + 1.5 * p.mp, P: 2, burn: (p.mp * 65 * G0) / (2 * p.T), I: p.mp * 65 * G0 };
    },
  },
];

export const COMPLEX: Record<string, number> = {
  water: 1, solid: 2, hybrid: 3, liquid: 5, coldgas: 2, monoprop: 3, biprop: 4, ion: 4, hall: 4,
  electrospray: 3, resistojet: 3, arcjet: 4, solarsail: 4, dragsail: 1, eprop: 1, vprop: 3,
  ductedfan: 2, turbojet: 4, turbofan: 5, turboprop: 5, ramjet: 4, scramjet: 5, rw: 3,
  magnetorquer: 1, cmg: 5, rcs: 2,
};

export interface PropVehicleDef {
  name: string;
  d: string;
  m: number;
  env: "atm" | "space";
  A?: number;
  Cd?: number;
  I?: number;
  alt?: number;
  LD?: number;
  Vc?: number;
  h?: number;
}

export const PVEH: Record<string, PropVehicleDef> = {
  rocket: { name: "Student rocket", d: "Airframe 1.2 kg (excl. propulsion), D 66 mm", m: 1.2, env: "atm", A: 0.0034, Cd: 0.5 },
  cubesat: { name: "12U CubeSat", d: "20 kg bus, 550 km orbit, 60 W", m: 20, env: "space", I: 0.26, alt: 550, A: 0.08 },
  uav: { name: "Small fixed-wing UAV", d: "2.5 kg airframe, L/D 10, cruise 15 m/s at sea level", m: 2.5, env: "atm", LD: 10, Vc: 15, h: 0 },
  jetuav: { name: "Jet target drone", d: "25 kg airframe, L/D 8, cruise 150 m/s at 3 km", m: 25, env: "atm", LD: 8, Vc: 150, h: 3000 },
  hstv: { name: "Hypersonic test vehicle", d: "300 kg airframe, L/D 4, Mach 3 at 20 km", m: 300, env: "atm", LD: 4, Vc: 885, h: 20000 },
  sailcraft: { name: "Interplanetary smallsat", d: "5 kg bus, deep space", m: 5, env: "space", I: 0.05 },
  exp: { name: "Experimental vehicle", d: "5 kg free configuration in space", m: 5, env: "space", I: 0.1 },
};

export interface PropMissionDef {
  id: string;
  name: string;
  veh: string | null;
  kind?: "dv" | "alt" | "att" | "deorbit" | "range";
  target?: number;
  lim?: Record<string, number>;
  goal: string;
}

export const MISSIONS: PropMissionDef[] = [
  { id: "free", name: "Free experiment", veh: null, goal: "Explore any system on any vehicle." },
  { id: "cube10", name: "Move a 12U CubeSat by 10 m/s", veh: "cubesat", kind: "dv", target: 10, lim: { sysMass: 3, power: 60, days: 30 }, goal: "dv >= 10 m/s, system <= 3 kg, power <= 60 W, within 30 days." },
  { id: "rocket500", name: "Reach 500 m with a student rocket", veh: "rocket", kind: "alt", target: 500, lim: { tw: 5 }, goal: "Apogee >= 500 m, lift-off T/W >= 5, simplest system." },
  { id: "attitude", name: "Hold attitude without propellant", veh: "cubesat", kind: "att", target: 0, lim: { slew: 120, sysMass: 2, power: 15 }, goal: "Slew 90 deg <= 120 s, resist 5 uNm for 1 day, zero propellant, <= 2 kg, <= 15 W." },
  { id: "deep", name: "Distant target (low propellant)", veh: "cubesat", kind: "dv", target: 1500, lim: { prop: 3, power: 200, days: 730 }, goal: "dv >= 1.5 km/s, propellant <= 3 kg, power <= 200 W, <= 2 years." },
  { id: "deorbit", name: "Deorbit CubeSat within 5 years", veh: "cubesat", kind: "deorbit", target: 5, lim: { sysMass: 3 }, goal: "Re-enter from 550 km within 5 years, added mass <= 3 kg." },
  { id: "sail", name: "Propellant-free 1 km/s", veh: "sailcraft", kind: "dv", target: 1000, lim: { prop: 0.01, days: 1095 }, goal: "dv >= 1 km/s within 3 years with <= 10 g propellant." },
  { id: "uav20", name: "Survey 20 km with a small UAV", veh: "uav", kind: "range", target: 20000, lim: {}, goal: "Sustained flight range >= 20 km at 15 m/s." },
  { id: "dash", name: "Jet drone: 50 km at 150 m/s", veh: "jetuav", kind: "range", target: 50000, lim: {}, goal: "Cruise >= 50 km at 150 m/s, 3 km altitude." },
  { id: "mach3", name: "Sustain Mach 3 for 100 km", veh: "hstv", kind: "range", target: 100000, lim: {}, goal: "Cruise 100 km at Mach 3, 20 km altitude." },
];

export function pKind(M: PropMissionDef | null, vehId: string): "dv" | "alt" | "att" | "deorbit" | "range" {
  if (M?.kind) return M.kind;
  const V = PVEH[vehId];
  return V.env === "space" ? "dv" : V.Vc ? "range" : "alt";
}

function leoRho(h: number) {
  const T = [
    [200, 2.5e-10],
    [300, 1.9e-11],
    [400, 2.8e-12],
    [500, 5.2e-13],
    [600, 1.1e-13],
    [700, 3.1e-14],
    [800, 1.1e-14],
    [900, 4.5e-15],
  ];
  if (h <= 200) return 2.5e-10;
  for (let i = 0; i < T.length - 1; i++) {
    if (h < T[i + 1][0]) {
      const k = (h - T[i][0]) / 100;
      return Math.exp(lerp(Math.log(T[i][1]), Math.log(T[i + 1][1]), k));
    }
  }
  return 4.5e-15;
}

function orbitLife(h0: number, m: number, A: number, Cd = 2.2) {
  const mu = 3.986e14;
  const Re = 6371e3;
  let h = h0;
  let t = 0;
  const pts: [number, number][] = [[0, h0]];
  while (h > 180 && t < 200 * 3.156e7) {
    const a = Re + h * 1000;
    const rho = leoRho(h);
    const dadt = ((-Cd * A) / m) * rho * Math.sqrt(mu * a);
    const dt = clamp(2000 / Math.max(1e-9, Math.abs(dadt)), 3600, 3.156e7 / 12);
    h += (dadt * dt) / 1000;
    t += dt;
    pts.push([t / 3.156e7, h]);
  }
  return { years: t / 3.156e7, pts };
}

export interface PropulsionSimResult {
  sys: PropSystemDef;
  m: SysModelOut;
  metrics: [string, string][];
  notes: string[];
  ok: boolean | null;
  curve: { pts: [number, number][]; xl: string; yl: string } | null;
  primary: number;
}

export function pSim(
  sysId: string,
  p: Record<string, number>,
  vehId: string,
  mission: PropMissionDef | null,
): PropulsionSimResult {
  const sys = SYS.find((s) => s.id === sysId) || SYS[0];
  const m = sys.model(p);
  const V = PVEH[vehId] || PVEH.cubesat;
  const out: PropulsionSimResult = { sys, m, metrics: [], notes: [], ok: null, curve: null, primary: 0 };
  const sysMass = m.mdry + (m.mp || 0);
  const m0 = V.m + sysMass;
  out.metrics.push(["Propulsion mass", `${fmt(sysMass, 2)} kg`], ["Vehicle mass", `${fmt(m0, 2)} kg`]);
  if (m.P) out.metrics.push(["Power demand", `${fmt(m.P, 0)} W`]);
  if (m.note) out.notes.push(m.note);
  const kind = pKind(mission, vehId);
  const L = mission?.lim || {};
  const fails: string[] = [];
  const fail = (msg: string) => {
    out.ok = false;
    out.primary = 0;
    out.notes.push(msg);
    return out;
  };
  const capCheck = () => {
    if (L.sysMass && sysMass > L.sysMass) fails.push(`System mass ${fmt(sysMass, 2)} kg > ${L.sysMass} kg limit.`);
    if (L.power && m.P > L.power) fails.push(`Power ${fmt(m.P, 0)} W > ${L.power} W limit.`);
  };

  if (kind === "alt") {
    if (sys.kind === "torque") return fail("Attitude actuators produce torque, not net thrust.");
    if (sys.kind === "drag") return fail("A drag sail produces only aerodynamic drag.");
    if (m.staticZero) return fail(`${sys.name} produces zero static thrust at rest.`);
    if (m.sail) return fail("Photon pressure cannot lift a vehicle from Earth surface.");
    const T0 = m.T;
    const tw = T0 / (m0 * G0);
    out.metrics.push(["Lift-off T/W", fmt(tw, 2)]);
    if (m.air) out.notes.push("Air-breathing thrust decreases with altitude.");
    if (tw <= 1) return fail("T/W <= 1: vehicle stays on pad.");
    let h = 0;
    let v = 0;
    let t = 0;
    let mm = m0;
    const dt = 0.005;
    const mdot = Number.isFinite(m.isp) && m.isp > 0 ? m.T / (m.isp * G0) : m.tsfc ? (m.tsfc(0) * m.T) / 3600 : 0;
    const alt: [number, number][] = [];
    let vmax = 0;
    const burn = Math.min(m.burn || (m.fuel ? m.fuel / Math.max(1e-6, mdot) : 600), 600);
    while (t < 1200) {
      const at = atmos(h);
      const T = t < burn ? m.T * (m.air ? at.rho / 1.225 : 1) : 0;
      if (t < burn) mm = Math.max(V.m + m.mdry, mm - mdot * dt);
      const Dr = 0.5 * at.rho * v * Math.abs(v) * (V.Cd || 0.5) * (V.A || 0.0034);
      v += ((T - Dr) / mm - G0) * dt;
      h += v * dt;
      t += dt;
      vmax = Math.max(vmax, v);
      if (Math.round(t / dt) % 10 === 0) alt.push([t, h]);
      if (t > burn && v < 0) break;
      if (h < 0) {
        h = 0;
        break;
      }
    }
    out.primary = h;
    out.metrics.unshift(
      ["Apogee", `${fmt(h, 0)} m`],
      ["Max velocity", `${fmt(vmax, 0)} m/s`],
      ["Burn time", `${fmt(Math.min(burn, t), 2)} s`],
    );
    out.curve = { pts: alt, xl: "s", yl: "Altitude (m)" };
    if (mission && mission.kind === "alt" && mission.target != null) {
      out.ok = h >= mission.target && tw >= (L.tw || 1);
      if (tw < (L.tw || 1)) out.notes.push(`T/W ${fmt(tw, 1)} below rail stability threshold ${L.tw}.`);
    }
    return out;
  }

  if (kind === "dv") {
    if (m.air) return fail("Air-breathing propulsion produces no thrust in vacuum.");
    if (sys.kind === "torque" && sysId !== "rcs") return fail("Reaction/CMG wheels cannot produce net delta-v.");
    if (sys.kind === "drag") return fail("Drag sail cannot raise velocity in space.");
    const isp = m.isp;
    const dv = Number.isFinite(isp) ? isp * G0 * Math.log(m0 / (m0 - m.mp)) : Infinity;
    const target = mission?.target || (Number.isFinite(dv) ? dv : 100);
    const tgt = Math.min(target, dv);
    const mpNeed = Number.isFinite(isp) ? m0 * (1 - Math.exp(-tgt / (isp * G0))) : 0;
    const tNeed = Number.isFinite(isp) ? (mpNeed * isp * G0) / Math.max(1e-9, m.T) : (tgt * m0) / Math.max(1e-9, m.T);
    const days = tNeed / 86400;
    out.primary = Number.isFinite(dv) ? dv : 1e5;
    out.metrics.unshift(
      ["Delta-v capacity", Number.isFinite(dv) ? `${fmt(dv, dv < 100 ? 1 : 0)} m/s` : "unlimited"],
      ["Thrust", m.T < 0.1 ? `${fmt(m.T * 1000, 3)} mN` : `${fmt(m.T, 2)} N`],
      ["Isp", Number.isFinite(isp) ? `${fmt(isp, 0)} s` : "inf"],
      ["Manoeuvre time", days > 1 ? `${fmt(days, 1)} days` : `${fmt(tNeed / 60, 1)} min`],
    );
    const pts: [number, number][] = [];
    for (let i = 0; i <= 40; i++) {
      const tt = (tNeed * i) / 40;
      pts.push([tt / (days > 2 ? 86400 : 1), Number.isFinite(isp) ? isp * G0 * Math.log(m0 / (m0 - (m.T / (isp * G0)) * tt)) : (m.T / m0) * tt]);
    }
    out.curve = { pts, xl: days > 2 ? "days" : "s", yl: "Delta-v (m/s)" };
    if (mission && mission.kind === "dv") {
      if (dv < target) fails.push(`Delta-v ${fmt(dv, 0)} m/s below ${target} m/s target.`);
      capCheck();
      if (L.prop != null && m.mp > L.prop) fails.push(`Propellant ${fmt(m.mp, 2)} kg > ${L.prop} kg limit.`);
      if (L.days && days > L.days) fails.push(`Transfer time ${fmt(days, 0)} days > ${L.days} days limit.`);
      out.ok = !fails.length;
      out.notes.push(...fails);
    }
    return out;
  }

  if (kind === "deorbit") {
    if (m.air) return fail("Air-breathing propulsion cannot operate in orbit.");
    const h0 = V.alt || 550;
    const mu = 3.986e14;
    const Re = 6371e3;
    const r = Re + h0 * 1000;
    const rp = Re + 180e3;
    const dvNeed = Math.sqrt(mu / r) * (1 - Math.sqrt((2 * rp) / (r + rp)));
    let years = 200;
    let pts: [number, number][] = [[0, h0]];
    if (sys.kind === "thrust" || sysId === "rcs") {
      const dv = Number.isFinite(m.isp) ? m.isp * G0 * Math.log(m0 / (m0 - m.mp)) : Infinity;
      if (dv >= dvNeed) {
        const tB = Number.isFinite(m.isp)
          ? (m0 * (1 - Math.exp(-dvNeed / (m.isp * G0))) * m.isp * G0) / Math.max(1e-9, m.T)
          : (dvNeed * m0) / Math.max(1e-9, m.T);
        years = tB / 3.156e7 + 0.01;
        pts = [[0, h0], [years, 180]];
      } else {
        const nat = orbitLife(h0, m0, V.A || 0.08);
        years = nat.years;
        pts = nat.pts;
      }
    } else if (sys.kind === "drag") {
      const o = orbitLife(h0, m0, (V.A || 0.08) + (m.A || 0));
      years = o.years;
      pts = o.pts;
    } else {
      const nat = orbitLife(h0, m0, V.A || 0.08);
      years = nat.years;
      pts = nat.pts;
    }
    out.primary = years;
    out.metrics.unshift(["Orbital lifetime", years > 100 ? "> 100 years" : `${fmt(years, 2)} years`], ["Delta-v to deorbit", `${fmt(dvNeed, 0)} m/s`]);
    out.curve = { pts, xl: "years", yl: "Altitude (km)" };
    if (mission && mission.kind === "deorbit" && mission.target != null) {
      if (years > mission.target) fails.push(`Lifetime ${fmt(years, 1)} yr exceeds ${mission.target} yr rule.`);
      capCheck();
      out.ok = !fails.length;
      out.notes.push(...fails);
    }
    return out;
  }

  if (kind === "att") {
    const I = V.I || 0.26;
    const th = Math.PI / 2;
    const td = 5e-6;
    const day = 86400;
    if (m.air) return fail("No atmosphere for aerodynamic torque in orbit.");
    if (sys.kind === "drag") return fail("Drag sail gives no controllable pointing torque.");
    let tau: number;
    let mpUse = 0;
    let sat: number | null = null;
    let hold = true;
    if (sys.kind === "torque" && sysId !== "rcs") {
      tau = m.tau || 0;
      if (m.mtqOnly) {
        hold = tau > td;
        sat = Infinity;
      } else {
        sat = m.dump ? Infinity : (m.H || 0) / (td * 0.2);
      }
    } else {
      const arm = m.arm || 0.15;
      tau = sysId === "rcs" ? m.tau || 0 : 2 * m.T * arm;
      const wmax = Math.sqrt((th * tau) / I);
      mpUse = Number.isFinite(m.isp) && m.isp > 0 ? ((2 * I * wmax) / arm + (td * day * 0.2) / arm) / (m.isp * G0) : 0;
    }
    const slew = 2 * Math.sqrt((th * I) / Math.max(tau, 1e-12));
    out.primary = slew;
    out.metrics.unshift(
      ["90 deg slew time", `${fmt(slew, 1)} s`],
      ["Control torque", `${fmt(tau * 1000, 3)} mNm`],
      ["Propellant/day", `${fmt(mpUse * 1000, 1)} g`],
    );
    if (slew > (L.slew || 120)) fails.push(`Slew ${fmt(slew, 0)} s > ${L.slew || 120} s limit.`);
    if (mpUse > 0) fails.push(`Consumes ${fmt(mpUse * 1000, 1)} g/day (target 0).`);
    if (!hold) fails.push("Magnetorquer torque below disturbance threshold.");
    if (sat != null && Number.isFinite(sat) && sat < day) {
      fails.push("Reaction wheel saturates before 24 h; enable magnetorquer dump.");
    }
    capCheck();
    out.ok = !fails.length;
    out.notes.push(...fails);
    return out;
  }

  const Vc = V.Vc || 15;
  const h = V.h || 0;
  const at = atmos(h);
  const Mc = Vc / at.a;
  const W = m0 * G0;
  const Dr = W / (V.LD || 10);
  if (sys.kind === "torque") return fail("Attitude actuators cannot produce translational thrust.");
  if (sys.kind === "drag" || m.sail) return fail("Zero cruise thrust in atmosphere.");
  let range = 0;
  let endur = 0;
  if (m.air) {
    if (Mc < (m.Mmin ?? 0) || Mc > (m.Mmax ?? 99)) {
      return fail(`Cruise Mach ${fmt(Mc, 2)} outside ${sys.name} range (Mach ${m.Mmin}-${m.Mmax}).`);
    }
    if ((m.air === "elec" || m.air === "shaft") && m.eta) {
      const eta = Math.max(0.01, m.eta(Vc));
      const Preq = (Dr * Vc) / eta;
      const ok = m.P * (at.rho / 1.225) >= Preq;
      endur = ok
        ? m.air === "elec"
          ? ((m.Wh || 0) * 3600 * 0.85) / Preq
          : ((m.fuel || 0) / (((m.bsfc || 0.3) * Preq) / 1000)) * 3600
        : 0;
      range = endur * Vc;
      out.metrics.unshift(["Range", `${fmt(range / 1000, 1)} km`], ["Endurance", `${fmt(endur / 60, 0)} min`], ["Power required", `${fmt(Preq, 0)} W`]);
      if (!ok) out.notes.push(`Available power ${fmt(m.P, 0)} W < ${fmt(Preq, 0)} W required.`);
    } else if (m.tsfc) {
      const Tav = m.staticZero ? m.T : m.T * (at.rho / 1.225) * (1 + 0.1 * Mc);
      const ok = Tav >= Dr;
      const c = m.tsfc(Mc) / 3600;
      range = ok ? (Vc / (G0 * c)) * (V.LD || 10) * Math.log(m0 / (m0 - (m.fuel || 0))) : 0;
      endur = ok ? range / Vc : 0;
      out.metrics.unshift(["Range", `${fmt(range / 1000, 1)} km`], ["Endurance", `${fmt(endur / 60, 1)} min`], ["Available thrust", `${fmt(Tav, 0)} N`]);
      if (!ok) out.notes.push(`Available thrust ${fmt(Tav, 0)} N < drag ${fmt(Dr, 0)} N.`);
    }
  } else {
    endur = m.T > Dr ? Math.min(m.burn || 0, 3600) : 0;
    range = endur * Vc;
    out.metrics.unshift(["Range", `${fmt(range / 1000, 3)} km`], ["Burn time", `${fmt(endur, 1)} s`]);
  }
  out.primary = range;
  out.curve = { pts: [[0, 0], [endur / 60, range / 1000]], xl: "min", yl: "Distance (km)" };
  if (mission && mission.kind === "range" && mission.target != null) out.ok = range >= mission.target;
  return out;
}

export const CYCLES: Record<string, { n: string; s: string; d: string }> = {
  gg: { n: "Gas generator", s: "GG", d: "Side burner drives turbopump and dumps turbine exhaust overboard." },
  sc: { n: "Staged combustion (fuel-rich)", s: "SC", d: "All fuel and some oxidizer burn in preburner, feeding full main chamber." },
  orsc: { n: "Oxidizer-rich staged combustion", s: "ORSC", d: "Oxygen-rich preburner avoids kerosene coking at ultra-high pressures." },
  ffsc: { n: "Full-flow staged combustion", s: "FFSC", d: "Dual preburners drive both pumps; 100% propellant reaches main injector." },
  exp: { n: "Expander cycle", s: "EXP", d: "Warm hydrogen from chamber cooling jacket drives turbine before entering injector." },
  elec: { n: "Electric pump-fed", s: "ELEC", d: "Battery-powered brushless motors spin propellant pumps directly." },
  solid: { n: "Solid rocket motor", s: "SRM", d: "Cast composite propellant grain; high thrust, no active throttle." },
};

export interface RealEngineDef {
  id: string;
  name: string;
  maker: string;
  ctry: string;
  cyc: string;
  fu: "rp1" | "lh2" | "ch4" | "solid";
  Fsl?: number;
  Fvac?: number;
  Isl?: number;
  Ivac?: number;
  pc?: number;
  of?: number;
  eps?: number;
  m?: number;
  vac?: boolean;
  thr: string;
  rs: string;
  first: number;
  st: string;
  note: string;
}

export const ENGINES: RealEngineDef[] = [
  { id: "merlin1d", name: "Merlin 1D", maker: "SpaceX", ctry: "USA", cyc: "gg", fu: "rp1", Fsl: 845, Fvac: 914, Isl: 282, Ivac: 311, pc: 9.7, of: 2.36, eps: 16, m: 470, thr: "40-100%", rs: "Yes (landing burns)", first: 2013, st: "Active", note: "Pintle injector, TEA-TEB ignition. Highest T/W production booster engine." },
  { id: "mvac", name: "Merlin Vacuum", maker: "SpaceX", ctry: "USA", cyc: "gg", fu: "rp1", Fvac: 981, Ivac: 348, pc: 9.7, of: 2.36, eps: 165, vac: true, thr: "40-100%", rs: "Yes", first: 2013, st: "Active", note: "Radiatively cooled niobium nozzle extension (epsilon 165)." },
  { id: "raptor3", name: "Raptor 3", maker: "SpaceX", ctry: "USA", cyc: "ffsc", fu: "ch4", Fsl: 2452, Fvac: 2650, Isl: 350, Ivac: 375, pc: 33.0, of: 3.6, eps: 34.34, m: 1525, thr: "40-100%", rs: "Yes", first: 2026, st: "Flight test", note: "Full-flow staged combustion methalox at 330 bar." },
  { id: "rs25", name: "RS-25 (SSME)", maker: "Aerojet Rocketdyne", ctry: "USA", cyc: "sc", fu: "lh2", Fsl: 1860, Fvac: 2279, Isl: 366, Ivac: 452, pc: 20.6, of: 6.03, eps: 69, m: 3177, thr: "67-109%", rs: "No", first: 1981, st: "Active (SLS)", note: "Dual fuel-rich preburners flying on Space Launch System." },
  { id: "f1", name: "F-1", maker: "Rocketdyne", ctry: "USA", cyc: "gg", fu: "rp1", Fsl: 6770, Fvac: 7770, Isl: 263, Ivac: 304, pc: 7.0, of: 2.27, eps: 16, m: 8400, thr: "Fixed", rs: "No", first: 1967, st: "Retired", note: "Largest single-chamber kerolox engine ever flown (Saturn V)." },
  { id: "rd180", name: "RD-180", maker: "Energomash", ctry: "Russia", cyc: "orsc", fu: "rp1", Fsl: 3830, Fvac: 4152, Isl: 311, Ivac: 338, pc: 26.7, of: 2.72, eps: 36.4, m: 5480, thr: "47-100%", rs: "No", first: 2000, st: "Retiring", note: "Dual-chamber ORSC engine powering Atlas V." },
  { id: "vulcain2", name: "Vulcain 2", maker: "ArianeGroup", ctry: "Europe", cyc: "gg", fu: "lh2", Fsl: 960, Fvac: 1340, Isl: 318, Ivac: 434, pc: 11.7, of: 6.1, eps: 58.5, m: 2100, thr: "Fixed", rs: "No", first: 2002, st: "Retired", note: "Core hydrolox engine of Ariane 5." },
  { id: "rl10", name: "RL10", maker: "Aerojet Rocketdyne", ctry: "USA", cyc: "exp", fu: "lh2", Fvac: 110, Ivac: 465.5, pc: 4.4, of: 5.88, eps: 280, m: 301, vac: true, thr: "Fixed", rs: "Yes", first: 1963, st: "Active", note: "Bench-standard expander-cycle Centaur upper-stage engine." },
  { id: "be4", name: "BE-4", maker: "Blue Origin", ctry: "USA", cyc: "orsc", fu: "ch4", Fsl: 2460, Isl: 340, pc: 14.0, of: 3.6, eps: 25, m: 5400, thr: "40-100%", rs: "Yes", first: 2024, st: "Active", note: "ORSC methalox booster engine for Vulcan and New Glenn." },
  { id: "rutherford", name: "Rutherford", maker: "Rocket Lab", ctry: "USA / NZ", cyc: "elec", fu: "rp1", Fsl: 24.9, Isl: 311, m: 35, thr: "Limited", rs: "Vac restarts", first: 2017, st: "Active", note: "3D-printed electric-pump kerolox small launcher engine." },
  { id: "p120c", name: "P120C", maker: "Avio / ArianeGroup", ctry: "Europe", cyc: "solid", fu: "solid", Fvac: 3500, Ivac: 279, thr: "Grain-shaped", rs: "No", first: 2022, st: "Active", note: "Monolithic carbon-fibre solid booster shared by Vega-C & Ariane 6." },
];

export interface LaunchVehicleDef {
  id: string;
  name: string;
  org: string;
  H: number;
  D: number;
  m0?: number;
  leo?: number;
  T0?: number;
  st: string;
  fact: string;
}

export const VEHICLES: LaunchVehicleDef[] = [
  { id: "falcon9", name: "Falcon 9 Block 5", org: "SpaceX", H: 70, D: 3.7, m0: 549, leo: 22.8, T0: 7607, st: "Active reusable", fact: "First orbital-class reusable booster." },
  { id: "saturnv", name: "Saturn V", org: "NASA", H: 110.6, D: 10.1, m0: 2970, leo: 118, T0: 35100, st: "Retired", fact: "Launched Apollo Moon landings." },
  { id: "starship", name: "Starship V3", org: "SpaceX", H: 124, D: 9.0, m0: 5250, leo: 100, T0: 80900, st: "Flight test", fact: "Fully reusable methalox super-heavy lift." },
  { id: "ariane6", name: "Ariane 6 (A64)", org: "ESA / ArianeGroup", H: 62, D: 5.4, m0: 860, leo: 21.6, T0: 15000, st: "Active", fact: "Modular heavy launcher with P120C boosters and restartable Vinci upper stage." },
  { id: "electron", name: "Electron", org: "Rocket Lab", H: 18, D: 1.2, m0: 13, leo: 0.3, T0: 224, st: "Active", fact: "Carbon composite small launcher with electric turbopumps." },
  { id: "sls", name: "SLS Block 1", org: "NASA", H: 98, D: 8.4, m0: 2610, leo: 95, T0: 39100, st: "Active", fact: "Artemis deep-space launcher." },
];

const CSTAR: Record<string, number> = { rp1: 1780, lh2: 2330, ch4: 1850 };

export function dsnGiven(E: RealEngineDef) {
  const F = (E.Fvac || E.Fsl || 1000) * 1e3;
  const I = E.Ivac || E.Isl || 320;
  const pc = (E.pc || 10) * 1e6;
  const of = E.of || 2.5;
  const eps = E.eps || 16;
  const cs = CSTAR[E.fu] || 1800;
  const ve = I * G0;
  const md = F / ve;
  const mox = (md * of) / (1 + of);
  const mf = md / (1 + of);
  const At = (md * cs) / pc;
  const Ae = eps * At;
  return { F, I, pc, of, eps, cs, ve, md, mox, mf, At, Ae, Fsl: E.vac ? null : F - PA * Ae };
}

export interface AscStageDef {
  n: string;
  mp: number;
  md: number;
  Fv?: number;
  Iv: number;
  Isl: number;
  tb?: number;
  par?: boolean;
  thrB?: number;
  keep?: number;
}

export const ASC: Record<
  string,
  {
    name: string;
    kick: number;
    site: string;
    lat: number;
    polar?: boolean;
    h: number;
    pay: number;
    gmax: number;
    D: number;
    stages: AscStageDef[];
  }
> = {
  falcon9: {
    name: "Falcon 9 Block 5",
    kick: 6,
    site: "Cape Canaveral SLC-40",
    lat: 28.5,
    h: 200,
    pay: 17.4,
    gmax: 5.0,
    D: 3.7,
    stages: [
      { n: "Stage 1 (9 x Merlin 1D)", mp: 411, md: 22.2, Fv: 8226, Iv: 311, Isl: 282 },
      { n: "Stage 2 (Merlin Vacuum)", mp: 107.5, md: 4.0, Fv: 981, Iv: 348, Isl: 200 },
    ],
  },
  saturnv: {
    name: "Saturn V",
    kick: 3,
    site: "Kennedy LC-39A",
    lat: 28.6,
    h: 185,
    pay: 47,
    gmax: 4.6,
    D: 10.1,
    stages: [
      { n: "S-IC", mp: 2149, md: 131, Fv: 38700, Iv: 304, Isl: 263 },
      { n: "S-II", mp: 444, md: 40.4, Fv: 5115, Iv: 421, Isl: 200 },
      { n: "S-IVB", mp: 109, md: 15.5, Fv: 1001, Iv: 421, Isl: 200 },
    ],
  },
  electron: {
    name: "Electron",
    kick: 8,
    site: "Mahia, New Zealand",
    lat: 39.3,
    h: 300,
    pay: 0.2,
    gmax: 7.0,
    D: 1.2,
    stages: [
      { n: "Stage 1 (9 x Rutherford)", mp: 9.25, md: 0.95, Fv: 238.5, Iv: 320, Isl: 311 },
      { n: "Stage 2 (Rutherford Vac)", mp: 2.15, md: 0.25, Fv: 25.8, Iv: 343, Isl: 200 },
    ],
  },
};

export function simAscent(vid: string, opts: { pay?: number; kick?: number; h?: number } = {}) {
  const MU = 3.986004418e14;
  const RE = 6371e3;
  const OMEGA_E = 7.2921159e-5;
  const A = ASC[vid] || ASC.falcon9;
  const pay = (opts.pay ?? A.pay) * 1e3;
  const hT = (opts.h ?? A.h) * 1e3;
  const kick = ((opts.kick ?? A.kick) * Math.PI) / 180;
  const area = Math.PI * Math.pow(A.D / 2, 2);
  const vrot = A.polar ? 0 : OMEGA_E * RE * Math.cos((A.lat * Math.PI) / 180);

  const S = A.stages.map((s) => ({
    ...s,
    left: s.mp * 1e3,
    mdot: s.tb ? (s.mp * 1e3) / s.tb : ((s.Fv || 1000) * 1e3) / (s.Iv * G0),
    on: false,
    gone: false,
  }));
  S[0].on = true;
  const mass = () => S.reduce((acc, s) => acc + (s.gone ? 0 : s.md * 1e3 + s.left), 0) + pay;

  let cur = 0;
  let r = RE;
  let vr = 0;
  let vt = vrot;
  let t = 0;
  let phase = "rise";
  let tK = 0;
  const dt = 0.25;
  const rec: { t: number; hKm: number; v: number; mT: number; g: number }[] = [];
  let maxQ = 0;
  let maxG = 0;

  for (let i = 0; i < 6000; i++) {
    const h = r - RE;
    const p = PA * Math.exp(-h / 7200);
    const rho = h > 150e3 ? 0 : 1.225 * Math.exp(-h / (h < 11e3 ? 9000 : 6800));
    const aSound = h < 11e3 ? 340.3 - 0.0039 * h : 295;
    const g = MU / (r * r);
    const vat = vt - vrot * (r / RE);
    const va = Math.hypot(vr, vat);
    const M = va / aSound;
    const q = 0.5 * rho * va * va;
    const cd = 0.28 + 0.5 * Math.exp(-Math.pow((M - 1.15) / 0.45, 2));
    const D = q * cd * area;
    const m = mass();
    let F = 0;
    let mdot = 0;
    const s = S[cur];
    if (s && s.on && !s.gone && s.left > 0) {
      const Isp = s.Iv - (s.Iv - s.Isl) * (p / PA);
      let thr = 1;
      F = s.mdot * Isp * G0;
      if (A.gmax && F / m > A.gmax * G0) {
        thr = Math.max(0.4, (A.gmax * G0 * m) / Math.max(1, F));
        F *= thr;
      }
      mdot = s.mdot * thr;
      s.left = Math.max(0, s.left - mdot * dt);
    }

    const gamA = Math.atan2(vr, Math.max(1, vat));
    let beta = Math.PI / 2;
    if (phase === "rise" && va > 55 && h > 150) {
      phase = "turn";
      tK = t;
    }
    if (phase === "turn") {
      const u = (t - tK) / 8;
      beta = u < 1 ? Math.PI / 2 - kick * Math.sin((u * Math.PI) / 2) : Math.min(Math.PI / 2 - kick, gamA);
      if (h > 48e3) phase = "guide";
    }
    if (phase === "guide") {
      const targetV = Math.sqrt(MU / (RE + hT));
      const rem = clamp(1 - vt / targetV, 0, 1);
      beta = clamp(0.45 * rem - 0.08 * clamp((vr - 60) / 300, -1, 1), -0.25, 0.75);
    }

    const Fm = F / m;
    const dragR = va > 1e-3 ? (-D / m) * (vr / va) : 0;
    const dragT = va > 1e-3 ? (-D / m) * (vat / va) : 0;
    const ar = Fm * Math.sin(beta) - g + (vt * vt) / r + dragR;
    const atn = Fm * Math.cos(beta) - (vr * vt) / r + dragT;
    vr += ar * dt;
    vt += atn * dt;
    r += vr * dt;
    t += dt;
    maxQ = Math.max(maxQ, q);
    maxG = Math.max(maxG, Fm / G0);

    if (i % 8 === 0) rec.push({ t, hKm: (r - RE) / 1000, v: Math.hypot(vr, vt), mT: m / 1000, g: Fm / G0 });

    if (s && s.left <= 0) {
      if (cur + 1 < S.length) {
        s.gone = true;
        s.on = false;
        cur++;
        S[cur].on = true;
      } else {
        break;
      }
    }
    if (r < RE && t > 5) break;
    const v2 = vr * vr + vt * vt;
    const epsOrb = v2 / 2 - MU / r;
    const hAng = r * vt;
    if (epsOrb < 0) {
      const aOrb = -MU / (2 * epsOrb);
      const eOrb = Math.sqrt(Math.max(0, 1 - (hAng * hAng) / (MU * aOrb)));
      const rp = aOrb * (1 - eOrb);
      const ra = aOrb * (1 + eOrb);
      if (ra >= RE + hT - 2000 && rp >= RE + 120e3) {
        return {
          ok: true,
          apogeeKm: (ra - RE) / 1000,
          perigeeKm: (rp - RE) / 1000,
          maxQ,
          maxG,
          burnTime: t,
          rec,
        };
      }
    }
  }
  const v2 = vr * vr + vt * vt;
  const epsOrb = v2 / 2 - MU / r;
  const hAng = r * vt;
  let rpKm = 0;
  let raKm = (r - RE) / 1000;
  if (epsOrb < 0) {
    const aOrb = -MU / (2 * epsOrb);
    const eOrb = Math.sqrt(Math.max(0, 1 - (hAng * hAng) / (MU * aOrb)));
    rpKm = (aOrb * (1 - eOrb) - RE) / 1000;
    raKm = (aOrb * (1 + eOrb) - RE) / 1000;
  }
  return {
    ok: rpKm >= 140,
    apogeeKm: raKm,
    perigeeKm: rpKm,
    maxQ,
    maxG,
    burnTime: t,
    rec,
  };
}
