import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Bell, Briefcase, GraduationCap, HelpCircle, LogOut, Moon, Sun, User } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TutorialLauncherMenu } from "@/components/ui/SpacePointTourCard";
import { toggleTheme } from "@/components/layout/ThemeToggle";
import { useAuth } from "@/context/AuthContext";
import { useTour } from "@/context/TourContext";
import { getIntakeEligibilityApi } from "@/api/instructors/applicant";
import { getInternshipIntakeEligibilityApi } from "@/api/internship";
import { getStudentNavigationConfigApi } from "@/api/lmsNavigation";
import { getNotificationsApi, markAllReadApi } from "@/api/notifications";
import { STUDENT_NAVIGATION_QUERY_KEY } from "@/lib/studentNavigation";
import type { TourActionGuide, TourStepDef } from "@/lib/tours";
import { cn } from "@/lib/utils";
import { isStudentOnlyAccount, roleHomePath } from "@/lib/roleHome";
import { ApplyAsInstructorModal } from "../components/ApplyAsInstructorModal";
import { ApplyAsInternModal } from "../components/ApplyAsInternModal";

/** Shared between LearnSidebar (desktop) and LearnMobileTabBar — split out
 * of the old LearnNav.tsx (2026-09, Roadmap board redesign: navbar → fixed
 * sidebar on desktop) so neither surface duplicates this logic. */

/** Staff browsing /learn had no way back except hand-editing the URL —
 * students have no portal home to return to (roleHomePath maps them right
 * back to /learn), so this only renders for everyone else. */
export function BackToPortalButton({ compact }: { compact?: boolean }) {
  const { currentUser, roles, activeOrgRole, setActiveRole } = useAuth();

  const targetRole =
    currentUser?.role && currentUser.role !== "student"
      ? currentUser.role
      : roles.find((r) => r !== "student" && r !== "observer") ?? null;

  if (!targetRole) return null;

  const isApplicant = targetRole === "applicant";

  return (
    <Link
      to={roleHomePath(targetRole, activeOrgRole)}
      onClick={() => setActiveRole(targetRole)}
      data-tour="learn-back-to-portal"
      className={cn(
        "flex items-center gap-1.5 rounded-xl px-3 h-9 text-sm text-muted-foreground border border-transparent transition-colors hover:bg-foreground/5 hover:text-foreground",
        compact && "px-2.5",
      )}
    >
      <ArrowLeftRight className="h-4 w-4 shrink-0" />
      {!compact && (
        <span className="hidden lg:inline">
          {isApplicant ? "Application Status" : "Back to portal"}
        </span>
      )}
    </Link>
  );
}

export function LearnTutorialButton({
  align = "right",
  side = "top",
}: {
  align?: "left" | "right";
  side?: "top" | "bottom";
}) {
  const { currentUser, roles } = useAuth();
  const { data: internshipEligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: !!currentUser && isStudentOnlyAccount(roles),
  });
  const { data: navigationConfig } = useQuery({
    queryKey: STUDENT_NAVIGATION_QUERY_KEY,
    queryFn: getStudentNavigationConfigApi,
    enabled: !!currentUser,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const canShowInternshipGuide =
    Boolean(internshipEligibility?.eligible) &&
    Boolean(navigationConfig?.visible_items.includes("internship-apply"));

  const internshipGuides: TourActionGuide[] = canShowInternshipGuide
    ? [
        {
          id: "action-learn-internship",
          title: "Apply for internship",
          description: "Open your profile menu, then view the internship application.",
          steps: createInternshipApplicationTourSteps(
            () => (window.innerWidth < 768 ? "mobile" : "desktop"),
          ),
          onEnd: () => {
            window.dispatchEvent(
              new CustomEvent("sp:intern-tour-control", { detail: { menuOpen: false } }),
            );
          },
        },
      ]
    : [];

  return (
    <TutorialLauncherMenu
      tourAttr="learn-tutorial-btn"
      compact
      align={align}
      side={side}
      additionalActions={internshipGuides}
    />
  );
}

export function createInternshipApplicationTourSteps(
  getSurface: () => "desktop" | "mobile",
): TourStepDef[] {
  return [
    {
      id: "intern-guide-profile-menu-item",
      selector: '[data-tour="learn-apply-intern-item"]',
      title: "Apply for internship",
      content: "Choose Apply for internship from your profile menu.",
      placement: "auto",
      allowInteraction: true,
      advanceOnClick: true,
      beforeStep: () => {
        const targetSurface = getSurface();
        window.dispatchEvent(
          new CustomEvent("sp:intern-tour-control", {
            detail: { menuOpen: true, modalOpen: false, targetSurface },
          }),
        );
      },
    },
  ];
}

export function LearnNotificationsBell({
  align = "right", side = "bottom",
}: {
  align?: "left" | "right";
  /** "bottom" (default, opens below the trigger) or "top" (opens above
   * it) — the sidebar's own bell sits pinned at the bottom of the
   * viewport, so it needs "top" to stay on screen. */
  side?: "top" | "bottom";
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const { data: notifications = [] } = useQuery({
    queryKey: ["notifications"],
    queryFn: getNotificationsApi,
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const markAll = useMutation({
    mutationFn: markAllReadApi,
    onSuccess: () =>
      queryClient.setQueryData<typeof notifications>(["notifications"], (old = []) =>
        old.map((n) => ({ ...n, is_read: true })),
      ),
  });

  const unread = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          const wasOpen = open;
          setOpen((v) => !v);
          if (!wasOpen && unread > 0) markAll.mutate();
        }}
        className="relative rounded-xl p-2.5 text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground cursor-pointer"
        aria-label="Notifications"
      >
        <Bell size={19} />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[9px] font-bold text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className={cn(
            "z-50 overflow-hidden rounded-[10px] border border-border bg-popover shadow-lg",
            side === "top"
              ? cn(
                  "absolute bottom-full mb-2 w-80 max-w-[calc(100vw-2rem)]",
                  align === "left" ? "left-0" : "right-0",
                )
              : cn(
                  "fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:top-full sm:mt-2 sm:w-80",
                  align === "left" ? "sm:left-0" : "sm:right-0",
                ),
          )}
        >
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold text-foreground">Notifications</p>
          </div>
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications</p>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className={cn("border-b border-border/50 px-4 py-3 last:border-0", !n.is_read && "bg-muted/50")}>
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  {n.body && <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>}
                  <p className="mt-1 text-xs text-muted-foreground/70">{new Date(n.created_at).toLocaleDateString()}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function openInternshipApplicationModal(surface: "desktop" | "mobile") {
  window.dispatchEvent(
    new CustomEvent("sp:intern-tour-control", {
      detail: { menuOpen: false, modalOpen: true, targetSurface: surface },
    }),
  );
}

export function LearnProfileMenu({ surface }: { surface: "desktop" | "mobile" }) {
  const { currentUser, roles, setActiveRole, logout } = useAuth();
  const { startTour } = useTour();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [instructorModalOpen, setInstructorModalOpen] = useState(false);
  const [internModalOpen, setInternModalOpen] = useState(false);
  const submittedInternRef = useRef(false);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          menuOpen?: boolean;
          modalOpen?: boolean;
          targetSurface?: "desktop" | "mobile";
        }>
      ).detail;
      if (!detail) return;
      if (detail.targetSurface && detail.targetSurface !== surface) return;
      if (typeof detail.menuOpen === "boolean") setMenuOpen(detail.menuOpen);
      if (typeof detail.modalOpen === "boolean") {
        if (detail.modalOpen) submittedInternRef.current = false;
        setInternModalOpen(detail.modalOpen);
      }
    };
    window.addEventListener("sp:intern-tour-control", handler);
    return () => window.removeEventListener("sp:intern-tour-control", handler);
  }, [surface]);

  const isApplicant = roles.includes("applicant");
  const canApplyAsStudent = isStudentOnlyAccount(roles);
  const staffTargetRole =
    currentUser?.role && currentUser.role !== "student"
      ? currentUser.role
      : roles.find((r) => r !== "student" && r !== "observer" && r !== "applicant") ?? null;

  const { data: instructorEligibility } = useQuery({
    queryKey: ["instructor-intake-eligibility"],
    queryFn: getIntakeEligibilityApi,
    enabled: !!currentUser && canApplyAsStudent && !isApplicant,
  });

  const { data: internEligibility } = useQuery({
    queryKey: ["internship-intake-eligibility"],
    queryFn: getInternshipIntakeEligibilityApi,
    enabled: !!currentUser && canApplyAsStudent,
  });

  const initials = currentUser?.full_name
    ? currentUser.full_name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase()
    : "?";

  const handleLogout = async () => {
    await logout();
    void navigate({ to: "/learn/login" });
  };

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            data-tour="learn-profile-trigger"
            className={cn(
              "flex items-center gap-2.5 rounded-[10px] p-1 hover:bg-foreground/5 transition-colors cursor-pointer",
              surface === "desktop" && "w-full min-w-0 pr-2.5",
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 font-display text-xs font-bold text-primary">
              {initials}
            </span>
            <span className="hidden min-w-0 flex-1 break-words lg:block text-left">
              <span className="block text-sm font-medium text-foreground leading-tight">{currentUser?.full_name}</span>
              <span className="block text-[11px] text-muted-foreground leading-tight">Explorer</span>
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={surface === "mobile" ? "bottom" : "top"} align="end">
          {surface === "mobile" && currentUser && (
            <>
              <div className="px-2 py-1.5">
                <p className="text-sm font-semibold text-foreground leading-tight">{currentUser.full_name}</p>
                <p className="text-[11px] text-muted-foreground leading-tight">
                  {staffTargetRole ? "Staff" : "Explorer"}
                </p>
              </div>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onClick={() => void navigate({ to: "/learn/profile" })}>
            <User className="size-3.5" /> Profile
          </DropdownMenuItem>
          {isApplicant && (
            <DropdownMenuItem
              onClick={() => {
                setActiveRole("applicant");
                void navigate({ to: "/instructors/status" });
              }}
            >
              <ArrowLeftRight className="size-3.5" /> Go to instructor application
            </DropdownMenuItem>
          )}
          {canApplyAsStudent && internEligibility?.eligible && (
            <DropdownMenuItem
              data-tour="learn-apply-intern-item"
              onClick={() => {
                submittedInternRef.current = false;
                setMenuOpen(false);
                setInternModalOpen(true);
              }}
            >
              <Briefcase className="size-3.5" /> Apply for internship
            </DropdownMenuItem>
          )}
          {canApplyAsStudent && !internEligibility?.eligible && internEligibility?.has_pending_request && (
            <DropdownMenuItem disabled>
              <Briefcase className="size-3.5" /> Internship pending review
            </DropdownMenuItem>
          )}
          {canApplyAsStudent && !isApplicant && instructorEligibility?.eligible && (
            <DropdownMenuItem onClick={() => setInstructorModalOpen(true)}>
              <GraduationCap className="size-3.5" /> Apply as instructor
            </DropdownMenuItem>
          )}
          {surface === "mobile" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => toggleTheme()}>
                <Moon className="size-3.5 dark:hidden" />
                <Sun className="hidden size-3.5 dark:block" />
                <span className="dark:hidden">Dark mode</span>
                <span className="hidden dark:inline">Light mode</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                data-tour="learn-tutorial-btn"
                onClick={() => {
                  setMenuOpen(false);
                  startTour();
                }}
              >
                <HelpCircle className="size-3.5" /> Guided tutorial
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void handleLogout()} variant="destructive">
            <LogOut className="size-3.5" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {canApplyAsStudent && !isApplicant && (
        <ApplyAsInstructorModal open={instructorModalOpen} onOpenChange={setInstructorModalOpen} />
      )}
      {canApplyAsStudent && (
        <ApplyAsInternModal
          open={internModalOpen}
          onOpenChange={(next) => {
            setInternModalOpen(next);
            if (!next && !submittedInternRef.current) {
              window.dispatchEvent(new CustomEvent("sp:intern-modal-closed-incomplete"));
            }
          }}
          initialUniversity={currentUser?.organization_name || ""}
          initialStudentId={currentUser?.student_id || ""}
          onSuccess={() => {
            submittedInternRef.current = true;
          }}
        />
      )}
    </>
  );
}
