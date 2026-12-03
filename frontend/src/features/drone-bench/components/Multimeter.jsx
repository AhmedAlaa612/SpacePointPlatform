/* The DMM-17 multimeter. Hidden until a student brings it out (the Meter button, or picking the Probe tool);
   the × puts it away again. Purely presentational: the reading comes from the bench's circuit model. */
export default function Multimeter({ open, onClose, reading, mode, onMode, onClear, red, black }) {
  if (!open) return null;
  return <div className="db-meter" role="region" aria-label="Multimeter" aria-live="polite">
    <button className="db-meter-x" aria-label="Hide the multimeter" title="Hide the multimeter" onClick={onClose}>×</button>
    <div className="db-meter-tag"><span>DMM · MPK-17</span><span>{reading?.beep ? "))) BEEP" : ""}</span></div>
    <div className="db-meter-lcd"><b>{reading ? reading.txt : mode === "c" ? "OL" : "0.00"}</b><span>{reading ? reading.unit : mode === "c" ? "Ω" : "V⎓"}</span></div>
    {reading?.warn && <p className="db-meter-note warn">{reading.warn}</p>}
    {reading?.note && <p className="db-meter-note">{reading.note}</p>}
    <div className="db-meter-modes"><button aria-pressed={mode === "v"} onClick={() => onMode("v")}>V⎓</button><button aria-pressed={mode === "c"} onClick={() => onMode("c")}>Ω · )))</button><button onClick={onClear}>Clear</button></div>
    <div className="db-meter-probes"><span><i style={{ background: "#ff4d4d" }} />red: {red || "–"}</span><span><i style={{ background: "#cfd3dc" }} />black: {black || "–"}</span></div>
  </div>;
}
export const MeterIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="5" y="2.5" width="14" height="19" rx="2.5" /><rect x="8" y="5.5" width="8" height="5" rx="1" /><circle cx="12" cy="16" r="2.6" /></svg>;
