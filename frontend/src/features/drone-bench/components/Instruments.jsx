/* Small canvas instruments drawn every frame: the top-view mini-map and the attitude ball with motor bars. */
import { forwardRef, useImperativeHandle, useRef } from "react";
import { GATES, PAD_GATES, PAD_LAND } from "../engine/missions.js";
import { SOC_A } from "../engine/soccer.js";
import { drawHud } from "../engine/render3d.js";
import { R2D } from "../engine/quad.js";

function sizeCanvas(cv) { const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); const w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return d; }

export const MiniMap = forwardRef(function MiniMap({ mission }, ref) {
  const cv = useRef(null);
  useImperativeHandle(ref, () => ({ draw(run) { const c = cv.current; if (!c || !run) return; const d = sizeCanvas(c), x = c.getContext("2d"), W = c.width, H = c.height;
    const s = run.sim, soc = !!run.sk, sc = Math.min(W, H) / (soc ? 11 : mission === "gates" ? 9 : 5), cx = W / 2, cz = mission === "gates" ? H * 0.82 : H / 2;
    const P = (px, pz) => [cx + px * sc, cz + pz * sc]; x.clearRect(0, 0, W, H); x.fillStyle = "rgba(10,13,20,.78)"; x.fillRect(0, 0, W, H);
    x.strokeStyle = "rgba(255,255,255,.08)"; x.lineWidth = d; for (let i = -10; i <= 10; i++) { const [a] = P(i, 0), [, b] = P(0, i); x.beginPath(); x.moveTo(a, 0); x.lineTo(a, H); x.stroke(); x.beginPath(); x.moveTo(0, b); x.lineTo(W, b); x.stroke(); }
    const circ = (p, r, col, fill) => { const [a, b] = P(p[0], p[2]); x.beginPath(); x.arc(a, b, r * sc, 0, 7); if (fill) { x.fillStyle = col; x.fill(); } else { x.strokeStyle = col; x.lineWidth = 2 * d; x.stroke(); } };
    if (mission === "hover" || mission === "free") circ([0, 0, 0], 0.3, "#A880FF");
    if (mission === "land") circ(PAD_LAND, 0.35, "#A880FF", true);
    if (soc) { const A = SOC_A, K = run.sk, [ax, az] = P(-A.hx, -A.hz), [bx, bz] = P(A.hx, A.hz); x.strokeStyle = "#9aa1ad"; x.lineWidth = d; x.strokeRect(ax, az, bx - ax, bz - az);
      x.setLineDash([4 * d, 4 * d]); x.beginPath(); x.moveTo(ax, cz); x.lineTo(bx, cz); x.stroke(); x.setLineDash([]);
      const rings = K.mp ? [[A.ownZ, "#E11D48"], [-A.ownZ, "#2563EB"]] : [[K.rz, "#A880FF"], [A.ownZ, "#16A34A"]];
      for (const [z, col] of rings) { const [r0, rz] = P(-K.ri, z), [r1] = P(K.ri, z); x.strokeStyle = col; x.lineWidth = 4 * d; x.beginPath(); x.moveTo(r0, rz); x.lineTo(r1, rz); x.stroke(); }
      for (const D of K.defs) circ(D.p, 0.1, "#E11D48", true);
      if (K.mp && K.remotes) for (const o of K.remotes()) if (o.live) circ(o.p, 0.1, o.team === "B" ? "#2563EB" : "#E11D48", true); }
    if (mission === "gates") { circ(PAD_GATES, 0.35, "#A880FF", true); GATES.forEach((G, i) => { const [a, b] = P(G[0] - 0.5, G[2]), [e] = P(G[0] + 0.5, G[2]); x.strokeStyle = i < run.gate ? "#16A34A" : i === run.gate ? "#A880FF" : "#653F84"; x.lineWidth = 3 * d; x.beginPath(); x.moveTo(a, b); x.lineTo(e, b); x.stroke(); }); }
    x.strokeStyle = "rgba(168,128,255,0.85)"; x.lineWidth = 1.5 * d; x.beginPath(); run.trail.forEach((t, i) => { const [a, b] = P(t[0], t[2]); i ? x.lineTo(a, b) : x.moveTo(a, b); }); x.stroke();
    const [dx, dz] = P(s.p[0], s.p[2]), yaw = s.euler().yaw; x.save(); x.translate(dx, dz); x.rotate(yaw); x.fillStyle = "#FFFFFF"; x.beginPath(); x.moveTo(0, -9 * d); x.lineTo(6 * d, 7 * d); x.lineTo(0, 3 * d); x.lineTo(-6 * d, 7 * d); x.closePath(); x.fill(); x.restore();
    const w = run.wind.cur; if (run.wind.W.v > 0) { const L = Math.hypot(w[0], w[2]); if (L > 0.05) { const ax = W - 22 * d, az = 22 * d, k = 10 * d / Math.max(1, L) * Math.min(1.6, L);
      x.strokeStyle = "#D6C7E1"; x.lineWidth = 2 * d; x.beginPath(); x.moveTo(ax - w[0] * k, az - w[2] * k); x.lineTo(ax + w[0] * k, az + w[2] * k); x.stroke(); x.beginPath(); x.arc(ax + w[0] * k, az + w[2] * k, 2.5 * d, 0, 7); x.fillStyle = "#D6C7E1"; x.fill(); } }
    x.fillStyle = "#9aa6bb"; x.font = `${10 * d}px ui-monospace, monospace`; x.fillText("▲ forward", 6 * d, H - 6 * d); } }), [mission]);
  return <canvas className="db-mini" ref={cv} aria-label="Top-view mini-map" />;
});

export const Attitude = forwardRef(function Attitude(_, ref) {
  const cv = useRef(null);
  useImperativeHandle(ref, () => ({ draw(run) { const c = cv.current; if (!c || !run) return; c.width = 260; c.height = 92; const e = run.sim.euler();
    drawHud(c, { roll: e.roll * R2D, pitch: e.pitch * R2D, yaw: e.yaw * R2D }, run.sim.thr, { alt: run.sim.p[1] }); } }), []);
  return <canvas className="db-att" ref={cv} aria-label="Attitude indicator and motor outputs" />;
});
