import { useEffect, useState } from "react";
import { Check, Cpu, Lock, XCircle } from "lucide-react";
import {
 fetchDroneDetailInstructor,
 fetchDroneDetailJudge,
 type DroneRunState,
 type DroneStepKey,
} from "@/api/missionsDrone";

const STEP_META: { key: DroneStepKey; label: string; substeps: [string, string][] }[] = [
  {
 key: "basics",
 label: "Drone Foundations",
 substeps: [
      ["components", "Components"],
      ["gotchas", "Safety Hazards"],
      ["flight_theory", "Flight Physics"],
      ["kits", "Kit Selection"],
    ],
 },
  {
 key: "electrical",
 label: "Electrical & Wiring",
 substeps: [
      ["power_id", "Power ID"],
      ["harness", "Harness & IMU"],
      ["continuity", "Continuity & RX"],
      ["smoke_test", "Smoke Stopper"],
      ["peripherals", "Camera / VBAT"],
      ["motor_spin", "Motor Spin"],
      ["fault_hunt", "Fault Hunt"],
    ],
 },
  {
 key: "pcb",
 label: "PCB Design",
 substeps: [
      ["sch", "Schematic"],
      ["rules", "IPC Rules"],
      ["place", "Placement"],
      ["route", "Routing"],
      ["pour", "Copper Pour"],
      ["fab", "Gerber Export"],
    ],
 },
  {
 key: "mechanical",
 label: "Mechanical & Frame",
 substeps: [
      ["inspect", "Inspect"],
      ["gear", "Landing Gear"],
      ["motors", "Motors"],
      ["arms", "Arms"],
      ["fc_mount", "FC Mount"],
      ["plugs_cam", "Plugs & Cam"],
      ["battery_cg", "CG Balance"],
      ["xt30_power", "XT30 Check"],
      ["props", "Props"],
      ["preflight", "Preflight"],
    ],
 },
  {
 key: "software",
 label: "Flight Software",
 substeps: [
      ["f00", "00 PWM"],
      ["f01", "01 IMU"],
      ["f02", "02 Tilt"],
      ["f03", "03 Filter"],
      ["f04", "04 Mixer"],
      ["f05", "05 Angle"],
      ["f06", "06 Hover"],
      ["f07", "07 Camera"],
      ["f08", "08 Loop"],
      ["f09", "09 Console"],
      ["setup_io", "Configurator"],
    ],
 },
  {
 key: "flight_lab",
 label: "Flight Lab & Soccer",
 substeps: [
      ["hover", "Hover"],
      ["gates", "Gates"],
      ["land", "Precision Land"],
      ["step", "Step Test"],
      ["endure", "Endurance"],
      ["fault", "Motor Fault"],
      ["free", "Free Flight"],
      ["soccer", "Striker"],
      ["soccer_ai", "Defenders"],
      ["soccer_mp", "Team Match"],
    ],
 },
];

export function DroneRunDetail({
 attemptId,
 teamId,
}: {
 attemptId: string;
 teamId?: string;
 queryKeySuffix?: string;
}) {
 const [data, setData] = useState<DroneRunState | null>(null);
 const [error, setError] = useState("");

 useEffect(() => {
 let cancelled = false;
 const req = teamId
      ? fetchDroneDetailJudge(teamId, attemptId)
      : fetchDroneDetailInstructor(attemptId);
 req
      .then((res) => {
 if (!cancelled) setData(res);
 })
      .catch(() => {
 if (!cancelled) setError("Could not load Drone Bench inspection details.");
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
 Loading Drone Bench detail...
      </div>
    );
 }

 return (
    <div className="flex flex-col gap-4 p-4 rounded-[10px] border border-border bg-card text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-[10px] bg-primary/15 text-primary flex items-center justify-center">
            <Cpu className="size-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold">{data.bench_name || "Drone Bench"}</h4>
            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] font-semibold">
              <span className="px-2 py-0.5 rounded-[10px] bg-secondary text-secondary-foreground uppercase">
 Kit: {data.active_kit}
              </span>
              {data.pcb_waived && (
                <span className="px-2 py-0.5 rounded-[10px] bg-emerald-500/15 text-emerald-500">
 AIO PCB Waived
                </span>
              )}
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
 const valid = !!data.steps_valid[step.key];
 const confirmed = data.confirmed_steps.includes(step.key);
 const gated = data.step_gates[step.key] === false;
 const subs = data.substeps_done[step.key] || {};
 const doneCount = step.substeps.filter(([sk]) => !!subs[sk]).length;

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
                      <Lock className="size-3" /> Locked
                    </span>
                  ) : confirmed ? (
                    <span className="px-2 py-0.5 rounded-[10px] bg-emerald-500/15 text-emerald-500 text-[10px] font-semibold inline-flex items-center gap-1">
                      <Check className="size-3" /> Confirmed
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
 const ok = !!subs[sk];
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
                      {sl}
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
 Flight Lab Telemetry Logs ({data.flight_logs.length})
        </h5>
        {data.flight_logs.length === 0 ? (
          <div className="p-3 rounded-[10px] border border-border bg-background text-xs text-muted-foreground">
 No simulated flights logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-border rounded-[10px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-muted/50 border-b border-border text-[11px] uppercase text-muted-foreground">
                  <th className="py-2 px-3">Mission</th>
                  <th className="py-2 px-3">Kit</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Score</th>
                  <th className="py-2 px-3">Duration</th>
                  <th className="py-2 px-3">Samples</th>
                </tr>
              </thead>
              <tbody>
                {data.flight_logs.map((log) => (
                  <tr key={log.id} className="border-b border-border last:border-b-0">
                    <td className="py-2 px-3 font-semibold">{log.mission_id_key}</td>
                    <td className="py-2 px-3 uppercase font-mono">{log.kit}</td>
                    <td className="py-2 px-3">
                      {log.passed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                          <Check className="size-3.5" /> Passed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-destructive font-semibold">
                          <XCircle className="size-3.5" /> Failed
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono">{log.score}</td>
                    <td className="py-2 px-3 font-mono">{log.duration_s.toFixed(1)} s</td>
                    <td className="py-2 px-3 font-mono">{log.telemetry_summary.length}</td>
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
