import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { RocketView3D } from "../components/RocketView3D";
import { DYN_CTRLS, DYN_PHASES, type DynCtrl, type DynPhase } from "../engine/propulsionAndOrbit";

export interface DynamicsViewProps {
  completed: Record<string, boolean>;
  disabled?: boolean;
  onCompleteSubstep: (substepKey: DynPhase) => void;
}

const PHASES: DynPhase[] = ["powered", "coast", "apogee", "descent"];

export function DynamicsView({ completed, disabled = false, onCompleteSubstep }: DynamicsViewProps) {
  const [phase, setPhase] = useState<DynPhase>("powered");
  const [ctrl, setCtrl] = useState<DynCtrl>("passive");
  const [pitch, setPitch] = useState(0);
  const [quiz, setQuiz] = useState<string | null>(null);

  const selectPhase = (ph: DynPhase) => {
    setPhase(ph);
    if (!disabled) {
      onCompleteSubstep(ph);
    }
  };

  const pInfo = DYN_PHASES[phase];
  const cInfo = DYN_CTRLS[ctrl];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-6 space-y-5">
        <div className="h-[460px] rounded-xl overflow-hidden border border-border bg-card">
          <RocketView3D mode="dynamics" dynPhase={phase} dynCtrl={ctrl} dynPitch={pitch} />
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span className="text-foreground">Aircraft Elevator Command</span>
              <span className="font-mono font-bold text-primary">{pitch.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={pitch}
              disabled={disabled}
              onChange={(e) => setPitch(parseFloat(e.target.value))}
              className="w-full h-2 accent-primary cursor-pointer"
            />
          </div>

          <div className="space-y-2 border-t border-border/60 pt-4">
            <label className="block text-sm font-semibold text-foreground">Rocket Attitude Actuator</label>
            <select
              value={ctrl}
              disabled={disabled}
              onChange={(e) => setCtrl(e.target.value as DynCtrl)}
              className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium text-foreground"
            >
              {(Object.keys(DYN_CTRLS) as DynCtrl[]).map((k) => (
                <option key={k} value={k}>
                  {DYN_CTRLS[k].t}
                </option>
              ))}
            </select>
            <div className="rounded-xl bg-muted/60 px-4 py-2.5 text-sm text-foreground">{cInfo.d}</div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-6 space-y-5">
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="text-xs font-bold uppercase tracking-wider text-primary">
            Rocket Trajectory Phases
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PHASES.map((ph) => {
              const active = phase === ph;
              const done = Boolean(completed[ph]);
              return (
                <button
                  key={ph}
                  type="button"
                  onClick={() => selectPhase(ph)}
                  className={`h-11 flex items-center justify-center gap-1.5 px-3 rounded-xl border text-sm font-semibold capitalize transition-all ${
                    active
                      ? "bg-primary border-primary text-primary-foreground shadow-sm"
                      : done
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                        : "bg-background border-border text-foreground hover:bg-muted/50"
                  }`}
                >
                  <span>{ph}</span>
                  {done && <CheckCircle2 className="size-4 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-border bg-background/70 p-4 space-y-2.5">
            <div className="text-base font-bold text-foreground">{pInfo.t}</div>
            <p className="text-sm text-muted-foreground leading-relaxed">{pInfo.d}</p>
            <div className="rounded-xl bg-muted border border-border/70 px-4 py-2.5 font-mono text-sm font-semibold text-foreground">
              {pInfo.net}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/70 p-4 space-y-2.5">
            <div className="text-base font-bold text-foreground">Aircraft Steady Cruise Contrast</div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Wings balance gravity with sustained lift (L = W, T = D) for hours, requiring positive angle of attack.
            </p>
            <div className="rounded-xl bg-muted border border-border/70 px-4 py-2.5 font-mono text-sm font-semibold text-foreground">
              L = W, T = D {"->"} unaccelerated equilibrium
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-primary">Check Understanding</div>
          <div className="text-base font-semibold text-foreground">
            During coast after burnout, rocket deceleration magnitude compared with 1 g is:
          </div>
          <div className="flex flex-wrap gap-2.5">
            {(
              [
                ["less", "Less than 1 g"],
                ["equal", "Exactly 1 g"],
                ["more", "More than 1 g"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                disabled={disabled}
                onClick={() => setQuiz(k)}
                className={`h-11 px-4 rounded-xl border text-sm font-semibold transition-colors ${
                  quiz === k
                    ? k === "more"
                      ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-500"
                      : "bg-destructive/15 border-destructive text-destructive"
                    : "bg-background border-border text-foreground hover:bg-muted/50"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {quiz === "more" && (
            <div className="rounded-xl bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-500">
              More than 1 g: both gravity and downward drag decelerate the ascending vehicle together.
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-foreground">Aircraft vs Rocket Comparison</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-4">Parameter</th>
                  <th className="py-2 pr-4">Aircraft</th>
                  <th className="py-2">Rocket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50 text-sm">
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-foreground">Primary Lift</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">Wings at AoA 2 - 8 deg</td>
                  <td className="py-2.5 text-foreground">Fins restore AoA</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-foreground">Thrust / Weight</td>
                  <td className="py-2.5 pr-4 font-mono text-muted-foreground">0.2 - 0.4</td>
                  <td className="py-2.5 font-mono text-primary font-semibold">5 - 100+</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-foreground">Equilibrium</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">Sustained cruise</td>
                  <td className="py-2.5 text-foreground">Continuous acceleration</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-foreground">Stability</td>
                  <td className="py-2.5 pr-4 text-muted-foreground">CG ahead of neutral point</td>
                  <td className="py-2.5 text-foreground">CG ahead of CP</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
