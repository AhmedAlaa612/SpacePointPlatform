/* <HandlingPicker />: choose stick sensitivity level (Easy / Medium / Hard / FPV acro),
   fine-tune sensitivity (50-150%), and preview the stick response curve. */
import { HANDLING, HANDLING_ORDER, SENS_MIN, SENS_MAX, actualRate, effectiveTiltDeg, rcExpo } from "../engine/handling.js";
import { SPEED } from "../engine/missions.js";

function Curve({ id, sens, speed = "slow" }) {
  const H = HANDLING[id] || HANDLING.easy;
  const W = 220;
  const Hh = 92;
  const pad = 22;
  const N = 41;
  const xs = Array.from({ length: N }, (_, i) => i / (N - 1));
  let ys;
  let max;
  let unit;

  if (H.legacy) {
    const tilt = SPEED[speed]?.tilt ?? 0.38;
    ys = xs.map(x => (x * 0.55 + 0.45 * x ** 3) * 0.7 * tilt * 35);
    max = 75;
    unit = "°";
  } else if (H.angle === false) {
    const R = H.rates.roll;
    ys = xs.map(x => actualRate(x, { center: R.center * sens, max: R.max * sens, expo: R.expo }));
    max = 1050;
    unit = "°/s";
  } else {
    const maxDeg = effectiveTiltDeg(H, sens);
    ys = xs.map(x => rcExpo(x, H.expo) * maxDeg);
    max = 75;
    unit = "°";
  }

  const X = x => pad + x * (W - pad - 6);
  const Y = y => Hh - 14 - (y / max) * (Hh - 24);
  const peak = ys[N - 1];

  return (
    <svg
      className="db-hcurve"
      viewBox={`0 0 ${W} ${Hh}`}
      role="img"
      aria-label={`Stick to ${unit === "°" ? "lean angle" : "rotation rate"}: full stick gives ${Math.round(peak)} ${unit}`}
    >
      <line x1={pad} y1={Hh - 14} x2={W - 6} y2={Hh - 14} stroke="currentColor" opacity=".3" />
      <line x1={pad} y1={8} x2={pad} y2={Hh - 14} stroke="currentColor" opacity=".3" />
      <polyline
        points={xs.map((x, i) => `${X(x)},${Y(ys[i])}`).join(" ")}
        fill="none"
        stroke="var(--db-accent, #A880FF)"
        strokeWidth="2.2"
      />
      <text x={pad} y={Hh - 2} fontSize="9" fill="currentColor">stick 0</text>
      <text x={W - 6} y={Hh - 2} fontSize="9" fill="currentColor" textAnchor="end">full</text>
      <text
        x={X(1) - 2}
        y={Math.max(16, Y(peak) - 4)}
        fontSize="10"
        fill="var(--db-accent, #A880FF)"
        fontWeight="600"
        textAnchor="end"
      >
        {Math.round(peak)} {unit}
      </text>
      <text x={pad + 3} y={14} fontSize="9" fill="currentColor" opacity=".7">
        {unit === "°" ? "lean" : "spin rate"}
      </text>
    </svg>
  );
}

export default function HandlingPicker({
  value = "easy",
  sens = 1,
  speed = "slow",
  onChange,
  locked = false,
  compact = false,
}) {
  const H = HANDLING[value] || HANDLING.easy;
  const set = ch => onChange && onChange({ handling: value, sens, ...ch });

  return (
    <div className="db-handling">
      <div className="db-seg" role="group" aria-label="Handling level">
        {HANDLING_ORDER.map(k => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            disabled={locked && value !== k}
            onClick={() => set({ handling: k })}
            title={HANDLING[k].d}
          >
            {HANDLING[k].name}
            <small>{HANDLING[k].tag}</small>
          </button>
        ))}
      </div>
      <p className="db-small">
        {H.d}
        {locked ? " Land to change the level." : ""}
      </p>
      {!H.legacy && (
        <label className="db-hsens tabular-nums">
          <span>
            Sensitivity <b>{Math.round(sens * 100)}%</b>
          </span>
          <input
            type="range"
            min={SENS_MIN}
            max={SENS_MAX}
            step="0.05"
            value={sens}
            onChange={e => set({ sens: +e.target.value })}
            aria-label="Stick sensitivity"
          />
          <button
            type="button"
            className="db-btn sm ghost"
            disabled={Math.abs(sens - 1) <= 0.01}
            onClick={() => set({ sens: 1 })}
          >
            100%
          </button>
        </label>
      )}
      {!compact && <Curve id={value} sens={H.legacy ? 1 : sens} speed={speed} />}
      {value === "fpv" && (
        <p className="db-small db-muted">
          Tip: FPV is meant for touch sticks or a USB gamepad. On a keyboard, tap the arrows: a held key keeps spinning the drone.
        </p>
      )}
    </div>
  );
}
