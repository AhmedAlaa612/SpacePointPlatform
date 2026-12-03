import { useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, Rocket } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { completeChecklistItem } from "@/api/lms";
import RocketLabBench from "@/features/rocketlab/RocketLabBench";
import { ROCKET_FIELD_GUIDE_CHAPTERS } from "@/features/rocketlab/data/rocketGuideData";
import type { RocketStepKey } from "@/features/rocketlab/engine/types";
import { MissionFieldGuideDrawer } from "@/components/missions/MissionFieldGuideDrawer";
import { useToast } from "@/components/ui/toast";

const VALID_STEPS: RocketStepKey[] = [
 "basics",
 "dynamics",
 "propulsion_lab",
 "engines_vehicles",
 "vehicle_design",
 "flight_campaign",
 "r2s",
];

export default function LearnRocketLab() {
 const search = useSearch({ strict: false }) as {
 program?: string;
 itemId?: string;
 step?: string;
 };
 const assignmentId = search.program;
 const itemId = search.itemId;

 const initialStep = VALID_STEPS.includes(search.step as RocketStepKey)
    ? (search.step as RocketStepKey)
    : "basics";
 const [activeStepKey, setActiveStepKey] = useState<RocketStepKey>(initialStep);

 const queryClient = useQueryClient();
 const toast = useToast();

 const completeMutation = useMutation({
 mutationFn: () => {
 if (!assignmentId || !itemId) throw new Error("Missing assignment or item ID");
 return completeChecklistItem(assignmentId, itemId);
 },
 onSuccess: () => {
 toast.success("Simulation step completed!");
 if (assignmentId) {
 void queryClient.invalidateQueries({ queryKey: ["lms-checklist", assignmentId] });
 }
 },
 onError: (err: unknown) => {
 const msg = err instanceof Error ? err.message : "Failed to mark item complete";
 toast.error(msg);
 },
 });

 return (
    <div className="min-h-screen flex flex-col bg-background">
      <div className="sticky top-0 z-20 flex items-center justify-between px-4 sm:px-6 py-2.5 bg-card border-b border-border text-sm">
        <div className="flex items-center gap-3">
          {assignmentId ? (
            <Link
 to="/learn/checklists/$assignmentId"
 params={{ assignmentId }}
 className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Program</span>
            </Link>
          ) : (
            <Link
 to="/learn/home"
 className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Home</span>
            </Link>
          )}

          <div className="flex items-center gap-2 font-semibold text-foreground">
            <span className="p-1.5 rounded-[10px] bg-primary/15 text-primary">
              <Rocket className="size-4" />
            </span>
            <span>RocketLab 3D Sandbox</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {assignmentId && itemId && (
            <button
 type="button"
 disabled={completeMutation.isPending}
 onClick={() => completeMutation.mutate()}
 className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-emerald-500/40 bg-emerald-500/15 text-emerald-500 text-xs font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="size-4" />
              <span>Mark Step Complete</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex-1">
        <RocketLabBench
 serverStep={activeStepKey}
 onActiveStepChange={setActiveStepKey}
        />
      </div>

      <MissionFieldGuideDrawer
 title="RocketLab Field Guide"
 chapters={ROCKET_FIELD_GUIDE_CHAPTERS}
 activeStepKey={activeStepKey}
      />
    </div>
  );
}
