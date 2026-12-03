import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileUp, Pause, Play, Rocket, RotateCcw } from "lucide-react";
import { RocketSvgPlot } from "../components/RocketSvgPlot";
import { RocketView3D } from "../components/RocketView3D";
import {
  CAUSES,
  TRAJ_LABELS,
  analyzeFlight,
  parseOpenRocketCSV,
  pickOptions,
  sampleAt,
  simulate,
} from "../engine/rocketPhysics";
import type {
  FlightAnalysis,
  FlightResult,
  RocketDerived,
  RocketDesign,
} from "../engine/types";
import type { RocketFlightRunIn } from "@/api/missionsRocketLab";

export interface FlightCampaignStateSlice {
  predictions: Record<string, string>;
  diagnoses: Record<string, string>;
  improve_count: number;
  report: string;
}

export interface FlightCampaignViewProps {
  design: RocketDesign;
  derived: RocketDerived;
  campaignState: FlightCampaignStateSlice;
  completed: Record<string, boolean>;
  disabled?: boolean;
  onUpdateCampaign: (patch: Partial<FlightCampaignStateSlice>) => void;
  onMarkSubsteps: (keys: string[]) => void;
  onLogRun?: (run: RocketFlightRunIn) => void;
}

type FcTab = "predict" | "fly" | "analyze" | "diagnose" | "improve" | "communicate";

const FC_TABS: { id: FcTab; label: string }[] = [
  { id: "predict", label: "1. Predict" },
  { id: "fly", label: "2. Launch" },
  { id: "analyze", label: "3. Telemetry" },
  { id: "diagnose", label: "4. Diagnose" },
  { id: "improve", label: "5. Iterate" },
  { id: "communicate", label: "6. Report" },
];

export function FlightCampaignView({
  design,
  derived,
  campaignState,
  completed,
  disabled = false,
  onUpdateCampaign,
  onMarkSubsteps,
  onLogRun,
}: FlightCampaignViewProps) {
  const [tab, setTab] = useState<FcTab>("predict");
  const [flightRes, setFlightRes] = useState<FlightResult | null>(null);
  const [analysis, setAnalysis] = useState<FlightAnalysis | null>(null);
  const [baselineRes, setBaselineRes] = useState<FlightResult | null>(null);
  const [flightTime, setFlightTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [orCurve, setOrCurve] = useState<[number, number][]>([]);
  const [orMsg, setOrMsg] = useState("");
  const [diagFeedback, setDiagFeedback] = useState<Record<string, boolean>>({});

  const mark = (keys: string[]) => {
    if (!disabled) onMarkSubsteps(keys);
  };

  const launchFlight = (isIteration = false) => {
    const res = simulate(design);
    const ana = analyzeFlight(res);
    setFlightRes(res);
    setAnalysis(ana);
    if (!baselineRes) setBaselineRes(res);
    setFlightTime(res.ev.apogee.t);
    setPlaying(false);

    if (isIteration) {
      onUpdateCampaign({ improve_count: (campaignState.improve_count || 0) + 1 });
      mark(["fly", "improve"]);
    } else {
      mark(["fly"]);
    }

    if (onLogRun) {
      const peakThrust = res.rec.reduce((m, r) => Math.max(m, r.F), 0);
      const totalImp = res.rec.reduce((acc, r, i) => {
        if (i === 0) return 0;
        const dt = r.t - res.rec[i - 1].t;
        return acc + 0.5 * (r.F + res.rec[i - 1].F) * dt;
      }, 0);
      const passed = !res.ev.noLiftoff && ana.anomalies.every((a) => a.sev !== "nogo");

      onLogRun({
        run_kind: "flight_campaign",
        rocket_class: design.vclass,
        passed,
        max_alt_m: Number(res.ev.apogee.z.toFixed(1)),
        max_vel_ms: Number(res.maxV.toFixed(1)),
        max_mach: Number(res.maxM.toFixed(2)),
        apogee_t_s: Number(res.ev.apogee.t.toFixed(2)),
        stability_cal: Number(derived.SMD.toFixed(2)),
        peak_thrust_n: Number(peakThrust.toFixed(1)),
        total_impulse_ns: Number(totalImp.toFixed(1)),
        anomalies: ana.anomalies.map((a) => ({ id: a.id, title: a.title, sev: a.sev, cause: a.cause })),
        predictions: campaignState.predictions,
        telemetry_summary: res.rec
          .filter((_, idx) => idx % Math.max(1, Math.floor(res.rec.length / 50)) === 0)
          .map((r) => ({
            t: Number(r.t.toFixed(2)),
            z: Number(r.z.toFixed(1)),
            v: Number(r.V.toFixed(1)),
            F: Number(r.F.toFixed(1)),
          })),
      });
    }
  };

  useEffect(() => {
    if (!playing || !flightRes) return undefined;
    const id = window.setInterval(() => {
      setFlightTime((prev) => {
        const next = prev + 0.08;
        if (next >= flightRes.flightTime) {
          setPlaying(false);
          return flightRes.flightTime;
        }
        return next;
      });
    }, 40);
    return () => window.clearInterval(id);
  }, [playing, flightRes]);

  const sampleNow = useMemo(
    () => (flightRes ? sampleAt(flightRes, flightTime) : null),
    [flightRes, flightTime],
  );

  const altSeries = useMemo(() => {
    if (!flightRes) return [];
    const base = [
      {
        label: "Simulated Altitude",
        color: "hsl(var(--primary))",
        pts: flightRes.rec.map((r) => [r.t, r.z] as [number, number]),
      },
    ];
    if (orCurve.length > 0) {
      base.push({
        label: "OpenRocket CSV",
        color: "#16A34A",
        pts: orCurve,
      });
    }
    return base;
  }, [flightRes, orCurve]);

  const velSeries = useMemo(
    () =>
      flightRes
        ? [
            {
              label: "Total Speed (m/s)",
              color: "hsl(var(--primary))",
              pts: flightRes.rec.map((r) => [r.t, r.V] as [number, number]),
            },
            {
              label: "Vertical Vz (m/s)",
              color: "#16A34A",
              pts: flightRes.rec.map((r) => [r.t, r.vz] as [number, number]),
            },
          ]
        : [],
    [flightRes],
  );

  const aoaSeries = useMemo(
    () =>
      flightRes
        ? [
            {
              label: "Angle of Attack (deg)",
              color: "#E11D48",
              pts: flightRes.rec.map((r) => [r.t, (r.alpha * 180) / Math.PI] as [number, number]),
            },
            {
              label: "Static Margin (cal)",
              color: "#6D28D9",
              pts: flightRes.rec.map((r) => [r.t, r.sm] as [number, number]),
            },
          ]
        : [],
    [flightRes],
  );

  const handleCsvUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseOpenRocketCSV(String(reader.result || ""));
        setOrCurve(parsed.series.map((s) => [s.t, s.alt]));
        setOrMsg(
          `Loaded OpenRocket CSV: Apogee ${parsed.summary.apogee.toFixed(1)} m at ${parsed.summary.tApogee.toFixed(1)} s`,
        );
      } catch (err) {
        setOrMsg(err instanceof Error ? err.message : "Could not parse OpenRocket CSV.");
      }
    };
    reader.readAsText(file);
  };

  const handleDiagnosePick = (anomId: string, correctCause: string, chosen: string) => {
    if (disabled) return;
    const nextDiag = { ...campaignState.diagnoses, [anomId]: chosen };
    const ok = chosen === correctCause;
    setDiagFeedback((prev) => ({ ...prev, [anomId]: ok }));
    onUpdateCampaign({ diagnoses: nextDiag });
    if (analysis && analysis.anomalies.every((a) => nextDiag[a.id] === a.cause || (a.id === anomId && ok))) {
      mark(["diagnose"]);
    }
  };

  const prefillReport = () => {
    if (disabled) return;
    const apo = flightRes ? `${flightRes.ev.apogee.z.toFixed(1)} m` : "not flown";
    const predApo = campaignState.predictions.apogee_m || "not set";
    const notes = analysis
      ? analysis.anomalies.map((a) => `${a.title}: ${CAUSES[a.cause]?.fix || a.observed}`).join(" ")
      : "No anomalies.";
    onUpdateCampaign({
      report: `Vehicle: ${design.name} (${design.vclass}). Predicted apogee ${predApo} m vs simulated ${apo}. Static margin ${derived.SMD.toFixed(2)} cal. Findings: ${notes}`,
    });
    mark(["communicate"]);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
          {FC_TABS.map((t) => {
            const active = tab === t.id;
            const done = Boolean(completed[t.id]);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors ${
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Rocket className="size-4 text-primary" />
                <span className="text-sm font-bold text-foreground">3D Range Flight Playback</span>
              </div>
              {flightRes && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!playing && flightTime >= flightRes.flightTime - 0.05) setFlightTime(0);
                      setPlaying((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                    <span>{playing ? "Pause" : "Play"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setFlightTime(0);
                    }}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-muted hover:bg-muted/80 text-foreground"
                    title="Reset playback"
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl overflow-hidden border border-border bg-background/60">
              <RocketView3D
                mode="range"
                design={design}
                derived={derived}
                flightResult={flightRes}
                flightTime={flightTime}
                className="h-[380px]"
              />
            </div>

            {flightRes ? (
              <div className="space-y-3">
                <input
                  type="range"
                  min={0}
                  max={flightRes.flightTime}
                  step={0.05}
                  value={flightTime}
                  onChange={(e) => {
                    setPlaying(false);
                    setFlightTime(Number(e.target.value));
                  }}
                  className="w-full h-2 accent-primary cursor-pointer"
                />
                {sampleNow && (
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="p-3 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Time</div>
                      <div className="text-lg font-extrabold font-mono mt-0.5">{sampleNow.t.toFixed(2)} s</div>
                    </div>
                    <div className="p-3 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Altitude</div>
                      <div className="text-lg font-extrabold font-mono text-primary mt-0.5">{sampleNow.z.toFixed(1)} m</div>
                    </div>
                    <div className="p-3 rounded-xl border border-border bg-background/70">
                      <div className="text-xs text-muted-foreground">Speed</div>
                      <div className="text-lg font-extrabold font-mono mt-0.5">{sampleNow.V.toFixed(1)} m/s</div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border bg-background/50 p-4 text-center text-sm text-muted-foreground">
                Lock your predictions and run the 6-DOF flight simulation to animate range trajectory.
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {tab === "predict" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="space-y-1">
                <div className="text-xs font-bold uppercase tracking-wider text-primary">Step 1 · Hypothesis</div>
                <h4 className="text-xl font-display font-bold text-foreground">Pre-Flight Trajectory Prediction</h4>
                <p className="text-sm text-muted-foreground">
                  Estimate your rocket&apos;s peak altitude, burnout velocity, and expected stability before launch.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Predicted Apogee (m)</label>
                  <input
                    type="number"
                    disabled={disabled}
                    value={campaignState.predictions.apogee_m || ""}
                    onChange={(e) =>
                      onUpdateCampaign({
                        predictions: { ...campaignState.predictions, apogee_m: e.target.value },
                      })
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Predicted Peak Speed (m/s)</label>
                  <input
                    type="number"
                    disabled={disabled}
                    value={campaignState.predictions.max_v || ""}
                    onChange={(e) =>
                      onUpdateCampaign({
                        predictions: { ...campaignState.predictions, max_v: e.target.value },
                      })
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Expected Trajectory</label>
                  <select
                    disabled={disabled}
                    value={campaignState.predictions.trajectory || "nominal"}
                    onChange={(e) =>
                      onUpdateCampaign({
                        predictions: { ...campaignState.predictions, trajectory: e.target.value },
                      })
                    }
                    className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm font-medium"
                  >
                    {Object.entries(TRAJ_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!disabled && (
                <button
                  type="button"
                  onClick={() => {
                    if (campaignState.predictions.apogee_m && campaignState.predictions.max_v) {
                      mark(["predict"]);
                      setTab("fly");
                    }
                  }}
                  className="h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
                >
                  Lock Pre-Flight Predictions
                </button>
              )}
            </div>
          )}

          {tab === "fly" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => launchFlight(false)}
                  className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold disabled:opacity-50"
                >
                  <Play className="size-4" />
                  <span>Launch 6-DOF Flight Simulation</span>
                </button>

                <label className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold cursor-pointer">
                  <FileUp className="size-4 text-primary" />
                  <span>Import OpenRocket CSV</span>
                  <input
                    type="file"
                    accept=".csv,.txt"
                    className="hidden"
                    onChange={(e) => handleCsvUpload(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              {orMsg && (
                <div className="p-3.5 rounded-xl border border-border bg-background text-sm font-mono">
                  {orMsg}
                </div>
              )}

              {flightRes && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Simulated Apogee</div>
                    <div className="text-2xl font-extrabold font-mono text-primary mt-1">{flightRes.ev.apogee.z.toFixed(1)} m</div>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Peak Velocity</div>
                    <div className="text-2xl font-extrabold font-mono mt-1">{flightRes.maxV.toFixed(1)} m/s</div>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Peak Mach</div>
                    <div className="text-2xl font-extrabold font-mono mt-1">{flightRes.maxM.toFixed(2)}</div>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Touchdown Speed</div>
                    <div className="text-2xl font-extrabold font-mono mt-1">{flightRes.ev.land.v.toFixed(1)} m/s</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "analyze" && (
            <div className="space-y-4">
              {!flightRes ? (
                <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
                  Run a simulated launch in Step 2 first.
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div>
                      <span className="font-semibold text-muted-foreground">Trajectory Class: </span>
                      <span className="font-bold text-foreground">{TRAJ_LABELS[analysis?.trajectory || "nominal"]}</span>
                    </div>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => mark(["analyze"])}
                        className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-semibold"
                      >
                        Confirm Telemetry Review
                      </button>
                    )}
                  </div>
                  <RocketSvgPlot
                    title="Altitude vs Time"
                    xLabel="Time (s)"
                    yLabel="Altitude (m)"
                    series={altSeries}
                    cursorX={flightTime}
                    onPickX={setFlightTime}
                    height={175}
                  />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <RocketSvgPlot
                      title="Speed & Vertical Velocity"
                      xLabel="Time (s)"
                      yLabel="m/s"
                      series={velSeries}
                      cursorX={flightTime}
                      onPickX={setFlightTime}
                      height={165}
                    />
                    <RocketSvgPlot
                      title="Angle of Attack & Static Margin"
                      xLabel="Time (s)"
                      yLabel="deg / cal"
                      series={aoaSeries}
                      cursorX={flightTime}
                      onPickX={setFlightTime}
                      height={165}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === "diagnose" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-4">
              {!analysis ? (
                <div className="text-sm text-muted-foreground">Run a flight first to inspect anomalies.</div>
              ) : analysis.anomalies.length === 0 ? (
                <div className="p-5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-500 space-y-3">
                  <div className="text-base font-bold">Nominal Flight: Zero Anomalies Detected</div>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => mark(["diagnose"])}
                      className="h-10 px-4 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
                    >
                      Verify Nominal Flight
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {analysis.anomalies.map((anom) => {
                    const opts = pickOptions(anom.cause, anom.others || []);
                    const chosen = campaignState.diagnoses[anom.id] || "";
                    const solved = chosen === anom.cause || diagFeedback[anom.id];
                    return (
                      <div key={anom.id} className="p-4 rounded-xl border border-border bg-background/70 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-bold text-foreground">{anom.title}</span>
                          <span
                            className={`px-2.5 py-0.5 rounded-lg text-xs font-bold uppercase ${
                              anom.sev === "nogo"
                                ? "bg-destructive/15 text-destructive"
                                : "bg-secondary text-secondary-foreground"
                            }`}
                          >
                            {anom.sev}
                          </span>
                        </div>
                        <div className="text-sm text-muted-foreground">{anom.observed}</div>
                        <div className="space-y-2">
                          {opts.map((ck) => {
                            const selected = chosen === ck;
                            return (
                              <button
                                key={ck}
                                type="button"
                                disabled={disabled}
                                onClick={() => handleDiagnosePick(anom.id, anom.cause, ck)}
                                className={`w-full text-left p-3 rounded-xl border text-sm transition-colors ${
                                  selected
                                    ? ck === anom.cause
                                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500 font-semibold"
                                      : "border-destructive/50 bg-destructive/15 text-destructive"
                                    : "border-border bg-card hover:bg-muted/50 text-foreground"
                                }`}
                              >
                                {CAUSES[ck]?.t || ck}
                              </button>
                            );
                          })}
                        </div>
                        {solved && (
                          <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-500 text-sm font-medium">
                            Recommended Fix: {CAUSES[anom.cause]?.fix}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "improve" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-base font-bold text-foreground">
                  Design Iterations Logged: {campaignState.improve_count || 0}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => launchFlight(true)}
                  className="h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
                >
                  Re-Fly Updated Design
                </button>
              </div>
              {baselineRes && flightRes && (
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Baseline Apogee</div>
                    <div className="text-2xl font-extrabold font-mono mt-1">{baselineRes.ev.apogee.z.toFixed(1)} m</div>
                  </div>
                  <div className="p-4 rounded-xl border border-border bg-background/70">
                    <div className="text-xs text-muted-foreground">Latest Apogee</div>
                    <div className="text-2xl font-extrabold font-mono text-primary mt-1">{flightRes.ev.apogee.z.toFixed(1)} m</div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "communicate" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-bold text-foreground">Flight Readiness & Post-Flight Summary</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={prefillReport}
                    className="h-9 px-3.5 rounded-xl bg-muted hover:bg-muted/80 text-xs font-semibold"
                  >
                    Populate Metrics Summary
                  </button>
                )}
              </div>
              <textarea
                rows={6}
                disabled={disabled}
                value={campaignState.report}
                onChange={(e) => onUpdateCampaign({ report: e.target.value })}
                className="w-full p-4 rounded-xl border border-border bg-background text-sm leading-relaxed"
              />
              {!disabled && (
                <button
                  type="button"
                  onClick={() => {
                    if ((campaignState.report || "").trim().length >= 30) {
                      mark(["communicate"]);
                    }
                  }}
                  className="h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold"
                >
                  Save Flight Report
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
