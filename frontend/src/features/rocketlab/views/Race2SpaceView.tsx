import { useMemo, useState } from "react";
import { CheckCircle2, Download, Flame, Play, ShieldCheck, Wrench } from "lucide-react";
import { RocketSvgPlot } from "../components/RocketSvgPlot";
import { RocketView3D } from "../components/RocketView3D";
import {
  R2S_FUELS,
  R2S_HAZ,
  R2S_MATS,
  R2S_PID,
  R2S_PROC,
  r2sChecks,
  r2sClass,
  r2sColdTest,
  r2sGenerateCsv,
  r2sHotRun,
  r2sSim,
  type R2SDesign,
  type R2SRequirements,
} from "../engine/r2sEngine";
import type { RocketClass, RocketFlightRunIn } from "@/api/missionsRocketLab";

export interface R2SStateSlice {
  design: R2SDesign;
  req: R2SRequirements;
  pid: Record<string, number>;
  hazards: Record<string, number>;
  report: string;
}

export interface Race2SpaceViewProps {
  rocketClass: RocketClass;
  r2sState: R2SStateSlice;
  completed: Record<string, boolean>;
  disabled?: boolean;
  onUpdateR2s: (patch: Partial<R2SStateSlice>) => void;
  onMarkSubsteps: (keys: string[]) => void;
  onLogRun?: (run: RocketFlightRunIn) => void;
}

type R2STab = "brief" | "design" | "pid" | "safety" | "cold" | "hot" | "analyse" | "report";

const R2S_TABS: { id: R2STab; label: string }[] = [
  { id: "brief", label: "Brief" },
  { id: "design", label: "Hybrid Design" },
  { id: "pid", label: "P&ID" },
  { id: "safety", label: "Go / No-Go" },
  { id: "cold", label: "Cold Flow" },
  { id: "hot", label: "Hot Fire" },
  { id: "analyse", label: "Analyse" },
  { id: "report", label: "Sign-Off" },
];

export function Race2SpaceView({
  rocketClass,
  r2sState,
  completed,
  disabled = false,
  onUpdateR2s,
  onMarkSubsteps,
  onLogRun,
}: Race2SpaceViewProps) {
  const [tab, setTab] = useState<R2STab>("brief");
  const [coldRes, setColdRes] = useState<ReturnType<typeof r2sColdTest> | null>(null);
  const [hotRes, setHotRes] = useState<ReturnType<typeof r2sHotRun> | null>(null);
  const [burnFrac, setBurnFrac] = useState(0);
  const [hotFiring, setHotFiring] = useState(false);

  const D = r2sState.design;
  const Q = r2sState.req;
  const sim = useMemo(() => r2sSim(D, { Tday: Q.Tday }), [D, Q.Tday]);
  const checks = useMemo(() => r2sChecks(D, Q, sim, r2sState.pid), [D, Q, sim, r2sState.pid]);
  const allFailZero = useMemo(() => checks.every((c) => c.sev !== "fail"), [checks]);
  const allHazardsOk = useMemo(
    () => R2S_HAZ.every((_, idx) => r2sState.hazards[String(idx)] === 0),
    [r2sState.hazards],
  );
  const allPidReq = useMemo(
    () => R2S_PID.filter((p) => p.req).every((p) => Boolean(r2sState.pid[p.id])),
    [r2sState.pid],
  );

  const mark = (keys: string[]) => {
    if (!disabled) onMarkSubsteps(keys);
  };

  const patchDesign = (patch: Partial<R2SDesign>) => {
    if (disabled) return;
    onUpdateR2s({ design: { ...D, ...patch } });
    mark(["design"]);
  };

  const autoSelectPid = () => {
    if (disabled) return;
    const nextPid: Record<string, number> = { ...r2sState.pid };
    R2S_PID.filter((p) => p.req).forEach((p) => {
      nextPid[p.id] = 1;
    });
    onUpdateR2s({ pid: nextPid });
    mark(["pid"]);
  };

  const runCold = () => {
    const out = r2sColdTest(D, Q.Tday);
    setColdRes(out);
    mark(["cold"]);
    if (onLogRun) {
      onLogRun({
        run_kind: "r2s_cold",
        rocket_class: rocketClass,
        passed: out.mdotMeasured > 0.1,
        max_alt_m: 0,
        max_vel_ms: 0,
        max_mach: 0,
        apogee_t_s: 4.0,
        stability_cal: 0,
        peak_thrust_n: 0,
        total_impulse_ns: 0,
        config_snapshot: { nInj: D.nInj, dInj: D.dInj, dpLine: D.dpLine, mox: D.mox },
        telemetry_summary: out.rows,
      });
    }
  };

  const runHot = () => {
    const out = r2sHotRun(D, Q, coldRes?.realCd ?? null);
    setHotRes(out);
    setHotFiring(true);
    setBurnFrac(1);
    window.setTimeout(() => setHotFiring(false), 1800);
    mark(["hot"]);
    if (onLogRun) {
      onLogRun({
        run_kind: "r2s_hot",
        rocket_class: rocketClass,
        passed: out.passed,
        max_alt_m: 0,
        max_vel_ms: 0,
        max_mach: 0,
        apogee_t_s: Number(out.sim.tb.toFixed(2)),
        stability_cal: 0,
        peak_thrust_n: Number(out.sim.Fmax.toFixed(1)),
        total_impulse_ns: Number(out.sim.I.toFixed(1)),
        anomalies: out.sim.fault ? [{ id: out.sim.fault.kind, title: out.outcome }] : [],
        config_snapshot: { fuel: D.fuel, Dt: D.Dt, De: D.De, Lg: D.Lg, Dp0: D.Dp0, mox: D.mox },
        telemetry_summary: out.telemetry.slice(0, 60),
      });
    }
  };

  const downloadCsv = () => {
    if (!hotRes) return;
    const blob = new Blob([r2sGenerateCsv(hotRes.telemetry)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "race2space_hotfire.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const predThrustPts: [number, number][] = useMemo(
    () => sim.t.map((t, i) => [t, sim.F[i]]),
    [sim],
  );
  const hotThrustPts: [number, number][] = useMemo(
    () => (hotRes ? hotRes.telemetry.map((r) => [r.t, r.F]) : []),
    [hotRes],
  );
  const hotPcPts: [number, number][] = useMemo(
    () => (hotRes ? hotRes.telemetry.map((r) => [r.t, r.Pc]) : []),
    [hotRes],
  );
  const coldMassPts: [number, number][] = useMemo(
    () => (coldRes ? coldRes.rows.map((r) => [r.t, r.mass]) : []),
    [coldRes],
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
          {R2S_TABS.map((t) => {
            const active = tab === t.id;
            const done = Boolean(completed[t.id]);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : done
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {done && <CheckCircle2 className="size-3.5" />}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="size-4 text-primary" />
                <span className="text-sm font-bold text-foreground">Static Test Stand 3D Twin</span>
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-secondary text-secondary-foreground text-xs font-mono font-bold">
                Class {r2sClass(sim.I)}
              </span>
            </div>

            <div className="rounded-xl overflow-hidden border border-border bg-background/60">
              <RocketView3D
                mode="r2s"
                r2sHotFiring={hotFiring}
                r2sBurnFrac={burnFrac}
                r2sFaultKind={hotRes?.sim.fault?.kind || null}
                className="h-[380px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Predicted Thrust</div>
                <div className="text-2xl font-extrabold font-mono mt-0.5">{sim.Fmax.toFixed(0)} N</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Peak Chamber P_c</div>
                <div className="text-2xl font-extrabold font-mono mt-0.5">{(sim.PcMax / 1e5).toFixed(1)} bar</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Injector Stiffness</div>
                <div className="text-lg font-bold font-mono mt-0.5">{(sim.stiff0 * 100).toFixed(0)}%</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Go / No-Go Gates</div>
                <div
                  className={`text-lg font-extrabold font-mono mt-0.5 ${
                    allFailZero ? "text-emerald-500" : "text-destructive"
                  }`}
                >
                  {checks.filter((c) => c.sev === "ok").length}/{checks.length}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {tab === "brief" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xl font-display font-bold text-foreground">Race 2 Space Static Test Envelope</h4>
                <span className="px-3 py-1.5 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold">
                  N2O / Paraffin or HTPB
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Peak Thrust Cap</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{Q.Fmax} N</div>
                </div>
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Burn Cap</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{Q.tbMax} s</div>
                </div>
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">N2O Cap</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{Q.moxMax} kg</div>
                </div>
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Burst / Proof SF</div>
                  <div className="text-xl font-extrabold font-mono mt-1">
                    {Q.sfBurst}x / {Q.sfProof}x
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-xl border border-border bg-background/70 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-primary">
                  Standard 8-Step Hot-Fire Sequence
                </div>
                <div className="space-y-2">
                  {R2S_PROC.map((step, i) => (
                    <div key={step} className="text-sm text-foreground flex items-start gap-2.5">
                      <span className="font-mono font-bold text-primary w-5 shrink-0">{i + 1}.</span>
                      <span>{step}</span>
                    </div>
                  ))}
                </div>
              </div>

              {!disabled && (
                <button
                  type="button"
                  onClick={() => {
                    mark(["brief"]);
                    setTab("design");
                  }}
                  className="h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
                >
                  Acknowledge Competition Limits
                </button>
              )}
            </div>
          )}

          {tab === "design" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Fuel Grain</label>
                  <select
                    disabled={disabled}
                    value={D.fuel}
                    onChange={(e) => patchDesign({ fuel: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                  >
                    {Object.entries(R2S_FUELS).map(([k, f]) => (
                      <option key={k} value={k}>
                        {f.n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Run-Tank Material</label>
                  <select
                    disabled={disabled}
                    value={D.tankMat}
                    onChange={(e) => patchDesign({ tankMat: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                  >
                    {Object.entries(R2S_MATS).map(([k, m]) => (
                      <option key={k} value={k}>
                        {m.n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Motor Case Material</label>
                  <select
                    disabled={disabled}
                    value={D.caseMat}
                    onChange={(e) => patchDesign({ caseMat: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                  >
                    {Object.entries(R2S_MATS).map(([k, m]) => (
                      <option key={k} value={k}>
                        {m.n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-border/60 pt-5">
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>N2O Load</span>
                    <span className="font-mono text-primary">{D.mox.toFixed(1)} kg</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={1}
                    max={10}
                    step={0.2}
                    value={D.mox}
                    onChange={(e) => patchDesign({ mox: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Injector Orifices</span>
                    <span className="font-mono text-primary">{D.nInj}</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={4}
                    max={24}
                    step={1}
                    value={D.nInj}
                    onChange={(e) => patchDesign({ nInj: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Throat Dia</span>
                    <span className="font-mono text-primary">{D.Dt} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={14}
                    max={40}
                    step={1}
                    value={D.Dt}
                    onChange={(e) => patchDesign({ Dt: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Exit Dia</span>
                    <span className="font-mono text-primary">{D.De} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={22}
                    max={80}
                    step={1}
                    value={D.De}
                    onChange={(e) => patchDesign({ De: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Grain Length</span>
                    <span className="font-mono text-primary">{D.Lg} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={150}
                    max={600}
                    step={10}
                    value={D.Lg}
                    onChange={(e) => patchDesign({ Lg: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Grain OD</span>
                    <span className="font-mono text-primary">{D.Dg} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={70}
                    max={140}
                    step={2}
                    value={D.Dg}
                    onChange={(e) => patchDesign({ Dg: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Tank Wall</span>
                    <span className="font-mono text-primary">{D.tankT.toFixed(1)} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={2.0}
                    max={8.0}
                    step={0.5}
                    value={D.tankT}
                    onChange={(e) => patchDesign({ tankT: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex justify-between text-xs font-semibold">
                    <span>Case Wall</span>
                    <span className="font-mono text-primary">{D.caseT.toFixed(1)} mm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={2.0}
                    max={8.0}
                    step={0.5}
                    value={D.caseT}
                    onChange={(e) => patchDesign({ caseT: Number(e.target.value) })}
                    className="w-full h-2 accent-primary"
                  />
                </div>
              </div>

              <RocketSvgPlot
                title="Predicted Motor Thrust Profile"
                xLabel="Time (s)"
                yLabel="Thrust (N)"
                height={180}
                series={[{ label: "Predicted Thrust", color: "hsl(var(--primary))", pts: predThrustPts }]}
              />
            </div>
          )}

          {tab === "pid" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-base font-bold text-foreground">Piping & Instrumentation Diagram Checklist</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={autoSelectPid}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold"
                  >
                    <Wrench className="size-4" />
                    <span>Fit Required Hardware</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
                {R2S_PID.map((item) => {
                  const checked = Boolean(r2sState.pid[item.id]);
                  return (
                    <label
                      key={item.id}
                      className={`p-3.5 rounded-xl border cursor-pointer flex items-start gap-3 transition-colors ${
                        checked
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                          : "border-border bg-background/70 text-foreground hover:bg-muted/40"
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={checked}
                        onChange={(e) => {
                          const nextPid = { ...r2sState.pid, [item.id]: e.target.checked ? 1 : 0 };
                          onUpdateR2s({ pid: nextPid });
                          if (R2S_PID.filter((p) => p.req).every((p) => Boolean(nextPid[p.id]))) {
                            mark(["pid"]);
                          }
                        }}
                        className="mt-1 size-4 accent-emerald-500"
                      />
                      <div className="text-sm">
                        <div className="font-bold">
                          {item.n} {item.req ? "(Required)" : ""}
                        </div>
                        <div className="text-xs opacity-80 mt-0.5">{item.why}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
              {allPidReq && !disabled && (
                <button
                  type="button"
                  onClick={() => {
                    mark(["pid"]);
                    setTab("safety");
                  }}
                  className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold"
                >
                  Confirm P&amp;ID Build
                </button>
              )}
            </div>
          )}

          {tab === "safety" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-primary" />
                  <span className="text-base font-bold text-foreground">Range Safety & Go / No-Go Gates</span>
                </div>
                {!disabled && allFailZero && allHazardsOk && (
                  <button
                    type="button"
                    onClick={() => {
                      mark(["safety"]);
                      setTab("cold");
                    }}
                    className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold"
                  >
                    Approve Flight Readiness Gate
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Automated Design &amp; P&amp;ID Interlocks
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
                  {checks.map((c) => (
                    <div
                      key={c.id}
                      className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                        c.sev === "ok"
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-500"
                          : "border-destructive/40 bg-destructive/15 text-destructive"
                      }`}
                    >
                      <span className="font-semibold">{c.label}</span>
                      <span className="font-mono font-bold">{c.val}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-border/60">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Hazard Mitigation Verification
                </div>
                {R2S_HAZ.map((hz, idx) => {
                  const chosen = r2sState.hazards[String(idx)];
                  return (
                    <div key={hz.h} className="p-4 rounded-xl border border-border bg-background/70 space-y-2.5">
                      <div className="text-sm font-bold text-foreground">{hz.h}</div>
                      <div className="text-xs text-muted-foreground">{hz.c}</div>
                      <div className="space-y-1.5">
                        {hz.o.map((opt, oi) => (
                          <button
                            key={opt}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              const nextHaz = { ...r2sState.hazards, [String(idx)]: oi };
                              onUpdateR2s({ hazards: nextHaz });
                              if (
                                allFailZero &&
                                R2S_HAZ.every((_, j) => nextHaz[String(j)] === 0)
                              ) {
                                mark(["safety"]);
                              }
                            }}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm transition-colors ${
                              chosen === oi
                                ? oi === 0
                                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500 font-semibold"
                                  : "border-destructive/50 bg-destructive/15 text-destructive"
                                : "border-border bg-card hover:bg-muted/50 text-foreground"
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "cold" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <button
                type="button"
                disabled={disabled}
                onClick={runCold}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
              >
                <Play className="size-4" />
                <span>Execute N2O Cold-Flow Test</span>
              </button>

              {coldRes && (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-4 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Measured Cd</div>
                      <div className="text-2xl font-extrabold font-mono mt-1">{coldRes.realCd.toFixed(3)}</div>
                    </div>
                    <div className="p-4 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Design Cd</div>
                      <div className="text-2xl font-extrabold font-mono mt-1">{D.Cd.toFixed(3)}</div>
                    </div>
                    <div className="p-4 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Mean Mass Flow</div>
                      <div className="text-2xl font-extrabold font-mono text-primary mt-1">
                        {coldRes.mdotMeasured.toFixed(2)} kg/s
                      </div>
                    </div>
                  </div>
                  <RocketSvgPlot
                    title="Cold-Flow Tank Mass Depletion"
                    xLabel="Time (s)"
                    yLabel="Oxidizer (kg)"
                    height={175}
                    series={[{ label: "Tank Mass", color: "hsl(var(--primary))", pts: coldMassPts }]}
                  />
                </>
              )}
            </div>
          )}

          {tab === "hot" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <button
                type="button"
                disabled={disabled}
                onClick={runHot}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-destructive hover:bg-destructive/90 text-destructive-foreground text-sm font-semibold disabled:opacity-50"
              >
                <Flame className="size-4" />
                <span>Ignite Full-Duration Hot Fire</span>
              </button>

              {hotRes && (
                <div className="space-y-4">
                  <div
                    className={`p-4 rounded-xl border text-sm font-bold flex flex-wrap items-center justify-between gap-2 ${
                      hotRes.passed
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                        : "border-destructive/40 bg-destructive/15 text-destructive"
                    }`}
                  >
                    <span>Outcome: {hotRes.outcome}</span>
                    <span className="font-mono text-base">
                      Peak {hotRes.sim.Fmax.toFixed(0)} N · I = {hotRes.sim.I.toFixed(0)} N-s
                    </span>
                  </div>
                  <RocketSvgPlot
                    title="Hot-Fire Thrust Telemetry"
                    xLabel="Time (s)"
                    yLabel="Thrust (N)"
                    height={185}
                    series={[{ label: "Measured Thrust", color: "#E11D48", pts: hotThrustPts }]}
                  />
                </div>
              )}
            </div>
          )}

          {tab === "analyse" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              {!hotRes ? (
                <div className="text-sm text-muted-foreground">Complete a Hot-Fire run first to analyse DAQ channels.</div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-base font-bold text-foreground">
                      Post-Fire Impulse Class {r2sClass(hotRes.sim.I)} · Isp {hotRes.sim.Isp.toFixed(1)} s
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={downloadCsv}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold"
                      >
                        <Download className="size-4" />
                        <span>Export CSV</span>
                      </button>
                      {!disabled && (
                        <button
                          type="button"
                          onClick={() => {
                            mark(["analyse"]);
                            setTab("report");
                          }}
                          className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold"
                        >
                          Verify Analysis
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <RocketSvgPlot
                      title="Chamber Pressure"
                      xLabel="Time (s)"
                      yLabel="bar"
                      height={165}
                      series={[{ label: "Chamber bar", color: "hsl(var(--primary))", pts: hotPcPts }]}
                    />
                    <RocketSvgPlot
                      title="Thrust Overlay"
                      xLabel="Time (s)"
                      yLabel="N"
                      height={165}
                      series={[
                        { label: "Predicted", color: "#16A34A", pts: predThrustPts },
                        { label: "Hot-Fire DAQ", color: "#E11D48", pts: hotThrustPts },
                      ]}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "report" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-bold text-foreground">Static Test Readiness & Post-Fire Sign-Off</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => {
                      const txt = hotRes
                        ? `Race 2 Space hot-fire outcome: ${hotRes.outcome}. Peak thrust ${hotRes.sim.Fmax.toFixed(
                            0,
                          )} N, total impulse ${hotRes.sim.I.toFixed(0)} N-s (Class ${r2sClass(
                            hotRes.sim.I,
                          )}), burn ${hotRes.sim.tb.toFixed(2)} s, specific impulse ${hotRes.sim.Isp.toFixed(1)} s.`
                        : `Predicted Race 2 Space hybrid design: peak ${sim.Fmax.toFixed(
                            0,
                          )} N, total impulse ${sim.I.toFixed(0)} N-s.`;
                      onUpdateR2s({ report: txt });
                      mark(["report"]);
                    }}
                    className="h-9 px-3.5 rounded-xl bg-muted hover:bg-muted/80 text-xs font-semibold"
                  >
                    Populate Test Summary
                  </button>
                )}
              </div>
              <textarea
                rows={6}
                disabled={disabled}
                value={r2sState.report}
                onChange={(e) => onUpdateR2s({ report: e.target.value })}
                className="w-full p-4 rounded-xl border border-border bg-background text-sm leading-relaxed"
              />
              {!disabled && (
                <button
                  type="button"
                  onClick={() => {
                    if ((r2sState.report || "").trim().length >= 25) {
                      mark(["report"]);
                    }
                  }}
                  className="h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold"
                >
                  Submit Test Sign-Off Report
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
