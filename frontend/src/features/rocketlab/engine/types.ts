export type RocketClass = "water" | "model" | "hpr";

export type RocketStepKey =
  | "basics"
  | "dynamics"
  | "propulsion_lab"
  | "engines_vehicles"
  | "vehicle_design"
  | "flight_campaign"
  | "r2s";

export interface AvionicsSelection {
  mcu: string;
  imu: string;
  baro: string;
  temp: string;
  pmon: string;
  gps: string;
  bat: string;
  mem: string;
  tlm: string;
  pyro: string;
  can: string;
  [k: string]: string;
}

export interface AvionicsState {
  sel: AvionicsSelection;
  mounted: Record<string, number>;
  wires: [string, string][];
  baud: Record<string, number>;
  canTerm: { a: boolean; b: boolean };
  rate: number;
  integrated: boolean;
  skipped: boolean;
  tested: boolean;
  pos: number;
  padWait: number;
}

export interface RocketDesign {
  name: string;
  vclass: RocketClass;
  tube: string | null;
  bottle: string;
  cdK?: number;
  meas?: { dry?: number; cg?: number };
  nose: {
    installed: boolean;
    shape: string;
    L: number;
    ballast: number;
  };
  payload: { L: number };
  body: { extra: number };
  fins: {
    installed: boolean;
    n: number;
    root: number;
    tip: number;
    span: number;
    sweep: number;
    offset: number;
    material: string;
    thick: number;
    profile: string;
    cant: number;
  };
  recovery: {
    installed: boolean;
    type: string;
    pos: number;
    deploy: string;
    delay: number;
    chuteD: number;
    drogueD: number;
    mainAlt: number;
  };
  prop: {
    type: "water" | "solid" | "hybrid" | "liquid";
    water: { fill: number; pressure: number; nozzle: number };
    solid: { cls: number; burn: number; curve: string; delay: number; real?: string };
    hybrid: { ox: number; flow: number; fuel: string };
    liquid: { thrust: number; burn: number; combo: string; of: number; pc: number; eps: number };
  };
  aft: { extra: number };
  thrustMis: number;
  lug: string;
  finish: string;
  av: AvionicsState;
  env: {
    wind: number;
    windDir: number;
    gust: number;
    angle: number;
    rail: number;
    siteAlt: number;
    temp: number;
    seed: number;
  };
}

export interface MassItem {
  m: number;
  x: number;
  r?: number;
  len?: number;
}

export interface ComponentSpec extends MassItem {
  id: string;
  name: string;
  color: string;
}

export interface MotorStepOutput {
  F: number;
  mdot: number;
  done: boolean;
  items: MassItem[];
  P: number | null;
  frac: number;
  of?: number;
}

export interface MotorSimulator {
  Ae: number;
  st?: { phase: string; stranded?: boolean; Vw?: number };
  step: (dt: number, pa: number) => MotorStepOutput;
}

export interface MotorStats {
  label: string;
  mp: number;
  Ae: number;
  real?: boolean;
  cls?: string;
  I?: number;
  tb?: number;
  isp?: number;
  ivac?: number;
  Favg?: number;
  caseM?: number;
  dia?: number;
  len?: number;
  xc?: number;
  mdot?: number;
  sep?: boolean;
  pe?: number;
  grain?: number;
}

export interface AvionicsDeviceStatus {
  msgs: { lvl: "ok" | "caution" | "error"; text: string }[];
  level: "ok" | "caution" | "error";
  powered: boolean;
  damaged: boolean;
  ok?: boolean;
  v?: number;
  addr?: number | null;
  weak3v3?: boolean;
}

export interface AvionicsInterfaceCheck {
  R: Record<string, AvionicsDeviceStatus>;
  comm: Record<string, boolean>;
  nets: Record<string, string[]>;
  P: Record<string, { dev: string; p: PinSpec; d: AvionicsDeviceEntry }>;
  errors: { lvl: string; text: string }[];
  buses: {
    i2c: { id: string; addr: number | null; ok: boolean }[];
    spi: { id: string; cs: string[]; ok: boolean }[];
    uart: { id: string; port: number | null; baud: number; ok: boolean }[];
    can: { ok: boolean; term: [boolean, boolean]; nodeOK: boolean } | null;
    power: { live: boolean; path: string; vbat: number };
  };
  live: boolean;
  path: string;
  devs: AvionicsDeviceEntry[];
  wires: [string, string][];
  nErr: number;
  find: (k: string) => string;
}

export interface PinSpec {
  n: string;
  f: string;
  port?: number;
  weak?: boolean;
  d?: number | string | null;
  need?: string;
  why?: string;
}

export interface AvionicsDeviceDef {
  bus: string;
  vr?: [number, number];
  vin?: [number, number];
  io?: number;
  logic?: number;
  pullups?: boolean;
  baud?: number;
  addr?: (vals: Record<string, number | string | null>) => number | null;
  who?: [string, string];
  pins?: PinSpec[];
  left?: PinSpec[];
  right?: PinSpec[];
}

export interface AvionicsDeviceEntry {
  id: string;
  part: { id: string; name: string; [k: string]: unknown };
  def: AvionicsDeviceDef;
  pins: PinSpec[];
  remote?: boolean;
}

export interface AvionicsStatusSummary {
  integ: boolean;
  IC: AvionicsInterfaceCheck;
  power: boolean;
  mcu: boolean;
  imu: boolean;
  baro: boolean;
  gps: boolean;
  temp: boolean;
  pmon: boolean;
  mem: boolean;
  tlm: boolean;
  pyroGPIO: boolean;
  canLink: boolean;
  pyro: boolean;
  sled: number;
  mass: number;
  mA: number;
  enduranceH: number;
  needH: number;
  budgetOK: boolean;
  rate: number;
  rateLimited: boolean;
  logSec: number;
  functional: boolean;
  canDeploy: boolean;
  imuG: number;
  baroP: { noise: number; ceil: number } | null;
}

export interface RocketDerived {
  d: number;
  r: number;
  A: number;
  L: number;
  Ln: number;
  Lp: number;
  Lps: number;
  xP0: number;
  xPS0: number;
  xT: number;
  motor: {
    stats: MotorStats;
    sim: () => MotorSimulator;
    waterX?: (mw: number) => number;
    oxX?: (m: number) => number;
    xTank?: number;
    xCh?: number;
    xO0?: number;
    xF0?: number;
  };
  mgeo: { len: number; parts?: { id: string; l: number }[]; Lt?: number; Lc?: number; Lo?: number; Lf?: number; Le?: number };
  comps: ComponentSpec[];
  dryMP: { m: number; cg: number; Ixx: number; Iyy: number; sums: { m: number; mx: number; mxx: number; Ixx: number; Iown: number } };
  wetMP: { m: number; cg: number; Ixx: number; Iyy: number; sums: { m: number; mx: number; mxx: number; Ixx: number; Iown: number } };
  dry: number;
  cgDry: number;
  mL: number;
  cgL: number;
  propMass: number;
  water: { m: number; x: number; col: number } | null;
  Xn: number;
  finOn: boolean;
  F: RocketDesign["fins"];
  Af: number;
  xF: number;
  xFc: number;
  macLE: number;
  mac: number;
  ymac: number;
  cosGc: number;
  Aplan: number;
  noseOn: boolean;
  vc: RocketClass;
  finArea: number;
  Vb: number;
  dNeck?: number;
  Abase: number;
  CNt: number;
  Xt: number;
  xShoulder?: number;
  Lsh?: number;
  xplan: number;
  SwetB: number;
  SwetF: number;
  tF: number;
  Rs: number;
  lugCd: number;
  noseHalf: number;
  CNn: number;
  CNf: number;
  CNa: number;
  Xf: number;
  cp: number;
  Cd: number;
  cdParts: { friction: number; nose: number; fins: number; base: number; misc: number };
  SML: number;
  SMD: number;
  SMmin: number;
  SMmax: number;
  SMrail: number;
  vRail: number;
  tRail: number | null;
  AS: AvionicsStatusSummary;
  meas: { est: number; k: number; dx: number } | null;
}

export interface FlightRecord {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  V: number;
  acc: number;
  az: number;
  sfAx: number;
  sf: number;
  th: number;
  hd: number;
  alpha: number;
  roll: number;
  p: number;
  om: number;
  wy: number;
  wz: number;
  F: number;
  D: number;
  N: number;
  Dc: number;
  m: number;
  frac: number;
  cg: number;
  cp: number;
  sm: number;
  M: number;
  Cd: number;
  q: number;
  phase: string;
  phaseLbl: string;
  chute: boolean;
  main: boolean;
  wx: number;
  wy2: number;
  P: number | null;
  qw: number;
  qx: number;
  qy: number;
  qz: number;
  xbx: number;
  xby: number;
  xbz: number;
}

export interface FlightEvents {
  burnout?: { t: number; z: number; v: number };
  stranded?: { m: number };
  rail?: { t: number; v: number };
  noLiftoff?: boolean;
  railStall?: number;
  apogee: { t: number; z: number; x: number; y: number };
  deploy?: { t: number; v: number; z: number; kind: string };
  main?: { t: number; v: number; z: number };
  land: { t: number; v: number; x: number; y: number };
  det: number | null;
  openForce: number;
}

export interface FlightResult {
  D: RocketDesign;
  g: RocketDerived;
  rec: FlightRecord[];
  ev: FlightEvents;
  maxV: number;
  maxA: number;
  maxQ: number;
  maxM: number;
  flightTime: number;
  AS: AvionicsStatusSummary;
  deployMode: string;
}

export interface FlightAnomaly {
  id: string;
  title: string;
  sev: "nogo" | "caution" | "go";
  cause: string;
  chart: string;
  t: number;
  observed: string;
  evidence?: string;
  others?: string[];
}

export interface FlightAnalysis {
  obs: {
    maxAoA: number;
    tMaxAoA: number;
    peaks: number;
    upwind: number;
    maxRoll: number;
    apogee: number;
    drift: number;
  };
  anomalies: FlightAnomaly[];
  trajectory: string;
}
