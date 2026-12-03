/* I²C / SPI bus monitor: every transaction the virtual flight computer makes for the sketch, and the selected one
   drawn bit by bit as a timing diagram (engine/soft/bus.js). */
import { useEffect, useReducer, useRef, useState } from "react";
import { busBytes, i2cWave, spiWave } from "../engine/soft/bus.js";

function Wave({ t }) { const w = t.bus === "i2c" ? i2cWave(t) : spiWave(t);
  return <><div className="bsvg"><svg viewBox={w.vb.join(" ")} width={w.W} height={w.H} role="img" aria-label={`${t.bus === "i2c" ? "I²C" : "SPI"} timing: ${busBytes(t)}`}>
    {w.paths.map((p, i) => <path key={i} className={p.c} d={p.d} />)}
    {w.texts.map((x, i) => <text key={"t" + i} className={x.c} x={x.x} y={x.y} textAnchor={x.a || "start"}>{x.t}</text>)}</svg></div>
    <p className="bleg">{w.legend.map((l, i) => <span key={i}>{i < 2 && <i className={"k " + (i ? "d" : "c")} />}{l}</span>)}</p></>; }

export default function BusMonitor({ log, hint = "Nothing on the bus yet. Upload a sketch that reads the MPU-6050: its I²C traffic appears here, bit by bit." }) {
  const [, tick] = useReducer(x => x + 1, 0), [filt, setFilt] = useState("all"), [follow, setFollow] = useState(true), [sel, setSel] = useState(null), listRef = useRef(null);
  useEffect(() => { const t = setInterval(tick, 300); return () => clearInterval(t); }, []);
  const rows = log.list.filter(t => filt === "all" || t.bus === filt), cur = (!follow && rows.find(t => t.id === sel)) || rows[rows.length - 1];
  useEffect(() => { if (follow && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight; });
  return <details className="db-bus db-lc" open>
    <summary><b>Bus monitor</b> <span className="db-muted db-small">I²C · SPI, what went over the wire</span> <span className="db-chip">{log.list.length}</span></summary>
    <div className="db-busbar"><div className="db-seg sm" role="group" aria-label="Show">{[["all", "All"], ["i2c", "I²C"], ["spi", "SPI"]].map(([k, t]) => <button key={k} aria-pressed={filt === k} onClick={() => setFilt(k)}>{t}</button>)}</div>
      <label className="db-chk"><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} /> Follow</label>
      <button className="db-btn sm" onClick={() => { log.clear(); setSel(null); tick(); }}>Clear</button></div>
    {!rows.length ? <p className="db-hint">{hint}</p> : <>
      <Wave t={cur} /><p className="db-small db-bussay">{cur.say || ""}</p>
      <ol className="db-buslist" ref={listRef} aria-label="Bus transactions, newest last">{rows.slice(-40).map(t => <li key={t.id}>
        <button className={"db-busrow" + (t === cur ? " on" : "") + (t.ok ? "" : " bad")} aria-pressed={t === cur} onClick={() => { setSel(t.id); setFollow(false); }}>
          <span>{((t.t - log.t0) / 1000).toFixed(1)}s</span><span className={"bk " + t.bus}>{t.bus === "i2c" ? "I²C" : "SPI"}</span><span>{t.dev || ""}</span><code>{busBytes(t)}</code>
          <span>{t.ok ? (t.bus === "i2c" ? "ACK" : "OK") : (t.bus === "i2c" ? "NACK" : "no reply")}</span>{t.rep > 1 && <span>×{t.rep}</span>}</button></li>)}</ol></>}
  </details>;
}
