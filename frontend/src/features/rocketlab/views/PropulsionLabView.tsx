import { useMemo, useState } from "react";
import { CheckCircle2, Flame, Play, Trash2 } from "lucide-react";
import { RocketSvgPlot } from "../components/RocketSvgPlot";
import {
  COMPLEX,
  MISSIONS,
  PCATS,
  PVEH,
  SYS,
  pSim,
  type PropulsionSimResult,
} from "../engine/propulsionAndOrbit";
import { SOLID } from "../engine/rocketPhysics";
import type { RocketFlightRunIn } from "@/api/missionsRocketLab";

export interface PropulsionLabViewProps {
  completed: Record<string, boolean>;
  disabled?: boolean;
  onMarkSubsteps: (keys: string[]) => void;
  onLogRun?: (run: RocketFlightRunIn) => void;
}

interface CompareRunRow {
  name: string;
  keyMetric: string;
  mass: string;
  power: string;
  ok: boolean | null;
}

export function PropulsionLabView({
  completed,
  disabled = false,
  onMarkSubsteps,
  onLogRun,
}: PropulsionLabViewProps) {
  const [missionId, setMissionId] = useState("cube10");
  const [vehId, setVehId] = useState("cubesat");
  const [sysId, setSysId] = useState("coldgas");
  const [activeCatIdx, setActiveCatIdx] = useState<number>(
    () => SYS.find((s) => s.id === "coldgas")?.cat ?? 0,
  );
  const [cmpSysId, setCmpSysId] = useState("ion");
  const [predPick, setPredPick] = useState<"pass" | "fail" | null>(null);
  const [predReason, setPredReason] = useState("");
  const [simRes, setSimRes] = useState<PropulsionSimResult | null>(null);
  const [runs, setRuns] = useState<CompareRunRow[]>([]);
  const [sweepKey, setSweepKey] = useState<string>("");

  const [cfgBySys, setCfgBySys] = useState<Record<string, Record<string, number>>>(() => {
    const out: Record<string, Record<string, number>> = {};
    SYS.forEach((s) => {
      out[s.id] = Object.fromEntries(s.params.map((p) => [p.k, p.d]));
    });
    return out;
  });

  const mission = MISSIONS.find((m) => m.id === missionId) || MISSIONS[0];
  const sys = SYS.find((s) => s.id === sysId) || SYS[0];
  const cmpSys = SYS.find((s) => s.id === cmpSysId) || SYS[0];
  const sysParams = useMemo(() => cfgBySys[sys.id] || {}, [cfgBySys, sys.id]);

  const formatParam = (k: string, u: string, v: number) => {
    if (u === "cls") {
      const s = SOLID[Math.round(v)] || SOLID[0];
      return `${s.cls} (${s.I.toFixed(1)} Ns)`;
    }
    if (u === "sel") return v ? "Green AF-M315E" : "Hydrazine";
    if (u === "sel2") return v ? "Paraffin" : "HTPB";
    if (u === "sel3") return v ? "On" : "Off";
    if (k === "fill") return `${(v * 100).toFixed(0)}%`;
    return `${v.toFixed(2)} ${u}`.trim();
  };

  const activeSweepKey =
    sweepKey && sys.params.some((p) => p.k === sweepKey) ? sweepKey : sys.params[0]?.k || "";

  const sweepPts = useMemo(() => {
    const param = sys.params.find((p) => p.k === activeSweepKey);
    if (!param) return [];
    const N = 24;
    const pts: [number, number][] = [];
    for (let i = 0; i <= N; i++) {
      const v = param.min + ((param.max - param.min) * i) / N;
      const val = param.u === "cls" || param.u === "sel" ? Math.round(v) : v;
      const r = pSim(sys.id, { ...sysParams, [param.k]: val }, vehId, mission.id === "free" ? null : mission);
      pts.push([val, r.primary || 0]);
    }
    return pts;
  }, [activeSweepKey, sys, sysParams, vehId, mission]);

  const handleSimulate = () => {
    if (disabled) return;
    if (mission.id !== "free" && !predPick) {
      return;
    }
    const r = pSim(sys.id, sysParams, vehId, mission.id === "free" ? null : mission);
    setSimRes(r);
    const keyM = r.metrics[0] ? `${r.metrics[0][0]}: ${r.metrics[0][1]}` : "-";
    const massM = r.metrics.find((m) => m[0] === "Propulsion mass")?.[1] || "-";
    const powM = r.m.P ? `${r.m.P.toFixed(0)} W` : "-";
    const nextRuns = [...runs, { name: r.sys.name, keyMetric: keyM, mass: massM, power: powM, ok: r.ok }];
    setRuns(nextRuns);

    const mark = ["select_vehicle", "select_propulsion", "configure", "predict", "simulate"];
    if (nextRuns.length >= 2) mark.push("compare", "optimize");
    else if (sweepPts.length > 0) mark.push("optimize");
    onMarkSubsteps(mark);

    onLogRun?.({
      run_kind: "propulsion_sim",
      rocket_class: "hpr",
      passed: Boolean(r.ok ?? true),
      max_alt_m: r.primary || 0,
      peak_thrust_n: r.m.T || 0,
      total_impulse_ns: r.m.I || 0,
      config_snapshot: { missionId, vehId, sysId, params: sysParams },
      telemetry_summary: r.curve ? r.curve.pts.slice(0, 32).map(([t, y]) => ({ t, y })) : [],
    });
  };

  const checkpoints = [
    ["select_vehicle", "Vehicle"],
    ["select_propulsion", "Propulsion"],
    ["configure", "Configure"],
    ["predict", "Predict"],
    ["simulate", "Simulate"],
    ["compare", "Compare"],
    ["optimize", "Optimize"],
  ] as const;
  const doneCount = checkpoints.filter(([k]) => Boolean(completed[k])).length;

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-5 py-2.5 rounded-xl bg-muted/40 border border-border/60 text-xs">
          <span className="font-bold uppercase tracking-wider text-muted-foreground">
            Lab Checkpoints ({doneCount}/{checkpoints.length})
          </span>
          <span className="hidden sm:inline text-border">|</span>
          {checkpoints.map(([k, lbl], idx) => {
            const isDone = Boolean(completed[k]);
            return (
              <span
                key={k}
                className={`inline-flex items-center gap-1.5 font-medium ${
                  isDone ? "text-emerald-500" : "text-muted-foreground"
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="size-3.5 shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-border/80 inline-flex items-center justify-center text-[10px] font-mono">
                    {idx + 1}
                  </span>
                )}
                <span>{lbl}</span>
              </span>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-primary">1. Challenge & Bus</div>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-semibold text-foreground mb-1.5">Mission Challenge</label>
                <select
                  value={missionId}
                  disabled={disabled}
                  onChange={(e) => {
                    const id = e.target.value;
                    setMissionId(id);
                    const m = MISSIONS.find((x) => x.id === id);
                    if (m?.veh) setVehId(m.veh);
                    setSimRes(null);
                    setPredPick(null);
                    onMarkSubsteps(["select_vehicle"]);
                  }}
                  className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground"
                >
                  {MISSIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-foreground mb-1.5">Vehicle Bus</label>
                <select
                  value={vehId}
                  disabled={disabled || Boolean(mission.veh)}
                  onChange={(e) => {
                    setVehId(e.target.value);
                    onMarkSubsteps(["select_vehicle"]);
                  }}
                  className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground disabled:opacity-60"
                >
                  {Object.entries(PVEH).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="rounded-xl bg-primary/10 border border-primary/20 px-4 py-3 text-sm font-medium text-foreground">
              {mission.goal}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-primary">
                2. Propulsion Catalog (26 Systems)
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                Active: {sys.name}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PCATS.map((catName, ci) => (
                <button
                  key={catName}
                  type="button"
                  onClick={() => setActiveCatIdx(ci)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    activeCatIdx === ci
                      ? "bg-primary border-primary text-primary-foreground"
                      : "bg-background border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {catName}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SYS.filter((s) => s.cat === activeCatIdx).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setSysId(s.id);
                    setSimRes(null);
                    onMarkSubsteps(["select_vehicle", "select_propulsion"]);
                  }}
                  className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                    sysId === s.id
                      ? "bg-primary/15 border-primary text-foreground ring-1 ring-primary/30"
                      : "bg-background border-border text-foreground hover:bg-muted/50"
                  }`}
                >
                  <div className="text-sm font-semibold leading-snug">{s.name}</div>
                  <div className="text-xs text-muted-foreground mt-0.5 font-mono">
                    Complexity {COMPLEX[s.id]}/5
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-primary">
              3. Configure {sys.name}
            </div>
            {sys.params.map((p) => (
              <div key={p.k} className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-foreground">{p.l}</span>
                  <span className="font-mono font-bold text-primary">
                    {formatParam(p.k, p.u, sysParams[p.k] ?? p.d)}
                  </span>
                </div>
                <input
                  type="range"
                  min={p.min}
                  max={p.max}
                  step={p.st}
                  value={sysParams[p.k] ?? p.d}
                  disabled={disabled}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setCfgBySys((prev) => ({
                      ...prev,
                      [sys.id]: { ...prev[sys.id], [p.k]: v },
                    }));
                    onMarkSubsteps(["select_vehicle", "select_propulsion", "configure"]);
                  }}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
              </div>
            ))}

            {mission.id !== "free" && (
              <div className="space-y-3 pt-4 border-t border-border/60">
                <div className="text-sm font-semibold text-foreground">Pre-Simulation Prediction</div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ["pass", "Meets constraints"],
                      ["fail", "Fails constraints"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setPredPick(k);
                        onMarkSubsteps(["select_vehicle", "select_propulsion", "configure", "predict"]);
                      }}
                      className={`h-11 px-3 rounded-xl border text-sm font-semibold transition-colors ${
                        predPick === k
                          ? "bg-primary border-primary text-primary-foreground"
                          : "bg-background border-border text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={predReason}
                  disabled={disabled}
                  onChange={(e) => setPredReason(e.target.value)}
                  placeholder="Justification (optional)"
                  className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                />
              </div>
            )}

            <button
              type="button"
              disabled={disabled || (mission.id !== "free" && !predPick)}
              onClick={handleSimulate}
              className="w-full inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
            >
              <Play className="size-4" /> Run Propulsion Simulation
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {!simRes ? (
            <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center space-y-2">
              <div className="mx-auto w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                <Flame className="size-5" />
              </div>
              <div className="text-base font-bold text-foreground">Ready to Simulate {sys.name}</div>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Configure your bus and thruster parameters on the left, pick a pre-run prediction, and execute the burn simulation.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border/60">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Simulation Output
                  </div>
                  <div className="text-xl font-display font-bold text-foreground">
                    {simRes.sys.name} · {PVEH[vehId].name}
                  </div>
                </div>
                {simRes.ok != null && (
                  <span
                    className={`px-3.5 py-1.5 rounded-xl text-sm font-semibold ${
                      simRes.ok ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"
                    }`}
                  >
                    {simRes.ok ? "Mission Met" : "Mission Not Met"}
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {simRes.metrics.map(([k, v], idx) => (
                  <div key={k} className="rounded-xl border border-border bg-background/70 p-3.5">
                    <dt className="text-xs font-medium text-muted-foreground">{k}</dt>
                    <dd
                      className={`font-mono font-extrabold text-foreground mt-1 ${
                        idx < 2 ? "text-xl sm:text-2xl" : "text-base"
                      }`}
                    >
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>

              {simRes.notes.length > 0 && (
                <div className="space-y-2">
                  {simRes.notes.map((n, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl px-4 py-2.5 text-sm font-medium ${
                        simRes.ok === false ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-foreground"
                      }`}
                    >
                      {n}
                    </div>
                  ))}
                </div>
              )}

              {simRes.curve && (
                <RocketSvgPlot
                  title={`${simRes.curve.yl} Profile`}
                  xLabel={simRes.curve.xl}
                  yLabel={simRes.curve.yl}
                  series={[{ label: simRes.sys.name, color: "hsl(var(--primary))", pts: simRes.curve.pts }]}
                />
              )}
            </div>
          )}

          {sweepPts.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-bold uppercase tracking-wider text-foreground">
                  Parameter Optimization Sweep
                </span>
                <select
                  value={activeSweepKey}
                  disabled={disabled}
                  onChange={(e) => {
                    setSweepKey(e.target.value);
                    onMarkSubsteps(["optimize"]);
                  }}
                  className="h-10 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground"
                >
                  {sys.params.map((p) => (
                    <option key={p.k} value={p.k}>
                      {p.l}
                    </option>
                  ))}
                </select>
              </div>
              <RocketSvgPlot
                title="Primary Performance Sweep"
                xLabel={sys.params.find((p) => p.k === activeSweepKey)?.u || ""}
                yLabel="Metric"
                series={[{ label: "Sweep", color: "#16A34A", pts: sweepPts }]}
                height={170}
              />
            </div>
          )}

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-bold uppercase tracking-wider text-foreground">Comparison Matrix</span>
              <select
                value={cmpSysId}
                disabled={disabled}
                onChange={(e) => {
                  setCmpSysId(e.target.value);
                  onMarkSubsteps(["compare"]);
                }}
                className="h-10 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground"
              >
                {SYS.map((s) => (
                  <option key={s.id} value={s.id}>
                    Compare with: {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-4">Attribute</th>
                    <th className="py-2 pr-4 text-primary">{sys.name}</th>
                    <th className="py-2">{cmpSys.name}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {(
                    [
                      ["thrust", "Thrust"],
                      ["isp", "Specific Impulse"],
                      ["power", "Power"],
                      ["prop", "Propellant"],
                      ["adv", "Advantage"],
                      ["lim", "Limitation"],
                    ] as const
                  ).map(([k, lbl]) => (
                    <tr key={k}>
                      <td className="py-2.5 pr-4 font-semibold text-foreground">{lbl}</td>
                      <td className="py-2.5 pr-4 text-foreground">{sys.cmp[k]}</td>
                      <td className="py-2.5 text-muted-foreground">{cmpSys.cmp[k]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {runs.length > 0 && (
              <div className="pt-4 border-t border-border/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-foreground">Recorded Runs</span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setRuns([])}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-destructive hover:underline"
                  >
                    <Trash2 className="size-3.5" /> Clear
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                        <th className="py-2 pr-3">System</th>
                        <th className="py-2 pr-3">Result</th>
                        <th className="py-2 pr-3">Mass</th>
                        <th className="py-2">Verdict</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {runs.map((r, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-3 font-semibold">{r.name}</td>
                          <td className="py-2 pr-3 font-mono">{r.keyMetric}</td>
                          <td className="py-2 pr-3 font-mono">{r.mass}</td>
                          <td className="py-2 font-semibold">
                            {r.ok == null ? "-" : r.ok ? <span className="text-emerald-500">Pass</span> : <span className="text-destructive">Fail</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
