/* Two on-screen sticks (Mode 2): left = up/down and turn, right = forward/back and sideways. Values −1…1, y down. */
import { useRef, useState } from "react";

function Stick({ side, onChange, label }) {
  const [knob, setKnob] = useState([0, 0]); const base = useRef(null), id = useRef(null);
  const move = e => { const r = base.current.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const L = Math.hypot(x, y); if (L > 1) { x /= L; y /= L; } setKnob([x, y]); onChange([x, y]); };
  return <div className={"db-stick " + side} ref={base} role="application" aria-label={label}
    onPointerDown={e => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
    onPointerMove={e => { if (id.current === e.pointerId) move(e); }}
    onPointerUp={() => { id.current = null; setKnob([0, 0]); onChange(null); }} onPointerCancel={() => { id.current = null; setKnob([0, 0]); onChange(null); }}>
    <i style={{ transform: `translate(${knob[0] * 38}px, ${knob[1] * 38}px)` }} /><small>{label}</small></div>;
}

export default function TouchSticks({ run, children }) {
  return <div className="db-sticks">
    <Stick side="l" label="up / down · turn" onChange={v => { if (run.current) run.current.sticks.l = v; }} />
    <div className="db-stick-mid">{children}</div>
    <Stick side="r" label="forward / back · sideways" onChange={v => { if (run.current) run.current.sticks.r = v; }} />
  </div>;
}
