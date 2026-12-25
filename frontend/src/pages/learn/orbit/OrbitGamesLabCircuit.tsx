import { useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, RotateCcw, XCircle } from "lucide-react";

const BAND_COLORS = [
  { name: "black", hex: "#1b1b1b" },
  { name: "brown", hex: "#7a4a24" },
  { name: "red", hex: "#d0302b" },
  { name: "orange", hex: "#ef7d1a" },
  { name: "yellow", hex: "#f2c81e" },
  { name: "green", hex: "#2f9e4f" },
  { name: "blue", hex: "#2f5fd0" },
  { name: "violet", hex: "#7b3fb5" },
  { name: "grey", hex: "#8a8a8a" },
  { name: "white", hex: "#f4f4f4" },
];
const GOLD_TOL = { name: "gold (±5%)", hex: "#c9a443" };

const E12_VALUES = [
  100, 120, 150, 180, 220, 270, 330, 390, 470, 560, 680, 820,
  1000, 1200, 1500, 1800, 2200, 2700, 3300, 3900, 4700, 5600, 6800, 8200,
  10000, 22000, 47000, 100000,
];

function resistorDigits(ohms: number): [number, number, number] {
  const mult = Math.max(0, Math.floor(Math.log10(ohms)) - 1);
  const sig = Math.round(ohms / 10 ** mult);
  return [Math.floor(sig / 10) % 10, sig % 10, Math.min(9, mult)];
}

function fmtOhms(e: number): string {
  if (e >= 1e6) return `${+(e / 1e6).toPrecision(3)} MΩ`;
  if (e >= 1e3) return `${+(e / 1e3).toPrecision(3)} kΩ`;
  return `${+e.toPrecision(3)} Ω`;
}

function fmtAmps(a: number): string {
  if (a >= 1) return `${+a.toPrecision(3)} A`;
  return `${+(a * 1e3).toPrecision(3)} mA`;
}

function solveCircuit(mode: "series" | "parallel", v: number, r1: number, r2: number) {
  const r = mode === "series" ? r1 + r2 : (r1 * r2) / (r1 + r2);
  const i = v / r;
  return mode === "series"
    ? { r, i, i1: i, i2: i, v1: i * r1, v2: i * r2 }
    : { r, i, i1: v / r1, i2: v / r2, v1: v, v2: v };
}

const colX = (c: number) => 110 + (c - 1) * 18;
const rowY = { a: 132, b: 150, c: 168, d: 186, e: 204, f: 236, g: 254, h: 272, i: 290, j: 308 };
const railY = { tp: 70, tm: 88, bp: 334, bm: 352 };

function AxialResistor({ c1, c2, y, ohms, name, showValues }: { c1: number; c2: number; y: number; ohms: number; name: string; showValues: boolean }) {
  const s = colX(c1);
  const o = colX(c2);
  const l = (s + o) / 2;
  const w = 64;
  const h = 18;
  const [b0, b1, b2] = resistorDigits(ohms);
  const bands = [BAND_COLORS[b0].hex, BAND_COLORS[b1].hex, BAND_COLORS[b2].hex, GOLD_TOL.hex];

  return (
    <g>
      <path d={`M${s} ${y} v-8 H${l - w / 2} M${o} ${y} v-8 H${l + w / 2}`} stroke="#b9bcc4" strokeWidth={2.6} fill="none" strokeLinecap="round" />
      <path d={`M${s} ${y} v-8 H${l - w / 2} M${o} ${y} v-8 H${l + w / 2}`} stroke="#eef0f4" strokeWidth={0.9} fill="none" strokeLinecap="round" />
      <g transform={`translate(${l - w / 2} ${y - 8 - h / 2})`}>
        <path d={`M6 0 H${w - 6} Q${w} 0 ${w} ${h / 2} Q${w} ${h} ${w - 6} ${h} H6 Q0 ${h} 0 ${h / 2} Q0 0 6 0 Z`} fill="url(#rbody)" stroke="#a8875a" strokeWidth={0.8} />
        {bands.map((hex, k) => (
          <rect key={k} x={k < 3 ? 13 + k * 9 : w - 15} y={0.6} width={5.5} height={h - 1.2} fill={hex} opacity={0.95} />
        ))}
        <path d={`M8 3 H${w - 8}`} stroke="#fff" strokeOpacity={0.45} strokeWidth={2} strokeLinecap="round" />
      </g>
      <text x={l} y={y - 8 - h / 2 - 6} textAnchor="middle" fontSize={12} fontWeight={700} fill="#3b2a52">
        {name}
        {showValues ? ` = ${fmtOhms(ohms)}` : ""}
      </text>
    </g>
  );
}

function JumperWire({ from, to, color, lift = 26 }: { from: [number, number]; to: [number, number]; color: string; lift?: number }) {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const d = `M${x1} ${y1} C${x1} ${Math.min(y1, y2) - lift} ${x2} ${Math.min(y1, y2) - lift} ${x2} ${y2}`;
  return (
    <g>
      <path d={d} stroke="rgba(0,0,0,.18)" strokeWidth={6} fill="none" transform="translate(1.5 2.5)" strokeLinecap="round" />
      <path d={d} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round" />
      <path d={d} stroke="#fff" strokeOpacity={0.35} strokeWidth={1.4} fill="none" strokeLinecap="round" transform="translate(-0.8 -0.8)" />
      {[from, to].map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={2.6} fill="#c9ccd3" stroke="#8d9099" strokeWidth={0.6} />
      ))}
    </g>
  );
}

function FlowDashes({ d, amps, maxAmps }: { d: string; amps: number; maxAmps: number }) {
  const dur = Math.max(0.35, 3.2 - 2.8 * Math.min(1, amps / maxAmps));
  return (
    <path
      d={d}
      className="orbit-flow"
      stroke="#ffd34d"
      strokeWidth={2.4}
      strokeDasharray="5 9"
      fill="none"
      strokeLinecap="round"
      style={{ animationDuration: `${dur}s` }}
    />
  );
}

function BreadboardSvg({ mode, v, r1, r2, showValues = true }: { mode: "series" | "parallel"; v: number; r1: number; r2: number; showValues?: boolean }) {
  const solved = solveCircuit(mode, v, r1, r2);
  const maxAmps = 0.12;
  const holes: ReactNode[] = [];
  for (let f = 1; f <= 30; f++) {
    for (const y of Object.values(rowY)) {
      holes.push(<rect key={`${f}-${y}`} x={colX(f) - 2.6} y={y - 2.6} width={5.2} height={5.2} rx={1} fill="#4b4b52" opacity={0.75} />);
    }
    if (f % 6 !== 0) {
      for (const y of Object.values(railY)) {
        holes.push(<rect key={`r${f}-${y}`} x={colX(f) - 2.6} y={y - 2.6} width={5.2} height={5.2} rx={1} fill="#4b4b52" opacity={0.75} />);
      }
    }
  }

  const mainPath =
    mode === "series"
      ? `M60 108 C60 70 ${colX(1)} 70 ${colX(1)} ${railY.tp} H${colX(4)} C${colX(4)} 104 ${colX(6)} 104 ${colX(6)} ${rowY.a} V${rowY.c - 8} H${colX(13)} V${rowY.e - 8} H${colX(20)} V${rowY.a} C${colX(20)} 62 ${colX(22)} 62 ${colX(22)} ${railY.tm} H${colX(1)} C${colX(1)} 104 30 92 30 108`
      : `M60 108 C60 70 ${colX(1)} 70 ${colX(1)} ${railY.tp} H${colX(4)} C${colX(4)} 104 ${colX(6)} 104 ${colX(6)} ${rowY.a}`;
  const retPath = `M${colX(17)} ${rowY.a} C${colX(17)} 62 ${colX(19)} 62 ${colX(19)} ${railY.tm} H${colX(1)} C${colX(1)} 104 30 92 30 108`;
  const branch1Path = `M${colX(6)} ${rowY.a} V${rowY.b - 8} H${colX(17)} V${rowY.a}`;

  return (
    <svg viewBox="0 34 530 214" className="h-auto w-full" role="img" aria-label="Interactive breadboard circuit">
      <defs>
        <linearGradient id="board" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbfaf6" />
          <stop offset="1" stopColor="#e9e6dc" />
        </linearGradient>
        <linearGradient id="rbody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1dcae" />
          <stop offset="0.55" stopColor="#dcbf86" />
          <stop offset="1" stopColor="#c2a066" />
        </linearGradient>
        <linearGradient id="bat" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1d1d22" />
          <stop offset="0.45" stopColor="#3a3a44" />
          <stop offset="1" stopColor="#141418" />
        </linearGradient>
        <style>{`.orbit-flow{animation:orbit-flow linear infinite}@keyframes orbit-flow{to{stroke-dashoffset:-28}}`}</style>
      </defs>
      <rect width={720} height={380} rx={18} fill="#d9d4ca" />
      <rect x={92} y={44} width={606} height={326} rx={10} fill="rgba(0,0,0,.18)" transform="translate(3 4)" />
      <rect x={92} y={44} width={606} height={326} rx={10} fill="url(#board)" stroke="#cfcabd" />
      <rect x={96} y={214} width={598} height={12} rx={3} fill="#dcd8cc" />
      {[
        [railY.tp - 12, "#d33"],
        [railY.tm + 12, "#2a5bd7"],
        [railY.bp - 12, "#d33"],
        [railY.bm + 12, "#2a5bd7"],
      ].map(([y, color], idx) => (
        <path key={idx} d={`M100 ${y} H690`} stroke={String(color)} strokeWidth={1.6} opacity={0.8} />
      ))}
      <text x={98} y={railY.tp + 4} fontSize={11} fill="#d33" fontWeight={700}>+</text>
      <text x={98} y={railY.tm + 4} fontSize={13} fill="#2a5bd7" fontWeight={700}>−</text>
      {holes}
      {[1, 5, 10, 15, 20, 25, 30].map((col) => (
        <text key={col} x={colX(col)} y={120} fontSize={8} textAnchor="middle" fill="#8b867a">{col}</text>
      ))}
      <g>
        <rect x={14} y={120} width={66} height={112} rx={8} fill="rgba(0,0,0,.2)" transform="translate(3 4)" />
        <rect x={14} y={120} width={66} height={112} rx={8} fill="url(#bat)" />
        <rect x={14} y={156} width={66} height={44} fill="#e2b13c" />
        <text x={47} y={186} textAnchor="middle" fontSize={20} fontWeight={800} fill="#1d1d22">{v}V</text>
        <rect x={26} y={108} width={14} height={14} rx={3} fill="#b9bcc4" />
        <rect x={53} y={108} width={14} height={14} rx={2} fill="#b9bcc4" />
        <text x={33} y={142} textAnchor="middle" fontSize={14} fill="#fff">−</text>
        <text x={60} y={142} textAnchor="middle" fontSize={14} fill="#fff">+</text>
      </g>
      <JumperWire from={[60, 108]} to={[colX(1), railY.tp]} color="#d8322c" lift={40} />
      <JumperWire from={[33, 108]} to={[colX(1), railY.tm]} color="#222" lift={50} />
      {mode === "series" ? (
        <>
          <JumperWire from={[colX(4), railY.tp]} to={[colX(6), rowY.a]} color="#d8322c" lift={-8} />
          <AxialResistor c1={6} c2={13} y={rowY.c} ohms={r1} name="R₁" showValues={showValues} />
          <AxialResistor c1={13} c2={20} y={rowY.e} ohms={r2} name="R₂" showValues={showValues} />
          <JumperWire from={[colX(20), rowY.a]} to={[colX(22), railY.tm]} color="#2b7de0" lift={46} />
          <FlowDashes d={mainPath} amps={solved.i} maxAmps={maxAmps} />
        </>
      ) : (
        <>
          <JumperWire from={[colX(4), railY.tp]} to={[colX(6), rowY.a]} color="#d8322c" lift={-8} />
          <AxialResistor c1={6} c2={17} y={rowY.b} ohms={r1} name="R₁" showValues={showValues} />
          <AxialResistor c1={6} c2={17} y={rowY.e} ohms={r2} name="R₂" showValues={showValues} />
          <JumperWire from={[colX(17), rowY.a]} to={[colX(19), railY.tm]} color="#2b7de0" lift={46} />
          <FlowDashes d={mainPath} amps={solved.i} maxAmps={maxAmps} />
          <FlowDashes d={branch1Path} amps={solved.i1} maxAmps={maxAmps} />
          <FlowDashes d={`M${colX(6)} ${rowY.a} V${rowY.e - 8} H${colX(17)} V${rowY.a}`} amps={solved.i2} maxAmps={maxAmps} />
          <FlowDashes d={retPath} amps={solved.i} maxAmps={maxAmps} />
        </>
      )}
    </svg>
  );
}

function SchematicSvg({ mode, v, r1, r2, showValues = true }: { mode: "series" | "parallel"; v: number; r1: number; r2: number; showValues?: boolean }) {
  const zig = (x: number, y: number, w = 70) => {
    const s = w / 6;
    let d = `M${x} ${y}`;
    for (let k = 0; k < 6; k++) d += ` L${x + s * (k + 0.5)} ${y + (k % 2 ? 9 : -9)}`;
    return `${d} L${x + w} ${y}`;
  };
  return (
    <svg viewBox="-26 -4 446 224" className="h-auto w-full text-[var(--orbit-ink)]" role="img" aria-label="Circuit schematic">
      <g stroke="currentColor" strokeWidth={2.4} fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d="M40 60 V95 M40 125 V160" />
        <path d="M22 95 H58 M30 105 H50 M22 115 H58 M30 125 H50" />
        {mode === "series" ? (
          <>
            <path d="M40 60 H120" />
            <path d={zig(120, 60)} />
            <path d="M190 60 H250" />
            <path d={zig(250, 60)} />
            <path d="M320 60 H380 V160 H40" />
          </>
        ) : (
          <>
            <path d="M40 60 H140 M140 30 V100 M140 30 H175 M140 100 H175" />
            <path d={zig(175, 30)} />
            <path d={zig(175, 100)} />
            <path d="M245 30 H280 M245 100 H280 M280 30 V100 M280 60 H380 V160 H40" />
          </>
        )}
      </g>
      <text x={14} y={112} fontSize={13} fontWeight={700} fill="currentColor" textAnchor="end">{v}V</text>
      {mode === "series" ? (
        <>
          <text x={155} y={42} textAnchor="middle" fontSize={13} fontWeight={700} fill="currentColor">R₁{showValues ? ` = ${fmtOhms(r1)}` : ""}</text>
          <text x={285} y={42} textAnchor="middle" fontSize={13} fontWeight={700} fill="currentColor">R₂{showValues ? ` = ${fmtOhms(r2)}` : ""}</text>
        </>
      ) : (
        <>
          <text x={210} y={16} textAnchor="middle" fontSize={13} fontWeight={700} fill="currentColor">R₁{showValues ? ` = ${fmtOhms(r1)}` : ""}</text>
          <text x={210} y={128} textAnchor="middle" fontSize={13} fontWeight={700} fill="currentColor">R₂{showValues ? ` = ${fmtOhms(r2)}` : ""}</text>
        </>
      )}
      <text x={60} y={50} fontSize={11} fill="currentColor" opacity={0.7}>+</text>
    </svg>
  );
}

function ResistorBandLegend({ ohms }: { ohms: number }) {
  const [b0, b1, b2] = resistorDigits(ohms);
  const bands = [BAND_COLORS[b0], BAND_COLORS[b1], BAND_COLORS[b2], GOLD_TOL];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      {bands.map((b, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <span className="size-3 rounded-sm ring-1 ring-black/15" style={{ background: b.hex }} />
          <span className="text-[var(--orbit-muted)]">{b.name}</span>
        </span>
      ))}
    </div>
  );
}

interface CircuitQ {
  id: string;
  mode: "series" | "parallel";
  v: number;
  r1: number;
  r2: number;
  ask: "r" | "i" | "i2";
  answer: number;
  unit: string;
  prompt: string;
}

function buildCircuitQuiz(seedKey: string): CircuitQ[] {
  let h = 2166136261;
  for (const ch of seedKey) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rng = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 1e6) / 1e6;
  };
  const pickR = () => [100, 150, 220, 330, 470, 680, 1000, 2200][Math.floor(rng() * 8)];
  const volts = [5, 6, 9, 12];
  const mk = (idx: number, mode: "series" | "parallel", ask: "r" | "i" | "i2"): CircuitQ => {
    const v = volts[Math.floor(rng() * volts.length)];
    const r1 = pickR();
    const r2 = pickR();
    const s = solveCircuit(mode, v, r1, r2);
    const ans = ask === "r" ? s.r : ask === "i" ? s.i * 1000 : s.i2 * 1000;
    const prompt =
      ask === "r"
        ? `What is the total equivalent resistance (${mode}) for R₁ = ${fmtOhms(r1)} and R₂ = ${fmtOhms(r2)}?`
        : ask === "i"
          ? `What total current (mA) leaves the ${v} V battery in this ${mode} circuit (R₁ = ${fmtOhms(r1)}, R₂ = ${fmtOhms(r2)})?`
          : `What current (mA) flows through R₂ (${fmtOhms(r2)}) across the ${v} V parallel rail?`;
    return { id: `cq-${idx}`, mode, v, r1, r2, ask, answer: ans, unit: ask === "r" ? "Ω" : "mA", prompt };
  };
  return [
    mk(0, "series", "r"),
    mk(1, "parallel", "r"),
    mk(2, "series", "i"),
    mk(3, "parallel", "i"),
    mk(4, "parallel", "i2"),
  ];
}

export function OrbitGamesLabCircuit({ seedKey }: { seedKey: string }) {
  const [subMode, setSubMode] = useState<"explore" | "quiz">("explore");
  const [mode, setMode] = useState<"series" | "parallel">("parallel");
  const [view, setView] = useState<"board" | "schematic">("board");
  const [r1, setR1] = useState(220);
  const [r2, setR2] = useState(330);
  const [v, setV] = useState(9);

  // Quiz state
  const [quizSalt, setQuizSalt] = useState(0);
  const questions = useMemo(() => buildCircuitQuiz(`${seedKey}:${quizSalt}`), [seedKey, quizSalt]);
  const [qIdx, setQIdx] = useState(0);
  const [guess, setGuess] = useState("");
  const [checked, setChecked] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);

  const solved = solveCircuit(mode, v, r1, r2);
  const currentQ = questions[qIdx];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-[2rem] bg-[var(--orbit-card)] p-1">
          {(["explore", "quiz"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSubMode(m);
                setQIdx(0);
                setGuess("");
                setChecked(null);
                setScore(0);
                setDone(false);
              }}
              className={`cursor-pointer rounded-[2rem] px-4 py-1.5 font-display text-xs font-bold capitalize ${
                subMode === m ? "bg-[var(--orbit-primary)] text-white" : "text-[var(--orbit-muted)]"
              }`}
            >
              {m === "explore" ? "Explore Breadboard" : "Test yourself (5 Qs)"}
            </button>
          ))}
        </div>
        {subMode === "explore" && (
          <div className="flex flex-wrap gap-2">
            <div className="flex gap-1 rounded-[2rem] bg-[var(--orbit-card)] p-1">
              {(["series", "parallel"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`cursor-pointer rounded-[2rem] px-3.5 py-1.5 text-xs font-bold capitalize ${
                    mode === m ? "bg-[var(--orbit-primary)] text-white" : "text-[var(--orbit-muted)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex gap-1 rounded-[2rem] bg-[var(--orbit-card)] p-1">
              {(["board", "schematic"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setView(m)}
                  className={`cursor-pointer rounded-[2rem] px-3.5 py-1.5 text-xs font-bold capitalize ${
                    view === m ? "bg-[var(--orbit-secondary)] text-white" : "text-[var(--orbit-muted)]"
                  }`}
                >
                  {m === "board" ? "Breadboard" : "Schematic"}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {subMode === "explore" ? (
        <div className="flex flex-col gap-5 rounded-[2rem] bg-[var(--orbit-card)] p-5 sm:p-6">
          <div className="overflow-hidden rounded-[1.6rem] bg-[var(--orbit-card-high)] p-2">
            {view === "board" ? (
              <BreadboardSvg mode={mode} v={v} r1={r1} r2={r2} />
            ) : (
              <div className="p-3">
                <SchematicSvg mode={mode} v={v} r1={r1} r2={r2} />
              </div>
            )}
          </div>
          {view === "board" && (
            <p className="-mt-2 text-xs text-[var(--orbit-muted)]">
              Yellow dashes show electron/current speed: faster dashes mean higher current.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "R₁", val: r1, set: setR1 },
              { label: "R₂", val: r2, set: setR2 },
            ].map((item) => (
              <label key={item.label} className="flex flex-col gap-1.5 rounded-2xl bg-[var(--orbit-card-high)] p-3.5 text-xs">
                <span className="font-bold text-[var(--orbit-ink)]">{item.label}</span>
                <select
                  value={item.val}
                  onChange={(e) => item.set(Number(e.target.value))}
                  className="orbit-input h-10 px-3 text-sm font-semibold"
                >
                  {E12_VALUES.map((val) => (
                    <option key={val} value={val}>
                      {fmtOhms(val)}
                    </option>
                  ))}
                </select>
                <ResistorBandLegend ohms={item.val} />
              </label>
            ))}

            <label className="flex flex-col gap-1.5 rounded-2xl bg-[var(--orbit-card-high)] p-3.5 text-xs">
              <span className="font-bold text-[var(--orbit-ink)]">Battery</span>
              <select
                value={v}
                onChange={(e) => setV(Number(e.target.value))}
                className="orbit-input h-10 px-3 text-sm font-semibold"
              >
                {[3, 5, 6, 9, 12].map((volt) => (
                  <option key={volt} value={volt}>
                    {volt} V
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-[var(--orbit-muted)]">Total supply rail voltage</span>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 rounded-2xl bg-[var(--orbit-card-high)] p-4">
              <span className="text-xs font-bold text-[var(--orbit-primary)]">
                {mode === "series" ? "Series Formula" : "Parallel Formula"}
              </span>
              <code className="font-mono text-xs text-[var(--orbit-ink)]">
                {mode === "series"
                  ? `R_eq = R₁ + R₂ = ${r1} + ${r2} = ${fmtOhms(solved.r)}`
                  : `R_eq = (${r1} × ${r2}) ÷ ${r1 + r2} = ${fmtOhms(solved.r)}`}
              </code>
              <p className="mt-1 text-xs text-[var(--orbit-muted)]">
                {mode === "series"
                  ? "One path: the same current flows through both resistors, and their resistances add up."
                  : "Two paths: each branch sees full battery voltage, so total resistance is smaller than either resistor."}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3">
                <div className="text-[var(--orbit-muted)]">Total resistance</div>
                <div className="mt-1 font-mono text-base font-extrabold text-[var(--orbit-ink)]">{fmtOhms(solved.r)}</div>
              </div>
              <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3">
                <div className="text-[var(--orbit-muted)]">Battery current</div>
                <div className="mt-1 font-mono text-base font-extrabold text-[var(--orbit-primary)]">{fmtAmps(solved.i)}</div>
              </div>
              <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3">
                <div className="text-[var(--orbit-muted)]">Through R₁</div>
                <div className="mt-1 font-mono text-sm font-bold text-[var(--orbit-ink)]">{fmtAmps(solved.i1)}</div>
              </div>
              <div className="rounded-2xl bg-[var(--orbit-card-high)] p-3">
                <div className="text-[var(--orbit-muted)]">Through R₂</div>
                <div className="mt-1 font-mono text-sm font-bold text-[var(--orbit-ink)]">{fmtAmps(solved.i2)}</div>
              </div>
            </div>
          </div>
        </div>
      ) : done ? (
        <div className="flex flex-col items-center gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-8 text-center">
          <CheckCircle2 className="size-12 text-[var(--orbit-success)]" />
          <h3 className="font-display text-2xl font-extrabold">Circuit Quiz Complete</h3>
          <p className="font-mono text-lg font-bold text-[var(--orbit-primary)]">
            {score} / {questions.length} correct
          </p>
          <button
            type="button"
            onClick={() => {
              setQuizSalt((s) => s + 1);
              setQIdx(0);
              setGuess("");
              setChecked(null);
              setScore(0);
              setDone(false);
            }}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
          >
            <RotateCcw className="size-4" /> New 5 Questions
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-5 rounded-[2rem] bg-[var(--orbit-card)] p-6">
          <div className="flex items-center justify-between text-xs font-bold text-[var(--orbit-muted)]">
            <span>Question {qIdx + 1} of {questions.length}</span>
            <span>Score: {score}</span>
          </div>
          <div className="overflow-hidden rounded-[1.6rem] bg-[var(--orbit-card-high)] p-2">
            <BreadboardSvg mode={currentQ.mode} v={currentQ.v} r1={currentQ.r1} r2={currentQ.r2} showValues={false} />
          </div>
          <h3 className="font-display text-lg font-extrabold text-[var(--orbit-ink)]">{currentQ.prompt}</h3>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="number"
              step="any"
              disabled={checked !== null}
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              placeholder={`Answer in ${currentQ.unit}`}
              className="orbit-input h-12 flex-1 px-4 font-mono text-base"
            />
            {checked === null ? (
              <button
                type="button"
                onClick={() => {
                  const n = Number(guess.trim());
                  const ok = Number.isFinite(n) && Math.abs(n - currentQ.answer) <= Math.max(0.05, Math.abs(currentQ.answer) * 0.03);
                  setChecked(ok);
                  if (ok) setScore((s) => s + 1);
                }}
                className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
              >
                Check
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (qIdx + 1 < questions.length) {
                    setQIdx((i) => i + 1);
                    setGuess("");
                    setChecked(null);
                  } else {
                    setDone(true);
                  }
                }}
                className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
              >
                {qIdx + 1 < questions.length ? "Next" : "See score"}
              </button>
            )}
          </div>
          {checked !== null && (
            <div className={`flex items-center gap-2 rounded-2xl p-4 text-sm font-bold ${checked ? "bg-[var(--orbit-success-soft)]" : "bg-[var(--orbit-error-soft)]"}`}>
              {checked ? <CheckCircle2 className="size-5 text-[var(--orbit-success)]" /> : <XCircle className="size-5 text-[var(--orbit-error)]" />}
              <span>
                {checked ? "Right!" : `Answer: ${+currentQ.answer.toPrecision(3)} ${currentQ.unit}`}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
