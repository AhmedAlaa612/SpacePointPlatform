import { useMemo, useState } from "react";
import { CheckCircle2, Flame, Play, Rocket } from "lucide-react";
import { RocketSvgPlot } from "../components/RocketSvgPlot";
import {
  ASC,
  CYCLES,
  ENGINES,
  VEHICLES,
  dsnGiven,
  simAscent,
  type RealEngineDef,
} from "../engine/propulsionAndOrbit";
import type { RocketClass, RocketFlightRunIn } from "@/api/missionsRocketLab";

export interface EnginesVehiclesViewProps {
  rocketClass: RocketClass;
  completed: Record<string, boolean>;
  disabled?: boolean;
  onMarkSubsteps: (keys: string[]) => void;
  onLogRun?: (run: RocketFlightRunIn) => void;
}

type EvTab = "engines" | "vehicles" | "compare" | "exercises";

const TABS: { id: EvTab; label: string }[] = [
  { id: "engines", label: "Orbital Engines" },
  { id: "vehicles", label: "Launch Vehicles" },
  { id: "compare", label: "Engine Matrix" },
  { id: "exercises", label: "Design & Orbit Solver" },
];

const FUEL_LABELS: Record<RealEngineDef["fu"], string> = {
  rp1: "RP-1 / LOX",
  lh2: "LH2 / LOX",
  ch4: "LCH4 / LOX",
  solid: "Solid Composite",
};

const DESIGN_ENGINE_IDS = new Set(["merlin1d", "rs25", "f1", "vulcain2", "rl10", "be4"]);

export function EnginesVehiclesView({
  rocketClass,
  completed,
  disabled = false,
  onMarkSubsteps,
  onLogRun,
}: EnginesVehiclesViewProps) {
  const [tab, setTab] = useState<EvTab>("engines");
  const [fuelFilter, setFuelFilter] = useState<"all" | RealEngineDef["fu"]>("all");
  const [engineId, setEngineId] = useState("merlin1d");
  const [vehicleId, setVehicleId] = useState("falcon9");
  const [cmpLeftId, setCmpLeftId] = useState("merlin1d");
  const [cmpRightId, setCmpRightId] = useState("raptor3");

  const [chalEngineId, setChalEngineId] = useState("merlin1d");
  const [chalSeq, setChalSeq] = useState<"ign_first" | "ox_first">("ign_first");
  const [chalMd, setChalMd] = useState("");
  const [chalAt, setChalAt] = useState("");
  const [chalFsl, setChalFsl] = useState("");
  const [chalResult, setChalResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const [ascVehId, setAscVehId] = useState("falcon9");
  const [ascPayT, setAscPayT] = useState(12);
  const [ascKickDeg, setAscKickDeg] = useState(6);
  const [ascAltKm, setAscAltKm] = useState(200);
  const [ascOut, setAscOut] = useState<ReturnType<typeof simAscent> | null>(null);

  const filteredEngines = useMemo(
    () => (fuelFilter === "all" ? ENGINES : ENGINES.filter((e) => e.fu === fuelFilter)),
    [fuelFilter],
  );
  const activeEngine = ENGINES.find((e) => e.id === engineId) || ENGINES[0];
  const activeVehicle = VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[0];
  const cmpLeft = ENGINES.find((e) => e.id === cmpLeftId) || ENGINES[0];
  const cmpRight = ENGINES.find((e) => e.id === cmpRightId) || ENGINES[2];
  const chalEngine = ENGINES.find((e) => e.id === chalEngineId) || ENGINES[0];
  const chalTruth = useMemo(() => dsnGiven(chalEngine), [chalEngine]);

  const mark = (keys: string[]) => {
    if (!disabled) onMarkSubsteps(keys);
  };

  const handleSelectEngine = (id: string) => {
    setEngineId(id);
    mark(["engines"]);
  };

  const handleSelectVehicle = (id: string) => {
    setVehicleId(id);
    mark(["vehicles"]);
  };

  const handleCompareChange = (side: "left" | "right", id: string) => {
    if (side === "left") setCmpLeftId(id);
    else setCmpRightId(id);
    mark(["compare"]);
  };

  const checkChallenge = () => {
    const mdVal = Number(chalMd);
    const atVal = Number(chalAt);
    const fslVal = chalTruth.Fsl != null ? Number(chalFsl) : null;
    const within = (val: number, truth: number) =>
      Number.isFinite(val) && truth > 0 && Math.abs(val - truth) / truth <= 0.06;

    const okSeq = chalSeq === "ign_first";
    const okMd = within(mdVal, chalTruth.md);
    const okAt = within(atVal, chalTruth.At * 1e4);
    const okFsl = chalTruth.Fsl == null || (fslVal != null && within(fslVal, chalTruth.Fsl / 1e3));

    if (okSeq && okMd && okAt && okFsl) {
      setChalResult({
        ok: true,
        msg: `Verified: m_dot = ${chalTruth.md.toFixed(1)} kg/s, throat At = ${(chalTruth.At * 1e4).toFixed(1)} cm^2${
          chalTruth.Fsl != null ? `, F_sl = ${(chalTruth.Fsl / 1e3).toFixed(0)} kN` : ""
        }.`,
      });
      mark(["exercises"]);
    } else {
      const hints: string[] = [];
      if (!okSeq) hints.push("Sequence: ignite preburner/chamber before opening main valves");
      if (!okMd) hints.push(`m_dot target ${chalTruth.md.toFixed(1)} kg/s`);
      if (!okAt) hints.push(`At target ${(chalTruth.At * 1e4).toFixed(1)} cm^2`);
      if (!okFsl && chalTruth.Fsl != null) hints.push(`F_sl target ${(chalTruth.Fsl / 1e3).toFixed(0)} kN`);
      setChalResult({ ok: false, msg: hints.join("; ") });
    }
  };

  const runAscent = () => {
    const res = simAscent(ascVehId, { pay: ascPayT, kick: ascKickDeg, h: ascAltKm });
    setAscOut(res);
    mark(["exercises"]);
    if (onLogRun) {
      const peakV = res.rec.reduce((m, r) => Math.max(m, r.v), 0);
      const vehicleAsc = ASC[ascVehId] || ASC.falcon9;
      const maxThrustN = (vehicleAsc.stages[0]?.Fv || 1000) * 1e3;
      onLogRun({
        run_kind: "orbit",
        rocket_class: rocketClass,
        passed: res.ok,
        max_alt_m: Math.round(res.apogeeKm * 1000),
        max_vel_ms: Math.round(peakV),
        max_mach: Number((peakV / 295).toFixed(2)),
        apogee_t_s: Number(res.burnTime.toFixed(1)),
        stability_cal: 1.5,
        peak_thrust_n: maxThrustN,
        total_impulse_ns: Math.round(maxThrustN * res.burnTime * 0.7),
        config_snapshot: { vehicle: ascVehId, payload_t: ascPayT, kick_deg: ascKickDeg, target_km: ascAltKm },
        telemetry_summary: res.rec.slice(0, 60).map((r) => ({
          t: Number(r.t.toFixed(1)),
          alt_km: Number(r.hKm.toFixed(1)),
          vel: Math.round(r.v),
          g: Number(r.g.toFixed(2)),
        })),
      });
    }
  };

  const ascAltPts: [number, number][] = useMemo(
    () => (ascOut ? ascOut.rec.map((r) => [r.t, r.hKm]) : []),
    [ascOut],
  );
  const ascVelPts: [number, number][] = useMemo(
    () => (ascOut ? ascOut.rec.map((r) => [r.t, r.v]) : []),
    [ascOut],
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
          {TABS.map((t) => {
            const active = tab === t.id;
            const done = Boolean(completed[t.id]);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : done
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {done && <CheckCircle2 className="size-4" />}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === "engines" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {(["all", "rp1", "lh2", "ch4", "solid"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFuelFilter(f)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    fuelFilter === f ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-muted/80"
                  }`}
                >
                  {f === "all" ? "All Propellants" : FUEL_LABELS[f]}
                </button>
              ))}
            </div>
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {filteredEngines.map((e) => {
                const selected = e.id === activeEngine.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => handleSelectEngine(e.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                      selected
                        ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                        : "border-border bg-background/70 hover:bg-muted/50 text-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold">{e.name}</span>
                      <span className="text-xs font-mono px-2.5 py-0.5 rounded-lg bg-muted text-foreground">
                        {CYCLES[e.cyc]?.s || e.cyc.toUpperCase()}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {e.maker} · {FUEL_LABELS[e.fu]}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-border bg-card p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/60">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                  <Flame className="size-5" />
                </div>
                <div>
                  <h4 className="text-xl font-display font-bold text-foreground">{activeEngine.name}</h4>
                  <div className="text-sm text-muted-foreground">
                    {activeEngine.maker} ({activeEngine.ctry}, {activeEngine.first})
                  </div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold">
                {activeEngine.st}
              </span>
            </div>

            <div className="rounded-xl border border-primary/20 bg-primary/10 p-4 space-y-1">
              <div className="text-sm font-bold text-primary">
                Cycle: {CYCLES[activeEngine.cyc]?.n || activeEngine.cyc}
              </div>
              <div className="text-sm text-foreground leading-relaxed">{CYCLES[activeEngine.cyc]?.d}</div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs font-medium text-muted-foreground">Sea-Level Thrust</div>
                <div className="text-2xl font-extrabold font-mono text-foreground mt-1">{activeEngine.Fsl ?? "-"} kN</div>
              </div>
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs font-medium text-muted-foreground">Vacuum Thrust</div>
                <div className="text-2xl font-extrabold font-mono text-foreground mt-1">{activeEngine.Fvac ?? "-"} kN</div>
              </div>
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs font-medium text-muted-foreground">Vacuum Isp</div>
                <div className="text-2xl font-extrabold font-mono text-primary mt-1">{activeEngine.Ivac ?? activeEngine.Isl ?? "-"} s</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Chamber Pressure</div>
                <div className="text-base font-bold font-mono mt-0.5">
                  {activeEngine.pc != null ? `${(activeEngine.pc * 10).toFixed(0)} bar` : "-"}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Nozzle Ratio</div>
                <div className="text-base font-bold font-mono mt-0.5">{activeEngine.eps ?? "-"}</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Mixture O/F</div>
                <div className="text-base font-bold font-mono mt-0.5">{activeEngine.of ?? "-"}</div>
              </div>
            </div>

            <div className="text-sm text-muted-foreground leading-relaxed rounded-xl border border-border bg-background/70 p-4">
              {activeEngine.note}
            </div>

            {!disabled && (
              <button
                type="button"
                onClick={() => mark(["engines"])}
                className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
              >
                {completed.engines ? "Engine Study Logged" : "Mark Engine Study Complete"}
              </button>
            )}
          </div>
        </div>
      )}

      {tab === "vehicles" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-2.5">
            {VEHICLES.map((v) => {
              const selected = v.id === activeVehicle.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleSelectVehicle(v.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-all ${
                    selected
                      ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                      : "border-border bg-card hover:bg-muted/50 text-foreground"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold">{v.name}</span>
                    <span className="text-xs font-mono text-muted-foreground">{v.org}</span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">{v.st}</div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-border bg-card p-6 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/60">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                  <Rocket className="size-5" />
                </div>
                <div>
                  <h4 className="text-xl font-display font-bold">{activeVehicle.name}</h4>
                  <div className="text-sm text-muted-foreground">{activeVehicle.org}</div>
                </div>
              </div>
              <span className="px-3 py-1.5 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold">
                {activeVehicle.st}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Height / Dia</div>
                <div className="text-xl font-extrabold font-mono mt-1">
                  {activeVehicle.H} m / {activeVehicle.D} m
                </div>
              </div>
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Liftoff Mass</div>
                <div className="text-xl font-extrabold font-mono mt-1">{activeVehicle.m0 ?? "-"} t</div>
              </div>
              <div className="p-4 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">LEO Payload</div>
                <div className="text-xl font-extrabold font-mono text-primary mt-1">{activeVehicle.leo ?? "-"} t</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Liftoff Thrust</div>
                <div className="text-base font-bold font-mono mt-0.5">{activeVehicle.T0 ?? "-"} kN</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Payload Fraction</div>
                <div className="text-base font-bold font-mono mt-0.5">
                  {activeVehicle.leo && activeVehicle.m0
                    ? `${((activeVehicle.leo / activeVehicle.m0) * 100).toFixed(2)}%`
                    : "-"}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Liftoff T/W</div>
                <div className="text-base font-bold font-mono mt-0.5">
                  {activeVehicle.T0 && activeVehicle.m0
                    ? (activeVehicle.T0 / (activeVehicle.m0 * 9.81)).toFixed(2)
                    : "-"}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-border bg-background/70 text-sm text-muted-foreground leading-relaxed">
              {activeVehicle.fact}
            </div>

            {!disabled && (
              <button
                type="button"
                onClick={() => mark(["vehicles"])}
                className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
              >
                {completed.vehicles ? "Vehicle Study Logged" : "Mark Vehicle Study Complete"}
              </button>
            )}
          </div>
        </div>
      )}

      {tab === "compare" && (
        <div className="rounded-xl border border-border bg-card p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">Engine A</label>
              <select
                value={cmpLeftId}
                onChange={(e) => handleCompareChange("left", e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
              >
                {ENGINES.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Engine B</label>
              <select
                value={cmpRightId}
                onChange={(e) => handleCompareChange("right", e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
              >
                {ENGINES.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="py-3 px-4">Parameter</th>
                  <th className="py-3 px-4 text-primary">{cmpLeft.name}</th>
                  <th className="py-3 px-4">{cmpRight.name}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border/60">
                  <td className="py-3 px-4 font-semibold">Power Cycle</td>
                  <td className="py-3 px-4">{CYCLES[cmpLeft.cyc]?.n}</td>
                  <td className="py-3 px-4 text-muted-foreground">{CYCLES[cmpRight.cyc]?.n}</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-3 px-4 font-semibold">Propellant</td>
                  <td className="py-3 px-4">{FUEL_LABELS[cmpLeft.fu]}</td>
                  <td className="py-3 px-4 text-muted-foreground">{FUEL_LABELS[cmpRight.fu]}</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-3 px-4 font-semibold">Vacuum Thrust</td>
                  <td className="py-3 px-4 font-mono font-bold">{cmpLeft.Fvac ?? cmpLeft.Fsl ?? "-"} kN</td>
                  <td className="py-3 px-4 font-mono font-bold">{cmpRight.Fvac ?? cmpRight.Fsl ?? "-"} kN</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-3 px-4 font-semibold">Vacuum Isp</td>
                  <td className="py-3 px-4 font-mono font-bold">{cmpLeft.Ivac ?? cmpLeft.Isl ?? "-"} s</td>
                  <td className="py-3 px-4 font-mono font-bold">{cmpRight.Ivac ?? cmpRight.Isl ?? "-"} s</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-3 px-4 font-semibold">Chamber Pressure</td>
                  <td className="py-3 px-4 font-mono">{cmpLeft.pc != null ? `${(cmpLeft.pc * 10).toFixed(0)} bar` : "-"}</td>
                  <td className="py-3 px-4 font-mono">{cmpRight.pc != null ? `${(cmpRight.pc * 10).toFixed(0)} bar` : "-"}</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold">Dry Mass / Reusability</td>
                  <td className="py-3 px-4">{cmpLeft.m ?? "-"} kg · {cmpLeft.rs}</td>
                  <td className="py-3 px-4 text-muted-foreground">{cmpRight.m ?? "-"} kg · {cmpRight.rs}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {!disabled && (
            <button
              type="button"
              onClick={() => mark(["compare"])}
              className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
            >
              {completed.compare ? "Comparison Logged" : "Mark Engine Matrix Complete"}
            </button>
          )}
        </div>
      )}

      {tab === "exercises" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-xl border border-border bg-card p-5 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
              Part A · Engine Sizing Verification
            </h4>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Reference Engine</label>
              <select
                value={chalEngineId}
                onChange={(e) => {
                  setChalEngineId(e.target.value);
                  setChalResult(null);
                }}
                className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
              >
                {ENGINES.filter((e) => DESIGN_ENGINE_IDS.has(e.id)).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="p-3.5 rounded-xl border border-border bg-muted/50 text-xs font-mono space-y-1 text-foreground">
              <div>F_vac = {(chalTruth.F / 1e3).toFixed(0)} kN · I_sp = {chalTruth.I} s</div>
              <div>P_c = {(chalTruth.pc / 1e6).toFixed(1)} MPa · c* = {chalTruth.cs} m/s · eps = {chalTruth.eps}</div>
            </div>
            <div>
              <label className="block text-sm font-semibold mb-1.5">Startup Valve Sequence</label>
              <select
                value={chalSeq}
                onChange={(e) => setChalSeq(e.target.value as "ign_first" | "ox_first")}
                className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
              >
                <option value="ign_first">Ignition source verified before main propellant valves</option>
                <option value="ox_first">Open main oxidizer valve before chamber ignition</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold mb-1">m_dot (kg/s)</label>
                <input
                  type="number"
                  value={chalMd}
                  onChange={(e) => setChalMd(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Throat At (cm^2)</label>
                <input
                  type="number"
                  value={chalAt}
                  onChange={(e) => setChalAt(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                />
              </div>
              {chalTruth.Fsl != null && (
                <div>
                  <label className="block text-xs font-semibold mb-1">F_sl (kN)</label>
                  <input
                    type="number"
                    value={chalFsl}
                    onChange={(e) => setChalFsl(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={checkChallenge}
              className="w-full h-11 rounded-xl bg-secondary hover:bg-secondary/80 text-secondary-foreground text-sm font-semibold disabled:opacity-50"
            >
              Verify Sizing Equations
            </button>
            {chalResult && (
              <div
                className={`p-3.5 rounded-xl border text-sm font-medium ${
                  chalResult.ok
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                    : "border-destructive/40 bg-destructive/15 text-destructive"
                }`}
              >
                {chalResult.msg}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 rounded-xl border border-border bg-card p-5 space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-primary">
              Part B · Multi-Stage Orbital Ascent Solver
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Launcher</label>
                <select
                  value={ascVehId}
                  onChange={(e) => setAscVehId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-medium"
                >
                  {Object.entries(ASC).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Payload (t)</label>
                <input
                  type="number"
                  step={0.5}
                  value={ascPayT}
                  onChange={(e) => setAscPayT(Number(e.target.value) || 0)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Kick (deg)</label>
                <input
                  type="number"
                  step={1}
                  min={1}
                  max={25}
                  value={ascKickDeg}
                  onChange={(e) => setAscKickDeg(Number(e.target.value) || 1)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Target Orbit (km)</label>
                <input
                  type="number"
                  step={20}
                  min={140}
                  max={800}
                  value={ascAltKm}
                  onChange={(e) => setAscAltKm(Number(e.target.value) || 180)}
                  className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-mono"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={runAscent}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
            >
              <Play className="size-4" />
              <span>Run Orbital Ascent</span>
            </button>

            {ascOut && (
              <div className="space-y-4 pt-2">
                <div
                  className={`p-4 rounded-xl border text-sm font-semibold flex flex-wrap items-center justify-between gap-2 ${
                    ascOut.ok
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                      : "border-destructive/40 bg-destructive/15 text-destructive"
                  }`}
                >
                  <span>{ascOut.ok ? "Stable LEO Achieved" : "Suborbital Trajectory (Perigee < 140 km)"}</span>
                  <span className="font-mono text-base font-bold">
                    {ascOut.perigeeKm.toFixed(0)} x {ascOut.apogeeKm.toFixed(0)} km · {ascOut.burnTime.toFixed(0)} s
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <RocketSvgPlot
                    title="Ascent Altitude"
                    xLabel="Time (s)"
                    yLabel="km"
                    height={175}
                    series={[{ label: "Altitude", color: "hsl(var(--primary))", pts: ascAltPts }]}
                  />
                  <RocketSvgPlot
                    title="Inertial Velocity"
                    xLabel="Time (s)"
                    yLabel="m/s"
                    height={175}
                    series={[{ label: "Velocity", color: "#16A34A", pts: ascVelPts }]}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
