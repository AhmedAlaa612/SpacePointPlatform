import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { ArrowLeft, CheckCircle2, ChevronRight, Cpu, Lock } from "lucide-react";
import DroneBench from "@/features/drone-bench/DroneBench.jsx";
import { DRONE_FIELD_GUIDE_CHAPTERS } from "@/features/drone-bench/droneGuideData";
import { createSpacePointMatchRoom } from "@/features/drone-bench/engine/spacepointRoom";
import { getStudentDroneMatchesOverviewApi } from "@/api/droneMatches";
import { useAuth } from "@/context/AuthContext";
import "@/features/drone-bench/styles.css";
import "@/features/drone-bench/lc-content.css";
import {
 completeDroneMission,
 confirmDroneStep,
 fetchDroneState,
 logDroneFlight,
 patchDroneState,
 type DroneKit,
 type DroneRunState,
 type DroneStepKey,
} from "@/api/missionsDrone";
import { MissionFieldGuideDrawer } from "@/components/missions/MissionFieldGuideDrawer";
import { CompletionCelebration } from "./CompletionCelebration";

const STEP_LABELS: Record<DroneStepKey, string> = {
 basics: "Drone Foundations",
 electrical: "Electrical & Wiring",
 pcb: "PCB Design",
 mechanical: "Mechanical & Frame",
 software: "Flight Software",
 flight_lab: "Flight Lab & Drone Soccer",
};

const ALL_STEP_KEYS: DroneStepKey[] = [
 "basics",
 "electrical",
 "pcb",
 "mechanical",
 "software",
 "flight_lab",
];

function errorDetail(err: unknown, fallback: string): string {
 if (isAxiosError(err)) {
 const d = err.response?.data?.detail;
 if (typeof d === "string") return d;
 }
 return fallback;
}

function downsampleTelemetry(rawLog: unknown): Record<string, unknown>[] {
 if (!Array.isArray(rawLog) || rawLog.length === 0) return [];
 const maxPts = 48;
 const stride = Math.max(1, Math.floor(rawLog.length / maxPts));
 const out: Record<string, unknown>[] = [];
 for (let i = 0; i < rawLog.length; i += stride) {
 const pt = rawLog[i] as Record<string, unknown> | undefined;
 if (!pt) continue;
 out.push({
 t: Number((Number(pt.t ?? 0)).toFixed(2)),
 x: Number((Number(pt.x ?? 0)).toFixed(2)),
 y: Number((Number(pt.y ?? 0)).toFixed(2)),
 z: Number((Number(pt.z ?? 0)).toFixed(2)),
 roll: Number((Number(pt.roll ?? 0)).toFixed(1)),
 pitch: Number((Number(pt.pitch ?? 0)).toFixed(1)),
 yaw: Number((Number(pt.yaw ?? 0)).toFixed(1)),
 I: Number((Number(pt.I ?? 0)).toFixed(2)),
 Vc: Number((Number(pt.Vc ?? 0)).toFixed(2)),
 });
 }
 return out.slice(0, maxPts);
}

export default function DroneMissionPage() {
 const { attemptId } = useParams({ strict: false }) as { attemptId: string };
 const search = useSearch({ strict: false }) as {
 step?: string;
 phase?: string;
 program?: string;
 };

 const [runState, setRunState] = useState<DroneRunState | null>(null);
 const [error, setError] = useState("");
 const [actionError, setActionError] = useState("");
 const [confirmingStep, setConfirmingStep] = useState<string | null>(null);
 const [activeStepKey, setActiveStepKey] = useState<string>("basics");
 const [celebration, setCelebration] = useState<{ title: string; subtitle: string } | null>(null);
 const savingRef = useRef(false);
 const pendingPayloadRef = useRef<{
   active_kit: DroneKit;
   active_step: string;
   state: Record<string, unknown>;
   pcb_waived: boolean;
   points_earned: number;
 } | null>(null);
 const drainPromiseRef = useRef<Promise<boolean> | null>(null);
 const runStateRef = useRef(runState);
 runStateRef.current = runState;
 const { currentUser } = useAuth();
 const currentUserId = currentUser?.id;
 const currentUserCallsign = currentUser?.full_name || "Pilot";
 const currentCohortId = runState?.cohort_id;

 const { data: matchOverview } = useQuery({
   queryKey: ["student-drone-matches-overview"],
   queryFn: getStudentDroneMatchesOverviewApi,
   enabled: !!currentUserId,
 });
 const matchCohorts = useMemo(() => matchOverview?.cohorts || [], [matchOverview?.cohorts]);

 const matchRoom = useMemo(() => {
 if (!currentUserId) return undefined;
 return createSpacePointMatchRoom({
 userId: currentUserId,
 cohortId: currentCohortId,
 cohorts: matchCohorts,
 defaultCallsign: currentUserCallsign,
 });
 }, [currentUserId, currentCohortId, matchCohorts, currentUserCallsign]);

 const load = useCallback(() => {
 fetchDroneState(attemptId)
      .then((res) => {
 setRunState(res);
 setActiveStepKey(search.step || search.phase || res.active_step || "basics");
 })
      .catch(() => setError("Failed to load Drone Bench attempt."));
 }, [attemptId, search.step, search.phase]);

 useEffect(() => {
 load();
 }, [load]);

 const flushPendingState = useCallback(async (): Promise<boolean> => {
   if (drainPromiseRef.current) {
     return drainPromiseRef.current;
   }
   const job = (async () => {
     let ok = true;
     while (pendingPayloadRef.current) {
       const currentRun = runStateRef.current;
       if (!currentRun || currentRun.attempt_status !== "in_progress") {
         pendingPayloadRef.current = null;
         break;
       }
       const nextPayload = pendingPayloadRef.current;
       pendingPayloadRef.current = null;
       savingRef.current = true;
       setActionError("");
       try {
         const updated = await patchDroneState(attemptId, {
           active_kit: nextPayload.active_kit,
           active_step: nextPayload.active_step as DroneStepKey,
           state: nextPayload.state,
           pcb_waived: nextPayload.pcb_waived,
           points_earned: nextPayload.points_earned,
         });
         setRunState(updated);
       } catch (err) {
         setActionError(errorDetail(err, "Failed to sync progress."));
         ok = false;
       } finally {
         savingRef.current = false;
       }
     }
     return ok;
   })();
   drainPromiseRef.current = job;
   try {
     return await job;
   } finally {
     drainPromiseRef.current = null;
   }
 }, [attemptId]);

 const handleStateChange = useCallback(
 async (payload: {
 active_kit: DroneKit;
 active_step: string;
 state: Record<string, unknown>;
 pcb_waived: boolean;
 points_earned: number;
 }) => {
 const currentRun = runStateRef.current;
 if (!currentRun || currentRun.attempt_status !== "in_progress") return;
 pendingPayloadRef.current = payload;
 await flushPendingState();
 },
    [flushPendingState],
  );

 const handleWaivePcb = useCallback(async (): Promise<boolean> => {
 const currentRun = runStateRef.current;
 if (!currentRun || currentRun.attempt_status !== "in_progress") return false;
 setConfirmingStep("pcb");
 setActionError("");
 try {
 await flushPendingState();
 const patched = await patchDroneState(attemptId, { pcb_waived: true });
 const confirmed = await confirmDroneStep(attemptId, "pcb");
 setRunState(confirmed.attempt_status ? confirmed : patched);
 const allConfirmed = ALL_STEP_KEYS.every(
        (k) => confirmed.included_steps[k] === false || confirmed.confirmed_steps.includes(k),
      );
 if (allConfirmed && confirmed.attempt_status === "in_progress") {
 const completed = await completeDroneMission(attemptId);
 setRunState(completed);
 setCelebration({
 title: "Drone Bench Mission Complete",
 subtitle: "Every required build and flight verification step is confirmed.",
 });
 } else {
 setCelebration({
 title: "PCB Design Step Confirmed",
 subtitle: "Integrated CrazyF411 AIO board confirmed for your build.",
 });
 }
 return true;
 } catch (err) {
 setActionError(errorDetail(err, "Failed to confirm AIO board."));
 return false;
 } finally {
 setConfirmingStep(null);
 }
 }, [attemptId, flushPendingState]);

 const handleConfirmStep = useCallback(
 async (stepKey: string): Promise<boolean> => {
 const currentRun = runStateRef.current;
 if (!currentRun || currentRun.attempt_status !== "in_progress") return false;
 setConfirmingStep(stepKey);
 setActionError("");
 try {
 const synced = await flushPendingState();
 if (!synced) return false;
 const next = await confirmDroneStep(attemptId, stepKey as DroneStepKey);
 const allConfirmed = ALL_STEP_KEYS.every(
          (k) => next.included_steps[k] === false || next.confirmed_steps.includes(k),
        );
 if (allConfirmed && next.attempt_status === "in_progress") {
 const completed = await completeDroneMission(attemptId);
 setRunState(completed);
 setCelebration({
 title: "Drone Bench Mission Complete",
 subtitle: "Every required hardware, firmware, and flight step is verified.",
 });
 } else {
 setRunState(next);
 const label = STEP_LABELS[stepKey as DroneStepKey] || stepKey;
 setCelebration({
 title: `${label} Confirmed`,
 subtitle: "Step verification recorded on your cohort checklist.",
 });
 }
 return true;
 } catch (err) {
 setActionError(errorDetail(err, "Complete all required sub-steps before confirming."));
 return false;
 } finally {
 setConfirmingStep(null);
 }
 },
    [attemptId, flushPendingState],
  );

 const handleRunComplete = useCallback(
 async (res: Record<string, unknown>, rawRun?: Record<string, unknown>) => {
 if (!runState || runState.attempt_status !== "in_progress") return;
 const key = String(res.mission || "hover");
 const kit = (res.kit as DroneKit) || runState.active_kit || "aio";
 const telemetry = downsampleTelemetry(rawRun?.log);
 const durationS = telemetry.length > 0 ? Number(telemetry[telemetry.length - 1].t ?? 0) : Number(res.time ?? 0);
 try {
 const next = await logDroneFlight(attemptId, {
 mission_id_key: key,
 kit,
 passed: Boolean(res.pass),
 score: Number(res.pe ?? (res.pass ? 100 : 0)),
 duration_s: durationS,
 metrics: {
 summary: res.summary ?? "",
 rows: Array.isArray(res.rows) ? res.rows.slice(0, 12) : [],
 },
 telemetry_summary: telemetry,
 });
 setRunState(next);
 } catch {
        // State autosync still captures summary if flight endpoint retries later
 }
 },
    [attemptId, runState],
  );

  const readChapters = useMemo(() => {
    const raw = (runState?.state?.read_chapters as string[] | undefined) || [];
    return Array.isArray(raw) ? raw : [];
  }, [runState]);

  const initialDeepLinkStep = useMemo(() => {
    const raw = search.step || search.phase;
    return raw && ALL_STEP_KEYS.includes(raw as DroneStepKey) ? raw : null;
  }, [search.step, search.phase]);

 const handleMarkChapterRead = useCallback(
 async (chapterKey: string) => {
 if (!runState || runState.attempt_status !== "in_progress") return;
 const nextRead = readChapters.includes(chapterKey)
        ? readChapters.filter((k) => k !== chapterKey)
        : [...readChapters, chapterKey];
 const nextState = { ...runState.state, read_chapters: nextRead };
 setRunState({ ...runState, state: nextState });
 try {
 const updated = await patchDroneState(attemptId, { state: nextState });
 setRunState(updated);
 } catch {
        // Optimistic chapter tracking remains visible
 }
 },
    [attemptId, readChapters, runState],
  );

 if (error) {
 return (
      <div className="mx-auto max-w-4xl p-6">
        <div className="rounded-[10px] border border-destructive bg-destructive/15 px-4 py-3 text-sm font-medium text-destructive">
          {error}
        </div>
      </div>
    );
 }

 if (!runState) {
 return (
      <div className="mx-auto max-w-4xl p-6 text-sm text-muted-foreground">
 Loading Drone Bench...
      </div>
    );
 }

 const programAssignmentId = search.program || runState.program_assignment_id || "";
 const passed = runState.attempt_status === "passed";
 const initialStep = search.step || search.phase || runState.active_step || "basics";

 return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)] bg-background">
      <div className="border-b border-border bg-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <Link to="/learn/missions" className="text-primary font-semibold hover:underline">
 Missions
          </Link>
          <ChevronRight className="size-4 text-muted-foreground" />
          <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
            <Cpu className="size-4 text-primary" />
            {runState.bench_name || "Drone Bench"}
          </span>
          <span className="px-2 py-0.5 rounded-[10px] text-xs font-semibold bg-primary/15 text-primary border border-primary/20 uppercase">
            {runState.active_kit}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {runState.frozen_steps.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] bg-secondary text-secondary-foreground text-xs font-medium">
              <Lock className="size-3.5" /> Checkpoint Locks Active
            </span>
          )}
          {passed ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] bg-green-500/15 text-green-600 text-xs font-semibold">
              <CheckCircle2 className="size-3.5" /> Mission Completed
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-[10px] bg-muted text-foreground text-xs font-semibold tabular-nums">
              {runState.confirmed_steps.length} Confirmed
            </span>
          )}
          {programAssignmentId && (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: programAssignmentId }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[10px] border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to program</span>
            </Link>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mx-auto max-w-[1100px] w-full px-4 mt-4">
          <div className="px-4 py-3 rounded-[10px] border border-destructive/40 bg-destructive/15 text-destructive text-sm font-semibold">
            {actionError}
          </div>
        </div>
      )}

      <div className="flex-1">
        <DroneBench
          storageKey={`sp-drone-${attemptId}`}
          serverState={runState.state}
          serverActiveKit={runState.active_kit}
          serverPhase={initialStep}
          initialOpenStep={initialDeepLinkStep}
          includedSteps={runState.included_steps}
          stepGates={runState.step_gates}
          frozenSteps={runState.frozen_steps}
          confirmedSteps={runState.confirmed_steps}
          stepsValid={runState.steps_valid}
          pcbWaived={runState.pcb_waived}
          attemptStatus={runState.attempt_status}
          confirmingStep={confirmingStep}
          readOnly={passed}
          onStateChange={handleStateChange}
          onConfirmStep={handleConfirmStep}
          onWaivePcb={handleWaivePcb}
          onRunComplete={handleRunComplete}
          onActiveStepChange={setActiveStepKey}
          matchRoom={matchRoom}
          cohorts={matchCohorts}
          cohortId={currentCohortId || ""}
        />
      </div>

      <MissionFieldGuideDrawer
 title="Drone Bench Field Guide"
 chapters={DRONE_FIELD_GUIDE_CHAPTERS}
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
