import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal, Rocket, X } from "lucide-react";
import { fetchMyChecklists } from "@/api/lms";
import { getInternshipIntakeEligibilityApi } from "@/api/internship";
import { getStudentNavigationConfigApi } from "@/api/lmsNavigation";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { isStudentOnlyAccount } from "@/lib/roleHome";
import {
  DEFAULT_STUDENT_NAVIGATION_CONFIG,
  STUDENT_NAVIGATION_QUERY_KEY,
} from "@/lib/studentNavigation";
import { NAV_ITEMS, type LearnNavActive } from "./navItems";
import { openInternshipApplicationModal } from "./LearnNavShared";

/** Single-row mobile bottom tab bar (`< md`). Displays up to 4 primary
 * destinations directly; when more items (including the active program
 * shortcut) are enabled, keeps the first 3 tabs visible and moves the rest
 * plus the active program card into a slide-up "More" sheet. */
export function LearnMobileTabBar({ active }: { active: LearnNavActive }) {
  const { currentUser, roles } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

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

  useEffect(() => {
    setMoreOpen(false);
  }, [active]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  const effectiveNavigationConfig = navigationConfig ?? (currentUser ? null : DEFAULT_STUDENT_NAVIGATION_CONFIG);
  const visibleNavKeys = new Set(effectiveNavigationConfig?.visible_items ?? []);
  const mobileNavItems = NAV_ITEMS.filter(
    (item) =>
      visibleNavKeys.has(item.key) &&
      (item.action !== "apply-internship" || internshipEligibility?.eligible),
  );
  const myProgram = checklists?.[0] ?? null;
  const hasActiveProgram = Boolean(
    currentUser && myProgram && effectiveNavigationConfig?.show_active_program_shortcut,
  );
  const totalSlots = mobileNavItems.length + (hasActiveProgram ? 1 : 0);

  if (totalSlots === 0) return null;

  const needsMoreSheet = totalSlots > 4;
  const barItems = needsMoreSheet ? mobileNavItems.slice(0, 3) : mobileNavItems;
  const overflowItems = needsMoreSheet ? mobileNavItems.slice(3) : [];
  const activeInMore = overflowItems.some((item) => item.key === active);

  return (
    <>
      <nav
        aria-label="Student navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <div className="flex h-16 items-stretch">
          {barItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.key === active;
            if (item.action === "apply-internship") {
              return (
                <button
                  key={item.key}
                  type="button"
                  data-tour="learn-apply-intern-mobile"
                  onClick={() => openInternshipApplicationModal("mobile")}
                  className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1.5 text-center text-[11px] font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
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
                  "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1.5 text-center text-[11px] font-medium leading-tight transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          {!needsMoreSheet && hasActiveProgram && myProgram && (
            <Link
              to="/learn/checklists/$assignmentId"
              params={{ assignmentId: myProgram.assignment_id }}
              data-tour="learn-active-program"
              className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1.5 text-center text-[11px] font-medium leading-tight text-primary transition-colors"
            >
              <Rocket className="h-5 w-5 shrink-0" />
              <span>Program</span>
            </Link>
          )}

          {needsMoreSheet && (
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={cn(
                "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1.5 text-center text-[11px] font-medium leading-tight transition-colors",
                moreOpen || activeInMore ? "text-primary" : "text-muted-foreground",
              )}
            >
              <MoreHorizontal className="h-5 w-5 shrink-0" />
              <span>More</span>
            </button>
          )}
        </div>
      </nav>

      {needsMoreSheet && moreOpen && (
        <div className="md:hidden print:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMoreOpen(false)}
            className="fixed inset-0 z-40 bg-foreground/30 backdrop-blur-[2px]"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More destinations"
            className="fixed inset-x-0 bottom-0 z-50 space-y-3 rounded-t-[16px] border-t border-border bg-background px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl"
          >
            <div className="mx-auto h-1 w-10 rounded-full bg-border" />
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">More</h2>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMoreOpen(false)}
                className="rounded-[10px] p-1.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {hasActiveProgram && myProgram && (
              <Link
                to="/learn/checklists/$assignmentId"
                params={{ assignmentId: myProgram.assignment_id }}
                data-tour="learn-active-program"
                onClick={() => setMoreOpen(false)}
                className="flex flex-col gap-1.5 rounded-[10px] border border-primary/25 bg-primary/5 px-3.5 py-3 transition-colors hover:border-primary/50 hover:bg-primary/10"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                  <Rocket className="size-3 shrink-0" />
                  <span>{myProgram.cohort_name ?? "Your program"}</span>
                </div>
                <div className="text-sm font-bold text-foreground break-words">
                  {myProgram.name}
                </div>
                <div className="h-[4px] overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300"
                    style={{ width: `${myProgram.pct}%` }}
                  />
                </div>
              </Link>
            )}

            <div className="grid grid-cols-2 gap-2">
              {overflowItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.key === active;
                if (item.action === "apply-internship") {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      data-tour="learn-apply-intern-mobile"
                      onClick={() => {
                        setMoreOpen(false);
                        openInternshipApplicationModal("mobile");
                      }}
                      className="flex items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:border-primary"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span>{item.label}</span>
                    </button>
                  );
                }
                if (!item.to) return null;
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    data-tour={`learn-nav-${item.key}`}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-2 rounded-[10px] border px-3 py-2.5 text-left text-xs font-medium transition-colors",
                      isActive
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-foreground hover:border-primary",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
