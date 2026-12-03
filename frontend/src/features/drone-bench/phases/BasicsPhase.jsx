import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Cpu, ShieldAlert, Zap } from "lucide-react";
import { KITS } from "../engine/kits.js";
import { EXP_DIR } from "../engine/quad.js";
import { droneLC } from "../engine/learn/drone.js";
import { LC_LEFT, LC_RIGHT } from "../engine/learn/learn.js";
import { DevKit } from "../components/LearnViews.jsx";

const SUB_TABS = [
  { id: "components", n: 1, title: "Subsystems & Pinout" },
  { id: "gotchas", n: 2, title: "Safety & Hazards" },
  { id: "flight_theory", n: 3, title: "Physics & Thrust" },
  { id: "kits", n: 4, title: "Airframe Architecture" },
];

const SAFETY_CHECKS = [
  {
    id: "strapping",
    q: "Why avoid GPIO0, GPIO2, GPIO5, GPIO12, and GPIO15 for motor PWM signals?",
    opts: [
      "Boot strapping pins glitch motors on reset or alter flash voltage",
      "They only support analog input",
      "They are hardwired to the USB bridge",
    ],
    ans: 0,
  },
  {
    id: "smoke",
    q: "What must always precede connecting a LiPo directly to a soldered quadcopter?",
    opts: [
      "Continuity check (OL across battery leads) and smoke-stopper power-up",
      "Arming the transmitter switches with propellers attached",
      "Running all four motors at 100% throttle",
    ],
    ans: 0,
  },
  {
    id: "adc",
    q: "Which ADC bank continues working on an ESP32 while Wi-Fi or ESP-NOW is active?",
    opts: ["ADC2 (GPIO0-27)", "ADC1 (GPIO32-39)", "UART0 (GPIO1/GPIO3)"],
    ans: 1,
  },
];

function QuadXDiagram() {
  const motors = [
    { id: "M4", pos: "Front Left", cx: 70, cy: 52, dir: EXP_DIR.M4 || "CW", col: "#F97316" },
    { id: "M2", pos: "Front Right", cx: 210, cy: 52, dir: EXP_DIR.M2 || "CCW", col: "#38BDF8" },
    { id: "M3", pos: "Rear Left", cx: 70, cy: 148, dir: EXP_DIR.M3 || "CCW", col: "#38BDF8" },
    { id: "M1", pos: "Rear Right", cx: 210, cy: 148, dir: EXP_DIR.M1 || "CW", col: "#F97316" },
  ];
  return (
    <div className="rounded-xl border border-border bg-background/70 p-4 flex flex-col items-center">
      <svg viewBox="0 0 280 190" className="w-full max-w-[300px] h-[175px]" role="img" aria-label="Quad-X motor order and spin direction">
        <line x1="70" y1="52" x2="210" y2="148" className="stroke-border" strokeWidth="6" strokeLinecap="round" />
        <line x1="210" y1="52" x2="70" y2="148" className="stroke-border" strokeWidth="6" strokeLinecap="round" />
        <rect x="118" y="80" width="44" height="40" rx="8" className="fill-card stroke-primary" strokeWidth="2" />
        <path d="M140 16 L130 34 L150 34 Z" className="fill-primary" />
        <text x="140" y="12" textAnchor="middle" className="fill-primary text-[10px] font-bold uppercase tracking-wider">
          Front
        </text>
        {motors.map((m) => (
          <g key={m.id}>
            <circle cx={m.cx} cy={m.cy} r="26" fill={m.col + "1A"} stroke={m.col} strokeWidth="2.2" />
            <text x={m.cx} y={m.cy + 2} textAnchor="middle" className="fill-foreground text-[12px] font-mono font-bold">
              {m.id}
            </text>
            <text x={m.cx} y={m.cy + 15} textAnchor="middle" fill={m.col} className="text-[9px] font-bold">
              {m.dir}
            </text>
          </g>
        ))}
      </svg>
      <div className="text-xs text-muted-foreground mt-1">
        Betaflight Quad-X Standard (Props In): CW opposite corners cancel CCW yaw torque.
      </div>
    </div>
  );
}

export default function BasicsPhase({ state, dispatch, onNextPhase }) {
  const b = state.basics || { completed: {}, quiz: {} };
  const completed = b.completed || {};
  const quiz = b.quiz || {};

  const [tab, setTab] = useState("components");
  const [selectedPin, setSelectedPin] = useState("21");
  const [kv, setKv] = useState(3700);
  const [cells, setCells] = useState(3);
  const [auw, setAuw] = useState(195);
  const [thrustPerMotor, setThrustPerMotor] = useState(145);

  const kit = state.kit || "aio";
  const lcDummy = useMemo(
    () =>
      droneLC({
        kit,
        kitName: KITS[kit].name,
        diy: kit !== "aio",
        pm: { M1: 4, M2: 33, M3: 32, M4: 25, vbat: 35, fromBench: false },
        l: { id: "f01", sk: "01_imu", real: false },
        source: "",
        mode: "code",
        store: {},
        save: () => {},
      }),
    [kit],
  );

  const markSubstep = (id, val = true) => {
    dispatch({
      type: "basics",
      patch: { completed: { ...completed, [id]: val } },
    });
  };

  const rpm = Math.round(kv * cells * 3.7);
  const totalThrust = thrustPerMotor * 4;
  const tw = auw > 0 ? totalThrust / auw : 0;
  const hoverPct = totalThrust > 0 ? Math.min(99, Math.round(Math.sqrt(auw / totalThrust) * 100)) : 99;

  const pinEntry = LC_LEFT.concat(LC_RIGHT).find((p) => String(p[0]) === String(selectedPin));
  const gotchaAllDone = SAFETY_CHECKS.every((item) => quiz[item.id] === item.ans);

  const handleQuizPick = (qid, idx) => {
    const nextQuiz = { ...quiz, [qid]: idx };
    const nextDone = { ...completed };
    if (SAFETY_CHECKS.every((item) => nextQuiz[item.id] === item.ans)) {
      nextDone.gotchas = true;
    }
    dispatch({
      type: "basics",
      patch: { quiz: nextQuiz, completed: nextDone },
    });
  };

  const handleSelectKit = (k) => {
    dispatch({ type: "kit", kit: k });
    markSubstep("kits", true);
  };

  const allDone = SUB_TABS.every((s) => !!completed[s.id]);

  return (
    <div className="space-y-6 text-foreground">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
          {SUB_TABS.map((s) => {
            const active = tab === s.id;
            const done = !!completed[s.id];
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setTab(s.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : done
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {done && <CheckCircle2 className="size-4" />}
                <span>
                  {s.n}. {s.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === "components" && (
        <div className="border-t border-border/60 pt-5 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
            <div className="space-y-1">
              <div className="text-xs font-bold uppercase tracking-wider text-primary">Module 1 of 4</div>
              <h2 className="text-2xl font-display font-bold text-foreground">
                Core Quadcopter Subsystems &amp; Pin Mapping
              </h2>
              <p className="text-sm text-muted-foreground max-w-3xl">
                Pair high-current battery propulsion with regulated 3.3 V / 5 V avionics. Inspect safe GPIO pins below before wiring.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                markSubstep("components", true);
                setTab("gotchas");
              }}
              className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold cursor-pointer"
            >
              {completed.components ? "Components Verified" : "Complete Components Review"}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-4">
              <div className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <Cpu className="size-4 text-primary" />
                  <span>ESP32-WROOM-32 Interactive DevKit</span>
                </div>
                <div className="db-lc">
                  <DevKit LC={lcDummy} sel={selectedPin} filter={null} onPick={(k) => setSelectedPin(String(k))} />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background/70 p-4 space-y-1.5">
                <div className="text-sm font-bold text-foreground">
                  Selected Pin: {pinEntry ? pinEntry[1] : `GPIO${selectedPin}`}
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Pin key <code className="px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-xs">{selectedPin}</code>{" "}
                  — check whether a pin is General I/O (safe for motor PWM), Input-Only (34-39, ideal for VBAT ADC1), Strapping (0, 2, 5, 12, 15 — avoid for ESCs), or UART0 USB Serial (1, 3).
                </p>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              <QuadXDiagram />

              <div className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-primary">
                  Quad-X Rotation Reference (Props In)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <tbody>
                      {Object.entries(EXP_DIR).map(([m, dir]) => (
                        <tr key={m} className="border-b border-border/60 last:border-b-0">
                          <td className="py-2.5 pr-4 font-mono font-bold text-foreground">{m}</td>
                          <td className="py-2.5 pr-4 text-muted-foreground">
                            {m === "M1" ? "Rear Right" : m === "M2" ? "Front Right" : m === "M3" ? "Rear Left" : "Front Left"}
                          </td>
                          <td className="py-2.5 text-right font-mono font-bold text-primary">{dir}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "gotchas" && (
        <div className="max-w-4xl mx-auto border-t border-border/60 pt-5 space-y-6">
          <div className="space-y-1 border-b border-border/60 pb-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
              <ShieldAlert className="size-4" /> Module 2 of 4
            </div>
            <h2 className="text-2xl font-display font-bold text-foreground">
              Bench Safety &amp; Wiring Hazard Verification
            </h2>
            <p className="text-sm text-muted-foreground">
              Pass all three safety checks to unlock electrical bench operations cleanly.
            </p>
          </div>

          <div className="space-y-4">
            {SAFETY_CHECKS.map((item, idx) => {
              const chosen = quiz[item.id];
              const correct = chosen === item.ans;
              return (
                <div key={item.id} className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
                  <div className="text-base font-bold text-foreground">
                    {idx + 1}. {item.q}
                  </div>
                  <div className="space-y-2">
                    {item.opts.map((opt, oi) => {
                      const active = chosen === oi;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleQuizPick(item.id, oi)}
                          className={`w-full text-left min-h-11 px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
                            chosen !== undefined
                              ? oi === item.ans
                                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500 font-semibold"
                                : active
                                  ? "border-destructive/50 bg-destructive/15 text-destructive"
                                  : "border-border bg-card text-muted-foreground"
                              : "border-border bg-card text-foreground hover:bg-muted/50"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {chosen !== undefined && (
                    <div
                      className={`text-sm font-semibold px-3.5 py-2 rounded-xl ${
                        correct ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {correct ? "Verified safe practice." : "Review hazard constraints and choose the safe engineering practice."}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {gotchaAllDone && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  markSubstep("gotchas", true);
                  setTab("flight_theory");
                }}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold cursor-pointer"
              >
                <span>Continue to Flight Physics</span>
                <ArrowRight className="size-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "flight_theory" && (
        <div className="border-t border-border/60 pt-5 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
                <Zap className="size-4" /> Module 3 of 4
              </div>
              <h2 className="text-2xl font-display font-bold text-foreground">
                Multirotor Sizing, KV &amp; Thrust-to-Weight Lab
              </h2>
              <p className="text-sm text-muted-foreground">
                Tune motor KV, battery cells, mass, and per-motor thrust. Target &ge; 2.0:1 thrust margin for stable agile hover.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                markSubstep("flight_theory", true);
                setTab("kits");
              }}
              className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold cursor-pointer"
            >
              {completed.flight_theory ? "Physics Verified" : "Complete Flight Physics Lab"}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 rounded-xl border border-border bg-background/70 p-5 space-y-5">
              <div className="space-y-2">
                <div className="flex justify-between text-sm font-semibold">
                  <span>Motor KV</span>
                  <span className="font-mono font-bold text-primary">{kv} KV</span>
                </div>
                <input
                  type="range"
                  min="1500"
                  max="6000"
                  step="100"
                  value={kv}
                  onChange={(e) => setKv(+e.target.value)}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-sm font-semibold">
                  <span>Battery Series Cells</span>
                  <span className="font-mono font-bold text-primary">
                    {cells}S ({(cells * 3.7).toFixed(1)} V nominal)
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="4"
                  step="1"
                  value={cells}
                  onChange={(e) => setCells(+e.target.value)}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-sm font-semibold">
                  <span>All-Up Mass</span>
                  <span className="font-mono font-bold text-primary">{auw} g</span>
                </div>
                <input
                  type="range"
                  min="35"
                  max="600"
                  step="5"
                  value={auw}
                  onChange={(e) => setAuw(+e.target.value)}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-sm font-semibold">
                  <span>Max Thrust per Motor</span>
                  <span className="font-mono font-bold text-primary">{thrustPerMotor} g</span>
                </div>
                <input
                  type="range"
                  min="15"
                  max="350"
                  step="5"
                  value={thrustPerMotor}
                  onChange={(e) => setThrustPerMotor(+e.target.value)}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-xl border border-border bg-background/70 p-4">
                  <div className="text-xs text-muted-foreground">Unloaded Speed</div>
                  <div className="text-2xl font-extrabold font-mono text-foreground mt-1">
                    {rpm.toLocaleString()} RPM
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-background/70 p-4">
                  <div className="text-xs text-muted-foreground">Total Peak Thrust (4x)</div>
                  <div className="text-2xl font-extrabold font-mono text-foreground mt-1">{totalThrust} g</div>
                </div>
                <div
                  className={`rounded-xl border p-4 ${
                    tw >= 2
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                      : "border-destructive/40 bg-destructive/15 text-destructive"
                  }`}
                >
                  <div className="text-xs font-semibold">Thrust-to-Weight Ratio</div>
                  <div className="text-2xl font-extrabold font-mono mt-1">{tw.toFixed(2)} : 1</div>
                </div>
                <div className="rounded-xl border border-border bg-background/70 p-4">
                  <div className="text-xs text-muted-foreground">Estimated Hover Throttle</div>
                  <div className="text-2xl font-extrabold font-mono text-primary mt-1">{hoverPct}%</div>
                </div>
              </div>

              <div
                className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                  tw >= 2
                    ? "border-emerald-500/30 bg-emerald-500/10 text-foreground"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
                }`}
              >
                {tw >= 2
                  ? "Sufficient control authority for agile flight, attitude recovery, and wind rejection."
                  : "Low thrust margin (< 2.0:1). Reduce frame/battery mass or increase motor/cell capability."}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "kits" && (
        <div className="border-t border-border/60 pt-5 space-y-6">
          <div className="space-y-1 border-b border-border/60 pb-4">
            <div className="text-xs font-bold uppercase tracking-wider text-primary">Module 4 of 4</div>
            <h2 className="text-2xl font-display font-bold text-foreground">Select Target Airframe Architecture</h2>
            <p className="text-sm text-muted-foreground">
              Choose which hardware stack you want to wire, route, code, and test first. You can also switch architectures anytime from the board or drawer header.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {Object.values(KITS).map((k) => {
              const selected = kit === k.id;
              return (
                <div
                  key={k.id}
                  className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-all ${
                    selected
                      ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                      : "border-border bg-background/70"
                  }`}
                >
                  <div className="space-y-3">
                    <span
                      className={`inline-block px-2.5 py-1 rounded-lg text-xs font-bold uppercase ${
                        k.id === "aio" ? "bg-emerald-500/15 text-emerald-500" : "bg-primary/15 text-primary"
                      }`}
                    >
                      {k.id === "aio" ? "Integrated FC" : "Custom ESP32 PCB"}
                    </span>
                    <div>
                      <h3 className="text-lg font-display font-bold text-foreground">{k.name}</h3>
                      <p className="text-sm text-muted-foreground mt-1 leading-relaxed">{k.sub}</p>
                    </div>
                    <dl className="divide-y divide-border/60 text-sm pt-2">
                      <div className="py-2 flex justify-between">
                        <dt className="text-muted-foreground">All-Up Mass</dt>
                        <dd className="font-mono font-bold text-foreground">{Math.round(k.veh.auw)} g</dd>
                      </div>
                      <div className="py-2 flex justify-between">
                        <dt className="text-muted-foreground">Battery Pack</dt>
                        <dd className="font-mono font-bold text-foreground">
                          {k.veh.cells}S {k.veh.mah} mAh
                        </dd>
                      </div>
                      <div className="py-2 flex justify-between">
                        <dt className="text-muted-foreground">Thrust / Weight</dt>
                        <dd className="font-mono font-bold text-primary">{k.veh.tw.toFixed(1)} : 1</dd>
                      </div>
                    </dl>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectKit(k.id)}
                    className={`w-full h-11 rounded-xl text-sm font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? "bg-primary border-primary text-primary-foreground"
                        : "bg-card border-border text-foreground hover:bg-muted"
                    }`}
                  >
                    {selected ? "Active Build Selected" : `Select ${k.name}`}
                  </button>
                </div>
              );
            })}
          </div>

          {allDone && (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => (onNextPhase ? onNextPhase() : dispatch({ type: "phase", phase: "elec" }))}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold cursor-pointer"
              >
                <span>Proceed to Electrical Bench</span>
                <ArrowRight className="size-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
