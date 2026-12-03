import { useEffect, useState } from "react";
import { Check, Lock, Rocket, XCircle } from "lucide-react";
import {
 fetchRocketLabDetailInstructor,
 fetchRocketLabDetailJudge,
 type RocketLabState,
 type RocketStepKey,
} from "@/api/missionsRocketLab";

const STEP_META: { key: RocketStepKey; label: string; substeps: [string, string][] }[] = [
  {
 key: "basics",
 label: "Flight Foundations",
 substeps: [
      ["forces", "Four Forces"],
      ["thrust", "Thrust Equation"],
      ["rocketeq", "Tsiolkovsky"],
      ["phases", "Flight Phases"],
      ["stability", "CG vs CP"],
      ["recovery", "Recovery"],
    ],
 },
  {
 key: "dynamics",
 label: "Flight Lifecycle",
 substeps: [
      ["powered", "Powered Ascent"],
      ["coast", "Coast"],
      ["apogee", "Apogee"],
      ["descent", "Descent"],
    ],
 },
  {
 key: "propulsion_lab",
 label: "Propulsion Lab",
 substeps: [
      ["select_vehicle", "Vehicle"],
      ["select_propulsion", "System"],
      ["configure", "Parameters"],
      ["predict", "Predict"],
      ["simulate", "Simulate"],
      ["compare", "Compare"],
      ["optimize", "Optimize"],
    ],
 },
  {
 key: "engines_vehicles",
 label: "Engines & Vehicles",
 substeps: [
      ["engines", "Engines"],
      ["vehicles", "Vehicles"],
      ["compare", "Compare"],
      ["exercises", "Orbit Solver"],
    ],
 },
  {
 key: "vehicle_design",
 label: "Vehicle Design",
 substeps: [
      ["plan", "Plan"],
      ["vehicle", "Airframe"],
      ["propulsion", "Motor"],
      ["configure", "Recovery & Pad"],
      ["simulate", "Mass & SM"],
      ["avionics", "Avionics"],
    ],
 },
  {
 key: "flight_campaign",
 label: "Flight Campaign",
 substeps: [
      ["predict", "Predict"],
      ["fly", "Launch 6-DOF"],
      ["analyze", "Telemetry"],
      ["diagnose", "Diagnose"],
      ["improve", "Iterate"],
      ["communicate", "Report"],
    ],
 },
  {
 key: "r2s",
 label: "Race 2 Space",
 substeps: [
      ["brief", "Brief"],
      ["design", "Hybrid Design"],
      ["pid", "P&ID"],
      ["safety", "Go / No-Go"],
      ["cold", "Cold Flow"],
      ["hot", "Hot Fire"],
      ["analyse", "DAQ Analyse"],
      ["report", "Sign-Off"],
    ],
 },
];

export function RocketLabRunDetail({
 attemptId,
 teamId,
}: {
 attemptId: string;
 teamId?: string;
 queryKeySuffix?: string;
}) {
 const [data, setData] = useState<RocketLabState | null>(null);
 const [error, setError] = useState("");

 useEffect(() => {
 let cancelled = false;
 const req = teamId
      ? fetchRocketLabDetailJudge(teamId, attemptId)
      : fetchRocketLabDetailInstructor(attemptId);
 req
      .then((res) => {
 if (!cancelled) setData(res);
 })
      .catch(() => {
 if (!cancelled) setError("Could not load RocketLab inspection details.");
 });
 return () => {
 cancelled = true;
 };
 }, [attemptId, teamId]);

 if (error) {
 return (
      <div className="p-4 rounded-[10px] border border-destructive bg-destructive/15 text-xs font-medium text-destructive">
        {error}
      </div>
    );
 }

 if (!data) {
 return (
      <div className="p-4 rounded-[10px] border border-border bg-card text-xs text-muted-foreground">
 Loading RocketLab detail...
      </div>
    );
 }

 return (
    <div className="flex flex-col gap-4 p-4 rounded-[10px] border border-border bg-card text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-[10px] bg-primary/15 text-primary flex items-center justify-center">
            <Rocket className="size-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold">{data.rocket_name || "RocketLab"}</h4>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] font-semibold">
              <span className="px-2 py-0.5 rounded-[10px] bg-secondary text-secondary-foreground uppercase">
 Class: {data.rocket_class}
              </span>
              <span className="px-2 py-0.5 rounded-[10px] bg-muted text-foreground">
 Score: {data.points_earned} pts
              </span>
            </div>
          </div>
        </div>
        <span
 className={`px-2.5 py-1 rounded-[10px] text-xs font-semibold uppercase ${
 data.attempt_status === "passed"
              ? "bg-emerald-500/15 text-emerald-500"
              : "bg-primary/15 text-primary"
 }`}
        >
          {data.attempt_status}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {STEP_META.filter((s) => data.included_steps[s.key] !== false).map((step) => {
 const valid = Boolean(data.steps_valid[step.key]);
 const confirmed = data.confirmed_steps.includes(step.key);
 const gated = data.step_gates[step.key] === false;
 const subs = data.substeps_done[step.key] || {};
 const doneCount = step.substeps.filter(([sk]) => Boolean(subs[sk])).length;

 return (
            <div
 key={step.key}
 className="p-3 rounded-[10px] border border-border bg-background flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">{step.label}</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {doneCount}/{step.substeps.length}
                  </span>
                  {gated ? (
                    <span className="px-2 py-0.5 rounded-[10px] bg-muted text-muted-foreground text-[10px] font-semibold inline-flex items-center gap-1">
                      <Lock className="size-3" />
                      <span>Locked</span>
                    </span>
                  ) : confirmed ? (
                    <span className="px-2 py-0.5 rounded-[10px] bg-emerald-500/15 text-emerald-500 text-[10px] font-semibold inline-flex items-center gap-1">
                      <Check className="size-3" />
                      <span>Confirmed</span>
                    </span>
                  ) : valid ? (
                    <span className="px-2 py-0.5 rounded-[10px] bg-primary/15 text-primary text-[10px] font-semibold">
 Ready
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-[10px] bg-muted text-muted-foreground text-[10px] font-semibold">
 In Progress
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {step.substeps.map(([sk, sl]) => {
 const ok = Boolean(subs[sk]);
 return (
                    <span
 key={sk}
 className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[10px] text-[11px] border ${
 ok
                          ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-500 font-medium"
                          : "bg-card border-border text-muted-foreground"
 }`}
                    >
                      {ok && <Check className="size-3" />}
                      <span>{sl}</span>
                    </span>
                  );
 })}
              </div>
            </div>
          );
 })}
      </div>

      <div className="flex flex-col gap-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
 Flight & Static Test Runs ({data.flight_runs.length})
        </h5>
        {data.flight_runs.length === 0 ? (
          <div className="p-3 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
 No simulation runs logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-border rounded-[10px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-[11px] uppercase text-muted-foreground">
                  <th className="py-2 px-3">Run Kind</th>
                  <th className="py-2 px-3">Class</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Apogee</th>
                  <th className="py-2 px-3">Max Speed</th>
                  <th className="py-2 px-3">Peak Thrust</th>
                  <th className="py-2 px-3">Impulse</th>
                </tr>
              </thead>
              <tbody>
                {data.flight_runs.map((run) => (
                  <tr key={run.id} className="border-b border-border last:border-b-0">
                    <td className="py-2 px-3 font-semibold">{run.run_kind}</td>
                    <td className="py-2 px-3 uppercase font-mono">{run.rocket_class}</td>
                    <td className="py-2 px-3">
                      {run.passed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                          <Check className="size-3.5" />
                          <span>Passed</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-destructive font-semibold">
                          <XCircle className="size-3.5" />
                          <span>Failed</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono">{run.max_alt_m.toFixed(1)} m</td>
                    <td className="py-2 px-3 font-mono">{run.max_vel_ms.toFixed(1)} m/s</td>
                    <td className="py-2 px-3 font-mono">{run.peak_thrust_n.toFixed(0)} N</td>
                    <td className="py-2 px-3 font-mono">{run.total_impulse_ns.toFixed(0)} N-s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
