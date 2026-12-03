import { useMemo, useState } from "react";
import { BookOpen, CheckCircle2, Cpu, Eye, Layers, Rocket, Wrench } from "lucide-react";
import { RocketSvgPlot } from "../components/RocketSvgPlot";
import { RocketView3D } from "../components/RocketView3D";
import {
  AVCAT,
  DATASHEET,
  SIG_COLOR,
  SIG_LABEL,
  avDevices,
  avStatus,
  pkey,
  referenceWiring,
} from "../engine/avionicsEngine";
import {
  BOTTLES,
  CHUTES,
  CURVES,
  DESIGNS,
  FINISH,
  FIN_MAT,
  FIN_PROFILE,
  LCOMBO,
  LUGS,
  NOSES,
  REAL_MOTORS,
  SOLID,
  TUBES,
  VCLASS,
  stabilityClass,
  staticTest,
} from "../engine/rocketPhysics";
import type { RocketClass, RocketDerived, RocketDesign } from "../engine/types";

export interface VehicleDesignViewProps {
  design: RocketDesign;
  derived: RocketDerived;
  completed: Record<string, boolean>;
  disabled?: boolean;
  onChangeDesign: (updater: (prev: RocketDesign) => RocketDesign) => void;
  onSelectClass: (cls: RocketClass) => void;
  onMarkSubsteps: (keys: string[]) => void;
}

type VdTab = "plan" | "vehicle" | "propulsion" | "configure" | "avionics" | "simulate";

const VD_TABS: { id: VdTab; label: string; optional?: boolean }[] = [
  { id: "plan", label: "Plan & Class" },
  { id: "vehicle", label: "Airframe & Fins" },
  { id: "propulsion", label: "Propulsion" },
  { id: "configure", label: "Recovery & Pad" },
  { id: "avionics", label: "Avionics Bus", optional: true },
  { id: "simulate", label: "Mass & Stability" },
];

function NoseSilhouette({ shape, active }: { shape: string; active: boolean }) {
  const path =
    shape === "conical"
      ? "M20 4 L34 32 L6 32 Z"
      : shape === "elliptical"
        ? "M20 4 C31 4 34 18 34 32 L6 32 C6 18 9 4 20 4 Z"
        : shape === "parabolic"
          ? "M20 4 Q33 14 34 32 L6 32 Q7 14 20 4 Z"
          : shape === "blunt"
            ? "M10 10 Q20 4 30 10 L34 32 L6 32 Z"
            : "M20 4 Q32 18 34 32 L6 32 Q8 18 20 4 Z";
  return (
    <svg viewBox="0 0 40 36" className="w-8 h-7 shrink-0">
      <path
        d={path}
        className={active ? "fill-primary/30 stroke-primary" : "fill-muted stroke-muted-foreground"}
        strokeWidth="1.8"
      />
    </svg>
  );
}

function FinCountSilhouette({ count, active }: { count: number; active: boolean }) {
  const angles = Array.from({ length: count }, (_, i) => (i * 360) / count);
  return (
    <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0">
      <circle
        cx="18"
        cy="18"
        r="5"
        className={active ? "fill-primary/25 stroke-primary" : "fill-muted stroke-muted-foreground"}
        strokeWidth="1.6"
      />
      {angles.map((deg) => {
        const rad = ((deg - 90) * Math.PI) / 180;
        const x1 = 18 + Math.cos(rad) * 5;
        const y1 = 18 + Math.sin(rad) * 5;
        const x2 = 18 + Math.cos(rad) * 14;
        const y2 = 18 + Math.sin(rad) * 14;
        return (
          <line
            key={deg}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            className={active ? "stroke-primary" : "stroke-muted-foreground"}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

export function VehicleDesignView({
  design,
  derived,
  completed,
  disabled = false,
  onChangeDesign,
  onSelectClass,
  onMarkSubsteps,
}: VehicleDesignViewProps) {
  const [tab, setTab] = useState<VdTab>("plan");
  const [explode, setExplode] = useState(false);
  const [xray, setXray] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [wireA, setWireA] = useState("");
  const [wireB, setWireB] = useState("");
  const [dsPartId, setDsPartId] = useState("stm32");
  const [showDatasheet, setShowDatasheet] = useState(false);

  const vclass = design.vclass;
  const vMeta = VCLASS[vclass];
  const smInfo = stabilityClass(derived.SMD);
  const stTest = useMemo(() => staticTest(design), [design]);
  const avStat = useMemo(() => avStatus(design), [design]);
  const mountedDevs = useMemo(() => avDevices(design), [design]);
  const allPins = useMemo(() => {
    const out: { key: string; label: string; sig: string }[] = [];
    mountedDevs.forEach((d) =>
      d.pins.forEach((p) => {
        out.push({ key: pkey(d.id, p.n), label: `${d.id}.${p.n}`, sig: p.f });
      }),
    );
    return out;
  }, [mountedDevs]);

  const mark = (keys: string[]) => {
    if (!disabled) onMarkSubsteps(keys);
  };

  const patchDesign = (substep: VdTab, updater: (prev: RocketDesign) => RocketDesign) => {
    if (disabled) return;
    onChangeDesign(updater);
    mark([substep]);
  };

  const thrustPts: [number, number][] = useMemo(
    () => stTest.curve.map((c) => [c.t, c.F]),
    [stTest],
  );

  const autoWire = () => {
    if (disabled) return;
    onChangeDesign((prev) => {
      const nextMounted = { ...prev.av.mounted };
      Object.keys(prev.av.sel).forEach((k, idx) => {
        if (prev.av.sel[k] && prev.av.sel[k] !== "none") nextMounted[k] = idx;
      });
      const draft: RocketDesign = {
        ...prev,
        av: { ...prev.av, mounted: nextMounted, integrated: true, skipped: false },
      };
      const wires = referenceWiring(draft);
      return { ...draft, av: { ...draft.av, wires } };
    });
    mark(["avionics"]);
  };

  const addWire = () => {
    if (disabled || !wireA || !wireB || wireA === wireB) return;
    onChangeDesign((prev) => {
      const exists = prev.av.wires.some(
        ([a, b]) => (a === wireA && b === wireB) || (a === wireB && b === wireA),
      );
      if (exists) return prev;
      return {
        ...prev,
        av: { ...prev.av, wires: [...prev.av.wires, [wireA, wireB]] },
      };
    });
    mark(["avionics"]);
  };

  const removeWire = (idx: number) => {
    if (disabled) return;
    onChangeDesign((prev) => ({
      ...prev,
      av: { ...prev.av, wires: prev.av.wires.filter((_, i) => i !== idx) },
    }));
  };

  const loadAvPreset = (preset: "std" | "hpr") => {
    if (disabled) return;
    onChangeDesign((prev) => {
      const base = DESIGNS[preset === "hpr" ? "hpr" : "model"]();
      const sel = { ...base.av.sel };
      if (preset === "hpr") {
        sel.imu = "icm";
        sel.baro = "ms5611";
        sel.gps = "neom8n";
        sel.bat = "s850";
        sel.mem = "sd";
        sel.can = "sn65";
      }
      const mounted = Object.fromEntries(
        Object.entries(sel)
          .filter(([, v]) => v && v !== "none")
          .map(([k], i) => [k, i]),
      );
      const next: RocketDesign = {
        ...prev,
        av: { ...prev.av, sel, mounted, integrated: true, skipped: false },
      };
      next.av.wires = referenceWiring(next);
      return next;
    });
    mark(["avionics"]);
  };

  const dsEntry = DATASHEET[dsPartId] || Object.values(DATASHEET)[0];

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/60 p-1">
          {VD_TABS.map((t) => {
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
                {t.optional && <span className="text-[11px] uppercase opacity-75">Opt</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Rocket className="size-4 text-primary" />
                <span className="text-sm font-bold text-foreground">Live 3D Vehicle Twin</span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setExplode((e) => !e)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    explode ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-muted/80"
                  }`}
                >
                  <Layers className="size-3.5" />
                  <span>Explode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setXray((x) => !x)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    xray ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-muted/80"
                  }`}
                >
                  <Eye className="size-3.5" />
                  <span>X-Ray</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMarkers((m) => !m)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    showMarkers ? "bg-secondary text-secondary-foreground" : "bg-muted text-foreground hover:bg-muted/80"
                  }`}
                >
                  CG/CP
                </button>
              </div>
            </div>

            <div className="rounded-xl overflow-hidden border border-border bg-background/60">
              <RocketView3D
                mode="lab"
                design={design}
                derived={derived}
                explode={explode}
                xray={xray}
                showMarkers={showMarkers}
                className="h-[380px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div
                className={`p-3.5 rounded-xl border ${
                  smInfo.cls === "go"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                    : smInfo.cls === "nogo"
                      ? "border-destructive/40 bg-destructive/15 text-destructive"
                      : "border-border bg-background/70 text-foreground"
                }`}
              >
                <div className="text-xs font-semibold">Static Margin ({smInfo.label})</div>
                <div className="text-2xl font-extrabold font-mono mt-0.5">{derived.SMD.toFixed(2)} cal</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Rail Exit Speed</div>
                <div className="text-2xl font-extrabold font-mono text-foreground mt-0.5">
                  {derived.vRail.toFixed(1)} m/s
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Mass (Dry / Wet)</div>
                <div className="text-sm font-bold font-mono mt-1">
                  {(derived.dry * 1000).toFixed(0)} g / {(derived.mL * 1000).toFixed(0)} g
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-border bg-background/70">
                <div className="text-xs text-muted-foreground">Airframe L / D</div>
                <div className="text-sm font-bold font-mono mt-1">
                  {(derived.L * 100).toFixed(0)} cm / {(derived.d * 1000).toFixed(0)} mm
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 space-y-5">
          {tab === "plan" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div>
                <label className="block text-sm font-semibold mb-2 text-foreground">Rocket Designation</label>
                <input
                  type="text"
                  disabled={disabled}
                  value={design.name}
                  onChange={(e) =>
                    patchDesign("plan", (prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="w-full h-12 px-4 rounded-xl border border-border bg-background text-base font-bold text-foreground"
                />
              </div>

              <div className="space-y-2.5 border-t border-border/60 pt-5">
                <div className="text-sm font-semibold text-foreground">Vehicle Architecture Class</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(["water", "model", "hpr"] as RocketClass[]).map((cls) => {
                    const m = VCLASS[cls];
                    const active = vclass === cls;
                    return (
                      <button
                        key={cls}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          onSelectClass(cls);
                          mark(["plan"]);
                        }}
                        className={`text-left p-4 rounded-xl border transition-all ${
                          active
                            ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                            : "border-border bg-background/70 hover:bg-muted/50 text-foreground"
                        }`}
                      >
                        <div className="text-base font-bold">{m.name}</div>
                        <div className="text-xs font-mono mt-1 text-primary font-semibold">{m.tag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-xl border border-border bg-muted/40 text-sm text-foreground leading-relaxed">
                {vMeta.desc}
              </div>

              {!disabled && (
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectClass(vclass);
                      mark(["plan"]);
                    }}
                    className="h-11 px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-secondary-foreground text-sm font-semibold"
                  >
                    Reset Class Baseline
                  </button>
                  <button
                    type="button"
                    onClick={() => mark(["plan"])}
                    className="h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold"
                  >
                    Lock Mission Plan
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "vehicle" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div className="space-y-4">
                {vclass === "water" ? (
                  <div>
                    <label className="block text-sm font-semibold mb-2">PET Pressure Bottle</label>
                    <select
                      disabled={disabled}
                      value={design.bottle}
                      onChange={(e) =>
                        patchDesign("vehicle", (p) => ({ ...p, bottle: e.target.value }))
                      }
                      className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
                    >
                      {Object.entries(BOTTLES).map(([k, b]) => (
                        <option key={k} value={k}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-sm font-semibold mb-2">Airframe Tube</label>
                    <select
                      disabled={disabled}
                      value={design.tube || "bt60"}
                      onChange={(e) =>
                        patchDesign("vehicle", (p) => ({ ...p, tube: e.target.value }))
                      }
                      className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm font-medium"
                    >
                      {Object.entries(TUBES)
                        .filter(([, t]) => t.cls === vclass)
                        .map(([k, t]) => (
                          <option key={k} value={k}>
                            {t.label}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-sm font-semibold text-foreground">Nose Cone Profile</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {Object.entries(NOSES).map(([k, n]) => {
                      const active = design.nose.shape === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              nose: { ...p.nose, shape: k },
                            }))
                          }
                          className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition-all ${
                            active
                              ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                              : "border-border bg-background/70 hover:bg-muted/50 text-foreground"
                          }`}
                        >
                          <NoseSilhouette shape={k} active={active} />
                          <span className="text-sm font-semibold leading-tight">{n.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-border/60 pt-5">
                <div className="space-y-2">
                  <label className="flex justify-between text-sm font-semibold">
                    <span>Nose Length</span>
                    <span className="font-mono text-primary">{(design.nose.L * 100).toFixed(0)} cm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={vMeta.noseRange[0]}
                    max={vMeta.noseRange[1]}
                    step={0.01}
                    value={design.nose.L}
                    onChange={(e) =>
                      patchDesign("vehicle", (p) => ({
                        ...p,
                        nose: { ...p.nose, L: Number(e.target.value) },
                      }))
                    }
                    className="w-full h-2 accent-primary cursor-pointer"
                  />
                </div>
                <div className="space-y-2">
                  <label className="flex justify-between text-sm font-semibold">
                    <span>Nose Ballast</span>
                    <span className="font-mono text-primary">{(design.nose.ballast * 1000).toFixed(0)} g</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={0}
                    max={vclass === "hpr" ? 2.0 : 0.25}
                    step={vclass === "hpr" ? 0.05 : 0.005}
                    value={design.nose.ballast}
                    onChange={(e) =>
                      patchDesign("vehicle", (p) => ({
                        ...p,
                        nose: { ...p.nose, ballast: Number(e.target.value) },
                      }))
                    }
                    className="w-full h-2 accent-primary cursor-pointer"
                  />
                </div>
                <div className="space-y-2">
                  <label className="flex justify-between text-sm font-semibold">
                    <span>Payload Bay</span>
                    <span className="font-mono text-primary">{(design.payload.L * 100).toFixed(0)} cm</span>
                  </label>
                  <input
                    type="range"
                    disabled={disabled}
                    min={vMeta.bayRange[0]}
                    max={vMeta.bayRange[1]}
                    step={0.01}
                    value={design.payload.L}
                    onChange={(e) =>
                      patchDesign("vehicle", (p) => ({
                        ...p,
                        payload: { ...p.payload, L: Number(e.target.value) },
                      }))
                    }
                    className="w-full h-2 accent-primary cursor-pointer"
                  />
                </div>
              </div>

              <div className="pt-5 border-t border-border/60 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-primary">Aerodynamic Fins</span>
                  <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={design.fins.installed}
                      onChange={(e) =>
                        patchDesign("vehicle", (p) => ({
                          ...p,
                          fins: { ...p.fins, installed: e.target.checked },
                        }))
                      }
                      className="size-4 accent-primary"
                    />
                    <span>Fins Installed</span>
                  </label>
                </div>

                {design.fins.installed && (
                  <div className="space-y-5">
                    <div className="grid grid-cols-3 gap-2.5">
                      {[3, 4, 6].map((cnt) => {
                        const active = design.fins.n === cnt;
                        return (
                          <button
                            key={cnt}
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              patchDesign("vehicle", (p) => ({
                                ...p,
                                fins: { ...p.fins, n: cnt },
                              }))
                            }
                            className={`flex items-center justify-center gap-2.5 h-12 px-3 rounded-xl border text-sm font-bold transition-all ${
                              active
                                ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                                : "border-border bg-background/70 hover:bg-muted/50 text-foreground"
                            }`}
                          >
                            <FinCountSilhouette count={cnt} active={active} />
                            <span>{cnt} Fins</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-semibold mb-1.5">Material</label>
                        <select
                          disabled={disabled}
                          value={design.fins.material}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, material: e.target.value },
                            }))
                          }
                          className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                        >
                          {Object.entries(FIN_MAT).map(([k, fm]) => (
                            <option key={k} value={k}>
                              {fm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-semibold mb-1.5">Airfoil Profile</label>
                        <select
                          disabled={disabled}
                          value={design.fins.profile}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, profile: e.target.value },
                            }))
                          }
                          className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                        >
                          {Object.entries(FIN_PROFILE).map(([k, fp]) => (
                            <option key={k} value={k}>
                              {fp.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="flex justify-between text-xs font-semibold">
                          <span>Root Chord</span>
                          <span className="font-mono text-primary">{(design.fins.root * 1000).toFixed(0)} mm</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0.03}
                          max={vclass === "hpr" ? 0.35 : 0.18}
                          step={0.005}
                          value={design.fins.root}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, root: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="flex justify-between text-xs font-semibold">
                          <span>Tip Chord</span>
                          <span className="font-mono text-primary">{(design.fins.tip * 1000).toFixed(0)} mm</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0.01}
                          max={vclass === "hpr" ? 0.25 : 0.14}
                          step={0.005}
                          value={design.fins.tip}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, tip: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="flex justify-between text-xs font-semibold">
                          <span>Fin Span</span>
                          <span className="font-mono text-primary">{(design.fins.span * 1000).toFixed(0)} mm</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0.015}
                          max={vclass === "hpr" ? 0.18 : 0.12}
                          step={0.005}
                          value={design.fins.span}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, span: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="flex justify-between text-xs font-semibold">
                          <span>Fin Sweep</span>
                          <span className="font-mono text-primary">{(design.fins.sweep * 1000).toFixed(0)} mm</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0}
                          max={vclass === "hpr" ? 0.25 : 0.14}
                          step={0.005}
                          value={design.fins.sweep}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, sweep: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="flex justify-between text-xs font-semibold">
                          <span>Fin Cant</span>
                          <span className="font-mono text-primary">{design.fins.cant.toFixed(1)} deg</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={-4}
                          max={4}
                          step={0.5}
                          value={design.fins.cant}
                          onChange={(e) =>
                            patchDesign("vehicle", (p) => ({
                              ...p,
                              fins: { ...p.fins, cant: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5 border-t border-border/60">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Surface Finish</label>
                  <select
                    disabled={disabled}
                    value={design.finish}
                    onChange={(e) =>
                      patchDesign("vehicle", (p) => ({ ...p, finish: e.target.value }))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                  >
                    {Object.entries(FINISH).map(([k, f]) => (
                      <option key={k} value={k}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Launch Guide</label>
                  <select
                    disabled={disabled}
                    value={design.lug}
                    onChange={(e) =>
                      patchDesign("vehicle", (p) => ({ ...p, lug: e.target.value }))
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                  >
                    {Object.entries(LUGS).map(([k, l]) => (
                      <option key={k} value={k}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === "propulsion" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div className="flex flex-wrap gap-2">
                {vMeta.props.map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      patchDesign("propulsion", (p) => ({
                        ...p,
                        prop: { ...p.prop, type: pt },
                      }))
                    }
                    className={`h-11 px-4 rounded-xl text-sm font-bold uppercase transition-colors ${
                      design.prop.type === pt
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "bg-muted text-foreground hover:bg-muted/80"
                    }`}
                  >
                    {pt}
                  </button>
                ))}
              </div>

              {design.prop.type === "water" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Water Fill</span>
                      <span className="font-mono text-primary">{(design.prop.water.fill * 100).toFixed(0)}%</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.1}
                      max={0.75}
                      step={0.01}
                      value={design.prop.water.fill}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, water: { ...p.prop.water, fill: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Pressure</span>
                      <span className="font-mono text-primary">{design.prop.water.pressure.toFixed(1)} bar</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={1.5}
                      max={8.0}
                      step={0.1}
                      value={design.prop.water.pressure}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, water: { ...p.prop.water, pressure: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Nozzle Dia</span>
                      <span className="font-mono text-primary">{design.prop.water.nozzle.toFixed(1)} mm</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={10}
                      max={28}
                      step={0.5}
                      value={design.prop.water.nozzle}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, water: { ...p.prop.water, nozzle: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                </div>
              )}

              {design.prop.type === "solid" && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Certified Solid Motor Catalog (30 Motors)</label>
                    <select
                      disabled={disabled}
                      value={design.prop.solid.real || "__custom__"}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: {
                            ...p.prop,
                            solid: {
                              ...p.prop.solid,
                              real: e.target.value === "__custom__" ? undefined : e.target.value,
                            },
                          },
                        }))
                      }
                      className="w-full h-11 px-3.5 rounded-xl border border-border bg-background text-sm"
                    >
                      <option value="__custom__">Parametric Class / Grain Designer</option>
                      {REAL_MOTORS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.cls}, {m.I.toFixed(1)} N-s, {m.dia} mm)
                        </option>
                      ))}
                    </select>
                  </div>

                  {!design.prop.solid.real && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-sm font-semibold mb-1.5">Impulse Class</label>
                        <select
                          disabled={disabled}
                          value={design.prop.solid.cls}
                          onChange={(e) =>
                            patchDesign("propulsion", (p) => ({
                              ...p,
                              prop: { ...p.prop, solid: { ...p.prop.solid, cls: Number(e.target.value) } },
                            }))
                          }
                          className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                        >
                          {SOLID.map((s) => (
                            <option key={s.cls} value={s.i}>
                              Class {s.cls} ({s.I.toFixed(0)} N-s)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-semibold mb-1.5">Thrust Curve</label>
                        <select
                          disabled={disabled}
                          value={design.prop.solid.curve}
                          onChange={(e) =>
                            patchDesign("propulsion", (p) => ({
                              ...p,
                              prop: { ...p.prop, solid: { ...p.prop.solid, curve: e.target.value } },
                            }))
                          }
                          className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                        >
                          {Object.entries(CURVES).map(([k, cv]) => (
                            <option key={k} value={k}>
                              {cv.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="flex justify-between text-sm font-semibold">
                          <span>Burn Time</span>
                          <span className="font-mono text-primary">{design.prop.solid.burn.toFixed(1)} s</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0.5}
                          max={6.0}
                          step={0.1}
                          value={design.prop.solid.burn}
                          onChange={(e) =>
                            patchDesign("propulsion", (p) => ({
                              ...p,
                              prop: { ...p.prop, solid: { ...p.prop.solid, burn: Number(e.target.value) } },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Motor Ejection Delay</span>
                      <span className="font-mono text-primary">{design.prop.solid.delay} s</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0}
                      max={18}
                      step={1}
                      value={design.prop.solid.delay}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, solid: { ...p.prop.solid, delay: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                </div>
              )}

              {design.prop.type === "hybrid" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Fuel Grain</label>
                    <select
                      disabled={disabled}
                      value={design.prop.hybrid.fuel}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, hybrid: { ...p.prop.hybrid, fuel: e.target.value } },
                        }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                    >
                      <option value="htpb">HTPB Rubber</option>
                      <option value="paraffin">Paraffin Wax</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>N2O Oxidizer</span>
                      <span className="font-mono text-primary">{design.prop.hybrid.ox.toFixed(1)} kg</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.5}
                      max={6.0}
                      step={0.1}
                      value={design.prop.hybrid.ox}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, hybrid: { ...p.prop.hybrid, ox: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Initial Ox Flow</span>
                      <span className="font-mono text-primary">{design.prop.hybrid.flow.toFixed(2)} kg/s</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.3}
                      max={2.5}
                      step={0.05}
                      value={design.prop.hybrid.flow}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, hybrid: { ...p.prop.hybrid, flow: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                </div>
              )}

              {design.prop.type === "liquid" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Propellant Pair</label>
                    <select
                      disabled={disabled}
                      value={design.prop.liquid.combo}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, combo: e.target.value } },
                        }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                    >
                      {Object.entries(LCOMBO).map(([k, lc]) => (
                        <option key={k} value={k}>
                          {lc.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Thrust</span>
                      <span className="font-mono text-primary">{design.prop.liquid.thrust} N</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={400}
                      max={5000}
                      step={100}
                      value={design.prop.liquid.thrust}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, thrust: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Burn Time</span>
                      <span className="font-mono text-primary">{design.prop.liquid.burn} s</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={2}
                      max={15}
                      step={0.5}
                      value={design.prop.liquid.burn}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, burn: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Chamber Pressure</span>
                      <span className="font-mono text-primary">{design.prop.liquid.pc} bar</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={10}
                      max={50}
                      step={1}
                      value={design.prop.liquid.pc}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, pc: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Mixture O/F</span>
                      <span className="font-mono text-primary">{design.prop.liquid.of.toFixed(1)}</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.8}
                      max={6.0}
                      step={0.1}
                      value={design.prop.liquid.of}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, of: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Expansion Ratio</span>
                      <span className="font-mono text-primary">{design.prop.liquid.eps.toFixed(1)}</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={2}
                      max={12}
                      step={0.5}
                      value={design.prop.liquid.eps}
                      onChange={(e) =>
                        patchDesign("propulsion", (p) => ({
                          ...p,
                          prop: { ...p.prop, liquid: { ...p.prop.liquid, eps: Number(e.target.value) } },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                </div>
              )}

              <RocketSvgPlot
                title="Static Test Stand Thrust Curve"
                xLabel="Time (s)"
                yLabel="Thrust (N)"
                height={185}
                series={[{ label: derived.motor.stats.label, color: "hsl(var(--primary))", pts: thrustPts }]}
              />

              <div className="grid grid-cols-3 gap-3">
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Peak Thrust</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{stTest.peak.toFixed(1)} N</div>
                </div>
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Total Impulse</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{stTest.impulse.toFixed(1)} N-s</div>
                </div>
                <div className="p-4 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Burn Duration</div>
                  <div className="text-xl font-extrabold font-mono mt-1">{stTest.burn.toFixed(2)} s</div>
                </div>
              </div>
            </div>
          )}

          {tab === "configure" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-6">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">Recovery Configuration</span>
                <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={design.recovery.installed}
                    onChange={(e) =>
                      patchDesign("configure", (p) => ({
                        ...p,
                        recovery: { ...p.recovery, installed: e.target.checked },
                      }))
                    }
                    className="size-4 accent-primary"
                  />
                  <span>Parachute Installed</span>
                </label>
              </div>

              {design.recovery.installed && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Deployment Trigger</label>
                    <select
                      disabled={disabled}
                      value={design.recovery.deploy}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          recovery: { ...p.recovery, deploy: e.target.value },
                        }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm uppercase"
                    >
                      {vMeta.deploys.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-semibold mb-1.5">Canopy Profile</label>
                    <select
                      disabled={disabled}
                      value={design.recovery.type}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          recovery: { ...p.recovery, type: e.target.value },
                        }))
                      }
                      className="w-full h-11 px-3 rounded-xl border border-border bg-background text-sm"
                    >
                      {Object.entries(CHUTES).map(([k, ch]) => (
                        <option key={k} value={k}>
                          {ch.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Main Chute Dia</span>
                      <span className="font-mono text-primary">{design.recovery.chuteD.toFixed(2)} m</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.15}
                      max={vclass === "hpr" ? 3.0 : 1.0}
                      step={0.05}
                      value={design.recovery.chuteD}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          recovery: { ...p.recovery, chuteD: Number(e.target.value) },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  {design.recovery.deploy === "timer" && (
                    <div className="space-y-2">
                      <label className="flex justify-between text-sm font-semibold">
                        <span>Timer Delay</span>
                        <span className="font-mono text-primary">{design.recovery.delay} s</span>
                      </label>
                      <input
                        type="range"
                        disabled={disabled}
                        min={1}
                        max={20}
                        step={0.5}
                        value={design.recovery.delay}
                        onChange={(e) =>
                          patchDesign("configure", (p) => ({
                            ...p,
                            recovery: { ...p.recovery, delay: Number(e.target.value) },
                          }))
                        }
                        className="w-full h-2 accent-primary"
                      />
                    </div>
                  )}
                  {design.recovery.deploy === "dual" && (
                    <>
                      <div className="space-y-2">
                        <label className="flex justify-between text-sm font-semibold">
                          <span>Drogue Dia</span>
                          <span className="font-mono text-primary">{design.recovery.drogueD.toFixed(2)} m</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={0.2}
                          max={1.0}
                          step={0.05}
                          value={design.recovery.drogueD}
                          onChange={(e) =>
                            patchDesign("configure", (p) => ({
                              ...p,
                              recovery: { ...p.recovery, drogueD: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="flex justify-between text-sm font-semibold">
                          <span>Main Deploy Alt</span>
                          <span className="font-mono text-primary">{design.recovery.mainAlt} m</span>
                        </label>
                        <input
                          type="range"
                          disabled={disabled}
                          min={100}
                          max={800}
                          step={25}
                          value={design.recovery.mainAlt}
                          onChange={(e) =>
                            patchDesign("configure", (p) => ({
                              ...p,
                              recovery: { ...p.recovery, mainAlt: Number(e.target.value) },
                            }))
                          }
                          className="w-full h-2 accent-primary"
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="pt-5 border-t border-border/60 space-y-4">
                <div className="text-xs font-bold uppercase tracking-wider text-primary">Launch Rail & Environment</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Rail Length</span>
                      <span className="font-mono text-primary">{design.env.rail.toFixed(1)} m</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0.5}
                      max={6.0}
                      step={0.1}
                      value={design.env.rail}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          env: { ...p.env, rail: Number(e.target.value) },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Launch Angle</span>
                      <span className="font-mono text-primary">{design.env.angle.toFixed(1)} deg</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={-15}
                      max={15}
                      step={0.5}
                      value={design.env.angle}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          env: { ...p.env, angle: Number(e.target.value) },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="flex justify-between text-sm font-semibold">
                      <span>Crosswind Speed</span>
                      <span className="font-mono text-primary">{design.env.wind.toFixed(1)} m/s</span>
                    </label>
                    <input
                      type="range"
                      disabled={disabled}
                      min={0}
                      max={14}
                      step={0.5}
                      value={design.env.wind}
                      onChange={(e) =>
                        patchDesign("configure", (p) => ({
                          ...p,
                          env: { ...p.env, wind: Number(e.target.value) },
                        }))
                      }
                      className="w-full h-2 accent-primary"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === "avionics" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/60">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                    <Cpu className="size-4" />
                  </div>
                  <span className="text-base font-bold text-foreground">Avionics Bench & Wiring Harness</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => loadAvPreset("std")}
                    className="h-9 px-3 rounded-xl bg-muted hover:bg-muted/80 text-xs font-semibold"
                  >
                    Standard Preset
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => loadAvPreset("hpr")}
                    className="h-9 px-3 rounded-xl bg-muted hover:bg-muted/80 text-xs font-semibold"
                  >
                    HPR Dual-Deploy Preset
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={autoWire}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
                  >
                    <Wrench className="size-3.5" />
                    <span>Auto-Wire Harness</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDatasheet((s) => !s)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold"
                  >
                    <BookOpen className="size-3.5" />
                    <span>Datasheets</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {Object.entries(AVCAT).map(([k, cat]) => (
                  <div key={k} className="p-3.5 rounded-xl border border-border bg-background/70 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{cat.label}</span>
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={design.av.mounted[k] != null}
                          onChange={(e) =>
                            patchDesign("avionics", (p) => {
                              const nextM = { ...p.av.mounted };
                              if (e.target.checked) nextM[k] = Object.keys(nextM).length;
                              else delete nextM[k];
                              return { ...p, av: { ...p.av, mounted: nextM, integrated: true } };
                            })
                          }
                          className="accent-primary"
                        />
                        <span>Mount</span>
                      </label>
                    </div>
                    <select
                      disabled={disabled}
                      value={design.av.sel[k] || "none"}
                      onChange={(e) =>
                        patchDesign("avionics", (p) => ({
                          ...p,
                          av: { ...p.av, sel: { ...p.av.sel, [k]: e.target.value } },
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-border bg-card text-sm"
                    >
                      {cat.opts.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl border border-border bg-background/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold">
                    Bus Integrity ({avStat.IC.nErr} errors) · Endurance {avStat.enduranceH.toFixed(1)} h
                  </span>
                  <div className="flex gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold ${
                        avStat.power ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      Power {avStat.power ? "OK" : "Off"}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-xl text-xs font-semibold ${
                        avStat.canDeploy ? "bg-emerald-500/15 text-emerald-500" : "bg-muted text-foreground"
                      }`}
                    >
                      Pyro Deploy {avStat.canDeploy ? "Armed" : "Inactive"}
                    </span>
                  </div>
                </div>

                {!disabled && allPins.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      value={wireA}
                      onChange={(e) => setWireA(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-border bg-card text-sm"
                    >
                      <option value="">Pin A...</option>
                      {allPins.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label} ({SIG_LABEL[p.sig] || p.sig})
                        </option>
                      ))}
                    </select>
                    <select
                      value={wireB}
                      onChange={(e) => setWireB(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-border bg-card text-sm"
                    >
                      <option value="">Pin B...</option>
                      {allPins.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label} ({SIG_LABEL[p.sig] || p.sig})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={addWire}
                      className="h-10 px-4 rounded-xl bg-secondary text-secondary-foreground text-sm font-semibold"
                    >
                      Connect
                    </button>
                  </div>
                )}

                {design.av.wires.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1 max-h-32 overflow-y-auto">
                    {design.av.wires.map(([a, b], idx) => (
                      <button
                        key={`${a}-${b}-${idx}`}
                        type="button"
                        disabled={disabled}
                        onClick={() => removeWire(idx)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-border bg-card text-xs font-mono hover:border-destructive/50"
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: SIG_COLOR.i2c }}
                        />
                        <span>{a} -&gt; {b}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {showDatasheet && dsEntry && (
                <div className="p-4 rounded-xl border border-primary/40 bg-primary/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-primary">
                      Component Datasheet Reference
                    </span>
                    <select
                      value={dsPartId}
                      onChange={(e) => setDsPartId(e.target.value)}
                      className="h-10 px-3 rounded-xl border border-border bg-background text-sm"
                    >
                      {Object.entries(DATASHEET).map(([id, d]) => (
                        <option key={id} value={id}>
                          {d.part} ({d.mfr})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm text-foreground">
                    {dsEntry.kv.map(([k, v]) => (
                      <div key={k} className="bg-card p-3 rounded-xl border border-border">
                        <span className="font-semibold">{k}:</span> {v}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "simulate" && (
            <div className="rounded-xl border border-border bg-card p-6 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">CG (Wet / Dry)</div>
                  <div className="text-sm font-bold font-mono mt-1">
                    {derived.cgL.toFixed(3)} m / {derived.cgDry.toFixed(3)} m
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Center of Pressure</div>
                  <div className="text-lg font-bold font-mono mt-0.5">{derived.cp.toFixed(3)} m</div>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Rail Exit Speed</div>
                  <div className="text-lg font-bold font-mono mt-0.5">{derived.vRail.toFixed(1)} m/s</div>
                </div>
                <div className="p-3.5 rounded-xl border border-border bg-background/70">
                  <div className="text-xs text-muted-foreground">Zero-Lift Cd0</div>
                  <div className="text-lg font-bold font-mono mt-0.5">{derived.Cd.toFixed(3)}</div>
                </div>
              </div>

              <div className="overflow-x-auto border border-border rounded-xl">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-muted/50 border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="py-3 px-4">Component</th>
                      <th className="py-3 px-4">Mass</th>
                      <th className="py-3 px-4">Station (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derived.comps.map((c) => (
                      <tr key={c.id} className="border-b border-border/60 last:border-b-0">
                        <td className="py-2.5 px-4 font-semibold">{c.name}</td>
                        <td className="py-2.5 px-4 font-mono">{(c.m * 1000).toFixed(1)} g</td>
                        <td className="py-2.5 px-4 font-mono">{c.x.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {!disabled && (
                <button
                  type="button"
                  onClick={() => mark(["plan", "vehicle", "propulsion", "configure", "simulate"])}
                  className="h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-600/90 text-white text-sm font-semibold"
                >
                  Confirm Vehicle Readiness for Launch
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
