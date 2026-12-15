/* Drone Bench handling levels: how sensitive the drone is to stick inputs, from the forgiving
   trainer (Easy) through Sport/Racer tilt levels up to real Betaflight "Actual" rates in FPV acro.
   Pure data and maths, zero DOM dependencies. */

export const HANDLING = {
  easy: {
    name: "Easy",
    tag: "Trainer",
    legacy: true,
    assist: "pos",
    angle: true,
    d: "Height and position hold: let go and the drone stops and hovers. Gentle tilts, soft sticks.",
  },
  medium: {
    name: "Medium",
    tag: "Sport",
    assist: "alt",
    angle: true,
    tiltDeg: 35,
    maxTiltDeg: 50,
    expo: 0.3,
    key: { gain: 0.8, up: 5, down: 8 },
    yawRate: 220,
    d: "Height hold only: it drifts until you counter-steer. Quicker sticks and less softening near the centre.",
  },
  hard: {
    name: "Hard",
    tag: "Racer",
    assist: "manual",
    angle: true,
    tiltDeg: 55,
    maxTiltDeg: 70,
    expo: 0.15,
    key: { gain: 1, up: 9, down: 12 },
    yawRate: 320,
    d: "You hold the height with the throttle. Up to 55° tilt and near-instant sticks: small inputs, big moves.",
  },
  fpv: {
    name: "FPV (acro)",
    tag: "Expert",
    assist: "manual",
    angle: false,
    key: { gain: 0.45, up: 5, down: 14 },
    rates: {
      roll: { center: 200, max: 670, expo: 0.54 },
      pitch: { center: 200, max: 670, expo: 0.54 },
      yaw: { center: 200, max: 500, expo: 0.3 },
    },
    d: "Real FPV quad in acro mode: the sticks spin the drone and nothing levels it for you. Let go and it keeps its tilt.",
  },
};

export const HANDLING_ORDER = ["easy", "medium", "hard", "fpv"];
export const SENS_MIN = 0.5;
export const SENS_MAX = 1.5;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** RC expo: e = 0 is linear, e = 1 is cubic (soft near centre, full throw at full deflection). */
export const rcExpo = (x, e) => x * (1 - e) + e * x * x * x;

/** Betaflight "Actual" rates: stick in -1..1 mapped to rotation rate in deg/s. */
export function actualRate(x, { center, max, expo }) {
  const c = clamp(x, -1, 1);
  const a = Math.abs(c);
  const expof = a * (Math.pow(c, 5) * expo + c * (1 - expo));
  return c * center + Math.max(0, max - center) * expof;
}

export const handlingOf = id => HANDLING[id] || HANDLING.easy;

export const assistFor = (id, assist) => (handlingOf(id).legacy ? assist : handlingOf(id).assist);

export function effectiveTiltDeg(H, sens = 1) {
  const k = clamp(sens, SENS_MIN, SENS_MAX);
  return Math.min(H.maxTiltDeg ?? 70, (H.tiltDeg ?? 35) * k);
}

/** Normalized sensitivity-neutral stick curve (-1..1) so >100% sensitivity never clips early. */
export function shapeStick(x, H) {
  return clamp(rcExpo(clamp(x, -1, 1), H.expo ?? 0), -1, 1);
}

/** Convert stick deflection (-1..1) into controller set-points for Medium, Hard, and FPV levels. */
export function handlingTx(H, I, sens = 1) {
  const k = clamp(sens, SENS_MIN, SENS_MAX);
  if (H.angle === false) {
    const R = H.rates;
    const sc = r => ({ center: r.center * k, max: r.max * k, expo: r.expo });
    return {
      angle: false,
      airmode: true,
      rates: {
        roll: actualRate(I.roll, sc(R.roll)),
        pitch: actualRate(I.pitch, sc(R.pitch)),
        yaw: actualRate(I.yaw, sc(R.yaw)),
      },
    };
  }
  const u = effectiveTiltDeg(H, k) / 35;
  return {
    angle: true,
    airmode: true,
    roll: I.roll * u,
    pitch: I.pitch * u,
    yaw: I.yaw * (H.yawRate / 200) * k,
  };
}

/** Short handling label for HUD badges without middots (e.g., "Hard (120%)" or "Hard"). */
export const handlingLabel = (id, sens = 1) =>
  `${handlingOf(id).name}${Math.abs(sens - 1) > 0.01 ? ` (${Math.round(sens * 100)}%)` : ""}`;
