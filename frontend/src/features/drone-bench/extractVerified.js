import { PSTEPS, pcbUse, pcbStepDone } from "./engine/pcb/model.js";
import { MSTEPS, stepDone as mechStepDone } from "./engine/mech.js";
import { USTEPS } from "./engine/micro/micro.js";
import { BF_ITEMS, EXP_DIR } from "./engine/soft/bf.js";
import { simulate } from "./engine/elec.js";
import { lessonsFor } from "./engine/soft/lessons.js";

/**
 * Computes canonical verified sub-step flags from internal Drone Bench engine
 * state so `verifiers/drone.py` evaluates step completion identically across
 * client interactions and server persistence.
 */
export function buildVerifiedSnapshot(state) {
  const verified = {
    pcb: { aio: {}, bl: {}, br: {} },
    mechanical: { aio: {}, bl: {}, br: {} },
    software: { aio: {}, bl: {}, br: {} },
  };

  for (const kit of ["bl", "br"]) {
    const p = state.pcb?.[kit];
    if (p) {
      try {
        pcbUse(kit, p, state.diy?.[kit] || null);
        for (const s of PSTEPS) {
          verified.pcb[kit][s.id] = !!pcbStepDone(s);
        }
      } catch (e) {}
    }
  }

  let esim = null;
  try {
    esim = state.elec ? simulate(state.elec) : null;
  } catch (e) {}
  const B = state.bf || {};
  const activeKit = state.kit || "aio";
  const motorTestOk = !!(
    B.motorsOk ||
    state.elec?.completed?.test ||
    state.diy?.[activeKit]?.completed?.test
  );

  for (const kit of ["aio", "bl"]) {
    const m = state.mech?.[kit];
    if (m) {
      const ctx = {
        kit,
        motorTestOk,
        propsOut: !!B.propsOut,
        bfBound: !!B.bound,
        bfFailsafe: !!B.fsTested,
      };
      for (const s of MSTEPS) {
        verified.mechanical[kit][s.id] = !!mechStepDone(s, m, ctx);
      }
      const allStepsOk = MSTEPS.every((s) => !!verified.mechanical[kit][s.id]);
      verified.mechanical[kit].preflight = Boolean(
        allStepsOk && m.pre?.clear && m.pre?.area,
      );
    }
  }

  const um = state.micro?.br;
  if (um) {
    for (const s of USTEPS) {
      try {
        verified.mechanical.br[s.id] = !!s.done(um);
      } catch (e) {
        verified.mechanical.br[s.id] = false;
      }
    }
  }

  const soft = state.soft || {};
  const passed = soft.passed || {};
  for (const kit of ["aio", "bl", "br"]) {
    const diy = kit !== "aio";
    for (const l of lessonsFor(kit)) {
      const keyUnderscore = `${kit}_${l.id}`;
      const keyColon = `${kit}:${l.id}`;
      verified.software[kit][l.id] = Boolean(
        passed[keyUnderscore] || passed[keyColon] || (!diy && passed[l.id]),
      );
    }
    if (kit === "br") {
      verified.software[kit].f07 = true;
    }
    if (!diy) {
      const mAio = state.mech?.aio;
      const bfCtx = {
        rot: mAio?.aio?.rot || 0,
        airframeDone: !!mAio && MSTEPS.slice(0, 9).every((st) => mechStepDone(st, mAio, { kit: "aio" })),
        dirWrong: (k) => {
          const x = esim?.motors?.[k]?.find((q) => q.full);
          return x ? x.dir !== EXP_DIR[k] : false;
        },
      };
      verified.software[kit].setup_io = BF_ITEMS.every((it) => {
        try {
          return !!it.done(B, bfCtx);
        } catch (e) {
          return false;
        }
      });
    } else {
      verified.software[kit].setup_io = Boolean(soft.fioSeen?.[kit] && verified.software[kit].f08);
    }
  }

  return verified;
}

export function sanitizeStateForServer(state) {
  const clean = {
    v: 1,
    kit: state.kit || "aio",
    score: state.score || 0,
    mistakes: state.mistakes || 0,
    awarded: state.awarded || {},
    basics: state.basics || { completed: {}, quiz: {} },
    elec: state.elec || null,
    diy: state.diy || {},
    pcb: state.pcb || {},
    pcb_waived: !!state.pcb_waived,
    mech: state.mech || {},
    micro: state.micro || {},
    soft: state.soft || {},
    bf: state.bf || {},
    flight: state.flight || {},
    flights: state.flights || {},
    runs: (state.runs || []).slice(-25),
    verified: buildVerifiedSnapshot(state),
  };
  return clean;
}
