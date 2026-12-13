/* Flight data: the flight log as plots (ported from flPlot / flRenderData in dflab.js): altitude and target, attitude
   (or the 1000 Hz roll-rate doublet for the step test), the four motor commands, cell voltage and the top-view path.
   Click a time plot to replay that moment in 3D. */
import { useEffect, useRef } from "react";
import { MISSIONS, GATES } from "../engine/missions.js";
import { SOC_A } from "../engine/soccer.js";

function drawPlot(cv, opt) { const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 600, H = cv.clientHeight || 200; cv.width = W * dpr; cv.height = H * dpr; const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(cv), fg = css.getPropertyValue("--db-fg2") || "#cfd3dc", ln = css.getPropertyValue("--db-line") || "rgba(255,255,255,.12)", mu = css.getPropertyValue("--db-muted") || "#8a93a3";
  const L = 48, R = 10, T = 22, B = 26, w = W - L - R, h = H - T - B; x.clearRect(0, 0, W, H); const S = opt.series; let t0 = opt.x0 ?? 0, t1 = opt.x1 ?? Math.max(1, ...S.flatMap(s => s.d.map(p => p[0])));
  let y0 = opt.y0, y1 = opt.y1; if (y0 == null || y1 == null) { const ys = S.flatMap(s => s.d.map(p => p[1])).filter(v => v != null && isFinite(v)); y0 = y0 ?? Math.min(...ys); y1 = y1 ?? Math.max(...ys); if (!isFinite(y0) || !isFinite(y1)) { y0 = 0; y1 = 1; } if (y1 - y0 < 1e-6) { y1 += 1; y0 -= 1; } const pad = (y1 - y0) * 0.08; y0 -= pad; y1 += pad; }
  const sx = t => L + (t - t0) / (t1 - t0) * w, sy = v => T + h - (v - y0) / (y1 - y0) * h; cv._map = { L, w, t0, t1, time: !opt.xu };
  x.font = "11px 'IBM Plex Mono', ui-monospace, monospace"; x.fillStyle = fg; x.fillText(opt.title, L, 13);
  if (opt.band) { x.fillStyle = "rgba(22,163,74,0.14)"; x.fillRect(L, sy(opt.band[1]), w, sy(opt.band[0]) - sy(opt.band[1])); }
  x.strokeStyle = ln; x.lineWidth = 1; for (let i = 0; i <= 5; i++) { const v = y0 + (y1 - y0) * i / 5, yy = sy(v); x.beginPath(); x.moveTo(L, yy); x.lineTo(L + w, yy); x.stroke(); x.fillStyle = mu; x.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2), 2, yy + 4); }
  for (let i = 0; i <= 6; i++) { const tv = t0 + (t1 - t0) * i / 6; x.fillStyle = mu; x.fillText(tv.toFixed(opt.xdec ?? 1) + (i === 6 ? " " + (opt.xu || "s") : ""), sx(tv) - 10, H - 8); }
  (opt.marks || []).forEach(m => { x.strokeStyle = "#9aa1ad"; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(sx(m[0]), T); x.lineTo(sx(m[0]), T + h); x.stroke(); x.setLineDash([]); x.fillStyle = mu; x.fillText(m[1], sx(m[0]) + 3, T + 10); });
  S.forEach((s, k) => { x.strokeStyle = s.c; x.lineWidth = s.w || 1.8; if (s.dash) x.setLineDash(s.dash); x.beginPath(); let st = false; for (const [a, b] of s.d) { if (b == null || !isFinite(b)) { st = false; continue; } const X = sx(a), Y = sy(b); if (!st) { x.moveTo(X, Y); st = true; } else x.lineTo(X, Y); } x.stroke(); x.setLineDash([]);
    x.fillStyle = s.c; x.fillRect(L + w - 130, T + 4 + k * 14, 10, 3); x.fillStyle = fg; x.fillText(s.n, L + w - 116, T + 9 + k * 14); }); }

function Plot({ opt, onPick, square }) { const cv = useRef(null);
  useEffect(() => { const c = cv.current; drawPlot(c, opt); const ro = new ResizeObserver(() => drawPlot(c, opt)); ro.observe(c); return () => ro.disconnect(); }, [opt]);
  return <canvas ref={cv} className={"db-plot" + (square ? " sq" : "")} onClick={e => { const m = cv.current._map; if (!m || !m.time || !onPick) return; const r = cv.current.getBoundingClientRect(); onPick(Math.max(0, m.t0 + (e.clientX - r.left - m.L) / m.w * (m.t1 - m.t0))); }} />; }

export default function FlightData({ run, onPick, onReplay, onCsv }) {
  const L = run?.log || []; if (!L.length) return <div className="db-fdata"><p className="db-muted">No flight yet. Choose a mission, then fly it.</p></div>;
  const mis = run.mission, M = MISSIONS[mis], fast = !!M.fast, pick = k => L.map(q => [q.t, q[k]]), tEnd = L[L.length - 1].t;
  const marks = run.events.filter(e => /Gate|Touchdown|cut-off|Armed/.test(e.m)).map(e => [e.t, e.m.replace(/ at .*/, "")]);
  const P = [];
  P.push({ k: "alt", title: "Altitude (m) and target", series: [{ n: "altitude", c: "#A880FF", d: pick("y") }, { n: "target", c: "#16A34A", d: pick("zt"), dash: [5, 4] }], band: mis === "hover" ? [0.85, 1.15] : null, x1: tEnd, y0: Math.min(0, ...L.map(q => q.y)), marks });
  if (mis === "step") { const W = L.filter(q => q.t >= 3.95 && q.t <= 4.45); P.push({ k: "att", title: "Roll rate (°/s): gyro vs command, 1000 Hz", series: [{ n: "gyro roll rate", c: "#A880FF", d: W.map(q => [q.t, q.rr]) }, { n: "command", c: "#16A34A", d: W.map(q => [q.t, q.rollSP]), dash: [5, 4] }], x0: 3.95, x1: 4.45, xdec: 2 }); }
  else P.push({ k: "att", title: "Attitude (°)", series: [{ n: "roll", c: "#A880FF", d: pick("roll") }, { n: "pitch", c: "#E11D48", d: pick("pitch") }], x1: tEnd, marks });
  P.push({ k: "mot", title: "Motor commands (0–1)", series: [["m1", "M1", "#E11D48"], ["m2", "M2", "#D6C7E1"], ["m3", "M3", "#16A34A"], ["m4", "M4", "#A880FF"]].map(([k, n, c]) => ({ n, c, d: pick(k), w: 1.3 })), y0: 0, y1: 1.02, x1: tEnd });
  P.push({ k: "bat", title: "Battery: cell voltage (V) under load", series: [{ n: "V per cell", c: "#A880FF", d: pick("Vc") }], x1: tEnd, xdec: fast ? 0 : 1 });
  const xs = L.map(q => q.x), zs = L.map(q => q.z); let lo = Math.min(-1, ...xs, ...zs, mis === "gates" ? -7.2 : 0), hi = Math.max(1, ...xs, ...zs); if (M.soccer) { lo = -5.3; hi = 5.3; }
  const extra = M.soccer && run.sk ? (() => { const A = SOC_A, K = run.sk, ri = K.ri; return [{ n: "arena", c: "#9aa1ad", w: 1, d: [[-A.hx, -A.hz], [A.hx, -A.hz], [A.hx, A.hz], [-A.hx, A.hz], [-A.hx, -A.hz]] }, { n: "centre line", c: "#cfd5df", w: 1, dash: [4, 4], d: [[-A.hx, 0], [A.hx, 0]] }, { n: "ring you attack", c: "#A880FF", w: 4, d: [[-ri, -K.rz], [ri, -K.rz]] }, { n: "your ring", c: "#16A34A", w: 4, d: [[-ri, K.rz], [ri, K.rz]] }]; })()
    : mis === "gates" ? GATES.map((G, i) => ({ n: "gate " + (i + 1), c: "#653F84", w: 3, d: [[G[0] - 0.5, -G[2]], [G[0] + 0.5, -G[2]]] })) : [];
  P.push({ k: "xy", sq: true, title: "Top view: path (x right, forward up the page, m)", series: [{ n: "path", c: "#A880FF", d: L.map(q => [q.x, -q.z]) }].concat(extra), x0: lo, x1: hi, y0: lo, y1: hi, xu: "m", xdec: 1 });
  return <div className="db-fdata"><div className="db-plots">{P.map(o => <Plot key={o.k + run.t} opt={o} square={o.sq} onPick={onPick} />)}</div>
    <div className="db-row"><button className="db-btn primary" onClick={onReplay}>▶ Replay in 3D</button><button className="db-btn" onClick={onCsv}>Download flight log (CSV)</button>
      <span className="db-muted db-small tabular-nums">Click any time plot to see that moment in 3D ({L.length} samples at {fast ? "5" : "50"} Hz)</span></div></div>;
}
