import React, { useEffect, useMemo, useRef, useState } from "react";
import "./rover-math.css";

const ROVER_TITLES = {
  rpm: "How fast must the wheels spin?",
  forces: "How hard must the motors push?",
  torque: "How much twist does each wheel need?",
  gears: "Why the motor has a gearbox",
  battery: "How long will the battery last?",
  ramp: "How long is the ramp?",
  step: "Can one wheel climb the step?",
  turn: "Why corner wheels skid when turning",
  nav: "The shortest way to the target",
  tip: "When does the rover tip over?",
  encoder: "How far has the rover driven?",
  signal: "Why rovers must drive themselves",
  design: "Does our rover pass?",
};

const G = 9.81; // m/s²
const LIGHT_KM_S = 299792; // speed of light, km/s
const NM_PER_KGCM = 0.0980665; // 1 kg·cm in N·m
const TERRAINS = [
    { label: "Smooth floor", crr: 0.02 },
    { label: "Carpet", crr: 0.05 },
    { label: "Rough ground", crr: 0.1 },
    { label: "Loose sand", crr: 0.25 },
];
const DEFAULTS = {
    m: 2, d: 65, n: 6, v: 0.3, a: 0.5, slope: 20, crr: 0.1,
    volts: 7.4, cap: 2000, eta: 50, usable: 80, iElec: 0.2, margin: 2,
    track: 200, wb: 240, hcg: 80,
    motorRpm: 6000, motorTq: 0.035, gear: 48, gearEta: 70,
};
const PRESETS = [
    { name: "Example rover", set: { m: 2, d: 65, v: 0.3, a: 0.5, slope: 20, crr: 0.1 } },
    { name: "Heavy rover", set: { m: 4, d: 100, v: 0.3, a: 0.5, slope: 25, crr: 0.1 } },
    { name: "Sand mission", set: { m: 2.5, d: 120, v: 0.2, a: 0.3, slope: 15, crr: 0.25 } },
];
const TARGETS = [
    { name: "Moon", km: 384400 },
    { name: "Mars, closest", km: 54.6e6 },
    { name: "Mars, average", km: 225e6 },
    { name: "Mars, farthest", km: 401e6 },
];
const NAV = [
    ["rpm", "Wheel RPM"], ["force", "Force"], ["torque", "Torque"], ["gears", "Gears"],
    ["power", "Run time"], ["pythagoras", "Pythagoras"], ["tipping", "Tipping"],
    ["encoder", "Encoder"], ["signal", "Signal delay"],
];
const fmt = (x, dp = 1) => Number.isFinite(x) ? x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : "–";
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fmtTime = (s) => (s < 90 ? `${fmt(s, 1)} s` : s < 5400 ? `${fmt(s / 60, 1)} min` : `${fmt(s / 3600, 1)} h`);
/* ---------- the physics, in one place ---------- */
function compute(p) {
    const d = p.d / 1000, r = d / 2, circ = Math.PI * d;
    const rpm = (p.v / circ) * 60;
    const th = rad(p.slope);
    const W = p.m * G;
    const fSlope = W * Math.sin(th), fRoll = p.crr * W * Math.cos(th), fAcc = p.m * p.a;
    const F = fSlope + fRoll + fAcc;
    const tqWheel = (F * r) / p.n, tqDesign = tqWheel * p.margin;
    const rpmDesign = rpm * 1.2;
    const wheelRpm = p.motorRpm / p.gear;
    const wheelTqKgcm = p.motorTq * p.gear * (p.gearEta / 100);
    const wheelTqNm = wheelTqKgcm * NM_PER_KGCM;
    const vMax = (wheelRpm / 60) * circ;
    const pMech = F * p.v, pElec = pMech / (p.eta / 100), iMot = pElec / p.volts, iTot = iMot + p.iElec;
    const ah = (p.cap / 1000) * (p.usable / 100);
    const runMin = (ah / iTot) * 60;
    const fFlat = p.crr * W;
    const iFlat = (fFlat * p.v) / (p.eta / 100) / p.volts + p.iElec;
    const runFlat = (ah / iFlat) * 60;
    const tipSide = deg(Math.atan(p.track / 2 / p.hcg));
    const tipPitch = deg(Math.atan(p.wb / 2 / p.hcg));
    return {
        d, r, circ, rpm, rpmDesign, W, fSlope, fRoll, fAcc, F, tqWheel, tqDesign,
        wheelRpm, wheelTqKgcm, wheelTqNm, vMax, pMech, pElec, iMot, iTot, ah, runMin, runFlat, iFlat,
        tipSide, tipPitch, speedOk: wheelRpm >= rpmDesign, torqueOk: wheelTqNm >= tqDesign,
    };
}
function Arrow({ x1, y1, x2, y2, color, w = 3 }) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 3)
        return null;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len, h = Math.min(13, len * 0.6);
    const bx = x2 - ux * h, by = y2 - uy * h, px = -uy * h * 0.5, py = ux * h * 0.5;
    return (React.createElement("g", null,
        React.createElement("line", { x1: x1, y1: y1, x2: bx, y2: by, stroke: color, strokeWidth: w, strokeLinecap: "round" }),
        React.createElement("polygon", { points: `${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}`, fill: color })));
}
/* ---------- pictures ---------- */
function Wheel({ x, y, R }) {
    const spokes = [0, 45, 90, 135];
    return (React.createElement("g", { transform: `translate(${x} ${y})` },
        React.createElement("circle", { r: R, fill: "var(--wheel)", stroke: "var(--metal)", strokeWidth: "2" }),
        spokes.map((a) => (React.createElement("line", { key: a, x1: -R * 0.7 * Math.cos(rad(a)), y1: -R * 0.7 * Math.sin(rad(a)), x2: R * 0.7 * Math.cos(rad(a)), y2: R * 0.7 * Math.sin(rad(a)), stroke: "var(--metal)", strokeWidth: "1.5", opacity: "0.6" }))),
        React.createElement("circle", { r: R * 0.18, fill: "var(--metal)" })));
}
function RoverScene({ p }) {
    const R = clamp(p.d * 0.4, 18, 48);
    const hub = -R, xs = [-130, -20, 130];
    const piv = [40, hub - 62], bog = [-75, hub - 30];
    const arcR = 120, th = rad(p.slope);
    return (React.createElement("svg", { viewBox: "0 0 640 340", className: "scene", role: "img", "aria-label": `Six-wheel rocker-bogie rover, ${p.m} kilograms, on a ${p.slope} degree slope` },
        React.createElement("defs", null,
            React.createElement("linearGradient", { id: "rml-sky", x1: "0", y1: "0", x2: "0", y2: "1" },
                React.createElement("stop", { offset: "0", stopColor: "var(--sky1)" }),
                React.createElement("stop", { offset: "1", stopColor: "var(--sky2)" }))),
        React.createElement("rect", { width: "640", height: "340", fill: "url(#rml-sky)" }),
        React.createElement("g", { transform: `translate(330 250) rotate(${-p.slope})` },
            React.createElement("rect", { x: "-800", y: "0", width: "1600", height: "500", fill: "var(--ground)" }),
            React.createElement("line", { x1: "-800", y1: "0", x2: "800", y2: "0", stroke: "var(--ground-edge)", strokeWidth: "3" }),
            React.createElement("g", { stroke: "var(--metal)", strokeWidth: "6", strokeLinecap: "round", fill: "none" },
                React.createElement("polyline", { points: `${xs[2]},${hub} ${piv[0]},${piv[1]} ${bog[0]},${bog[1]}` }),
                React.createElement("polyline", { points: `${xs[0]},${hub} ${bog[0]},${bog[1]} ${xs[1]},${hub}` })),
            React.createElement("circle", { cx: piv[0], cy: piv[1], r: "7", fill: "var(--accent)" }),
            React.createElement("circle", { cx: bog[0], cy: bog[1], r: "6", fill: "var(--accent)" }),
            React.createElement("rect", { x: "-140", y: piv[1] - 58, width: "280", height: "46", rx: "10", fill: "var(--body)", stroke: "var(--metal)", strokeWidth: "1.5" }),
            React.createElement("line", { x1: "96", y1: piv[1] - 58, x2: "96", y2: piv[1] - 104, stroke: "var(--metal)", strokeWidth: "5", strokeLinecap: "round" }),
            React.createElement("rect", { x: "80", y: piv[1] - 122, width: "38", height: "20", rx: "5", fill: "var(--body)", stroke: "var(--metal)", strokeWidth: "1.5" }),
            React.createElement("rect", { x: "-122", y: piv[1] - 70, width: "150", height: "10", rx: "3", fill: "var(--panel-solar)" }),
            React.createElement("text", { x: "0", y: piv[1] - 29, textAnchor: "middle", className: "svg-strong", fill: "#fff" },
                fmt(p.m, 1),
                " kg"),
            xs.map((x) => React.createElement(Wheel, { key: x, x: x, y: hub, R: R }))),
        React.createElement("line", { x1: "330", y1: "250", x2: 330 + arcR + 50, y2: "250", stroke: "var(--ink)", strokeWidth: "1.5", strokeDasharray: "5 5", opacity: "0.7" }),
        p.slope > 0 && (React.createElement("path", { d: `M ${330 + arcR} 250 A ${arcR} ${arcR} 0 0 0 ${330 + arcR * Math.cos(th)} ${250 - arcR * Math.sin(th)}`, fill: "none", stroke: "var(--ink)", strokeWidth: "1.5", opacity: "0.8" })),
        React.createElement("text", { x: 330 + (arcR + 52) * Math.cos(th / 2), y: 256 - (arcR + 22) * Math.sin(th / 2) + 18, className: "svg-label", fill: "var(--ink)" },
            fmt(p.slope, 0),
            "\u00B0")));
}
function RollingWheel({ p }) {
    const s = 1.3, W = 560, y0 = 232, x0 = 24;
    const R = (p.d / 2) * s, circPx = Math.PI * p.d * s;
    const g = useRef(null);
    const span = Math.max(W - 2 * x0 - 2 * R, 1);
    useEffect(() => {
        const el = g.current;
        if (!el)
            return undefined;
        const reduce = typeof window !== "undefined" && window.matchMedia &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const pxPerS = p.v * 1000 * s;
        let raf = 0;
        const t0 = performance.now();
        const frame = (t) => {
            const dist = reduce ? Math.min(circPx, span) : (((t - t0) / 1000) * pxPerS) % span;
            el.setAttribute("transform", `translate(${x0 + R + dist} ${y0 - R}) rotate(${deg(dist / R)})`);
            if (!reduce)
                raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [p.v, p.d, R, circPx, span]);
    const marks = [];
    for (let x = x0 + R; x <= W - x0 + 0.1; x += circPx)
        marks.push(x);
    const ticks = [];
    for (let mm = 0; x0 + R + mm * s <= W - x0; mm += 50)
        ticks.push(mm);
    return (React.createElement("svg", { viewBox: `0 0 ${W} 300`, className: "fig-svg", role: "img", "aria-label": `A ${p.d} millimeter wheel rolling; each paint mark is one turn, ${fmt(Math.PI * p.d, 0)} millimeters apart` },
        React.createElement("line", { x1: x0, y1: y0, x2: W - x0, y2: y0, stroke: "var(--ink)", strokeWidth: "2" }),
        ticks.map((mm) => (React.createElement("line", { key: mm, x1: x0 + R + mm * s, y1: y0, x2: x0 + R + mm * s, y2: y0 + (mm % 100 === 0 ? 10 : 6), stroke: "var(--muted)", strokeWidth: "1" }))),
        marks.map((x, i) => React.createElement("rect", { key: i, x: x - 3, y: y0 - 4, width: "6", height: "8", rx: "2", fill: "var(--accent)" })),
        marks.length > 1 && (React.createElement("g", null,
            React.createElement(Arrow, { x1: marks[0] + 4, y1: y0 + 30, x2: marks[1] - 4, y2: y0 + 30, color: "var(--muted)", w: 1.5 }),
            React.createElement(Arrow, { x1: marks[1] - 4, y1: y0 + 30, x2: marks[0] + 4, y2: y0 + 30, color: "var(--muted)", w: 1.5 }),
            React.createElement("text", { x: (marks[0] + marks[1]) / 2, y: y0 + 50, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" },
                "1 turn = ",
                fmt(Math.PI * p.d, 0),
                " mm"))),
        React.createElement("g", { ref: g, transform: `translate(${x0 + R} ${y0 - R})` },
            React.createElement("circle", { r: R, fill: "var(--wheel)", stroke: "var(--metal)", strokeWidth: "2" }),
            React.createElement("line", { x1: 0, y1: -R * 0.75, x2: 0, y2: R * 0.75, stroke: "var(--metal)", strokeWidth: "1.5" }),
            React.createElement("line", { x1: -R * 0.75, y1: 0, x2: R * 0.75, y2: 0, stroke: "var(--metal)", strokeWidth: "1.5" }),
            React.createElement("circle", { cx: "0", cy: R - 3, r: "4", fill: "var(--accent)" })),
        React.createElement("text", { x: x0, y: "24", className: "svg-label", fill: "var(--muted)" },
            "Real time at ",
            fmt(p.v, 2),
            " m/s \u00B7 the orange spot paints the ground once per turn")));
}
function RampForces({ p, c }) {
    const th = rad(p.slope), L = 400;
    const A = [40, 250];
    const ux = Math.cos(th), uy = -Math.sin(th);
    const nx = -Math.sin(th), ny = -Math.cos(th);
    const B = [A[0] + L * ux, A[1] + L * uy];
    const ctr = [A[0] + L * 0.5 * ux + nx * 24, A[1] + L * 0.5 * uy + ny * 24];
    const k = 150 / Math.max(c.F, 1);
    const down = [[c.fSlope, "var(--f-slope)"], [c.fRoll, "var(--f-roll)"], [c.fAcc, "var(--f-acc)"]];
    let cur = [ctr[0] - nx * 9, ctr[1] - ny * 9];
    const downArrows = down.map(([f, col], i) => {
        const nxt = [cur[0] - ux * f * k, cur[1] - uy * f * k];
        const el = React.createElement(Arrow, { key: i, x1: cur[0], y1: cur[1], x2: nxt[0], y2: nxt[1], color: col, w: 5 });
        cur = nxt;
        return el;
    });
    const up0 = [ctr[0] + nx * 9, ctr[1] + ny * 9];
    return (React.createElement("svg", { viewBox: "0 0 520 280", className: "fig-svg", role: "img", "aria-label": `Forces on the rover on a ${p.slope} degree ramp; the motors must push ${fmt(c.F, 1)} newtons uphill` },
        React.createElement("polygon", { points: `${A[0]},${A[1]} ${B[0]},${B[1]} ${B[0]},${A[1]}`, fill: "var(--ground)", stroke: "var(--ground-edge)", strokeWidth: "2" }),
        React.createElement("g", { transform: `translate(${ctr[0]} ${ctr[1]}) rotate(${-p.slope})` },
            React.createElement("rect", { x: "-44", y: "-20", width: "88", height: "40", rx: "8", fill: "var(--body)", opacity: "0.55", stroke: "var(--metal)" })),
        downArrows,
        React.createElement(Arrow, { x1: up0[0], y1: up0[1], x2: up0[0] + ux * c.F * k, y2: up0[1] + uy * c.F * k, color: "var(--good)", w: 5 }),
        React.createElement("text", { x: A[0] + 70, y: A[1] - 8, className: "svg-label", fill: "var(--ink)" },
            fmt(p.slope, 0),
            "\u00B0")));
}
function WheelTorque({ p, c }) {
    const cx = 170, cy = 115, R = 82, gy = cy + R;
    const fWheel = c.F / p.n;
    const len = clamp(fWheel * 30, 30, 130);
    return (React.createElement("svg", { viewBox: "0 0 380 250", className: "fig-svg", role: "img", "aria-label": `Wheel torque: ${fmt(fWheel, 2)} newtons times ${fmt(p.d / 2, 1)} millimeters radius` },
        React.createElement("line", { x1: "10", y1: gy, x2: "370", y2: gy, stroke: "var(--ink)", strokeWidth: "2" }),
        React.createElement("circle", { cx: cx, cy: cy, r: R, fill: "var(--wheel)", stroke: "var(--metal)", strokeWidth: "2.5" }),
        React.createElement("circle", { cx: cx, cy: cy, r: "7", fill: "var(--metal)" }),
        React.createElement("line", { x1: cx, y1: cy, x2: cx, y2: gy, stroke: "var(--accent)", strokeWidth: "3", strokeDasharray: "6 4" }),
        React.createElement("text", { x: cx + 10, y: cy + R / 2 + 4, className: "svg-label", fill: "#fff" },
            "r = ",
            fmt(p.d / 2, 1),
            " mm"),
        React.createElement(Arrow, { x1: cx, y1: gy, x2: cx + len, y2: gy, color: "var(--good)", w: 5 }),
        React.createElement("text", { x: cx + 8, y: gy + 26, className: "svg-label", fill: "var(--ink)" },
            "F per wheel = ",
            fmt(fWheel, 2),
            " N"),
        React.createElement("path", { d: `M ${cx - R - 16} ${cy + 20} A ${R + 16} ${R + 16} 0 0 1 ${cx - 20} ${cy - R - 14}`, fill: "none", stroke: "var(--primary)", strokeWidth: "3" }),
        React.createElement("polygon", { points: `${cx - 6},${cy - R - 16} ${cx - 22},${cy - R - 24} ${cx - 20},${cy - R - 5}`, fill: "var(--primary)" }),
        React.createElement("text", { x: cx - R - 28, y: cy - R + 10, textAnchor: "end", className: "svg-strong", fill: "var(--primary)" }, "\u03C4")));
}
function gearPoints(cx, cy, r, n) {
    const pts = [], w = (2 * Math.PI) / n;
    for (let i = 0; i < n; i++) {
        const a = i * w;
        [[r - 4, a - 0.5 * w], [r + 6, a - 0.2 * w], [r + 6, a + 0.2 * w], [r - 4, a + 0.5 * w]].forEach(([rr, aa]) => pts.push(`${(cx + rr * Math.cos(aa)).toFixed(1)},${(cy + rr * Math.sin(aa)).toFixed(1)}`));
    }
    return pts.join(" ");
}
function Gears({ p }) {
    const r1 = 24, r2 = clamp(r1 * Math.sqrt(p.gear), 40, 96);
    const x1 = 70, cy = 125, x2 = x1 + r1 + r2 + 4;
    const n1 = 10, n2 = Math.round((n1 * r2) / r1);
    return (React.createElement("svg", { viewBox: "0 0 380 270", className: "fig-svg", role: "img", "aria-label": `Gearbox 1 to ${p.gear}: small motor gear drives a large wheel gear` },
        React.createElement("polygon", { points: gearPoints(x2, cy, r2, n2), fill: "var(--body)", stroke: "var(--metal)", strokeWidth: "1.5" }),
        React.createElement("circle", { cx: x2, cy: cy, r: "8", fill: "var(--metal)" }),
        React.createElement("polygon", { points: gearPoints(x1, cy, r1, n1), fill: "var(--accent)", stroke: "var(--metal)", strokeWidth: "1.5" }),
        React.createElement("circle", { cx: x1, cy: cy, r: "5", fill: "var(--metal)" }),
        React.createElement("text", { x: x1, y: cy + r1 + 34, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" }, "Motor"),
        React.createElement("text", { x: x1, y: cy + r1 + 52, textAnchor: "middle", className: "svg-label", fill: "var(--muted)" },
            fmt(p.motorRpm, 0),
            " rpm"),
        React.createElement("text", { x: x2, y: cy + r2 + 32, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" },
            "Wheel \u00B7 ",
            fmt(p.motorRpm / p.gear, 0),
            " rpm"),
        React.createElement("text", { x: x1, y: cy + r1 + 76, textAnchor: "middle", className: "svg-label", fill: "var(--muted)" },
            "1 : ",
            fmt(p.gear, 0)),
        React.createElement("text", { x: x1, y: cy + r1 + 94, textAnchor: "middle", className: "svg-label", fill: "var(--muted)" }, "not to scale")));
}
/* ---------- Pythagoras sub-views ---------- */
function RampTriangle({ rise, run }) {
    const k = Math.min(330 / run, 170 / rise);
    const O = [50, 215], X = [50 + run * k, 215], Y = [50 + run * k, 215 - rise * k];
    const hyp = Math.hypot(rise, run), ang = deg(Math.atan2(rise, run));
    const mx = (O[0] + Y[0]) / 2, my = (O[1] + Y[1]) / 2;
    return (React.createElement("svg", { viewBox: "0 0 440 250", className: "fig-svg", role: "img", "aria-label": `Ramp: rise ${rise} m, run ${run} m, length ${fmt(hyp, 2)} m` },
        React.createElement("polygon", { points: `${O} ${X} ${Y}`, fill: "var(--ground)", stroke: "var(--ground-edge)", strokeWidth: "2" }),
        React.createElement("rect", { x: X[0] - 12, y: X[1] - 12, width: "12", height: "12", fill: "none", stroke: "var(--ink)" }),
        React.createElement("text", { x: (O[0] + X[0]) / 2, y: O[1] + 22, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" },
            "run = ",
            fmt(run, 2),
            " m"),
        React.createElement("text", { x: X[0] + 8, y: (X[1] + Y[1]) / 2 + 4, className: "svg-label", fill: "var(--ink)" },
            "rise = ",
            fmt(rise, 2),
            " m"),
        React.createElement("text", { x: mx - 10, y: my - 12, textAnchor: "end", className: "svg-strong", fill: "var(--primary)" },
            fmt(hyp, 3),
            " m"),
        React.createElement("text", { x: O[0] + 44, y: O[1] - 8, className: "svg-label", fill: "var(--ink)" },
            fmt(ang, 1),
            "\u00B0")));
}
function StepTriangle({ rmm, h }) {
    const R = 80, sc = R / rmm, hub = [140, 115], gy = 195;
    const climb = h < rmm;
    const xd = climb ? Math.sqrt(rmm * rmm - (rmm - h) ** 2) : rmm;
    const sy = gy - h * sc, ex = hub[0] + xd * sc;
    return (React.createElement("svg", { viewBox: "0 0 440 235", className: "fig-svg", role: "img", "aria-label": climb ? `Step edge ${fmt(xd, 1)} millimeters in front of the axle` : "Step is at or above axle height" },
        React.createElement("line", { x1: "10", y1: gy, x2: "430", y2: gy, stroke: "var(--ink)", strokeWidth: "2" }),
        React.createElement("rect", { x: ex, y: Math.max(sy, 10), width: 430 - ex, height: gy - Math.max(sy, 10), fill: "var(--ground)", stroke: "var(--ground-edge)", strokeWidth: "2" }),
        React.createElement("circle", { cx: hub[0], cy: hub[1], r: R, fill: "var(--wheel)", stroke: "var(--metal)", strokeWidth: "2", opacity: "0.9" }),
        React.createElement("circle", { cx: hub[0], cy: hub[1], r: "5", fill: "var(--metal)" }),
        climb ? (React.createElement("g", null,
            React.createElement("polygon", { points: `${hub[0]},${hub[1]} ${hub[0]},${sy} ${ex},${sy}`, fill: "none", stroke: "var(--accent)", strokeWidth: "2.5" }),
            React.createElement("text", { x: hub[0] - 8, y: (hub[1] + sy) / 2 + 5, textAnchor: "end", className: "svg-strong", fill: "#fff" }, "r \u2212 h"),
            React.createElement("text", { x: (hub[0] + ex) / 2, y: gy - sy > 26 ? sy + 20 : sy - 8, textAnchor: "middle", className: "svg-strong", fill: "#fff" }, "x"),
            React.createElement("text", { x: (hub[0] + ex) / 2 + 10, y: (hub[1] + sy) / 2 - 6, className: "svg-strong", fill: "var(--accent)" }, "r"),
            React.createElement("circle", { cx: ex, cy: sy, r: "5", fill: "var(--accent)" }))) : (React.createElement("text", { x: "250", y: "40", className: "svg-strong", fill: "var(--bad)" }, "Step at axle height: needs a push")),
        React.createElement("text", { x: "14", y: "222", className: "svg-label", fill: "var(--muted)" },
            "step height h = ",
            fmt(h, 1),
            " mm \u00B7 wheel radius r = ",
            fmt(rmm, 1),
            " mm")));
}
function TurnTopView({ p }) {
    const k = 200 / Math.max(p.wb, p.track), cx = 220, cy = 160;
    const hw = (p.wb / 2) * k, ht = (p.track / 2) * k;
    const Rc = Math.hypot(hw, ht), Rm = ht;
    const wheels = [[-hw, -ht], [0, -ht], [hw, -ht], [-hw, ht], [0, ht], [hw, ht]];
    return (React.createElement("svg", { viewBox: "0 0 440 320", className: "fig-svg", role: "img", "aria-label": "Top view of the rover spinning in place, showing the circles its wheels travel" },
        React.createElement("circle", { cx: cx, cy: cy, r: Rc, fill: "none", stroke: "var(--accent)", strokeWidth: "2", strokeDasharray: "6 5" }),
        React.createElement("circle", { cx: cx, cy: cy, r: Rm, fill: "none", stroke: "var(--primary)", strokeWidth: "2", strokeDasharray: "2 5" }),
        React.createElement("rect", { x: cx - hw, y: cy - ht, width: 2 * hw, height: 2 * ht, rx: "10", fill: "var(--body)", opacity: "0.35", stroke: "var(--metal)" }),
        wheels.map(([x, y], i) => React.createElement("rect", { key: i, x: cx + x - 14, y: cy + y - 7, width: "28", height: "14", rx: "4", fill: "var(--wheel)", stroke: "var(--metal)" })),
        React.createElement("polygon", { points: `${cx},${cy} ${cx + hw},${cy} ${cx + hw},${cy + ht}`, fill: "none", stroke: "var(--ink)", strokeWidth: "2" }),
        React.createElement("circle", { cx: cx, cy: cy, r: "4", fill: "var(--ink)" }),
        React.createElement("text", { x: cx + hw / 2, y: cy - 8, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" }, fmt(p.wb / 2, 0)),
        React.createElement("text", { x: cx + hw + 20, y: cy + ht / 2 + 4, className: "svg-label", fill: "var(--ink)" }, fmt(p.track / 2, 0)),
        React.createElement("text", { x: "12", y: "306", className: "svg-label", fill: "var(--muted)" }, "orange: corner wheels \u00B7 purple: middle wheels \u00B7 sizes in mm")));
}
function NavGrid({ dx, dy }) {
    const k = 34, O = [40, 250];
    const lines = [];
    for (let i = 0; i <= 6; i++) {
        lines.push(React.createElement("line", { key: `v${i}`, x1: O[0] + i * k, y1: O[1], x2: O[0] + i * k, y2: O[1] - 6 * k, stroke: "var(--line)" }));
        lines.push(React.createElement("line", { key: `h${i}`, x1: O[0], y1: O[1] - i * k, x2: O[0] + 6 * k, y2: O[1] - i * k, stroke: "var(--line)" }));
    }
    const T = [O[0] + dx * k, O[1] - dy * k];
    return (React.createElement("svg", { viewBox: "0 0 330 280", className: "fig-svg", role: "img", "aria-label": `Target ${dx} m east and ${dy} m north` },
        lines,
        React.createElement("polyline", { points: `${O} ${T[0]},${O[1]} ${T}`, fill: "none", stroke: "var(--muted)", strokeWidth: "2", strokeDasharray: "6 5" }),
        React.createElement(Arrow, { x1: O[0], y1: O[1], x2: T[0], y2: T[1], color: "var(--accent)", w: 4 }),
        React.createElement("circle", { cx: O[0], cy: O[1], r: "7", fill: "var(--primary)" }),
        React.createElement("circle", { cx: T[0], cy: T[1], r: "8", fill: "none", stroke: "var(--good)", strokeWidth: "3" }),
        React.createElement("text", { x: (O[0] + T[0]) / 2, y: O[1] + 22, textAnchor: "middle", className: "svg-label", fill: "var(--ink)" },
            fmt(dx, 1),
            " m east"),
        React.createElement("text", { x: Math.min(T[0] + 10, 262), y: (O[1] + T[1]) / 2, className: "svg-label", fill: "var(--ink)" },
            fmt(dy, 1),
            " m north"),
        React.createElement("text", { x: "300", y: "22", textAnchor: "end", className: "svg-label", fill: "var(--muted)" }, "1 square = 1 m")));
}
function TipView({ p, side }) {
    const k = Math.min(200 / p.track, 110 / p.hcg), O = [220, 196], phi = rad(side);
    const T2 = (p.track / 2) * k, H = p.hcg * k, wr = 14;
    const cg = [O[0] - H * Math.sin(phi), O[1] - H * Math.cos(phi)];
    const dw = [O[0] - T2 * Math.cos(phi), O[1] + T2 * Math.sin(phi)];
    const tips = cg[0] < dw[0];
    const col = tips ? "var(--bad)" : "var(--good)";
    return (React.createElement("svg", { viewBox: "0 0 440 300", className: "fig-svg", role: "img", "aria-label": tips ? `At ${side} degrees the rover tips over` : `At ${side} degrees the rover stays upright` },
        React.createElement("g", { transform: `translate(${O[0]} ${O[1]}) rotate(${-side})` },
            React.createElement("rect", { x: "-600", y: "0", width: "1200", height: "400", fill: "var(--ground)" }),
            React.createElement("line", { x1: "-600", y1: "0", x2: "600", y2: "0", stroke: "var(--ground-edge)", strokeWidth: "3" }),
            React.createElement("rect", { x: -T2 - 10, y: -H - 26, width: 2 * T2 + 20, height: "52", rx: "10", fill: "var(--body)", opacity: "0.8", stroke: "var(--metal)" }),
            React.createElement("line", { x1: -T2, y1: -wr, x2: -T2, y2: -H, stroke: "var(--metal)", strokeWidth: "4" }),
            React.createElement("line", { x1: T2, y1: -wr, x2: T2, y2: -H, stroke: "var(--metal)", strokeWidth: "4" }),
            React.createElement("rect", { x: -T2 - 10, y: -2 * wr, width: "20", height: 2 * wr, rx: "4", fill: "var(--wheel)", stroke: "var(--metal)" }),
            React.createElement("rect", { x: T2 - 10, y: -2 * wr, width: "20", height: 2 * wr, rx: "4", fill: "var(--wheel)", stroke: "var(--metal)" })),
        React.createElement("line", { x1: cg[0], y1: cg[1], x2: cg[0], y2: "296", stroke: col, strokeWidth: "2.5", strokeDasharray: "6 4" }),
        React.createElement("circle", { cx: dw[0], cy: dw[1], r: "5", fill: "var(--ink)" }),
        React.createElement("circle", { cx: cg[0], cy: cg[1], r: "9", fill: col, stroke: "#fff", strokeWidth: "2" }),
        React.createElement("text", { x: "14", y: "24", className: "svg-strong", fill: col }, tips ? "Tips over: center of gravity is outside the wheels" : "Stable: center of gravity is inside the wheels")));
}
function EncoderDisk({ n }) {
    const cx = 130, cy = 125, R = 96;
    const slots = [];
    for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        slots.push(React.createElement("line", { key: i, x1: cx + (R - 22) * Math.cos(a), y1: cy + (R - 22) * Math.sin(a), x2: cx + (R - 4) * Math.cos(a), y2: cy + (R - 4) * Math.sin(a), stroke: "var(--bg)", strokeWidth: Math.max(2, 60 / n) }));
    }
    return (React.createElement("svg", { viewBox: "0 0 260 250", className: "fig-svg", role: "img", "aria-label": `Encoder disk with ${n} slots per turn` },
        React.createElement("circle", { cx: cx, cy: cy, r: R, fill: "var(--metal)" }),
        slots,
        React.createElement("circle", { cx: cx, cy: cy, r: "20", fill: "var(--wheel)" }),
        React.createElement("rect", { x: cx + R - 12, y: cy - 18, width: "30", height: "36", rx: "5", fill: "var(--accent)" }),
        React.createElement("text", { x: cx, y: "244", textAnchor: "middle", className: "svg-label", fill: "var(--muted)" },
            n,
            " slots = ",
            n,
            " ticks per turn")));
}

function Pill({ on, onClick, children, disabled }) {
    return React.createElement("button", { type: "button", className: `pill${on ? " on" : ""}`, "aria-pressed": !!on, onClick: onClick, disabled: disabled }, children);
}
function Pills({ label, options, value, onChange }) {
    return (React.createElement("div", { className: "pills", role: "group", "aria-label": label },
        label && React.createElement("span", { className: "pills-l" }, label),
        options.map((o) => React.createElement(Pill, { key: String(o.value), on: o.value === value, onClick: () => onChange(o.value) }, o.label))));
}
function BigSlider({ label, value, min, max, step, unit, dp = 0, onChange }) {
    return (React.createElement("label", { className: "bigsl" },
        React.createElement("span", null, label),
        React.createElement("input", { type: "range", min: min, max: max, step: step, value: value, onChange: (e) => onChange(parseFloat(e.target.value)) }),
        React.createElement("output", null,
            fmt(value, dp),
            unit)));
}
function IntLayout({ title, picture, controls, caption, math }) {
    const [showMath, setShowMath] = useState(false);
    return (React.createElement("div", { className: "s-int" },
        React.createElement("h1", { className: "s-title" }, title),
        React.createElement("div", { className: "s-pic" }, picture),
        React.createElement("div", { className: "s-ctrls" },
            controls,
            math && React.createElement(Pill, { on: showMath, onClick: () => setShowMath(!showMath) }, showMath ? "Hide the math" : "Show the math")),
        React.createElement("p", { className: "s-cap", "aria-live": "polite" }, caption),
        showMath && math && React.createElement("div", { className: "s-math" }, math)));
}
const P = (o) => ({ ...DEFAULTS, ...o });
const opts = (arr, f) => arr.map((v) => ({ value: v, label: f(v) }));
/* ---------- the 13 interactive slides ---------- */
function SRpm({ title }) {
    const [d, setD] = useState(65), [v, setV] = useState(0.3);
    const p = P({ d, v }), c = compute(p);
    const note = d >= 150 ? " Big wheels need fewer turns." : d <= 65 ? " Small wheels must spin faster." : "";
    return React.createElement(IntLayout, { title: title, picture: React.createElement(RollingWheel, { p: p }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Wheel", value: d, onChange: setD, options: opts([65, 100, 150], (x) => `${x} mm`) }),
            React.createElement(Pills, { label: "Speed", value: v, onChange: setV, options: opts([0.1, 0.3, 0.6], (x) => `${x} m/s`) })), caption: `${fmt(c.rpm, 0)} rpm: the wheel turns ${fmt(c.rpm / 60, 1)} times every second.${note}`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "RPM = v \u00F7 (\u03C0 \u00D7 d) \u00D7 60"),
            React.createElement("br", null),
            fmt(v, 2),
            " \u00F7 (\u03C0 \u00D7 ",
            fmt(d / 1000, 3),
            ") \u00D7 60 = ",
            React.createElement("b", null,
                fmt(c.rpm, 0),
                " rpm")) });
}
function SForces({ title }) {
    const [slope, setSlope] = useState(20), [crr, setCrr] = useState(0.05), [m, setM] = useState(2);
    const p = P({ slope, crr, m }), c = compute(p);
    const parts = [["Gravity down the slope", c.fSlope, "var(--accent)"], ["Rolling resistance", c.fRoll, "#a77fd0"], ["Speeding up", c.fAcc, "#8e86a0"]];
    const big = parts.reduce((a, b) => (b[1] > a[1] ? b : a));
    return React.createElement(IntLayout, { title: title, picture: React.createElement("div", { className: "pic-row" },
            React.createElement(RampForces, { p: p, c: c }),
            React.createElement("ul", { className: "s-legend" },
                parts.map(([n, f, col]) => React.createElement("li", { key: n, style: { "--c": col } },
                    React.createElement("i", null),
                    n,
                    React.createElement("b", null,
                        fmt(f, 1),
                        " N"))),
                React.createElement("li", { style: { "--c": "var(--good)" } },
                    React.createElement("i", null),
                    "Motors push",
                    React.createElement("b", null,
                        fmt(c.F, 1),
                        " N")))), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Slope", value: slope, onChange: setSlope, options: opts([0, 10, 20, 30], (x) => `${x}°`) }),
            React.createElement(Pills, { label: "Ground", value: crr, onChange: setCrr, options: [{ value: 0.02, label: "Floor" }, { value: 0.05, label: "Carpet" }, { value: 0.25, label: "Sand" }] }),
            React.createElement(Pills, { label: "Mass", value: m, onChange: setM, options: opts([1, 2, 4], (x) => `${x} kg`) })), caption: slope === 0 ? `Flat ground: gravity no longer pulls back. The motors push ${fmt(c.F, 1)} N.` : `${big[0]} is the biggest force. The motors must push ${fmt(c.F, 1)} N uphill.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "F = m\u00B7g\u00B7sin \u03B8 + Crr\u00B7m\u00B7g\u00B7cos \u03B8 + m\u00B7a"),
            React.createElement("br", null),
            fmt(c.fSlope, 1),
            " + ",
            fmt(c.fRoll, 1),
            " + ",
            fmt(c.fAcc, 1),
            " = ",
            React.createElement("b", null,
                fmt(c.F, 1),
                " N")) });
}
function STorque({ title }) {
    const [d, setD] = useState(65), [slope, setSlope] = useState(20);
    const p = P({ d, slope }), c = compute(p);
    return React.createElement(IntLayout, { title: title, picture: React.createElement(WheelTorque, { p: p, c: c }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Wheel", value: d, onChange: setD, options: opts([65, 100, 150], (x) => `${x} mm`) }),
            React.createElement(Pills, { label: "Slope", value: slope, onChange: setSlope, options: opts([10, 20, 30], (x) => `${x}°`) })), caption: `Each wheel needs ${fmt(c.tqDesign / NM_PER_KGCM, 2)} kg·cm of twist, with a 2× safety margin.${d > 65 ? " Bigger wheels need more torque." : ""}`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "\u03C4 = F \u00D7 r \u00F7 6 wheels \u00D7 2 margin"),
            React.createElement("br", null),
            fmt(c.F, 1),
            " \u00D7 ",
            fmt(c.r, 4),
            " \u00F7 6 \u00D7 2 = ",
            React.createElement("b", null,
                fmt(c.tqDesign, 3),
                " N\u00B7m")) });
}
function SGears({ title }) {
    const [g, setG] = useState(48);
    const p = P({ gear: g, gearEta: g === 1 ? 100 : 70 }), c = compute(p);
    const verdict = c.speedOk && c.torqueOk ? "Just right: fast enough and strong enough."
        : c.speedOk ? "Fast, but far too weak to climb the slope."
            : c.torqueOk ? `Strong, but too slow: only ${fmt(c.wheelRpm, 0)} rpm.` : "Too slow and too weak.";
    return React.createElement(IntLayout, { title: title, picture: React.createElement("div", { className: "pic-row" },
            React.createElement(Gears, { p: p }),
            React.createElement("ul", { className: "s-legend" },
                React.createElement("li", { style: { "--c": c.speedOk ? "var(--good)" : "var(--bad)" } },
                    React.createElement("i", null),
                    "Wheel speed",
                    React.createElement("b", null,
                        fmt(c.wheelRpm, 0),
                        " rpm")),
                React.createElement("li", { className: "sub" },
                    "needs ",
                    fmt(c.rpmDesign, 0),
                    " rpm"),
                React.createElement("li", { style: { "--c": c.torqueOk ? "var(--good)" : "var(--bad)" } },
                    React.createElement("i", null),
                    "Wheel torque",
                    React.createElement("b", null,
                        fmt(c.wheelTqKgcm, 2),
                        " kg\u00B7cm")),
                React.createElement("li", { className: "sub" },
                    "needs ",
                    fmt(c.tqDesign / NM_PER_KGCM, 2),
                    " kg\u00B7cm"))), controls: React.createElement(Pills, { label: "Gearbox", value: g, onChange: setG, options: [{ value: 1, label: "None" }, { value: 20, label: "1 : 20" }, { value: 48, label: "1 : 48" }, { value: 120, label: "1 : 120" }] }), caption: verdict, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "wheel RPM = motor RPM \u00F7 G \u00B7 wheel \u03C4 = motor \u03C4 \u00D7 G \u00D7 \u03B7"),
            React.createElement("br", null),
            fmt(p.motorRpm, 0),
            " \u00F7 ",
            g,
            " = ",
            fmt(c.wheelRpm, 0),
            " rpm \u00B7 ",
            fmt(p.motorTq, 3),
            " \u00D7 ",
            g,
            " \u00D7 ",
            fmt(p.gearEta / 100, 2),
            " = ",
            fmt(c.wheelTqKgcm, 2),
            " kg\u00B7cm") });
}
function BatteryGauge({ minutes, max }) {
    const w = clamp((minutes / max) * 760, 8, 760);
    const col = minutes < 60 ? "var(--bad)" : minutes < 150 ? "var(--accent)" : "var(--good)";
    return (React.createElement("svg", { viewBox: "0 0 1000 360", className: "fig-svg", role: "img", "aria-label": `Battery lasts about ${Math.round(minutes)} minutes` },
        React.createElement("rect", { x: "60", y: "60", width: "800", height: "240", rx: "36", fill: "none", stroke: "var(--ink)", strokeWidth: "10" }),
        React.createElement("rect", { x: "868", y: "140", width: "50", height: "80", rx: "12", fill: "var(--ink)" }),
        React.createElement("rect", { x: "80", y: "80", width: w, height: "200", rx: "22", fill: col }),
        React.createElement("text", { x: "460", y: "205", textAnchor: "middle", className: "svg-strong", fill: "var(--ink)", style: { fontSize: 76 } },
            fmt(minutes, 0),
            " min")));
}
function SBattery({ title }) {
    const [cap, setCap] = useState(2000), [route, setRoute] = useState("slope");
    const p = P({ cap, a: 0 }), c = compute(p);
    const mins = route === "slope" ? c.runMin : c.runFlat;
    return React.createElement(IntLayout, { title: title, picture: React.createElement(BatteryGauge, { minutes: mins, max: Math.max(c.runFlat, 240) }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Battery", value: cap, onChange: setCap, options: opts([1000, 2000, 4000], (x) => `${fmt(x, 0)} mAh`) }),
            React.createElement(Pills, { label: "Route", value: route, onChange: setRoute, options: [{ value: "flat", label: "Flat ground" }, { value: "slope", label: "20° slope" }] })), caption: route === "slope" ? `Climbing the whole time: about ${fmt(c.runMin, 0)} minutes. Motors draw ${fmt(c.iMot, 2)} A.` : `On flat ground: about ${fmt(c.runFlat, 0)} minutes, because gravity no longer pulls back.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "P = F \u00D7 v \u00F7 \u03B7 \u00B7 I = P \u00F7 V \u00B7 t = capacity \u00F7 I"),
            React.createElement("br", null),
            "current ",
            fmt(route === "slope" ? c.iTot : c.iFlat, 2),
            " A \u00B7 ",
            fmt(c.ah, 2),
            " Ah usable \u2192 ",
            React.createElement("b", null,
                fmt(mins, 0),
                " min")) });
}
function SRamp({ title }) {
    const [rise, setRise] = useState(0.3), [run, setRun] = useState(0.8);
    const L = Math.hypot(rise, run), a = deg(Math.atan2(rise, run));
    return React.createElement(IntLayout, { title: title, picture: React.createElement(RampTriangle, { rise: rise, run: run }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Rise", value: rise, onChange: setRise, options: opts([0.2, 0.3, 0.5], (x) => `${x} m`) }),
            React.createElement(Pills, { label: "Run", value: run, onChange: setRun, options: opts([0.8, 1.2, 2], (x) => `${x} m`) })), caption: `The ramp is ${fmt(L, 2)} m long and climbs at ${fmt(a, 1)}°.${a > 30 ? " Too steep for most school rovers." : ""}`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "c = \u221A(a\u00B2 + b\u00B2)"),
            React.createElement("br", null),
            "\u221A(",
            fmt(rise, 2),
            "\u00B2 + ",
            fmt(run, 2),
            "\u00B2) = ",
            React.createElement("b", null,
                fmt(L, 3),
                " m"),
            " \u00B7 tan\u207B\u00B9(",
            fmt(rise, 2),
            " \u00F7 ",
            fmt(run, 2),
            ") = ",
            React.createElement("b", null,
                fmt(a, 1),
                "\u00B0")) });
}
function SStep({ title }) {
    const [d, setD] = useState(65), [h, setH] = useState(20);
    const r = d / 2, hh = Math.min(h, r * 1.2), climb = hh < r;
    const x = climb ? Math.sqrt(r * r - (r - hh) ** 2) : null;
    return React.createElement(IntLayout, { title: title, picture: React.createElement(StepTriangle, { rmm: r, h: hh }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Wheel", value: d, onChange: (v) => { setD(v); setH((o) => Math.min(o, v / 2 * 1.2)); }, options: opts([65, 100], (x2) => `${x2} mm`) }),
            React.createElement(BigSlider, { label: "Step", value: hh, min: 0, max: Math.round(r * 1.2), step: 0.5, unit: " mm", dp: 1, onChange: setH })), caption: climb ? `The step edge is ${fmt(x, 1)} mm ahead of the axle. The wheel can roll up.` : "The step is as high as the axle. One wheel can't climb it alone: the rocker-bogie pushes it over.", math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "x = \u221A(r\u00B2 \u2212 (r \u2212 h)\u00B2)"),
            React.createElement("br", null),
            climb ? React.createElement(React.Fragment, null,
                "\u221A(",
                fmt(r, 1),
                "\u00B2 \u2212 ",
                fmt(r - hh, 1),
                "\u00B2) = ",
                React.createElement("b", null,
                    fmt(x, 1),
                    " mm")) : "h ≥ r: no triangle, the wheel hits the side of the step") });
}
function STurn({ title }) {
    const [track, setTrack] = useState(200), [wb, setWb] = useState(240);
    const p = P({ track, wb });
    const Rc = Math.hypot(track / 2, wb / 2), Rm = track / 2;
    return React.createElement(IntLayout, { title: title, picture: React.createElement(TurnTopView, { p: p }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Track", value: track, onChange: setTrack, options: opts([150, 200, 300], (x) => `${x} mm`) }),
            React.createElement(Pills, { label: "Wheelbase", value: wb, onChange: setWb, options: opts([200, 240, 360], (x) => `${x} mm`) })), caption: `In a 90° spin, corner wheels travel ${fmt(Math.PI / 2 * Rc, 0)} mm but middle wheels only ${fmt(Math.PI / 2 * Rm, 0)} mm. The corners must skid.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "R corner = \u221A((track \u00F7 2)\u00B2 + (wheelbase \u00F7 2)\u00B2)"),
            React.createElement("br", null),
            "\u221A(",
            fmt(track / 2, 0),
            "\u00B2 + ",
            fmt(wb / 2, 0),
            "\u00B2) = ",
            React.createElement("b", null,
                fmt(Rc, 0),
                " mm")) });
}
function SNav({ title }) {
    const [dx, setDx] = useState(3), [dy, setDy] = useState(4);
    const d = Math.hypot(dx, dy), head = deg(Math.atan2(dy, dx));
    return React.createElement(IntLayout, { title: title, picture: React.createElement(NavGrid, { dx: dx, dy: dy }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "East", value: dx, onChange: setDx, options: opts([2, 3, 4, 6], (x) => `${x} m`) }),
            React.createElement(Pills, { label: "North", value: dy, onChange: setDy, options: opts([1.5, 4, 6], (x) => `${x} m`) })), caption: `Straight line: ${fmt(d, 2)} m at ${fmt(head, 0)}° instead of ${fmt(dx + dy, 1)} m. That takes ${fmtTime(d / 0.3)} at 0.3 m/s.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "distance = \u221A(east\u00B2 + north\u00B2) \u00B7 heading = tan\u207B\u00B9(north \u00F7 east)"),
            React.createElement("br", null),
            "\u221A(",
            fmt(dx, 1),
            "\u00B2 + ",
            fmt(dy, 1),
            "\u00B2) = ",
            React.createElement("b", null,
                fmt(d, 2),
                " m")) });
}
function STip({ title }) {
    const [side, setSide] = useState(30), [hcg, setHcg] = useState(80);
    const p = P({ hcg }), c = compute(p);
    const tips = side > c.tipSide;
    return React.createElement(IntLayout, { title: title, picture: React.createElement(TipView, { p: p, side: side }), controls: React.createElement(React.Fragment, null,
            React.createElement(BigSlider, { label: "Side slope", value: side, min: 0, max: 75, step: 1, unit: "\u00B0", onChange: setSide }),
            React.createElement(Pills, { label: "Center of gravity", value: hcg, onChange: setHcg, options: [{ value: 50, label: "Low" }, { value: 80, label: "Middle" }, { value: 140, label: "High" }] })), caption: tips ? `Over! This rover tips at ${fmt(c.tipSide, 0)}°. Lower the battery to make it more stable.` : `Stable. This rover would tip at ${fmt(c.tipSide, 0)}°.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "\u03B8 tip = tan\u207B\u00B9((track \u00F7 2) \u00F7 CG height)"),
            React.createElement("br", null),
            "tan\u207B\u00B9(100 \u00F7 ",
            hcg,
            ") = ",
            React.createElement("b", null,
                fmt(c.tipSide, 1),
                "\u00B0")) });
}
function SEncoder({ title }) {
    const [tpr, setTpr] = useState(20), [ticks, setTicks] = useState(150);
    const turns = ticks / tpr, dist = turns * Math.PI * 0.065;
    return React.createElement(IntLayout, { title: title, picture: React.createElement(EncoderDisk, { n: tpr }), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Slots per turn", value: tpr, onChange: setTpr, options: opts([8, 20, 40], (x) => `${x}`) }),
            React.createElement(BigSlider, { label: "Ticks counted", value: ticks, min: 0, max: 400, step: 5, onChange: setTicks })), caption: `${ticks} ticks ÷ ${tpr} = ${fmt(turns, 2)} turns, so the rover drove ${fmt(dist, 2)} m.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "distance = (ticks \u00F7 ticks per turn) \u00D7 \u03C0 \u00D7 d"),
            React.createElement("br", null),
            React.createElement("code", null, "return (ticks / (float)TICKS_PER_TURN) * PI * WHEEL_DIAMETER_M;")) });
}
function SSignal({ title }) {
    const [t, setT] = useState(1), [run, setRun] = useState(0), [arrived, setArrived] = useState(false);
    const tg = TARGETS[t], oneWay = tg.km / 299792;
    const real = oneWay < 6;
    const dur = real ? oneWay : 6;
    useEffect(() => {
        if (!run)
            return undefined;
        setArrived(false);
        const id = setTimeout(() => setArrived(true), dur * 1000);
        return () => clearTimeout(id);
    }, [run, dur]);
    const blind = 0.3 * oneWay * 2;
    return React.createElement(IntLayout, { title: title, picture: React.createElement("svg", { viewBox: "0 0 1000 320", className: "fig-svg", role: "img", "aria-label": `Signal to ${tg.name} takes ${fmtTime(oneWay)}` },
            React.createElement("line", { x1: "150", y1: "160", x2: "850", y2: "160", stroke: "var(--muted)", strokeWidth: "4", strokeDasharray: "14 12" }),
            React.createElement("circle", { cx: "110", cy: "160", r: "70", fill: "#2f78d1" }),
            React.createElement("circle", { cx: "90", cy: "140", r: "20", fill: "#7fb6ff", opacity: ".6" }),
            React.createElement("circle", { cx: "890", cy: "160", r: t === 0 ? 45 : 55, fill: t === 0 ? "#b9b9c4" : "#c8552a" }),
            React.createElement("text", { x: "110", y: "280", textAnchor: "middle", className: "svg-strong", fill: "var(--ink)", style: { fontSize: 30 } }, "Earth"),
            React.createElement("text", { x: "890", y: "280", textAnchor: "middle", className: "svg-strong", fill: "var(--ink)", style: { fontSize: 30 } }, tg.name),
            run > 0 && React.createElement("circle", { key: run, className: "pulse", cx: "180", cy: "160", r: "16", fill: "var(--accent)", style: { "--dur": `${dur}s` } }),
            React.createElement("text", { x: "500", y: "110", textAnchor: "middle", className: "svg-strong", fill: "var(--ink)", style: { fontSize: 40 } }, fmtTime(oneWay)),
            !real && React.createElement("text", { x: "500", y: "230", textAnchor: "middle", className: "svg-label", fill: "var(--muted)", style: { fontSize: 22 } }, "animation sped up")), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Send to", value: t, onChange: (v) => { setT(v); setRun(0); setArrived(false); }, options: TARGETS.map((x, i) => ({ value: i, label: x.name })) }),
            React.createElement(Pill, { on: run > 0 && !arrived, onClick: () => setRun((r) => r + 1) }, "Send STOP")), caption: arrived ? `STOP arrived after ${fmtTime(oneWay)}. Until you see it stop, the rover has driven ${fmt(blind, blind < 10 ? 1 : 0)} m.` : run ? "The STOP command is on its way…" : `A command to ${tg.name.split(",")[0]} takes ${fmtTime(oneWay)} to arrive.`, math: React.createElement(React.Fragment, null,
            React.createElement("b", null, "t = distance \u00F7 speed of light"),
            React.createElement("br", null),
            fmt(tg.km, 0),
            " km \u00F7 299,792 km/s = ",
            React.createElement("b", null, fmtTime(oneWay))) });
}
function SDesign({ title }) {
    const [slope, setSlope] = useState(20), [m, setM] = useState(2);
    const p = P({ slope, m }), c = compute(p);
    const pass = c.speedOk && c.torqueOk;
    return React.createElement(IntLayout, { title: title, picture: React.createElement("div", { className: "pic-row" },
            React.createElement(RoverScene, { p: p }),
            React.createElement("ul", { className: "s-legend" },
                React.createElement("li", { style: { "--c": c.speedOk ? "var(--good)" : "var(--bad)" } },
                    React.createElement("i", null),
                    "Wheel speed",
                    React.createElement("b", null,
                        fmt(c.rpmDesign, 0),
                        " rpm")),
                React.createElement("li", { style: { "--c": c.torqueOk ? "var(--good)" : "var(--bad)" } },
                    React.createElement("i", null),
                    "Torque",
                    React.createElement("b", null,
                        fmt(c.tqDesign / NM_PER_KGCM, 2),
                        " kg\u00B7cm")),
                React.createElement("li", { style: { "--c": "var(--primary)" } },
                    React.createElement("i", null),
                    "Run time",
                    React.createElement("b", null,
                        fmt(c.runMin, 0),
                        " min")),
                React.createElement("li", { style: { "--c": "var(--primary)" } },
                    React.createElement("i", null),
                    "Tips at",
                    React.createElement("b", null,
                        fmt(c.tipSide, 0),
                        "\u00B0")))), controls: React.createElement(React.Fragment, null,
            React.createElement(Pills, { label: "Slope", value: slope, onChange: setSlope, options: opts([10, 20, 30], (x) => `${x}°`) }),
            React.createElement(Pills, { label: "Mass", value: m, onChange: setM, options: opts([1, 2, 4], (x) => `${x} kg`) })), caption: pass ? `Passes: the motor gives ${fmt(c.wheelRpm, 0)} rpm and ${fmt(c.wheelTqKgcm, 2)} kg·cm per wheel.` : `Fails: the motor gives only ${fmt(c.wheelTqKgcm, 2)} kg·cm per wheel, but needs ${fmt(c.tqDesign / NM_PER_KGCM, 2)}.`, math: null });
}
const INT_COMPONENTS = { rpm: SRpm, forces: SForces, torque: STorque, gears: SGears, battery: SBattery, ramp: SRamp, step: SStep, turn: STurn, nav: SNav, tip: STip, encoder: SEncoder, signal: SSignal, design: SDesign };

export default function RoverMathSim({ simKey = "rpm" }) {
  const Comp = INT_COMPONENTS[simKey] || SRpm;
  const title = ROVER_TITLES[simKey] || ROVER_TITLES.rpm;
  return (
    <div className="sp-rover-sim">
      <Comp title={title} />
    </div>
  );
}
