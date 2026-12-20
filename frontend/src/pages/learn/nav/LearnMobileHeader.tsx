import { Link } from "@tanstack/react-router";
import { ArrowLeftRight } from "lucide-react";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { TicketLauncherMenu } from "@/components/dev/TicketLauncherMenu";
import { useAuth } from "@/context/AuthContext";
import { roleHomePath } from "@/lib/roleHome";
import { LearnNotificationsBell, LearnProfileMenu } from "./LearnNavShared";

/** Slim sticky top header for /learn on mobile (`< md`), holding brand and
 * rare/utility controls so the single-row bottom tab bar stays focused on
 * primary learning destinations and never collides with Intercom. */
export function LearnMobileHeader() {
  const { currentUser, roles, activeOrgRole, setActiveRole } = useAuth();
  const staffTargetRole =
    currentUser?.role && currentUser.role !== "student"
      ? currentUser.role
      : roles.find((r) => r !== "student" && r !== "observer" && r !== "applicant") ?? null;

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-border bg-background/95 px-3 backdrop-blur-xl md:hidden print:hidden">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to="/learn/home"
          aria-label="SpacePoint Learn"
          data-tour="learn-brand"
          className="flex items-center overflow-hidden"
        >
          <DomainIcon className="h-8 w-auto shrink-0" />
        </Link>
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
      </div>

      <div className="flex items-center gap-1">
        {currentUser ? (
          <>
            <TicketLauncherMenu compact align="right" side="bottom" />
            <LearnNotificationsBell align="right" side="bottom" />
            <LearnProfileMenu surface="mobile" />
          </>
        ) : (
          <>
            <ThemeToggle />
            <Link
              to="/learn/login"
              className="rounded-[10px] px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
            >
              Log in
            </Link>
            <Link
              to="/learn/signup"
              className="rounded-[10px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              Sign up
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
