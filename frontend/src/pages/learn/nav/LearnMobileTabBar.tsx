import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Home, Rocket } from "lucide-react";
import { fetchMyChecklists } from "@/api/lms";
import { getInternshipIntakeEligibilityApi } from "@/api/internship";
import { getStudentNavigationConfigApi } from "@/api/lmsNavigation";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { roleHomePath } from "@/lib/roleHome";
import {
  DEFAULT_STUDENT_NAVIGATION_CONFIG,
  STUDENT_NAVIGATION_QUERY_KEY,
} from "@/lib/studentNavigation";
import { isStudentOnlyAccount } from "@/lib/roleHome";
import { TicketLauncherMenu } from "@/components/dev/TicketLauncherMenu";
import { NAV_ITEMS, type LearnNavActive } from "./navItems";
import {
  LearnNotificationsBell,
  LearnProfileMenu,
  LearnTutorialButton,
  openInternshipApplicationModal,
} from "./LearnNavShared";

/** Student navigation links are configured from the Ops LMS page and stay
 * horizontally scrollable on mobile when many destinations are enabled. */
export function LearnMobileTabBar({ active }: { active: LearnNavActive }) {
  const { currentUser, activeOrgRole, roles } = useAuth();
  const isStaff = !!currentUser?.role && currentUser.role !== "student";
  // Same query key LearnSidebar/LearnLanding/LearnChecklists all share — one
  // cached fetch, not a new one. Already ordered newest-first by the
  // backend, so [0] is the student's latest program; null for anyone with
  // none (or a non-student role), and the button just doesn't render.
  // Disabled logged-out: an unauthed call 401s and the api interceptor
  // hard-redirects to /learn/login.
  const { data: checklists } = useQuery({
    queryKey: ["lms-my-checklists"],
    queryFn: fetchMyChecklists,
    enabled: !!currentUser,
  });
  const { data: navigationConfig } = useQuery({
    queryKey: STUDENT_NAVIGATION_QUERY_KEY,
    queryFn: getStudentNavigationConfigApi,
    enabled: !!currentUser,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const { data: internshipEligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: !!currentUser && isStudentOnlyAccount(roles),
  });
  const effectiveNavigationConfig = navigationConfig ?? DEFAULT_STUDENT_NAVIGATION_CONFIG;
  const visibleNavKeys = new Set(effectiveNavigationConfig.visible_items);
  const mobileNavItems = NAV_ITEMS.filter(
    (item) =>
      item.key !== "home" &&
      visibleNavKeys.has(item.key) &&
      (item.action !== "apply-internship" || internshipEligibility?.eligible),
  );
  const myProgram = checklists?.[0] ?? null;

  return (
    <nav aria-label="Student navigation" className="fixed inset-x-0 bottom-0 z-30 flex flex-col md:hidden border-t border-border bg-background/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] print:hidden">
      <div className="overflow-x-auto overscroll-x-contain">
        <div className="flex w-max min-w-full items-stretch">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.key === active;
            if (item.action === "apply-internship") {
              return (
                <button
                  key={item.key}
                  type="button"
                  data-tour="learn-apply-intern-mobile"
                  onClick={() => openInternshipApplicationModal("mobile")}
                  className="flex min-w-[72px] flex-1 flex-col items-center gap-1 px-2 py-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Icon className="h-5 w-5" />
                  {item.label}
                </button>
              );
            }
            if (!item.to) return null;
            return (
              <Link
                key={item.key}
                to={item.to}
                data-tour={`learn-nav-${item.key}`}
                className={cn(
                  "flex min-w-[72px] flex-1 flex-col items-center gap-1 px-2 py-2.5 text-[11px] font-medium transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="h-5 w-5" />
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border/50 px-2 py-1.5">
        {isStaff ? (
          <Link
            to={roleHomePath(currentUser!.role, activeOrgRole)}
            data-tour="learn-back-to-portal"
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Back to portal
          </Link>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-0.5">
          {currentUser ? (
            <>
              {myProgram && effectiveNavigationConfig.show_active_program_shortcut && (
                <Link
                  to="/learn/checklists/$assignmentId"
                  params={{ assignmentId: myProgram.assignment_id }}
                  data-tour="learn-active-program"
                  aria-label="Go to your program"
                  className="rounded-xl p-2.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
                >
                  <Rocket size={20} />
                </Link>
              )}
              <Link
                to="/learn/home"
                data-tour="learn-nav-home"
                aria-label="Home"
                className={cn(
                  "rounded-xl p-2.5 transition-colors hover:bg-foreground/5 hover:text-foreground",
                  active === "home" ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Home size={20} />
              </Link>
              <LearnTutorialButton />
              <TicketLauncherMenu compact align="right" side="top" />
              <ThemeToggle />
              <LearnNotificationsBell />
              <LearnProfileMenu surface="mobile" />
            </>
          ) : (
            <>
              <ThemeToggle />
              <Link
                to="/learn/login"
                className="rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                Log in
              </Link>
              <Link
                to="/learn/signup"
                className="rounded-xl px-3 py-2 text-xs font-semibold bg-primary text-primary-foreground transition-opacity hover:opacity-90"
              >
                Sign up
              </Link>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
