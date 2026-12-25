import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LogIn, PanelLeftClose, PanelLeftOpen, Rocket, UserPlus } from "lucide-react";
import { fetchMyChecklists } from "@/api/lms";
import { getInternshipIntakeEligibilityApi } from "@/api/internship";
import { getStudentNavigationConfigApi } from "@/api/lmsNavigation";
import { useAuth } from "@/context/AuthContext";
import { DomainIcon } from "@/components/ui/DomainIcon";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { cn } from "@/lib/utils";
import {
  DEFAULT_STUDENT_NAVIGATION_CONFIG,
  STUDENT_NAVIGATION_QUERY_KEY,
} from "@/lib/studentNavigation";
import { isStudentOnlyAccount } from "@/lib/roleHome";
import { TicketLauncherMenu } from "@/components/dev/TicketLauncherMenu";
import { NAV_ITEMS, type LearnNavActive } from "./nav/navItems";
import {
  BackToPortalButton,
  LearnNotificationsBell,
  LearnProfileMenu,
  LearnTutorialButton,
  openInternshipApplicationModal,
} from "./nav/LearnNavShared";

/** Fixed desktop sidebar for the student surface (`md:` and up).
 *
 * Visual language matches the SpacePoint wireframe system (`--sp-*` tokens):
 * warm surface panel, deep-purple active accent, `rounded-[10px]` controls,
 * and a calm utility footer. Collapsing turns it into a
 * `w-16` icon rail instead of hiding it completely — `LearnShell` offsets the
 * content column by `md:ml-64` / `md:ml-16` to match.
 *
 * Mobile keeps using `LearnMobileTabBar`; this component is `hidden md:flex`.
 */
export function LearnSidebar({
  active,
  sidebarOpen = true,
  onToggleSidebar,
}: {
  active: LearnNavActive;
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}) {
  // Same query key LearnLanding/LearnChecklists use — one shared cache entry,
  // not a second fetch. Already ordered newest-first by the backend
  // (`list_student_assignments`), so [0] is "their latest program".
  const { user, roles } = useAuth();
  const { data: checklists } = useQuery({
    queryKey: ["lms-my-checklists"],
    queryFn: fetchMyChecklists,
    enabled: !!user,
  });
  const { data: navigationConfig } = useQuery({
    queryKey: STUDENT_NAVIGATION_QUERY_KEY,
    queryFn: getStudentNavigationConfigApi,
    enabled: !!user,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const { data: internshipEligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: !!user && isStudentOnlyAccount(roles),
  });
  const effectiveNavigationConfig = navigationConfig ?? (user ? null : DEFAULT_STUDENT_NAVIGATION_CONFIG);
  const visibleNavKeys = new Set(effectiveNavigationConfig?.visible_items ?? []);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) =>
      visibleNavKeys.has(item.key) &&
      (item.action !== "apply-internship" || internshipEligibility?.eligible),
  );
  const myProgram = checklists?.[0] ?? null;
  const collapsed = !sidebarOpen;

  return (
    <aside
      className={cn(
        "fixed inset-y-0 left-0 z-20 hidden flex-col border-r border-sp-control bg-sp-canvas dark:border-transparent transition-[width] duration-200 md:flex print:hidden",
        collapsed ? "w-16" : "w-64",
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sp-control dark:border-transparent",
          collapsed ? "justify-center px-2" : "gap-2 px-4",
        )}
      >
        {!collapsed && (
          <Link
            to="/learn/home"
            aria-label="SpacePoint Learn"
            data-tour="learn-brand"
            className="flex min-w-0 flex-1 items-center"
          >
            <DomainIcon className="h-10 w-auto" />
          </Link>
        )}
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            data-tour={collapsed ? "learn-brand" : undefined}
            className="shrink-0 rounded-[10px] px-2 py-2 text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink cursor-pointer"
            title={collapsed ? "Show sidebar (Ctrl+B)" : "Hide sidebar (Ctrl+B)"}
            aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        )}
      </div>

      <nav
        aria-label="Student navigation"
        className={cn(
          "flex flex-1 min-h-0 flex-col overflow-y-auto",
          collapsed ? "items-center gap-1.5 px-2 py-4" : "gap-1.5 px-3 py-5",
        )}
      >
        {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === active;
              const itemClass = cn(
                "relative flex h-11 items-center rounded-[10px] text-sm transition-colors",
                collapsed ? "w-11 justify-center px-0" : "w-full gap-3 px-3.5 py-2.5",
                isActive
                  ? "bg-sp-high font-semibold text-sp-ink"
                  : "bg-transparent font-medium text-sp-muted hover:bg-sp-high hover:text-sp-ink",
              );
              const iconClass = cn(
                "h-[18px] w-[18px] shrink-0",
                isActive && "text-sp-cta dark:text-sp-accent",
              );
              const activeBar = isActive ? (
                <span
                  aria-hidden
                  className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-sp-cta dark:bg-sp-accent"
                />
              ) : null;

              if (item.action === "apply-internship") {
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-tour="learn-apply-intern-desktop"
                    onClick={() => openInternshipApplicationModal("desktop")}
                    title={collapsed ? item.label : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    className={cn(itemClass, "text-left cursor-pointer")}
                  >
                    {activeBar}
                    <Icon className={iconClass} />
                    {!collapsed && <span>{item.label}</span>}
                  </button>
                );
              }
              if (!item.to) return null;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  data-tour={`learn-nav-${item.key}`}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={itemClass}
                >
                  {activeBar}
                  <Icon className={iconClass} />
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
        })}
      </nav>

      {/* A sibling of the scrollable <nav>, not nested inside it — pinned
          to the sidebar's true bottom edge regardless of nav length. */}
      <div
        className={cn(
          "shrink-0 border-t border-sp-control dark:border-transparent",
          collapsed
            ? "flex flex-col items-center gap-2 px-2 py-3"
            : "flex flex-col gap-3 px-3 pb-4 pt-3",
        )}
      >
        {myProgram && effectiveNavigationConfig?.show_active_program_shortcut && (
          collapsed ? (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: myProgram.assignment_id }}
              data-tour="learn-active-program"
              title={`${myProgram.name} — ${myProgram.pct}%`}
              aria-label={`${myProgram.name}, ${myProgram.pct}% complete`}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] px-0 text-sp-cta transition-colors hover:bg-sp-high dark:text-sp-accent"
            >
              <Rocket className="h-[18px] w-[18px]" />
            </Link>
          ) : (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: myProgram.assignment_id }}
              data-tour="learn-active-program"
              className="group flex flex-col gap-2 rounded-[10px] border border-sp-control bg-sp-high px-3.5 py-3 transition-colors hover:border-sp-cta"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-sp-muted">
                  {myProgram.cohort_name ?? "Your program"}
                </span>
                <span className="text-[11px] font-semibold tabular-nums text-sp-muted">
                  {myProgram.pct}%
                </span>
              </div>
              <div className="text-sm font-semibold leading-snug text-sp-ink">
                {myProgram.name}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-sp-control">
                <div
                  className="h-full rounded-full bg-sp-cta transition-[width] duration-300 dark:bg-sp-accent"
                  style={{ width: `${myProgram.pct}%` }}
                />
              </div>
            </Link>
          )
        )}

        {user ? (
          <>
            <div
              className={cn(
                "flex items-center",
                collapsed ? "flex-col gap-2" : "justify-between gap-1",
              )}
            >
              <ThemeToggle className="rounded-[10px] px-2 py-2 text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink cursor-pointer" />
              <LearnTutorialButton align="left" side="top" />
              <TicketLauncherMenu compact align="left" side="top" />
              <LearnNotificationsBell align="left" side="top" />
            </div>
            <div className={cn("w-full min-w-0", collapsed && "flex justify-center")}>
              <LearnProfileMenu surface="desktop" collapsed={collapsed} />
            </div>
          </>
        ) : collapsed ? (
          <div className="flex w-full flex-col items-center gap-2">
            <ThemeToggle className="rounded-[10px] px-2 py-2 text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink cursor-pointer" />
            <Link
              to="/learn/signup"
              title="Sign up"
              aria-label="Sign up"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-sp-cta px-0 text-white transition-opacity hover:opacity-90"
            >
              <UserPlus className="h-[18px] w-[18px]" />
            </Link>
            <Link
              to="/learn/login"
              title="Log in"
              aria-label="Log in"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-sp-control px-0 text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink"
            >
              <LogIn className="h-[18px] w-[18px]" />
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <ThemeToggle className="rounded-[10px] px-2 py-2 text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink cursor-pointer" />
              <Link
                to="/learn/signup"
                className="flex h-10 flex-1 items-center justify-center rounded-[10px] bg-sp-cta px-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
              >
                Sign up
              </Link>
            </div>
            <Link
              to="/learn/login"
              className="flex h-10 items-center justify-center rounded-[10px] border border-sp-control px-3 text-sm font-medium text-sp-muted transition-colors hover:bg-sp-high hover:text-sp-ink"
            >
              Log in
            </Link>
          </div>
        )}

        <BackToPortalButton compact={collapsed} />
      </div>
    </aside>
  );
}
