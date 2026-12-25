import { useEffect, useState } from "react";
import { OrbitDesignerSim, EclipsePowerSim, LinkBudgetSim } from "./OrbitSims";

export type SatKitLabId =
  | "orbit"
  | "power"
  | "link"
  | "rocket"
  | "eo"
  | "thermal"
  | "attitude"
  | "data"
  | "circuit2";

export const SATKIT_LABS: { id: SatKitLabId; title: string; blurb: string }[] = [
  { id: "orbit", title: "Orbit Lab", blurb: "Change altitude and watch speed, period and eclipses change." },
  { id: "power", title: "Power Lab", blurb: "Size solar arrays and battery capacity for eclipse survival." },
  { id: "link", title: "Radio Link Lab", blurb: "Move the satellite away and watch the signal fade in decibels." },
  { id: "rocket", title: "Rocket Lab", blurb: "Load propellant, add a second stage, and hit 9,400 m/s for LEO." },
  { id: "eo", title: "Earth Observation Lab", blurb: "Swap RGB/NIR/NDVI spectral bands and compute pixel ground size." },
  { id: "thermal", title: "Thermal Lab", blurb: "Compare coatings and see equilibrium temperature in sunlight." },
  { id: "attitude", title: "Attitude Lab", blurb: "Spin a reaction wheel and watch the satellite turn the opposite way." },
  { id: "data", title: "Data Lab", blurb: "Convert megapixel images into bits and fit them in one ground pass." },
  { id: "circuit2", title: "Circuit Lab 2", blurb: "Protect an LED with a series resistor and tune a voltage divider." },
];

const fmt = (n: number, d = 1) => Number(n.toFixed(d)).toLocaleString("en-US");

const EO_PALETTE: Record<string, { rgb: [number, number, number]; nir: number; label: string }> = {
  veg: { rgb: [0.06, 0.12, 0.05], nir: 0.5, label: "Healthy crops" },
  dry: { rgb: [0.14, 0.15, 0.08], nir: 0.3, label: "Stressed crops" },
  sand: { rgb: [0.3, 0.26, 0.2], nir: 0.38, label: "Desert sand" },
  water: { rgb: [0.04, 0.06, 0.1], nir: 0.02, label: "Water" },
  city: { rgb: [0.18, 0.18, 0.19], nir: 0.22, label: "Buildings" },
};
const EO_GRID = ["ssssddvv", "ssvvvvvv", "scvvdvvw", "cccvvvww", "ccsssvww", "csssssww"];
const eoKey = (ch: string) => ({ s: "sand", d: "dry", v: "veg", w: "water", c: "city" })[ch] ?? "sand";

const ndviColor = (val: number) => {
  const t = Math.max(0, Math.min(1, (val + 0.3) / 1.1));
  return t < 0.5
    ? `rgb(${Math.round(150 + 90 * t * 2)},${Math.round(90 + 130 * t * 2)},60)`
    : `rgb(${Math.round(240 - 200 * (t - 0.5) * 2)},${Math.round(220 - 60 * (t - 0.5) * 2)},${Math.round(60 - 20 * (t - 0.5) * 2)})`;
};

const COATINGS = [
  { id: "black", name: "Black paint", alpha: 0.95, eps: 0.9, hex: "#222" },
  { id: "white", name: "White paint", alpha: 0.2, eps: 0.9, hex: "#f4f4f4" },
  { id: "cells", name: "Solar cells", alpha: 0.9, eps: 0.85, hex: "#2f4fd8" },
  { id: "gold", name: "Gold foil", alpha: 0.3, eps: 0.05, hex: "#d9a92b" },
  { id: "alu", name: "Bare aluminium", alpha: 0.15, eps: 0.05, hex: "#b8bcc6" },
];

function eqTempK(alpha: number, eps: number) {
  return Math.pow((alpha * 1361) / (2 * eps * 5.67e-8), 0.25);
}

function LabSlider({
  label,
  value,
  min,
  max,
  step = 1,
  show,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  show: string;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5 rounded-2xl bg-[var(--orbit-card-high)] p-3.5">
      <div className="flex justify-between text-xs">
        <span className="font-semibold text-[var(--orbit-ink)]">{label}</span>
        <span className="font-mono font-bold text-[var(--orbit-primary)]">{show}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--orbit-primary)]"
      />
    </label>
  );
}

export function OrbitGamesLabNineLabs({ fixedLab }: { fixedLab?: SatKitLabId } = {}) {
  const [internalLab, setInternalLab] = useState<SatKitLabId>(fixedLab ?? "orbit");
  const lab = fixedLab ?? internalLab;

  // Rocket
  const [ve, setVe] = useState(3000);
  const [m0, setM0] = useState(100);
  const [mf, setMf] = useState(25);
  const [twoStage, setTwoStage] = useState(false);

  // EO
  const [band, setBand] = useState<"rgb" | "nir" | "ndvi">("rgb");
  const [pixel, setPixel] = useState<[number, number]>([4, 2]);
  const [eoAlt, setEoAlt] = useState(550);
  const [focal, setFocal] = useState(580);

  // Thermal
  const [coatingId, setCoatingId] = useState("black");

  // Attitude
  const [wheelRpm, setWheelRpm] = useState(1000);
  const [iWheel, setIWheel] = useState(2);
  const [iSat, setISat] = useState(3);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (lab !== "attitude") return;
    const id = setInterval(() => setTick((t) => t + 0.04), 40);
    return () => clearInterval(id);
  }, [lab]);

  // Data
  const [resPx, setResPx] = useState(2048);
  const [bits, setBits] = useState(10);
  const [bands, setBands] = useState(3);
  const [comp, setComp] = useState(1);
  const [downMbps, setDownMbps] = useState(2);
  const [passMin, setPassMin] = useState(8);

  // Circuit 2
  const [c2Tab, setC2Tab] = useState<"led" | "div">("led");
  const [vSup, setVSup] = useState(5);
  const [vLed, setVLed] = useState(2);
  const [rLed, setRLed] = useState(220);
  const [vIn, setVIn] = useState(9);
  const [rDiv1, setRDiv1] = useState(4700);
  const [rDiv2, setRDiv2] = useState(3300);

  const curLab = SATKIT_LABS.find((l) => l.id === lab)!;

  return (
    <div className="flex flex-col gap-5">
      {!fixedLab && (
        <div className="flex flex-wrap gap-1.5">
          {SATKIT_LABS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setInternalLab(l.id)}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                lab === l.id
                  ? "bg-[var(--orbit-secondary)] text-white"
                  : "bg-[var(--orbit-card)] text-[var(--orbit-ink)] hover:bg-[var(--orbit-card-high)]"
              }`}
            >
              {l.title}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-5 sm:p-6">
        <div>
          <h3 className="font-display text-xl font-extrabold text-[var(--orbit-ink)]">{curLab.title}</h3>
          <p className="text-xs text-[var(--orbit-muted)]">{curLab.blurb}</p>
        </div>

        {lab === "orbit" && <OrbitDesignerSim tier="explore" onGoalChange={() => {}} />}
        {lab === "power" && <EclipsePowerSim tier="explore" onGoalChange={() => {}} />}
        {lab === "link" && <LinkBudgetSim tier="explore" onGoalChange={() => {}} />}

        {lab === "rocket" && (() => {
          const dv1 = ve * Math.log(m0 / mf);
          const prop = m0 - mf;
          const p = m0 - prop * 0.6;
          const drop = mf * 0.4;
          const dv2 = ve * Math.log(m0 / p) + ve * Math.log((p - drop) / (mf - drop));
          const dv = twoStage ? dv2 : dv1;
          const frac = 1 - mf / m0;
          return (
            <div className="flex flex-col gap-4">
              <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                <svg viewBox="0 0 400 220" className="h-auto w-full text-[var(--orbit-ink)]">
                  <g transform="translate(110 15)">
                    <path d="M0 0 L-22 34 H22 Z" fill="#e9ddfa" stroke="var(--orbit-primary)" />
                    <rect x={-22} y={34} width={44} height={122} fill="#f4f4fb" stroke="var(--orbit-primary)" />
                    <rect x={-18} y={34 + 122 * (1 - frac) + 2} width={36} height={Math.max(2, 122 * frac - 4)} fill="#ff9a52" opacity={0.85} />
                    {twoStage && <path d="M-24 85 H24" stroke="var(--orbit-primary)" strokeWidth={2} strokeDasharray="4 3" />}
                    <path d="M-22 156 L-34 172 H-22 Z M22 156 L34 172 H22 Z" fill="var(--orbit-primary)" />
                    <path d="M-12 156 H12 L8 164 H-8 Z" fill="#3b2a52" />
                    <path d="M-8 164 Q0 198 8 164 Z" fill="#ffcf4a" />
                  </g>
                  <g fontSize={12} fill="currentColor">
                    <text x={170} y={55}>Propellant: {m0 - mf} t</text>
                    <text x={170} y={78}>Lift-off mass m₀: {m0} t</text>
                    <text x={170} y={101}>Dry mass m₁: {mf} t</text>
                    <text x={170} y={124}>Mass ratio: {(m0 / mf).toFixed(2)}</text>
                    <text x={170} y={152} fontWeight="bold" fill="var(--orbit-primary)">Δv: {Math.round(dv).toLocaleString()} / 9,400 m/s</text>
                  </g>
                </svg>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setTwoStage(false)} className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold ${!twoStage ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>1 Stage</button>
                <button type="button" onClick={() => setTwoStage(true)} className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold ${twoStage ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>2 Stages</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <LabSlider label="Exhaust velocity" value={ve} min={2000} max={4500} step={100} show={`${ve} m/s`} onChange={setVe} />
                <LabSlider label="Lift-off mass m₀" value={m0} min={40} max={200} step={5} show={`${m0} t`} onChange={(x) => setM0(Math.max(mf + 10, x))} />
                <LabSlider label="Empty mass m₁" value={mf} min={5} max={40} step={1} show={`${mf} t`} onChange={(x) => setMf(Math.min(m0 - 10, x))} />
              </div>
            </div>
          );
        })()}

        {lab === "eo" && (() => {
          const px = EO_PALETTE[eoKey(EO_GRID[pixel[1]][pixel[0]])];
          const ndvi = (px.nir - px.rgb[0]) / (px.nir + px.rgb[0]);
          const gsd = (eoAlt * 1000 * 5.5e-6) / (focal / 1000);
          return (
            <div className="flex flex-col gap-4">
              <div className="flex gap-1.5">
                {([["rgb", "True colour"], ["nir", "Near-infrared"], ["ndvi", "NDVI"]] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setBand(k)} className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold ${band === k ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>{lbl}</button>
                ))}
              </div>
              <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                <svg viewBox="0 0 400 300" className="mx-auto max-h-60 w-full">
                  {EO_GRID.flatMap((row, r) =>
                    [...row].map((ch, c) => {
                      const info = EO_PALETTE[eoKey(ch)];
                      const fill =
                        band === "rgb"
                          ? `rgb(${Math.round(Math.min(1, info.rgb[0] / 0.35) * 255)},${Math.round(Math.min(1, info.rgb[1] / 0.35) * 255)},${Math.round(Math.min(1, info.rgb[2] / 0.35) * 255)})`
                          : band === "nir"
                            ? `rgb(${Math.round(Math.min(1, info.nir / 0.55) * 255)},${Math.round(Math.min(1, info.nir / 0.55) * 255)},${Math.round(Math.min(1, info.nir / 0.55) * 255)})`
                            : ndviColor((info.nir - info.rgb[0]) / (info.nir + info.rgb[0]));
                      const sel = pixel[0] === c && pixel[1] === r;
                      return (
                        <rect
                          key={`${c}-${r}`}
                          x={c * 50}
                          y={r * 50}
                          width={50}
                          height={50}
                          fill={fill}
                          stroke={sel ? "#ff3d7f" : "rgba(0,0,0,.08)"}
                          strokeWidth={sel ? 4 : 1}
                          onClick={() => setPixel([c, r])}
                          style={{ cursor: "pointer" }}
                        />
                      );
                    }),
                  )}
                </svg>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3.5 text-xs">
                  <div className="font-bold">Selected pixel: {px.label}</div>
                  <div className="mt-1 font-mono text-[var(--orbit-primary)]">NDVI = {ndvi.toFixed(2)}</div>
                </div>
                <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3.5 text-xs">
                  <div className="font-bold">Ground Sample Distance (GSD)</div>
                  <div className="mt-1 font-mono text-[var(--orbit-primary)]">{gsd.toFixed(2)} m / pixel</div>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <LabSlider label="Altitude" value={eoAlt} min={300} max={800} step={10} show={`${eoAlt} km`} onChange={setEoAlt} />
                <LabSlider label="Focal length" value={focal} min={200} max={1000} step={20} show={`${focal} mm`} onChange={setFocal} />
              </div>
            </div>
          );
        })()}

        {lab === "thermal" && (() => {
          const c = COATINGS.find((x) => x.id === coatingId) ?? COATINGS[0];
          const k = eqTempK(c.alpha, c.eps);
          const degC = k - 273.15;
          const fillH = 136 * Math.max(0.03, Math.min(1, (degC + 150) / 300));
          return (
            <div className="flex flex-col gap-4">
              <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                <svg viewBox="0 0 400 200" className="h-auto w-full text-[var(--orbit-ink)]">
                  <circle cx={34} cy={100} r={22} fill="#ffcf4a" />
                  {[0, 1, 2, 3, 4].map((i) => (
                    <path key={i} d={`M64 ${60 + i * 20} H150`} stroke="#ffcf4a" strokeWidth={2} strokeDasharray="6 6" opacity={0.3 + 0.7 * c.alpha} />
                  ))}
                  <rect x={160} y={40} width={18} height={120} fill={c.hex} stroke="var(--orbit-primary)" />
                  {[0, 1, 2].map((i) => (
                    <path key={i} d={`M185 ${70 + i * 30} q 20 -8 40 0`} stroke="#ff6b4a" strokeWidth={2} fill="none" opacity={0.2 + 0.8 * c.eps} />
                  ))}
                  <rect x={300} y={30} width={22} height={140} rx={11} fill="#1b1e3a" />
                  <rect x={304} y={30 + 136 - fillH} width={14} height={fillH} rx={7} fill={degC > 0 ? "#ff6b4a" : "#4ab0ff"} />
                  <text x={332} y={104} fontSize={15} fontWeight="bold" fill="currentColor">{fmt(degC)} °C</text>
                  <text x={332} y={122} fontSize={11} fill="currentColor">{fmt(k)} K</text>
                  <text x={64} y={186} fontSize={11} fill="currentColor">α {c.alpha} absorbs · ε {c.eps} radiates</text>
                </svg>
              </div>
              <div className="flex flex-wrap gap-2">
                {COATINGS.map((item) => (
                  <button key={item.id} type="button" onClick={() => setCoatingId(item.id)} className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold ${coatingId === item.id ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {lab === "attitude" && (() => {
          const iW = iWheel / 10000;
          const iS = iSat / 100;
          const satDegS = ((iW * wheelRpm * 2 * Math.PI) / 60 / iS) * (180 / Math.PI);
          const wheelAngle = wheelRpm * 0.25 * tick;
          const satAngle = -satDegS * tick;
          return (
            <div className="flex flex-col gap-4">
              <div className="rounded-[1.6rem] bg-[#0d1030] p-4">
                <svg viewBox="0 0 400 220" className="h-auto w-full">
                  <g transform={`translate(200 110) rotate(${satAngle})`}>
                    <rect x={-120} y={-14} width={60} height={28} fill="#2f4fd8" stroke="#7d97ff" />
                    <rect x={60} y={-14} width={60} height={28} fill="#2f4fd8" stroke="#7d97ff" />
                    <rect x={-50} y={-50} width={100} height={100} rx={8} fill="#e2b24a" stroke="#7a5a12" />
                    <g transform={`rotate(${wheelAngle})`}>
                      <circle r={30} fill="#3b2a52" stroke="#c8a8ee" strokeWidth={3} />
                      {[0, 60, 120].map((a) => (
                        <path key={a} d="M-28 0 H28" stroke="#c8a8ee" strokeWidth={2} transform={`rotate(${a})`} />
                      ))}
                    </g>
                    <path d="M0 -50 V-70" stroke="#ff3d7f" strokeWidth={3} />
                  </g>
                  <text x={14} y={204} fontSize={11} fill="#c8c8e0">
                    Satellite turn rate: {fmt(Math.abs(satDegS), 2)} °/s (opposite wheel)
                  </text>
                </svg>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <LabSlider label="Wheel speed" value={wheelRpm} min={-3000} max={3000} step={100} show={`${wheelRpm} rpm`} onChange={setWheelRpm} />
                <LabSlider label="Wheel inertia" value={iWheel} min={1} max={10} show={`${(iWheel / 1e4).toFixed(4)} kg·m²`} onChange={setIWheel} />
                <LabSlider label="Satellite inertia" value={iSat} min={1} max={10} show={`${(iSat / 100).toFixed(2)} kg·m²`} onChange={setISat} />
              </div>
            </div>
          );
        })()}

        {lab === "data" && (() => {
          const mb = (resPx * resPx * bits * bands) / 8 / 1e6 / comp;
          const passMb = (downMbps * passMin * 60) / 8;
          const count = Math.floor(passMb / mb);
          const blocks = Math.min(24, Math.max(0, count));
          return (
            <div className="flex flex-col gap-4">
              <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                <svg viewBox="0 0 400 135" className="h-auto w-full text-[var(--orbit-ink)]">
                  <text x={14} y={22} fontSize={12} fill="currentColor">One ground pass: {fmt(passMb, 0)} MB capacity</text>
                  <rect x={14} y={32} width={372} height={40} rx={8} fill="none" stroke="currentColor" opacity={0.35} />
                  {Array.from({ length: blocks }, (_, i) => (
                    <rect key={i} x={16 + i * ((368 * mb) / passMb)} y={34} width={Math.max(2, (368 * mb) / passMb - 2)} height={36} rx={4} fill="var(--orbit-primary)" opacity={0.85} />
                  ))}
                  <text x={14} y={102} fontSize={13} fontWeight="bold" fill="currentColor">
                    Each image: {fmt(mb)} MB · {count} whole images per pass
                  </text>
                </svg>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <LabSlider label="Sensor size" value={resPx} min={1024} max={4096} step={1024} show={`${resPx}² px`} onChange={setResPx} />
                <LabSlider label="Bit depth / bands" value={bits} min={8} max={16} step={2} show={`${bits}b × ${bands}`} onChange={setBits} />
                <LabSlider label="Compression" value={comp} min={1} max={8} step={1} show={`${comp}:1`} onChange={setComp} />
                <LabSlider label="Downlink" value={downMbps} min={1} max={10} step={1} show={`${downMbps} Mbps`} onChange={setDownMbps} />
                <LabSlider label="Pass duration" value={passMin} min={4} max={12} step={1} show={`${passMin} min`} onChange={setPassMin} />
                <LabSlider label="Spectral bands" value={bands} min={1} max={6} step={1} show={`${bands} bands`} onChange={setBands} />
              </div>
            </div>
          );
        })()}

        {lab === "circuit2" && (() => {
          const ledMa = (Math.max(0, vSup - vLed) / rLed) * 1000;
          const burnt = ledMa > 30;
          const vOut = (vIn * rDiv2) / (rDiv1 + rDiv2);
          return (
            <div className="flex flex-col gap-4">
              <div className="flex gap-1.5">
                <button type="button" onClick={() => setC2Tab("led")} className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold ${c2Tab === "led" ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>Protect an LED</button>
                <button type="button" onClick={() => setC2Tab("div")} className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold ${c2Tab === "div" ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)]"}`}>Voltage Divider</button>
              </div>
              {c2Tab === "led" ? (
                <>
                  <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                    <svg viewBox="0 0 400 185" className="h-auto w-full text-[var(--orbit-ink)]">
                      <path d="M60 35 H340 V145 H60 Z" fill="none" stroke="currentColor" strokeWidth={2.5} />
                      <rect x={40} y={70} width={40} height={50} rx={4} fill="#3b2a52" />
                      <text x={60} y={100} fontSize={12} fill="#fff" textAnchor="middle">{vSup}V</text>
                      <rect x={150} y={25} width={70} height={20} rx={8} fill="#e9d3a6" stroke="#7a5a12" />
                      <text x={185} y={19} fontSize={12} fill="currentColor" textAnchor="middle">R = {rLed} Ω</text>
                      <circle cx={300} cy={145} r={22 + 12 * Math.min(1, ledMa / 20)} fill={burnt ? "#555" : "#ff4a4a"} opacity={burnt ? 0.5 : 0.25} />
                      <path d="M288 133 L312 145 L288 157 Z M312 133 V157" fill={burnt ? "#555" : "#ff4a4a"} stroke="currentColor" />
                      <text x={200} y={100} fontSize={15} fontWeight="bold" fill={burnt ? "#e5484d" : "currentColor"} textAnchor="middle">
                        {burnt ? "Too much current! LED burnt (>30 mA)" : `LED current I = ${ledMa.toFixed(1)} mA`}
                      </text>
                    </svg>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <LabSlider label="Supply" value={vSup} min={3} max={12} step={1} show={`${vSup} V`} onChange={setVSup} />
                    <LabSlider label="LED Vf" value={vLed} min={1.8} max={3.3} step={0.1} show={`${vLed.toFixed(1)} V`} onChange={setVLed} />
                    <LabSlider label="Series resistor" value={rLed} min={47} max={1000} step={10} show={`${rLed} Ω`} onChange={setRLed} />
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4">
                    <svg viewBox="0 0 400 215" className="h-auto w-full text-[var(--orbit-ink)]">
                      <path d="M120 20 V195 M120 20 H200 V55 M200 105 V125 M200 175 V195 H120" stroke="currentColor" strokeWidth={2.5} fill="none" />
                      <rect x={185} y={55} width={30} height={50} rx={4} fill="#e9d3a6" stroke="#7a5a12" />
                      <text x={224} y={85} fontSize={12} fill="currentColor">R₁ {rDiv1} Ω</text>
                      <rect x={185} y={125} width={30} height={50} rx={4} fill="#e9d3a6" stroke="#7a5a12" />
                      <text x={224} y={155} fontSize={12} fill="currentColor">R₂ {rDiv2} Ω</text>
                      <path d="M200 115 H330" stroke="var(--orbit-primary)" strokeWidth={2.5} />
                      <circle cx={330} cy={115} r={5} fill="var(--orbit-primary)" />
                      <text x={250} y={103} fontSize={14} fontWeight="bold" fill="var(--orbit-primary)">V_out = {vOut.toFixed(2)} V</text>
                      <rect x={90} y={88} width={60} height={38} rx={4} fill="#3b2a52" />
                      <text x={120} y={112} fontSize={12} fill="#fff" textAnchor="middle">{vIn} V</text>
                    </svg>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <LabSlider label="V_in" value={vIn} min={3.3} max={12} step={0.5} show={`${vIn} V`} onChange={setVIn} />
                    <LabSlider label="R₁" value={rDiv1} min={1000} max={10000} step={100} show={`${rDiv1} Ω`} onChange={setRDiv1} />
                    <LabSlider label="R₂" value={rDiv2} min={1000} max={10000} step={100} show={`${rDiv2} Ω`} onChange={setRDiv2} />
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
