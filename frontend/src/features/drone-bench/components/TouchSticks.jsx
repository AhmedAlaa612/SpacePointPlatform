/* Two on-screen sticks (Mode 2): left = up/down and turn, right = forward/back and sideways. Values −1…1, y down. */
import { useEffect, useRef, useState } from "react";

function Stick({ side, onChange, label, holdY = false }) {
  const initPos = [0, holdY ? 0.9 : 0];
  const [knob, setKnob] = useState(initPos);
  const knobRef = useRef(initPos);
  const base = useRef(null), id = useRef(null);

  useEffect(() => {
    const reset = [0, holdY ? 0.9 : 0];
    knobRef.current = reset;
    setKnob(reset);
    if (!holdY) onChange(null);
  }, [holdY]); // eslint-disable-line

  const move = e => {
    const r = base.current.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R;
    const L = Math.hypot(x, y);
    if (L > 1) { x /= L; y /= L; }
    const next = [x, y];
    knobRef.current = next;
    setKnob(next);
    onChange(next);
  };

  const release = () => {
    id.current = null;
    if (holdY) {
      const next = [0, knobRef.current[1]];
      knobRef.current = next;
      setKnob(next);
      onChange(next);
    } else {
      const next = [0, 0];
      knobRef.current = next;
      setKnob(next);
      onChange(null);
    }
  };

  return (
    <div
      className={"db-stick " + side}
      ref={base}
      role="application"
      aria-label={label}
      onPointerDown={e => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={e => { if (id.current === e.pointerId) move(e); }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <i style={{ transform: `translate(calc(${knob[0]} * var(--stick-travel, 38px)), calc(${knob[1]} * var(--stick-travel, 38px)))` }} />
      <small>{label}</small>
    </div>
  );
}

export default function TouchSticks({ run, manualThr = false, children }) {
  return (
    <div className="db-sticks">
      <Stick
        side="l"
        holdY={manualThr}
        label="up / down · turn"
        onChange={v => { if (run.current) run.current.sticks.l = v; }}
      />
      <div className="db-stick-mid">{children}</div>
      <Stick
        side="r"
        label="forward / back · sideways"
        onChange={v => { if (run.current) run.current.sticks.r = v; }}
      />
    </div>
  );
}
