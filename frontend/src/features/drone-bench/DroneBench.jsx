import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Cpu, Lock, Radio, Target } from "lucide-react";
import { TileField } from "@/pages/learn/board/TileField";
import { STEP_ICON } from "@/pages/learn/board/roadmap";
import { PHASES, PHASE_TO_BACKEND, BACKEND_TO_PHASE, useBenchStore } from "./store.js";
import { KITS } from "./engine/kits.js";
import { LIVE } from "./engine/soft/live.js";
import { sanitizeStateForServer } from "./extractVerified.js";
import BasicsPhase from "./phases/BasicsPhase.jsx";
import FlightLab from "./phases/FlightLab.jsx";
import Mechanical from "./phases/Mechanical.jsx";
import Electrical from "./phases/Electrical.jsx";
import Software from "./phases/Software.jsx";
import DiyBench from "./phases/DiyBench.jsx";
import PCB from "./phases/PCB.jsx";
import Micro from "./phases/Micro.jsx";
import LiveDrone from "./components/LiveDrone.jsx";
import { DronePhaseDrawer } from "./components/DronePhaseDrawer";
import { ToastHost } from "./components/Toasts.jsx";
import { useViewportMode } from "./hooks/useViewportMode";

const liveSub = (f) => LIVE.subscribe(f);
const liveSnap = () => (LIVE.on ? LIVE.src : "");

function QuadKitGlyph({ kitId, active }) {
  return (
    <svg viewBox="0 0 40 40" className="w-9 h-9 shrink-0">
      <line x1="9" y1="9" x2="31" y2="31" className={active ? "stroke-primary" : "stroke-muted-foreground"} strokeWidth="2.2" strokeLinecap="round" />
      <line x1="31" y1="9" x2="9" y2="31" className={active ? "stroke-primary" : "stroke-muted-foreground"} strokeWidth="2.2" strokeLinecap="round" />
      <rect
        x="15"
        y="15"
        width="10"
        height="10"
        rx="2.5"
        className={active ? "fill-primary/25 stroke-primary" : "fill-muted stroke-muted-foreground"}
        strokeWidth="1.5"
      />
      {[
        [9, 9],
        [31, 9],
        [9, 31],
        [31, 31],
      ].map(([cx, cy]) => (
        <circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r={kitId === "br" ? 4.5 : 5.5}
          className={active ? "fill-primary/15 stroke-primary" : "fill-background stroke-muted-foreground"}
          strokeWidth="1.4"
        />
      ))}
    </svg>
  );
}

export default function DroneBench(props) {
  return <Bench {...props} />;
}

function Bench({
  storageKey = "spacepoint-drone-bench-react-v1",
  initial,
  serverState = null,
  serverActiveKit = null,
  serverPhase = null,
  initialOpenStep = null,
  includedSteps = null,
  stepGates = null,
  frozenSteps = [],
  confirmedSteps = [],
  stepsValid = null,
  pcbWaived = false,
  attemptStatus = "in_progress",
  confirmingStep = null,
  readOnly = false,
  onStateChange,
  onConfirmStep,
  onWaivePcb,
  onRunComplete,
  onActiveStepChange,
  cohortId = "",
  className = "",
}) {
  const initialMerged = useMemo(() => {
    if (serverState && typeof serverState === "object") {
      return {
        ...serverState,
        ...(serverActiveKit ? { kit: serverActiveKit } : {}),
        ...(serverPhase ? { phase: BACKEND_TO_PHASE[serverPhase] || serverPhase } : {}),
        pcb_waived: !!pcbWaived,
      };
    }
    return initial || undefined;
  }, []); // eslint-disable-line

  const [state, dispatch] = useBenchStore(storageKey, initialMerged);
  const [live, setLive] = useState(false);
  const [flightExpanded, setFlightExpanded] = useState(false);
  const { isCompact } = useViewportMode();
  const liveSrc = useSyncExternalStore(liveSub, liveSnap);

  const visiblePhases = useMemo(
    () =>
      PHASES.filter((p) => {
        const bk = PHASE_TO_BACKEND[p.id];
        return !includedSteps || includedSteps[bk] !== false;
      }),
    [includedSteps],
  );

  const [openPhase, setOpenPhase] = useState(() => {
    if (initialOpenStep) {
      const mapped = BACKEND_TO_PHASE[initialOpenStep] || initialOpenStep;
      if (visiblePhases.some((p) => p.id === mapped)) return mapped;
    }
    return null;
  });

  useEffect(() => {
    if (openPhase !== "flight") {
      setFlightExpanded(false);
    }
  }, [openPhase]);

  const hydratedRef = useRef(false);
  useEffect(() => {
    if (!hydratedRef.current && serverState && typeof serverState === "object") {
      hydratedRef.current = true;
      dispatch({
        type: "replace",
        state: {
          ...serverState,
          kit: serverActiveKit || serverState.kit || "aio",
          phase: serverPhase ? BACKEND_TO_PHASE[serverPhase] || serverPhase : state.phase,
          pcb_waived: !!pcbWaived,
        },
      });
    }
  }, [serverState, serverActiveKit, serverPhase, pcbWaived]); // eslint-disable-line

  useEffect(() => {
    if (serverPhase) {
      const ph = BACKEND_TO_PHASE[serverPhase] || serverPhase;
      if (ph && ph !== state.phase) {
        dispatch({ type: "phase", phase: ph });
      }
    }
  }, [serverPhase]); // eslint-disable-line

  const activeBenchPhase = openPhase || state.phase || "basics";
  const currentBackendStep = PHASE_TO_BACKEND[activeBenchPhase] || "basics";

  useEffect(() => {
    onActiveStepChange?.(currentBackendStep);
  }, [currentBackendStep, onActiveStepChange]);

  const syncTimer = useRef(null);
  const lastJsonRef = useRef("");
  const latestPayloadRef = useRef(null);
  useEffect(() => {
    if (readOnly || !onStateChange) return;
    const payload = {
      active_kit: state.kit || "aio",
      active_step: currentBackendStep,
      state: sanitizeStateForServer(state),
      pcb_waived: !!state.pcb_waived || !!pcbWaived,
      points_earned: Math.max(0, Number(state.score || 0)),
    };
    latestPayloadRef.current = payload;
    const serialized = JSON.stringify(payload);
    if (serialized === lastJsonRef.current) return;
    clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => {
      lastJsonRef.current = serialized;
      onStateChange(payload);
    }, 650);
    return () => clearTimeout(syncTimer.current);
  }, [state, currentBackendStep, pcbWaived, readOnly, onStateChange]);

  const flushSyncNow = async () => {
    if (readOnly || !onStateChange || !latestPayloadRef.current) return;
    clearTimeout(syncTimer.current);
    const serialized = JSON.stringify(latestPayloadRef.current);
    if (serialized !== lastJsonRef.current) {
      lastJsonRef.current = serialized;
      await onStateChange(latestPayloadRef.current);
    }
  };

  const isPhaseLocked = (phaseId) => {
    const bk = PHASE_TO_BACKEND[phaseId];
    return !!(stepGates && stepGates[bk] === false);
  };

  const isPhaseFrozen = frozenSteps.includes(currentBackendStep);
  const isPhaseConfirmed = confirmedSteps.includes(currentBackendStep);
  const isCurrentValid = !!(stepsValid && stepsValid[currentBackendStep]);
  const kitEditAllowed = !readOnly && attemptStatus === "in_progress";

  const handleRunComplete = (res, run) => {
    const missionKey = res?.mission || res?.key;
    if (missionKey) {
      const flights = {
        ...(state.flights || {}),
        [missionKey]: {
          passed: !!(state.flights?.[missionKey]?.passed || res.pass || missionKey === "free" || missionKey === "soccer_mp"),
          score: Math.max(Number(state.flights?.[missionKey]?.score ?? 0), Number(res.pe ?? 0)),
          summary: res.summary || "",
        },
      };
      dispatch({ type: "replace", state: { ...state, flights } });
    }
    onRunComplete?.(res, run);
  };

  const handleOpenTile = (phaseId) => {
    if (isPhaseLocked(phaseId)) return;
    dispatch({ type: "phase", phase: phaseId });
    setOpenPhase(phaseId);
  };

  const handleConfirmOpenStep = async () => {
    if (!openPhase || !onConfirmStep) return;
    await flushSyncNow();
    const ok = await onConfirmStep(PHASE_TO_BACKEND[openPhase] || openPhase);
    if (ok !== false) setOpenPhase(null);
  };

  const handleWaivePcbAndClose = async () => {
    if (!onWaivePcb) return;
    await flushSyncNow();
    const ok = await onWaivePcb();
    if (ok !== false) setOpenPhase(null);
  };

  const tiles = visiblePhases.map((p) => {
    const bk = PHASE_TO_BACKEND[p.id];
    const locked = isPhaseLocked(p.id);
    const confirmed = confirmedSteps.includes(bk);
    const valid = Boolean(stepsValid && stepsValid[bk]);
    const isPcbAio = bk === "pcb" && state.kit === "aio";
    const meta = !locked && !confirmed
      ? valid
        ? "Ready to confirm"
        : isPcbAio
          ? pcbWaived
            ? "AIO integrated"
            : "Optional AIO"
          : null
      : null;
    return {
      id: p.id,
      title: p.name,
      state: locked ? "locked" : confirmed ? "cleared" : "live",
      icon: locked ? Lock : STEP_ICON[bk] ?? Cpu,
      optional: isPcbAio,
      meta,
      lockHint: locked ? "Complete the prerequisite step to unlock." : undefined,
    };
  });

  const liveTile = tiles.find((t) => t.state === "live") ?? null;
  const openMeta = PHASES.find((p) => p.id === openPhase) || PHASES[0];
  const confirmedCount = visiblePhases.filter((p) => confirmedSteps.includes(PHASE_TO_BACKEND[p.id])).length;
  const activeKitMeta = KITS[state.kit] || KITS.aio;
  const isFlightImmersive = openPhase === "flight" && (isCompact || flightExpanded);

  return (
    <ToastHost>
      <div className={"mx-auto max-w-[1100px] w-full px-5 sm:px-8 py-6 sm:py-8 flex flex-col gap-6 " + className}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-2.5">
            <div className="w-fit flex items-center gap-2 text-xs font-semibold uppercase tracking-wide px-3 py-1.5 rounded-[10px] bg-primary/10 text-primary">
              <Cpu className="size-3.5" />
              <span>Drone Bench</span>
              <span className="text-foreground">{activeKitMeta.name}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-foreground">
              Quadcopter Engineering Bench
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/learn/drone-soccer"
              search={cohortId ? { cohort: cohortId } : {}}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-[10px] bg-primary text-primary-foreground hover:bg-primary/90 text-base font-bold transition-colors cursor-pointer"
            >
              <Target className="size-4 shrink-0" />
              <span>Live Drone Soccer</span>
            </Link>
            <button
              type="button"
              onClick={() => setLive(true)}
              className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[10px] border text-sm font-semibold transition-colors cursor-pointer ${
                liveSrc
                  ? "border-green-500/40 bg-green-500/15 text-green-600"
                  : "border-border bg-card hover:bg-muted text-foreground"
              }`}
            >
              <Radio className="size-4" />
              <span>{liveSrc ? "Live IMU" : "Live drone"}</span>
            </button>

            <div className="px-3.5 h-10 rounded-[10px] border border-border bg-card inline-flex items-center gap-2.5 text-sm font-mono tabular-nums">
              <span>
                <strong className="text-foreground">{state.score}</strong>{" "}
                <span className="text-muted-foreground text-xs">pts</span>
              </span>
              <span className="text-border">|</span>
              <span>
                <strong className="text-foreground">{state.mistakes}</strong>{" "}
                <span className="text-muted-foreground text-xs">err</span>
              </span>
            </div>

            {readOnly ? (
              <div className="flex items-center gap-1.5 text-sm font-semibold text-green-600 px-2">
                <CheckCircle2 className="size-5" /> Complete
              </div>
            ) : (
              <div className="px-4 h-10 rounded-[10px] border border-border bg-card inline-flex items-center text-sm font-semibold text-foreground tabular-nums">
                {confirmedCount} / {visiblePhases.length} Phases
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {Object.values(KITS).map((k) => {
            const active = (state.kit || "aio") === k.id;
            return (
              <button
                key={k.id}
                type="button"
                disabled={!kitEditAllowed}
                onClick={() => dispatch({ type: "kit", kit: k.id })}
                className={`text-left p-4 rounded-[10px] border transition-all flex items-center gap-3.5 cursor-pointer disabled:cursor-not-allowed ${
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary/30 text-foreground"
                    : "border-border bg-card hover:bg-muted/40 text-foreground"
                }`}
              >
                <QuadKitGlyph kitId={k.id} active={active} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{k.name}</span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-[10px] bg-muted text-muted-foreground shrink-0">
                      {k.tag}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mt-1 tabular-nums">
                    <span>{Math.round(k.veh.auw)} g</span>
                    <span>{k.veh.cells}S {k.veh.mah} mAh</span>
                    <span>{k.veh.tw.toFixed(1)}:1 T/W</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <TileField
          items={tiles}
          liveTaskId={liveTile?.id ?? null}
          onOpenItem={(tile) => handleOpenTile(tile.id)}
        />
      </div>

      <DronePhaseDrawer
        phaseId={openPhase}
        phaseTitle={openMeta.name}
        kit={state.kit || "aio"}
        kitOptions={Object.values(KITS).map((k) => ({ id: k.id, name: k.name, tag: k.tag }))}
        fullBleed={openPhase !== "basics"}
        immersive={isFlightImmersive}
        canEdit={kitEditAllowed}
        isValid={isCurrentValid}
        isConfirmed={isPhaseConfirmed}
        isFrozen={isPhaseFrozen}
        pcbWaived={!!state.pcb_waived || !!pcbWaived}
        confirming={confirmingStep === currentBackendStep}
        readOnly={readOnly}
        score={state.score}
        mistakes={state.mistakes}
        liveOn={!!liveSrc}
        onSelectKit={(kitId) => dispatch({ type: "kit", kit: kitId })}
        onOpenLive={() => setLive(true)}
        onClose={() => setOpenPhase(null)}
        onConfirm={onConfirmStep && attemptStatus === "in_progress" ? handleConfirmOpenStep : undefined}
        onWaivePcb={onWaivePcb ? handleWaivePcbAndClose : undefined}
      >
        {openPhase === "basics" ? (
          <BasicsPhase
            state={state}
            dispatch={dispatch}
            onNextPhase={() => handleOpenTile("elec")}
          />
        ) : (
          <div className="db-app flex-1 min-h-0 h-full">
            {openPhase === "flight" && (
              <FlightLab
                state={state}
                dispatch={dispatch}
                onRunComplete={handleRunComplete}
                cohortId={cohortId}
                immersive={isFlightImmersive}
                onToggleImmersive={!isCompact ? () => setFlightExpanded((v) => !v) : undefined}
                benchControls={{
                  onClose: () => setOpenPhase(null),
                  kit: state.kit || "aio",
                  kitOptions: Object.values(KITS).map((k) => ({ id: k.id, name: k.name, tag: k.tag })),
                  canEdit: kitEditAllowed,
                  onSelectKit: (kitId) => dispatch({ type: "kit", kit: kitId }),
                  liveOn: !!liveSrc,
                  onOpenLive: () => setLive(true),
                  score: state.score,
                  mistakes: state.mistakes,
                  isValid: isCurrentValid,
                  isConfirmed: isPhaseConfirmed,
                  isFrozen: isPhaseFrozen,
                  readOnly,
                  confirming: confirmingStep === currentBackendStep,
                  onConfirm: onConfirmStep && attemptStatus === "in_progress" ? handleConfirmOpenStep : undefined,
                }}
              />
            )}
            {openPhase === "mech" &&
              (state.kit === "br" ? (
                <Micro state={state} dispatch={dispatch} />
              ) : (
                <Mechanical state={state} dispatch={dispatch} />
              ))}
            {openPhase === "elec" &&
              (state.kit === "aio" ? (
                <Electrical state={state} dispatch={dispatch} />
              ) : (
                <DiyBench state={state} dispatch={dispatch} onGoPcb={() => handleOpenTile("pcb")} />
              ))}
            {openPhase === "soft" && <Software state={state} dispatch={dispatch} />}
            {openPhase === "pcb" && <PCB state={state} dispatch={dispatch} />}
          </div>
        )}
      </DronePhaseDrawer>

      {live && (
        <div className="db-app" style={{ minHeight: 0, height: 0 }}>
          <LiveDrone onClose={() => setLive(false)} />
        </div>
      )}
    </ToastHost>
  );
}
