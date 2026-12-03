/* Drone Bench state for React: one reducer with server sync + localStorage cache. */
import { useEffect, useReducer } from "react";
import { elecFresh } from "./engine/elec.js";
import { mechFresh } from "./engine/mech.js";
import { diyFresh } from "./engine/diy/bench.js";
import { pcbFreshFor } from "./engine/pcb/model.js";
import { microFresh } from "./engine/micro/micro.js";

export const PHASES = [
  { id: "basics", n: 1, name: "Foundations" },
  { id: "elec", n: 2, name: "Electrical" },
  { id: "pcb", n: 3, name: "PCB Design" },
  { id: "mech", n: 4, name: "Mechanical" },
  { id: "soft", n: 5, name: "Software" },
  { id: "flight", n: 6, name: "Flight Lab" },
];

export const PHASE_TO_BACKEND = {
  basics: "basics",
  elec: "electrical",
  pcb: "pcb",
  mech: "mechanical",
  soft: "software",
  flight: "flight_lab",
};

export const BACKEND_TO_PHASE = {
  basics: "basics",
  electrical: "elec",
  pcb: "pcb",
  mechanical: "mech",
  software: "soft",
  flight_lab: "flight",
};

const isObj = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const objOr = (v) => (isObj(v) ? v : {});
const arrOr = (v, fb = []) => (Array.isArray(v) ? v : fb);

function mergeDefaults(defaults, incoming) {
  if (!isObj(incoming)) return defaults;
  const out = { ...defaults, ...incoming };
  for (const k of Object.keys(defaults)) {
    const dv = defaults[k];
    const iv = incoming[k];
    if (Array.isArray(dv)) {
      out[k] = arrOr(iv, dv);
    } else if (isObj(dv)) {
      out[k] = mergeDefaults(dv, objOr(iv));
    }
  }
  return out;
}

function normalizeElec(raw) {
  if (!isObj(raw)) return elecFresh();
  const base = elecFresh();
  const out = mergeDefaults(base, raw);
  out.completed = objOr(raw.completed);
  return out;
}

function normalizeMechKit(raw) {
  if (!isObj(raw)) return mechFresh();
  const base = mechFresh();
  const out = mergeDefaults(base, raw);
  out.completed = objOr(raw.completed);
  return out;
}

function normalizeDiyKit(raw) {
  if (!isObj(raw)) return diyFresh();
  const base = diyFresh();
  const out = mergeDefaults(base, raw);
  out.completed = objOr(raw.completed);
  return out;
}

function normalizePcbKit(kit, raw) {
  const base = pcbFreshFor(kit);
  if (!isObj(raw)) return base;
  const out = mergeDefaults(base, raw);
  out.completed = objOr(raw.completed);
  return out;
}

function normalizeMicro(raw) {
  if (!isObj(raw)) return microFresh();
  const base = microFresh();
  const out = mergeDefaults(base, raw);
  out.completed = objOr(raw.completed);
  return out;
}

export const initialState = {
  v: 1,
  kit: "aio",
  phase: "basics",
  score: 0,
  mistakes: 0,
  awarded: {},
  log: [],
  basics: { completed: {}, quiz: {} },
  mech: {
    aio: mechFresh(),
    bl: mechFresh(),
  },
  elec: elecFresh(),
  diy: {
    bl: diyFresh(),
    br: diyFresh(),
  },
  pcb: {
    bl: pcbFreshFor("bl"),
    br: pcbFreshFor("br"),
  },
  pcb_waived: false,
  micro: {
    br: microFresh(),
  },
  soft: {
    lesson: "f01",
    mode: {},
    prog: {},
    code: {},
    passed: {},
    view: "code",
    setup: "setup",
    lview: "write",
    fioSeen: {},
    useLive: false,
  },
  bf: {
    rev: {},
    propsOut: false,
    accCal: false,
    align: 0,
    bound: false,
    phrase: "",
    chmap: "TAER",
    seen: {},
    armAux: false,
    angleAux: false,
    armTested: false,
    motorsOk: false,
    mObs: {},
    failsafe: null,
    fsTested: false,
    flown: false,
  },
  flight: {
    mission: "hover",
    assist: "pos",
    speed: "slow",
    wind: "off",
    cam: "chase",
    coach: true,
    touch: false,
    seenGuide: false,
  },
  flights: {},
  runs: [],
};

export function reducer(s, a) {
  switch (a.type) {
    case "phase":
      return { ...s, phase: a.phase };
    case "kit":
      return s.kit === a.kit ? s : { ...s, kit: a.kit };
    case "basics":
      return { ...s, basics: { ...(s.basics || {}), ...a.patch } };
    case "waive_pcb":
      return { ...s, pcb_waived: a.val !== undefined ? !!a.val : true };
    case "flight":
      return { ...s, flight: { ...s.flight, ...a.patch } };
    case "run": {
      const first =
        a.run.pass &&
        !s.runs.some((r) => r.pass && r.mission === a.run.mission && r.kit === a.run.kit);
      return {
        ...s,
        runs: [...s.runs, { ...a.run, n: s.runs.length + 1 }].slice(-40),
        score: s.score + (first ? 120 : 0),
      };
    }
    case "micro":
      return { ...s, micro: { ...(s.micro || {}), br: normalizeMicro(a.m) } };
    case "pcb":
      return { ...s, pcb: { ...(s.pcb || {}), [a.kit]: normalizePcbKit(a.kit, a.p) } };
    case "diy":
      return { ...s, diy: { ...(s.diy || {}), [a.kit]: normalizeDiyKit(a.kit ? a.d : a.d) } };
    case "soft":
      return { ...s, soft: { ...s.soft, ...a.patch } };
    case "bf":
      return { ...s, bf: { ...s.bf, ...a.patch } };
    case "log":
      return { ...s, log: [...s.log, { t: Date.now(), k: a.k || "info", m: a.m }].slice(-200) };
    case "replace":
      return merge(a.state);
    case "mech":
      return { ...s, mech: { ...s.mech, [a.kit]: normalizeMechKit(a.m) } };
    case "elec":
      return { ...s, elec: normalizeElec(a.e) };
    case "award":
      return s.awarded[a.key]
        ? s
        : {
            ...s,
            awarded: { ...s.awarded, [a.key]: 1 },
            score: s.score + a.pts,
            log: [...s.log, { t: Date.now(), k: "ok", m: a.why }].slice(-200),
          };
    case "penalty":
      return {
        ...s,
        score: s.score - a.pts,
        mistakes: s.mistakes + 1,
        log: [...s.log, { t: Date.now(), k: "err", m: a.why }].slice(-200),
      };
    case "reset":
      return merge({ v: 1 });
    default:
      return s;
  }
}

export function merge(o) {
  if (!isObj(o) || (o.v !== undefined && o.v !== 1)) {
    return merge({ v: 1 });
  }
  const { legacy, core, ...r } = o;
  const rawMech = objOr(r.mech);
  const rawDiy = objOr(r.diy);
  const rawPcb = objOr(r.pcb);
  const rawMicro = objOr(r.micro);

  return {
    ...initialState,
    ...r,
    kit: ["aio", "bl", "br"].includes(r.kit) ? r.kit : initialState.kit,
    phase: PHASES.some((p) => p.id === r.phase) ? r.phase : initialState.phase,
    score: (r.score || 0) + (legacy?.score || 0),
    mistakes: (r.mistakes || 0) + (legacy?.mistakes || 0),
    awarded: objOr(r.awarded),
    log: arrOr(r.log),
    runs: arrOr(r.runs),
    flights: objOr(r.flights),
    basics: mergeDefaults(initialState.basics, objOr(r.basics)),
    elec: normalizeElec(r.elec),
    diy: {
      bl: normalizeDiyKit(rawDiy.bl),
      br: normalizeDiyKit(rawDiy.br),
    },
    pcb: {
      bl: normalizePcbKit("bl", rawPcb.bl),
      br: normalizePcbKit("br", rawPcb.br),
    },
    mech: {
      aio: normalizeMechKit(rawMech.aio),
      bl: normalizeMechKit(rawMech.bl),
    },
    micro: {
      br: normalizeMicro(rawMicro.br),
    },
    flight: mergeDefaults(initialState.flight, objOr(r.flight)),
    soft: mergeDefaults(initialState.soft, objOr(r.soft)),
    bf: mergeDefaults(initialState.bf, objOr(r.bf)),
  };
}

function load(key) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return merge(JSON.parse(raw));
  } catch (e) {}
  return merge({ v: 1 });
}

export function useBenchStore(key = "spacepoint-drone-bench-react-v1", overrides) {
  const [state, dispatch] = useReducer(reducer, key, (k) => merge({ ...load(k), ...(overrides || {}) }));
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch (e) {}
  }, [key, state]);
  return [state, dispatch];
}
