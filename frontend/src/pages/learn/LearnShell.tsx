import { useEffect, useState } from "react";
import { Outlet, useLocation } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { FinWidget } from "@/components/FinWidget";
import { CompleteProfileModal } from "@/components/CompleteProfileModal";
import { TourProvider } from "@/context/TourContext";
import { InternshipInterestPrompt } from "./components/InternshipInterestPrompt";
import { LearnSidebar } from "./LearnSidebar";
import { LearnMobileHeader } from "./nav/LearnMobileHeader";
import { LearnMobileTabBar } from "./nav/LearnMobileTabBar";
import type { LearnNavActive } from "./nav/navItems";

/**
 * The student shell (LMS D1) — deliberately NOT the portal's `AppShell`.
 *
 * Students are a separate surface that happens to ship in the same Vite app:
 * own nav, own layout, no role switcher, no portal chrome. The precedent is
 * `ApplicantShell` (router.tsx:174-182), which does the same thing for
 * applicants.
 *
 * ⚠ Import discipline (LMS D1): nothing under `pages/learn/**` may import from
 * `pages/operations/**` or `components/layout/Sidebar` (the *portal's* one).
 * Shared `components/ui/**` and `lib/**` are fine — `LearnSidebar` is its own,
 * separate component under `pages/learn/**`, not a reuse of that one (see its
 * own docblock for why it can't be).
 *
 * Desktop (2026-09, Roadmap board redesign): a fixed `LearnSidebar` replaces
 * the old horizontal navbar — expanded at w-64 and collapsing to a w-16 icon
 * rail. The content column is offset by the matching width (md:ml-64 /
 * md:ml-16). Mobile is unchanged: still the bottom tab bar, full-bleed content
 * (desktop frames run to 1440px per the design).
 */
export function LearnShell() {
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("sp_sidebar_open") !== "false";
    } catch {
      return true;
    }
  });

  const toggleSidebar = () => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("sp_sidebar_open", String(next));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        toggleSidebar();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const active: LearnNavActive =
    pathname.startsWith("/learn/catalog") ? "catalog"
    : pathname.startsWith("/learn/books") ? "books"
    : pathname.startsWith("/learn/missions") ? "missions"
    : pathname.startsWith("/learn/paths") ? "paths"
    : pathname.startsWith("/learn/checklists") ? "checklists"
    : pathname.startsWith("/learn/my-courses") ? "my-courses"
    : pathname.startsWith("/learn/orbit") ? "orbit"
    : pathname.startsWith("/learn/games") ? "games"
    : pathname.startsWith("/learn/drone-soccer") ? "drone-soccer"
    : pathname.startsWith("/learn/arcade") ? "arcade"
    : pathname.startsWith("/learn/rocket-lab") ? "rocket-lab"
    : pathname.startsWith("/learn/leaderboard") ? "leaderboard"
    : pathname.startsWith("/learn/profile") ? "profile"
    : "home";

  const isFullscreenBookReader = /^\/learn\/books\/[^/]+\/read\/?$/.test(pathname);

  if (isFullscreenBookReader) {
    return (
      <TourProvider surface="learn">
        <div className="min-h-screen bg-background text-foreground">
          <Outlet />
          <CompleteProfileModal />
        </div>
      </TourProvider>
    );
  }

  return (
    <TourProvider surface="learn">
      <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row">
        <LearnSidebar active={active} sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} />
        <LearnMobileHeader />
        <LearnMobileTabBar active={active} />
        {/* pb-20 on mobile clears the single-row 64px LearnMobileTabBar.
            md:ml-64 / md:ml-16 matches LearnSidebar's expanded width or its
            collapsed icon rail, offsetting for the fixed desktop sidebar
            instead of a static top navbar. min-w-0 is required
            alongside flex-1: a flex item's default min-width is `auto` (its
            content's intrinsic width), not 0 — without this, any wide-ish
            content a page renders (a hero image, a horizontally-scrolling row)
            refuses to shrink to the available width and blows out the whole
            layout instead of clipping/scrolling inside itself, which is what
            produced the page-wide horizontal scrollbar. print:ml-0/pb-0 to
            match the sidebar/header/tab bar going print:hidden — a page's own
            "Print report" button (e.g. the design mission's Report tab) should
            print just that content, not the shell chrome around it. */}
        <main
          data-tour="page-workspace"
          className={cn(
            "flex-1 min-w-0 overflow-x-clip pb-20 md:pb-0 transition-[margin] duration-200 print:ml-0 print:pb-0",
            sidebarOpen ? "md:ml-64" : "md:ml-16",
          )}
        >
          <Outlet />
        </main>
        {/* Renders nothing; the messenger injects its own launcher into <body>.
            Here rather than in main.tsx so it stays on the student surface — see
            the component's docblock. Inert without VITE_INTERCOM_APP_ID. */}
        <FinWidget />
        <CompleteProfileModal />
        <InternshipInterestPrompt />
      </div>
    </TourProvider>
  );
}
