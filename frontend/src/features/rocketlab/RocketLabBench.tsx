import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Lock, Rocket } from "lucide-react";
import { TileField } from "@/pages/learn/board/TileField";
import { STEP_ICON, type BoardTile, type MissionStepKey } from "@/pages/learn/board/roadmap";
import { DESIGNS, derive } from "./engine/rocketPhysics";
import { r2sDefault, r2sReqDefault } from "./engine/r2sEngine";
import type { RocketClass, RocketDesign, RocketStepKey } from "./engine/types";
import { RocketPhaseDrawer } from "./components/RocketPhaseDrawer";
import { BasicsView } from "./views/BasicsView";
import { DynamicsView } from "./views/DynamicsView";
import { PropulsionLabView } from "./views/PropulsionLabView";
import { EnginesVehiclesView } from "./views/EnginesVehiclesView";
import { VehicleDesignView } from "./views/VehicleDesignView";
import { FlightCampaignView, type FlightCampaignStateSlice } from "./views/FlightCampaignView";
import { Race2SpaceView, type R2SStateSlice } from "./views/Race2SpaceView";
import type { RocketFlightRunIn } from "@/api/missionsRocketLab";

const ROCKETLAB_STEPS: { key: RocketStepKey; label: string; tileLabel: string }[] = [
  { key: "basics", label: "Flight Foundations", tileLabel: "Foundations" },
  { key: "dynamics", label: "Flight Lifecycle", tileLabel: "Flight Lifecycle" },
  { key: "propulsion_lab", label: "Propulsion Lab", tileLabel: "Propulsion Lab" },
  { key: "engines_vehicles", label: "Engines & Vehicles", tileLabel: "Engines & Vehicles" },
  { key: "vehicle_design", label: "Vehicle Design", tileLabel: "Vehicle Design" },
  { key: "flight_campaign", label: "Flight Campaign", tileLabel: "Flight Campaign" },
  { key: "r2s", label: "Race 2 Space", tileLabel: "Race 2 Space" },
];

export interface RocketLabBenchProps {
  serverState?: Record<string, unknown>;
  serverClass?: RocketClass;
  serverName?: string;
  serverStep?: RocketStepKey;
  initialOpenStep?: RocketStepKey | null;
  includedSteps?: Record<string, boolean>;
  stepGates?: Record<string, boolean>;
  frozenSteps?: string[];
  confirmedSteps?: string[];
  stepsValid?: Record<string, boolean>;
  confirmingStep?: string | null;
  readOnly?: boolean;
  onStateChange?: (payload: {
    rocket_class: RocketClass;
    rocket_name: string;
    active_step: RocketStepKey;
    design_state: Record<string, unknown>;
  }) => void;
  onConfirmStep?: (stepKey: RocketStepKey) => void;
  onLogRun?: (run: RocketFlightRunIn) => void;
  onActiveStepChange?: (stepKey: RocketStepKey) => void;
  onCloseOpenStep?: () => void;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function boolMap(v: unknown): Record<string, boolean> {
  const o = asObj(v);
  const out: Record<string, boolean> = {};
  Object.entries(o).forEach(([k, val]) => {
    out[k] = Boolean(val);
  });
  return out;
}

export function RocketLabBench({
  serverState,
  serverClass = "water",
  serverName = "SpacePoint Rocket",
  serverStep = "basics",
  initialOpenStep = null,
  includedSteps,
  stepGates,
  frozenSteps = [],
  confirmedSteps = [],
  stepsValid = {},
  confirmingStep = null,
  readOnly = false,
  onStateChange,
  onConfirmStep,
  onLogRun,
  onActiveStepChange,
  onCloseOpenStep,
}: RocketLabBenchProps) {
  const visibleSteps = useMemo(
    () => ROCKETLAB_STEPS.filter((s) => !includedSteps || includedSteps[s.key] !== false),
    [includedSteps],
  );

  const [openStep, setOpenStep] = useState<RocketStepKey | null>(() => {
    if (initialOpenStep && visibleSteps.some((s) => s.key === initialOpenStep)) {
      return initialOpenStep;
    }
    return null;
  });

  const [activeStep, setActiveStep] = useState<RocketStepKey>(() => {
    if (initialOpenStep && visibleSteps.some((s) => s.key === initialOpenStep)) return initialOpenStep;
    if (visibleSteps.some((s) => s.key === serverStep)) return serverStep;
    return visibleSteps[0]?.key || "basics";
  });

  const [rocketClass, setRocketClass] = useState<RocketClass>(serverClass);
  const [design, setDesign] = useState<RocketDesign>(() => {
    const saved = asObj(asObj(serverState?.vehicle_design).design);
    if (saved && typeof saved.vclass === "string" && saved.nose && saved.fins && saved.prop) {
      return saved as unknown as RocketDesign;
    }
    const base = DESIGNS[serverClass] ? DESIGNS[serverClass]() : DESIGNS.water();
    if (serverName) base.name = serverName;
    return base;
  });

  const [localCompletedByStep, setLocalCompletedByStep] = useState<Record<string, Record<string, boolean>>>({});

  const completedByStep = useMemo(() => {
    const out: Record<string, Record<string, boolean>> = {};
    ROCKETLAB_STEPS.forEach((s) => {
      out[s.key] = {
        ...boolMap(asObj(serverState?.[s.key]).completed),
        ...(localCompletedByStep[s.key] || {}),
      };
    });
    return out;
  }, [serverState, localCompletedByStep]);

  const [campaignState, setCampaignState] = useState<FlightCampaignStateSlice>(() => {
    const fc = asObj(serverState?.flight_campaign);
    return {
      predictions: (asObj(fc.predictions) as Record<string, string>) || {},
      diagnoses: (asObj(fc.diagnoses) as Record<string, string>) || {},
      improve_count: Number(fc.improve_count || 0),
      report: typeof fc.report === "string" ? fc.report : "",
    };
  });

  const [r2sState, setR2sState] = useState<R2SStateSlice>(() => {
    const r2 = asObj(serverState?.r2s);
    const dObj = asObj(r2.design);
    const qObj = asObj(r2.req);
    return {
      design: dObj.fuel ? (dObj as unknown as R2SStateSlice["design"]) : r2sDefault(),
      req: qObj.Fmax ? (qObj as unknown as R2SStateSlice["req"]) : r2sReqDefault(),
      pid: (asObj(r2.pid) as Record<string, number>) || {},
      hazards: (asObj(r2.hazards) as Record<string, number>) || {},
      report: typeof r2.report === "string" ? r2.report : "",
    };
  });

  const derived = useMemo(() => derive(design), [design]);

  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const emitState = (
    nextStep: RocketStepKey,
    nextClass: RocketClass,
    nextDesign: RocketDesign,
    nextCompleted: Record<string, Record<string, boolean>>,
    nextCampaign: FlightCampaignStateSlice,
    nextR2s: R2SStateSlice,
  ) => {
    if (!onStateChange || readOnly) return;
    onStateChange({
      rocket_class: nextClass,
      rocket_name: nextDesign.name || "SpacePoint Rocket",
      active_step: nextStep,
      design_state: {
        ...(serverState || {}),
        basics: { completed: nextCompleted.basics || {}, quiz: asObj(asObj(serverState?.basics).quiz) },
        dynamics: { completed: nextCompleted.dynamics || {} },
        propulsion_lab: { completed: nextCompleted.propulsion_lab || {} },
        engines_vehicles: { completed: nextCompleted.engines_vehicles || {} },
        vehicle_design: { completed: nextCompleted.vehicle_design || {}, design: nextDesign },
        flight_campaign: {
          completed: nextCompleted.flight_campaign || {},
          ...nextCampaign,
        },
        r2s: {
          completed: nextCompleted.r2s || {},
          ...nextR2s,
        },
      },
    });
  };

  useEffect(() => {
    if (!dirtyRef.current) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      dirtyRef.current = false;
      emitState(activeStep, rocketClass, design, completedByStep, campaignState, r2sState);
    }, 350);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, rocketClass, design, completedByStep, campaignState, r2sState]);

  const effectiveStep = openStep || activeStep;
  const stepGated = Boolean(stepGates && stepGates[effectiveStep] === false);
  const stepFrozen = frozenSteps.includes(effectiveStep);
  const stepReadOnly = readOnly || stepGated || stepFrozen;
  const isConfirmed = confirmedSteps.includes(effectiveStep);
  const isValid = Boolean(stepsValid[effectiveStep]);

  const markSubsteps = (step: RocketStepKey, keys: string[]) => {
    if (stepReadOnly || keys.length === 0) return;
    dirtyRef.current = true;
    setLocalCompletedByStep((prev) => {
      const cur = prev[step] || {};
      const nextStepMap = { ...cur };
      keys.forEach((k) => {
        nextStepMap[k] = true;
      });
      return { ...prev, [step]: nextStepMap };
    });
  };

  const openPhase = (key: RocketStepKey) => {
    if (stepGates && stepGates[key] === false) return;
    setActiveStep(key);
    setOpenStep(key);
    if (onActiveStepChange) onActiveStepChange(key);
    dirtyRef.current = true;
  };

  const closePhase = () => {
    setOpenStep(null);
    onCloseOpenStep?.();
  };

  const handleConfirmOpenStep = () => {
    if (!openStep || !onConfirmStep) return;
    onConfirmStep(openStep);
    setOpenStep(null);
  };

  const handleSelectClass = (cls: RocketClass) => {
    if (stepReadOnly) return;
    const base = DESIGNS[cls] ? DESIGNS[cls]() : DESIGNS.water();
    setRocketClass(cls);
    setDesign(base);
    dirtyRef.current = true;
  };

  const handleChangeDesign = (updater: (prev: RocketDesign) => RocketDesign) => {
    if (stepReadOnly) return;
    dirtyRef.current = true;
    setDesign((prev) => updater(prev));
  };

  const handleUpdateCampaign = (patch: Partial<FlightCampaignStateSlice>) => {
    if (stepReadOnly) return;
    dirtyRef.current = true;
    setCampaignState((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateR2s = (patch: Partial<R2SStateSlice>) => {
    if (stepReadOnly) return;
    dirtyRef.current = true;
    setR2sState((prev) => ({ ...prev, ...patch }));
  };

  const tiles: BoardTile[] = visibleSteps.map((s) => {
    const locked = Boolean(stepGates && stepGates[s.key] === false);
    const confirmed = confirmedSteps.includes(s.key);
    const valid = Boolean(stepsValid[s.key]);
    const stepIcon = locked ? Lock : STEP_ICON[s.key as MissionStepKey] ?? Rocket;
    return {
      id: s.key,
      title: s.tileLabel,
      state: locked ? "locked" : confirmed ? "cleared" : "live",
      icon: stepIcon,
      meta: !locked && !confirmed && valid ? "Ready to confirm" : null,
      lockHint: locked ? "Complete the prerequisite step to unlock." : undefined,
    };
  });
  const liveTile = tiles.find((tile) => tile.state === "live") ?? null;
  const openMeta = ROCKETLAB_STEPS.find((s) => s.key === openStep) || ROCKETLAB_STEPS[0];
  const allConfirmedCount = visibleSteps.filter((s) => confirmedSteps.includes(s.key)).length;

  return (
    <div className="mx-auto max-w-[1100px] px-5 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-3">
          <div className="w-fit flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide px-3 py-1.5 rounded-[10px] bg-primary/10 text-primary">
            <Rocket className="size-3.5" /> RocketLab &middot; {rocketClass.toUpperCase()}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-foreground">
            {design.name || serverName || "SpacePoint Rocket"}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {readOnly ? (
            <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-500">
              <CheckCircle2 className="size-5" /> Complete
            </div>
          ) : (
            <div className="px-4 py-2 rounded-[10px] border border-border bg-card text-sm font-semibold text-foreground">
              {allConfirmedCount} / {visibleSteps.length} Phases
            </div>
          )}
        </div>
      </div>

      <TileField
        items={tiles}
        liveTaskId={liveTile?.id ?? null}
        onOpenItem={(tile) => openPhase(tile.id as RocketStepKey)}
      />

      <RocketPhaseDrawer
        stepKey={openStep}
        stepTitle={openMeta.label}
        rocketClass={rocketClass}
        isValid={isValid}
        isConfirmed={isConfirmed}
        isFrozen={stepFrozen}
        confirming={confirmingStep === openStep}
        readOnly={readOnly}
        onClose={closePhase}
        onConfirm={onConfirmStep ? handleConfirmOpenStep : undefined}
      >
        {openStep === "basics" && (
          <BasicsView
            completed={completedByStep.basics || {}}
            disabled={stepReadOnly}
            onCompleteSubstep={(sub) => markSubsteps("basics", [sub])}
          />
        )}

        {openStep === "dynamics" && (
          <DynamicsView
            completed={completedByStep.dynamics || {}}
            disabled={stepReadOnly}
            onCompleteSubstep={(sub) => markSubsteps("dynamics", [sub])}
          />
        )}

        {openStep === "propulsion_lab" && (
          <PropulsionLabView
            completed={completedByStep.propulsion_lab || {}}
            disabled={stepReadOnly}
            onMarkSubsteps={(keys) => markSubsteps("propulsion_lab", keys)}
            onLogRun={onLogRun}
          />
        )}

        {openStep === "engines_vehicles" && (
          <EnginesVehiclesView
            rocketClass={rocketClass}
            completed={completedByStep.engines_vehicles || {}}
            disabled={stepReadOnly}
            onMarkSubsteps={(keys) => markSubsteps("engines_vehicles", keys)}
            onLogRun={onLogRun}
          />
        )}

        {openStep === "vehicle_design" && (
          <VehicleDesignView
            design={design}
            derived={derived}
            completed={completedByStep.vehicle_design || {}}
            disabled={stepReadOnly}
            onChangeDesign={handleChangeDesign}
            onSelectClass={handleSelectClass}
            onMarkSubsteps={(keys) => markSubsteps("vehicle_design", keys)}
          />
        )}

        {openStep === "flight_campaign" && (
          <FlightCampaignView
            design={design}
            derived={derived}
            campaignState={campaignState}
            completed={completedByStep.flight_campaign || {}}
            disabled={stepReadOnly}
            onUpdateCampaign={handleUpdateCampaign}
            onMarkSubsteps={(keys) => markSubsteps("flight_campaign", keys)}
            onLogRun={onLogRun}
          />
        )}

        {openStep === "r2s" && (
          <Race2SpaceView
            rocketClass={rocketClass}
            r2sState={r2sState}
            completed={completedByStep.r2s || {}}
            disabled={stepReadOnly}
            onUpdateR2s={handleUpdateR2s}
            onMarkSubsteps={(keys) => markSubsteps("r2s", keys)}
            onLogRun={onLogRun}
          />
        )}
      </RocketPhaseDrawer>
    </div>
  );
}

export default RocketLabBench;
