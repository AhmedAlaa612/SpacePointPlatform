import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, X } from "lucide-react";
import {
  completePromptApi,
  getInternshipIntakeEligibilityApi,
  getPromptStateApi,
  markPromptShownApi,
  respondPromptApi,
} from "@/api/internship";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { useTour } from "@/context/TourContext";
import { isStudentOnlyAccount } from "@/lib/roleHome";
import { createInternshipApplicationTourSteps } from "../nav/LearnNavShared";

function dispatchTourControl(detail: {
  menuOpen?: boolean;
  modalOpen?: boolean;
  targetSurface?: "desktop" | "mobile";
}) {
  window.dispatchEvent(new CustomEvent("sp:intern-tour-control", { detail }));
}

export function InternshipInterestPrompt() {
  const { currentUser, roles } = useAuth();
  const { startCustomTour, isRunning, isAutoStartResolved } = useTour();
  const qc = useQueryClient();

  const isStudentOnly = Boolean(currentUser) && isStudentOnlyAccount(roles);
  const hasMissingProfileFields = (currentUser?.missing_profile_fields?.length ?? 0) > 0;

  const [open, setOpen] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const markedShownRef = useRef(false);
  const yesActionInProgressRef = useRef(false);
  const promptGuideStartedRef = useRef(false);

  const { data: eligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: isStudentOnly && !hasMissingProfileFields,
  });

  const promptKey = eligibility?.prompt_key ?? "";
  const isEligible = Boolean(eligibility?.eligible && promptKey);

  const { data: promptState } = useQuery({
    queryKey: ["prompt-state", promptKey],
    queryFn: () => getPromptStateApi(promptKey),
    enabled: isEligible,
  });

  useEffect(() => {
    if (!isAutoStartResolved || isRunning || !isEligible || !promptState) return;
    if (!promptState.shown && !promptState.answer) {
      setOpen(true);
      if (!markedShownRef.current) {
        markedShownRef.current = true;
        void markPromptShownApi(promptKey).then(() => {
          void qc.invalidateQueries({ queryKey: ["prompt-state", promptKey] });
        });
      }
    }
  }, [isAutoStartResolved, isRunning, isEligible, promptState, promptKey, qc]);

  useEffect(() => {
    const onClosedIncomplete = () => {
      setShowHint(true);
    };
    window.addEventListener("sp:intern-modal-closed-incomplete", onClosedIncomplete);
    return () => window.removeEventListener("sp:intern-modal-closed-incomplete", onClosedIncomplete);
  }, []);

  const handleDismiss = async (answer: "no" | "dismissed") => {
    setOpen(false);
    if (promptKey) {
      await respondPromptApi(promptKey, answer);
      void qc.invalidateQueries({ queryKey: ["prompt-state", promptKey] });
    }
  };

  const handleYes = async () => {
    if (yesActionInProgressRef.current || promptGuideStartedRef.current) return;
    yesActionInProgressRef.current = true;
    try {
      setOpen(false);
      if (promptKey) {
        await respondPromptApi(promptKey, "yes");
        void qc.invalidateQueries({ queryKey: ["prompt-state", promptKey] });
      }

      const surface = window.innerWidth < 768 ? "mobile" : "desktop";

      startCustomTour(
        createInternshipApplicationTourSteps(() => surface),
        (completed) => {
          dispatchTourControl({ menuOpen: false });
          if (completed && promptKey) {
            void completePromptApi(promptKey);
          }
        },
      );
      promptGuideStartedRef.current = true;
    } finally {
      yesActionInProgressRef.current = false;
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !yesActionInProgressRef.current) void handleDismiss("dismissed");
        }}
      >
        <DialogContent className="max-w-sm rounded-[10px]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">
              Are you interested in an internship?
            </DialogTitle>
          </DialogHeader>
          <DialogFooter className="mt-2 flex gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleDismiss("no")}
              className="rounded-[10px]"
            >
              Not now
            </Button>
            <Button
              type="button"
              onClick={() => void handleYes()}
              className="rounded-[10px] bg-[#653F84] hover:bg-[#53326e] text-white"
            >
              Yes, show me how to apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showHint && (
        <div className="fixed bottom-20 md:bottom-5 right-5 z-40 flex items-center gap-3 rounded-[10px] border border-border bg-card px-4 py-2.5 text-xs font-medium text-foreground shadow-lg">
          <Briefcase className="size-3.5 text-[#6D28D9] shrink-0" />
          <span>You can apply anytime from your profile menu.</span>
          <button
            type="button"
            onClick={() => setShowHint(false)}
            className="text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
