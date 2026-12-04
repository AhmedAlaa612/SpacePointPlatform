import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { isAxiosError } from "axios";
import { ArrowLeft, CheckCircle2, ChevronRight, Lock, Rocket } from "lucide-react";
import RocketLabBench from "@/features/rocketlab/RocketLabBench";
import { ROCKET_FIELD_GUIDE_CHAPTERS } from "@/features/rocketlab/data/rocketGuideData";
import type { RocketClass, RocketStepKey } from "@/features/rocketlab/engine/types";
import {
 completeRocketLabMission,
 confirmRocketLabStep,
 fetchRocketLabState,
 logRocketLabFlight,
 patchRocketLabState,
 type RocketFlightRunIn,
 type RocketLabState,
} from "@/api/missionsRocketLab";
import { MissionFieldGuideDrawer } from "@/components/missions/MissionFieldGuideDrawer";
import { CompletionCelebration } from "./CompletionCelebration";

const STEP_LABELS: Record<RocketStepKey, string> = {
 basics: "Flight Foundations",
 dynamics: "Flight Lifecycle",
 propulsion_lab: "Propulsion Lab",
 engines_vehicles: "Engines & Vehicles",
 vehicle_design: "Vehicle Design",
 flight_campaign: "Flight Campaign",
 r2s: "Race 2 Space",
};

const ALL_STEP_KEYS: RocketStepKey[] = [
 "basics",
 "dynamics",
 "propulsion_lab",
 "engines_vehicles",
 "vehicle_design",
 "flight_campaign",
 "r2s",
];

function errorDetail(err: unknown, fallback: string): string {
 if (isAxiosError(err)) {
 const d = err.response?.data?.detail;
 if (typeof d === "string") return d;
 }
 return fallback;
}

export default function RocketLabMissionPage() {
 const { attemptId } = useParams({ strict: false }) as { attemptId: string };
 const search = useSearch({ strict: false }) as {
 step?: string;
 phase?: string;
 program?: string;
 };

 const [runState, setRunState] = useState<RocketLabState | null>(null);
 const [error, setError] = useState("");
 const [actionError, setActionError] = useState("");
 const [confirmingStep, setConfirmingStep] = useState<string | null>(null);
 const [activeStepKey, setActiveStepKey] = useState<RocketStepKey>("basics");
 const [celebration, setCelebration] = useState<{ title: string; subtitle: string } | null>(null);
 const savingRef = useRef(false);

 const load = useCallback(() => {
 fetchRocketLabState(attemptId)
      .then((res) => {
 setRunState(res);
 const requested = (search.step || search.phase || res.active_step || "basics") as RocketStepKey;
 setActiveStepKey(ALL_STEP_KEYS.includes(requested) ? requested : "basics");
 })
      .catch(() => setError("Failed to load RocketLab attempt."));
 }, [attemptId, search.step, search.phase]);

 useEffect(() => {
 load();
 }, [load]);

 const handleStateChange = useCallback(
 async (payload: {
 rocket_class: RocketClass;
 rocket_name: string;
 active_step: RocketStepKey;
 design_state: Record<string, unknown>;
 }) => {
 if (!runState || runState.attempt_status !== "in_progress" || savingRef.current) return;
 savingRef.current = true;
 setActionError("");
 try {
 const updated = await patchRocketLabState(attemptId, {
 rocket_class: payload.rocket_class,
 rocket_name: payload.rocket_name,
 active_step: payload.active_step,
 design_state: payload.design_state,
 });
 setRunState(updated);
 } catch (err) {
 setActionError(errorDetail(err, "Failed to sync RocketLab progress."));
 } finally {
 savingRef.current = false;
 }
 },
    [attemptId, runState],
  );

 const handleConfirmStep = useCallback(
 async (stepKey: RocketStepKey) => {
 if (!runState || runState.attempt_status !== "in_progress") return;
 setConfirmingStep(stepKey);
 setActionError("");
 try {
 const next = await confirmRocketLabStep(attemptId, stepKey);
 const allConfirmed = ALL_STEP_KEYS.every(
          (k) => next.included_steps[k] === false || next.confirmed_steps.includes(k),
        );
 if (allConfirmed && next.attempt_status === "in_progress") {
 const completed = await completeRocketLabMission(attemptId);
 setRunState(completed);
 setCelebration({
 title: "RocketLab Mission Complete",
 subtitle: "All required propulsion, airframe, and test steps verified.",
 });
 } else {
 setRunState(next);
 setCelebration({
 title: `${STEP_LABELS[stepKey] || stepKey} Confirmed`,
 subtitle: "Step verification saved to your program checklist.",
 });
 }
 } catch (err) {
 setActionError(errorDetail(err, "Complete all required sub-steps before confirming."));
 } finally {
 setConfirmingStep(null);
 }
 },
    [attemptId, runState],
  );

 const handleLogRun = useCallback(
 async (run: RocketFlightRunIn) => {
 if (!runState || runState.attempt_status !== "in_progress") return;
 setActionError("");
 try {
 const updated = await logRocketLabFlight(attemptId, run);
 setRunState(updated);
 } catch (err) {
 setActionError(errorDetail(err, "Failed to record RocketLab simulation run."));
 }
 },
    [attemptId, runState],
  );

  const readChapters = useMemo(() => {
    const raw = (runState?.design_state as Record<string, unknown> | undefined)?.read_chapters;
    return Array.isArray(raw) ? raw.map(String) : [];
  }, [runState?.design_state]);

  const initialDeepLinkStep = useMemo(() => {
    const raw = (search.step || search.phase) as RocketStepKey | undefined;
    return raw && ALL_STEP_KEYS.includes(raw) ? raw : null;
  }, [search.step, search.phase]);

 const handleMarkChapterRead = useCallback(
 async (chapterKey: string) => {
 if (!runState || readChapters.includes(chapterKey)) return;
 const nextRead = [...readChapters, chapterKey];
 const nextState = { ...(runState.design_state || {}), read_chapters: nextRead };
 setRunState((prev) => (prev ? { ...prev, design_state: nextState } : prev));
 try {
 const updated = await patchRocketLabState(attemptId, { design_state: nextState });
 setRunState(updated);
 } catch {
        // Non-blocking field guide marker
 }
 },
    [attemptId, readChapters, runState],
  );

 if (error) {
 return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="p-4 rounded-[10px] border border-destructive bg-destructive/15 text-xs font-semibold text-destructive">
          {error}
        </div>
      </div>
    );
 }

 if (!runState) {
 return (
      <div className="p-6 max-w-3xl mx-auto text-xs text-muted-foreground">
 Loading RocketLab workspace...
      </div>
    );
 }

  const programAssignmentId = search.program || runState.program_assignment_id || "";
  const passed = runState.attempt_status === "passed";
  const hasLockedGate = Object.values(runState.step_gates || {}).some((v) => v === false);

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <div className="sticky top-0 z-20 px-4 py-3 bg-card border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <Link to="/learn/missions" className="text-muted-foreground hover:text-foreground font-medium">
            Missions
          </Link>
          <ChevronRight className="size-4 text-muted-foreground" />
          <Link
            to="/learn/missions/$missionId"
            params={{ missionId: runState.mission_id }}
            className="text-muted-foreground hover:text-foreground font-medium"
          >
            RocketLab
          </Link>
          <ChevronRight className="size-4 text-muted-foreground" />
          <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
            <Rocket className="size-4 text-primary" />
            <span>{runState.rocket_name || "RocketLab"}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasLockedGate && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-secondary text-secondary-foreground text-xs font-semibold">
              <Lock className="size-3.5" />
              <span>Checkpoint Locks Active</span>
            </span>
          )}
          {passed ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/15 text-emerald-500 text-xs font-semibold">
              <CheckCircle2 className="size-3.5" />
              <span>Mission Completed</span>
            </span>
          ) : (
            <span className="px-3 py-1 rounded-xl bg-muted text-foreground text-xs font-semibold">
              {runState.confirmed_steps.length} Confirmed
            </span>
          )}
          {programAssignmentId && (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: programAssignmentId }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to program</span>
            </Link>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mx-auto max-w-[1100px] w-full px-4 mt-4">
          <div className="px-4 py-3 rounded-xl border border-destructive/40 bg-destructive/15 text-destructive text-sm font-semibold">
            {actionError}
          </div>
        </div>
      )}

      <div className="flex-1">
        <RocketLabBench
          serverState={runState.design_state}
          serverClass={runState.rocket_class}
          serverName={runState.rocket_name}
          serverStep={activeStepKey}
          initialOpenStep={initialDeepLinkStep}
          includedSteps={runState.included_steps}
          stepGates={runState.step_gates}
          frozenSteps={runState.frozen_steps}
          confirmedSteps={runState.confirmed_steps}
          stepsValid={runState.steps_valid}
          confirmingStep={confirmingStep}
          readOnly={passed}
          onStateChange={handleStateChange}
          onConfirmStep={handleConfirmStep}
          onLogRun={handleLogRun}
          onActiveStepChange={setActiveStepKey}
        />
      </div>

      <MissionFieldGuideDrawer
 title="RocketLab Field Guide"
 chapters={ROCKET_FIELD_GUIDE_CHAPTERS}
 activeStepKey={activeStepKey}
 readChapters={readChapters}
 onMarkChapterRead={runState.attempt_status === "in_progress" ? handleMarkChapterRead : undefined}
      />

      <CompletionCelebration
 open={!!celebration}
 onOpenChange={(open) => {
 if (!open) setCelebration(null);
 }}
 title={celebration?.title ?? ""}
 subtitle={celebration?.subtitle ?? ""}
 assignmentId={programAssignmentId}
      />
    </div>
  );
}
