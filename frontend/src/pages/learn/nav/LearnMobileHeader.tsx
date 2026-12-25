import { Link } from "@tanstack/react-router";
import { ArrowLeftRight } from "lucide-react";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { TicketLauncherMenu } from "@/components/dev/TicketLauncherMenu";
import { useAuth } from "@/context/AuthContext";
import { roleHomePath } from "@/lib/roleHome";
import { LearnMobileProfileLink, LearnNotificationsBell, LearnProfileMenu } from "./LearnNavShared";

/** Slim sticky top header for /learn on mobile (`< md`), holding brand and
 * rare/utility controls so the single-row bottom tab bar stays focused on
 * primary learning destinations and never collides with Intercom. */
export function LearnMobileHeader() {
  const { currentUser, roles, activeOrgRole, setActiveRole } = useAuth();
  const staffTargetRole =
    currentUser?.role &&
    currentUser.role !== "student" &&
    currentUser.role !== "observer" &&
    currentUser.role !== "applicant"
      ? currentUser.role
      : roles.find((r) => r !== "student" && r !== "observer" && r !== "applicant") ?? null;

  return (
    <header className="sticky top-0 z-30 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-1 border-b border-border bg-background/95 px-3 backdrop-blur-xl md:hidden print:hidden">
      <div className="flex items-center justify-self-start gap-1">
        {currentUser ? (
          <>
            <LearnProfileMenu surface="mobile" />
            {staffTargetRole && (
              <Link
                to={roleHomePath(staffTargetRole, activeOrgRole)}
                onClick={() => setActiveRole(staffTargetRole)}
                data-tour="learn-back-to-portal"
                aria-label="Back to portal"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[10px] border border-border px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                <span>Portal</span>
              </Link>
            )}
          </>
        ) : (
          <ThemeToggle className="rounded-xl p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" />
        )}
      </div>

      <Link
        to="/learn/home"
        aria-label="SpacePoint Learn"
        data-tour="learn-brand"
        className="flex min-w-0 items-center justify-self-center overflow-hidden"
      >
        <DomainIcon className="h-7 w-auto max-w-full sm:h-8" />
      </Link>

      <div className="flex items-center justify-self-end gap-0.5">
        {currentUser ? (
          <>
            <TicketLauncherMenu compact align="right" side="bottom" />
            <LearnNotificationsBell align="right" side="bottom" />
            <LearnMobileProfileLink />
          </>
        ) : (
          <>
            <Link
              to="/learn/login"
              className="rounded-[10px] px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground whitespace-nowrap"
            >
              Log in
            </Link>
            <Link
              to="/learn/signup"
              className="rounded-[10px] bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              Sign up
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
