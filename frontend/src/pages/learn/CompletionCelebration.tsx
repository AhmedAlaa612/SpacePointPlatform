import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CourseRatingWidget } from "@/components/ui/CourseRatingWidget";
import { Mascot } from "@/components/Mascot";
import { useCourseRating } from "@/api/course_ratings";
import { useAuth } from "@/context/AuthContext";
import { getMascotSheets } from "@/lib/mascots";

/** The "you're done, here's the way back" popup (2026-09) — fires from
 * Madar (confirming a phase, in `MadarPhaseDrawer`) and a finished course.
 * `assignmentId` is only non-empty when the student got there from a
 * checklist tile in the first place (a `?program=` search param carries
 * that origin through the nav — see `TaskDrawer`'s `doWork`); when it's
 * empty (Madar opened straight from the Missions hub) the primary button
 * just closes the dialog instead of linking to a checklist that doesn't
 * apply. Landing on `/learn` already sends a program student straight to
 * their board and the sidebar carries a permanent quick-return card, so
 * this isn't the only way back — it's the moment-of-completion nudge,
 * shown once per thing finished (each caller owns its own "have I shown
 * this already" guard). */
export function CompletionCelebration({
  open, onOpenChange, title, subtitle, assignmentId, courseId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle: string;
  assignmentId: string;
  courseId?: string;
}) {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const mascotSheets = currentUser?.mascot_id
    ? getMascotSheets(currentUser.mascot_id, "full")
    : null;
  const [existingRating] = useCourseRating(courseId);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const isRatingSubmitted = !courseId || ratingSubmitted || existingRating !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px] max-h-[92vh] overflow-y-auto">
        <div className="flex flex-col items-center gap-4 py-3 text-center">
          {mascotSheets && (
            <Mascot
              directions={mascotSheets.directions}
              reactions={mascotSheets.reactions}
              size={112}
            />
          )}
          <div className="flex flex-col gap-1">
            <DialogTitle className="font-['Outfit'] text-2xl font-bold text-foreground">{title}</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">{subtitle}</DialogDescription>
          </div>

          {courseId && (
            <CourseRatingWidget
              courseId={courseId}
              title="Rate your experience"
              size="sm"
              className="border-y border-border/80 dark:border-lms-accent-border/30 my-1 bg-muted/10 dark:bg-[#12091f]/40"
              onSubmitted={() => setRatingSubmitted(true)}
            />
          )}

          {isRatingSubmitted && (
            <Button
              size="xl"
              className="w-full mt-1 animate-in fade-in slide-in-from-bottom-2 duration-300"
              onClick={() => {
                onOpenChange(false);
                if (assignmentId) void navigate({ to: "/learn/checklists/$assignmentId", params: { assignmentId } });
              }}
            >
              {assignmentId ? "Back to your program" : "Back to board"}
            </Button>
          )}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            {isRatingSubmitted ? "Stay here" : "Skip for now"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
