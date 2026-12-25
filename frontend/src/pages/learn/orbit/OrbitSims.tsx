import { useEffect, useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";

const MU_EARTH = 398600.4418;
const R_EARTH = 6371;

export function calcOrbit(altKm: number) {
  const r = R_EARTH + altKm;
  const periodMin = (2 * Math.PI * Math.sqrt(r ** 3 / MU_EARTH)) / 60;
  const speed = Math.sqrt(MU_EARTH / r);
  const eclipseFraction = Math.asin(R_EARTH / r) / Math.PI;
  return {
    periodMin,
    speed,
    eclipseFraction,
    eclipseMin: periodMin * eclipseFraction,
    orbitsPerDay: 1440 / periodMin,
  };
}

interface SimGoal {
  id: string;
  ok: boolean;
  label: string;
}

function GoalList({ goals }: { goals: SimGoal[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-[var(--orbit-card)] p-3.5">
      {goals.map((g) => (
        <div
          key={g.id}
          className={`flex items-center gap-2 text-xs font-semibold ${
            g.ok ? "text-[var(--orbit-success)]" : "text-[var(--orbit-muted)]"
          }`}
        >
          {g.ok ? <CheckCircle2 className="size-4 shrink-0" /> : <Circle className="size-4 shrink-0" />}
          <span>{g.label}</span>
        </div>
      ))}
    </div>
  );
}

function SimSlider({
  label,
  value,
  min,
  max,
  step,
  unit,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-[var(--orbit-ink)]">{label}</span>
        <span className="font-mono font-bold text-[var(--orbit-primary)] tabular-nums">
          {value} {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[var(--orbit-primary)]"
      />
    </label>
  );
}

export function OrbitDesignerSim({
  tier = "explore",
  disabled,
  onGoalChange,
}: {
  tier?: "explore" | "design";
  disabled?: boolean;
  onGoalChange: (allOk: boolean) => void;
}) {
  const [altKm, setAltKm] = useState(tier === "explore" ? 300 : 500);
  const orb = calcOrbit(altKm);

  const goals: SimGoal[] =
    tier === "explore"
      ? [
          { id: "period", ok: orb.periodMin >= 94 && orb.periodMin <= 96, label: "Period between 94 and 96 min, like SatKit" },
          { id: "drag", ok: altKm >= 400, label: "High enough to avoid fast decay (≥ 400 km)" },
        ]
      : [
          { id: "repeat", ok: Math.abs(orb.orbitsPerDay - 15) <= 0.05, label: "Exactly 15 orbits per day (repeat ground track)" },
          { id: "eclipse", ok: orb.eclipseFraction <= 0.38, label: "Eclipse no more than 38% of each orbit" },
        ];

  const allOk = goals.every((g) => g.ok);
  useEffect(() => {
    onGoalChange(allOk);
  }, [allOk, onGoalChange]);

  const scale = 70 / 8371;
  const rE = R_EARTH * scale;
  const rO = (R_EARTH + altKm) * scale;
  const vAngle = Math.asin(R_EARTH / (R_EARTH + altKm));

  return (
    <div className="flex flex-col gap-4 rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4 sm:p-5">
      <svg viewBox="-80 -80 160 160" className="mx-auto h-40 w-40">
        <path d={`M0 ${-rE} L 80 ${-rE} L 80 ${rE} L 0 ${rE} Z`} fill="currentColor" opacity={0.08} />
        <circle r={rO} fill="none" stroke="var(--orbit-primary)" strokeWidth={1.6} strokeDasharray="3 3" />
        <path
          d={`M ${rO * Math.cos(-vAngle)} ${rO * Math.sin(-vAngle)} A ${rO} ${rO} 0 0 1 ${rO * Math.cos(vAngle)} ${rO * Math.sin(vAngle)}`}
          fill="none"
          stroke="#e59b25"
          strokeWidth={2.5}
        />
        <circle r={rE} fill="#3a7bd5" />
        <circle cx={rO * Math.cos(-0.6)} cy={rO * Math.sin(-0.6)} r={3.5} fill="#e2b24a" />
      </svg>

      <SimSlider label="Altitude" value={altKm} min={250} max={1500} step={5} unit="km" disabled={disabled} onChange={setAltKm} />

      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-2xl bg-[var(--orbit-card)] p-2.5">
          <div className="text-[11px] text-[var(--orbit-muted)]">Period</div>
          <div className="font-mono font-bold text-[var(--orbit-ink)] tabular-nums">{orb.periodMin.toFixed(1)} min</div>
        </div>
        <div className="rounded-2xl bg-[var(--orbit-card)] p-2.5">
          <div className="text-[11px] text-[var(--orbit-muted)]">Speed</div>
          <div className="font-mono font-bold text-[var(--orbit-ink)] tabular-nums">{orb.speed.toFixed(2)} km/s</div>
        </div>
        <div className="rounded-2xl bg-[var(--orbit-card)] p-2.5">
          <div className="text-[11px] text-[var(--orbit-muted)]">Eclipse</div>
          <div className="font-mono font-bold text-[var(--orbit-ink)] tabular-nums">{(orb.eclipseFraction * 100).toFixed(1)}%</div>
        </div>
      </div>

      <GoalList goals={goals} />
    </div>
  );
}

const ECLIPSE_CFG = {
  orbitMin: 94.5,
  eclipseMin: 35.7,
  cellW: 1.1,
  pointing: 0.5,
  baseW: 2,
  cameraW: 4,
  radioW: 3,
};

export function EclipsePowerSim({
  tier = "explore",
  disabled,
  onGoalChange,
}: {
  tier?: "explore" | "design";
  disabled?: boolean;
  onGoalChange: (allOk: boolean) => void;
}) {
  const [cells, setCells] = useState(4);
  const [batteryWh, setBatteryWh] = useState(5);
  const [cameraMin, setCameraMin] = useState(6);
  const [radioMin, setRadioMin] = useState(6);

  const sunlit = ECLIPSE_CFG.orbitMin - ECLIPSE_CFG.eclipseMin;
  const generated = cells * ECLIPSE_CFG.cellW * ECLIPSE_CFG.pointing * sunlit;
  const used = ECLIPSE_CFG.baseW * ECLIPSE_CFG.orbitMin + ECLIPSE_CFG.cameraW * cameraMin + ECLIPSE_CFG.radioW * radioMin;
  const margin = generated / used - 1;
  const eclipseWh = (used * (ECLIPSE_CFG.eclipseMin / ECLIPSE_CFG.orbitMin)) / 60;
  const dod = batteryWh > 0 ? eclipseWh / batteryWh : 1;

  const goals: SimGoal[] =
    tier === "explore"
      ? [
          { id: "cam", ok: cameraMin >= 5 && radioMin >= 5, label: "Camera and radio on ≥ 5 min each" },
          { id: "bal", ok: margin >= 0, label: "Panels generate at least what satellite uses" },
          { id: "dod", ok: dod <= 0.3, label: "Battery depth of discharge ≤ 30%" },
        ]
      : [
          { id: "cam", ok: cameraMin >= 12 && radioMin >= 8, label: "Camera ≥ 12 min & radio ≥ 8 min per orbit" },
          { id: "mar", ok: margin >= 0.1, label: "At least 10% power margin" },
          { id: "dod", ok: dod <= 0.2, label: "Depth of discharge ≤ 20% (5,500 cycles/yr)" },
          { id: "mass", ok: cells <= 10 && batteryWh <= 10, label: "Fits a 3U CubeSat: ≤ 10 cells & ≤ 10 Wh" },
        ];

  const allOk = goals.every((g) => g.ok);
  useEffect(() => {
    onGoalChange(allOk);
  }, [allOk, onGoalChange]);

  const maxBar = Math.max(generated, used, 1);

  return (
    <div className="flex flex-col gap-3 rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4 sm:p-5">
      <div className="flex flex-col gap-2 rounded-2xl bg-[var(--orbit-card)] p-3.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-24 text-[var(--orbit-muted)]">Generated</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--orbit-card-high)]">
            <div className="h-full bg-[var(--orbit-success)] transition-[width]" style={{ width: `${(generated / maxBar) * 100}%` }} />
          </div>
          <span className="w-20 text-right font-mono font-bold tabular-nums">{generated.toFixed(0)} W·min</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-24 text-[var(--orbit-muted)]">Used</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--orbit-card-high)]">
            <div className="h-full bg-[var(--orbit-streak)] transition-[width]" style={{ width: `${(used / maxBar) * 100}%` }} />
          </div>
          <span className="w-20 text-right font-mono font-bold tabular-nums">{used.toFixed(0)} W·min</span>
        </div>
      </div>

      <SimSlider label="Solar cells (1.1 W each)" value={cells} min={1} max={14} step={1} unit="" disabled={disabled} onChange={setCells} />
      <SimSlider label="Battery" value={batteryWh} min={1} max={20} step={0.5} unit="Wh" disabled={disabled} onChange={setBatteryWh} />
      <SimSlider label="Camera (4 W) min/orbit" value={cameraMin} min={0} max={30} step={1} unit="min" disabled={disabled} onChange={setCameraMin} />
      <SimSlider label="Radio (3 W) min/orbit" value={radioMin} min={0} max={20} step={1} unit="min" disabled={disabled} onChange={setRadioMin} />

      <div className="grid grid-cols-2 gap-2 text-center text-xs">
        <div className="rounded-2xl bg-[var(--orbit-card)] p-2.5">
          <div className="text-[11px] text-[var(--orbit-muted)]">Power margin</div>
          <div className={`font-mono font-bold tabular-nums ${margin >= 0 ? "text-[var(--orbit-success)]" : "text-[var(--orbit-error)]"}`}>
            {(margin * 100).toFixed(0)}%
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--orbit-card)] p-2.5">
          <div className="text-[11px] text-[var(--orbit-muted)]">Depth of discharge</div>
          <div className={`font-mono font-bold tabular-nums ${dod <= (tier === "explore" ? 0.3 : 0.2) ? "text-[var(--orbit-success)]" : "text-[var(--orbit-error)]"}`}>
            {(dod * 100).toFixed(0)}%
          </div>
        </div>
      </div>

      <GoalList goals={goals} />
    </div>
  );
}

const LINK_CFG = { freqMHz: 437, sensitivityDbm: -117, lossesDb: 3, satGainDbi: 0 };

export function LinkBudgetSim({
  tier = "explore",
  disabled,
  onGoalChange,
}: {
  tier?: "explore" | "design";
  disabled?: boolean;
  onGoalChange: (allOk: boolean) => void;
}) {
  const [txDbm, setTxDbm] = useState(27);
  const [groundGain, setGroundGain] = useState(6);
  const [rangeKm, setRangeKm] = useState(tier === "explore" ? 1000 : 2000);

  const pathLoss = 20 * Math.log10(rangeKm) + 20 * Math.log10(LINK_CFG.freqMHz) + 32.44;
  const rx = txDbm + LINK_CFG.satGainDbi + groundGain - pathLoss - LINK_CFG.lossesDb;
  const margin = rx - LINK_CFG.sensitivityDbm;
  const txW = 10 ** ((txDbm - 30) / 10);

  const goals: SimGoal[] =
    tier === "explore"
      ? [
          { id: "range", ok: rangeKm >= 1000, label: "Works at ≥ 1,000 km slant range" },
          { id: "margin", ok: margin >= 3, label: "Link margin ≥ 3 dB" },
        ]
      : [
          { id: "range", ok: rangeKm >= 2000, label: "Works to the horizon: 2,000 km range" },
          { id: "margin", ok: margin >= 3, label: "Link margin ≥ 3 dB" },
          { id: "pwr", ok: txDbm <= 30, label: "Transmitter ≤ 1 W (30 dBm)" },
        ];

  const allOk = goals.every((g) => g.ok);
  useEffect(() => {
    onGoalChange(allOk);
  }, [allOk, onGoalChange]);

  return (
    <div className="flex flex-col gap-3 rounded-[1.6rem] bg-[var(--orbit-card-high)] p-4 sm:p-5">
      <div className="rounded-2xl bg-[var(--orbit-card)] p-3.5 font-mono text-xs tabular-nums">
        <div className="flex justify-between"><span>Transmit</span><span>+{txDbm.toFixed(1)} dBm</span></div>
        <div className="flex justify-between"><span>Ground antenna</span><span>+{groundGain.toFixed(1)} dBi</span></div>
        <div className="flex justify-between"><span>Free-space path loss</span><span>-{pathLoss.toFixed(1)} dB</span></div>
        <div className="flex justify-between"><span>Other losses</span><span>-{LINK_CFG.lossesDb.toFixed(1)} dB</span></div>
        <div className="mt-2 flex justify-between pt-2 font-bold text-[var(--orbit-ink)]">
          <span>Received / Margin</span>
          <span className={margin >= 3 ? "text-[var(--orbit-success)]" : "text-[var(--orbit-error)]"}>
            {rx.toFixed(1)} dBm ({margin >= 0 ? "+" : ""}{margin.toFixed(1)} dB)
          </span>
        </div>
      </div>

      <SimSlider label={`Transmit power (${txW.toFixed(2)} W)`} value={txDbm} min={20} max={33} step={0.5} unit="dBm" disabled={disabled} onChange={setTxDbm} />
      <SimSlider label="Ground antenna gain" value={groundGain} min={0} max={16} step={0.5} unit="dBi" disabled={disabled} onChange={setGroundGain} />
      <SimSlider label="Slant range" value={rangeKm} min={500} max={2500} step={50} unit="km" disabled={disabled} onChange={setRangeKm} />

      <GoalList goals={goals} />
    </div>
  );
}

export function OrbitSimulatorWidget({
  sim = "orbit-designer",
  tier = "explore",
  disabled,
  onGoalChange,
}: {
  sim?: "orbit-designer" | "eclipse-power" | "link-budget";
  tier?: "explore" | "design";
  disabled?: boolean;
  onGoalChange: (allOk: boolean) => void;
}) {
  if (sim === "eclipse-power") return <EclipsePowerSim tier={tier} disabled={disabled} onGoalChange={onGoalChange} />;
  if (sim === "link-budget") return <LinkBudgetSim tier={tier} disabled={disabled} onGoalChange={onGoalChange} />;
  return <OrbitDesignerSim tier={tier} disabled={disabled} onGoalChange={onGoalChange} />;
}
