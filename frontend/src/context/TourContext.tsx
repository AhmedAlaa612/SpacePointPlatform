import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { EVENTS, STATUS, useJoyride, type EventData, type Step } from "react-joyride";
import { getStudentNavigationConfigApi } from "@/api/lmsNavigation";
import { useAuth } from "@/context/AuthContext";
import { STUDENT_NAVIGATION_QUERY_KEY } from "@/lib/studentNavigation";
import { SpacePointTourCard } from "@/components/ui/SpacePointTourCard";
import {
  findVisibleTarget,
  resolveActionGuides,
  resolveCandidateSteps,
  type TourActionGuide,
  type TourStepDef,
} from "@/lib/tours";

interface TourContextValue {
  /** Start or replay the full tutorial for the current role & surface. */
  startTour: () => void;
  /** Run any custom multi-page or in-page action walkthrough on demand. */
  startCustomTour: (customSteps: TourStepDef[], onEnd?: (completed: boolean) => void) => void;
  /** Return the live action guides available right now for the active role & surface. */
  getAvailableActions: () => TourActionGuide[];
  /** Whether a tour is currently running. */
  isRunning: boolean;
  /** Whether the automatic tutorial decision has completed for the current route. */
  isAutoStartResolved: boolean;
}

const TourContext = createContext<TourContextValue | undefined>(undefined);

const STORAGE_PREFIX = "sp_tour_seen_v1_";

function getSeenSteps(userId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set<string>(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function markStepsSeen(userId: string, stepIds: string[]): void {
  if (!stepIds.length) return;
  try {
    const existing = getSeenSteps(userId);
    stepIds.forEach((id) => existing.add(id));
    localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(Array.from(existing)));
  } catch {
    // Ignore storage quota errors
  }
}

export function TourProvider({
  surface,
  children,
}: {
  surface: "learn" | "applicant" | "portal";
  children: ReactNode;
}) {
  const { user, activeRole } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  const studentNavQuery = useQuery({
    queryKey: STUDENT_NAVIGATION_QUERY_KEY,
    queryFn: getStudentNavigationConfigApi,
    enabled: surface === "learn" && !!user,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const studentNavConfig =
    surface === "learn" ? (studentNavQuery.data ?? null) : null;

  const [activeDefs, setActiveDefs] = useState<TourStepDef[]>([]);
  const [run, setRun] = useState(false);
  const [autoStartResolvedKey, setAutoStartResolvedKey] = useState<string | null>(null);
  const activeIdsRef = useRef<string[]>([]);
  const customOnEndRef = useRef<((completed: boolean) => void) | undefined>(undefined);
  const isInternOnboarding = user?.applicant_also_grant_role === "intern";
  const autoStartKey = `${user?.id ?? ""}:${surface}:${activeRole}:${pathname}:${isInternOnboarding ? "intern" : "std"}`;
  const isAutoStartResolved = autoStartResolvedKey === autoStartKey;

  // Keep `joyrideSteps` strictly dependent ONLY on `activeDefs` so route changes
  // never recreate step closures mid-tour or abort Joyride's step lifecycle.
  const joyrideSteps: Step[] = useMemo(
    () =>
      activeDefs.map((def) => {
        const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
        const effectivePlacement =
          isMobile && def.selector.includes("learn-nav-")
            ? "top"
            : (def.placement ?? "auto");

        return {
          id: def.id,
          target: () => {
            if (def.route && typeof window !== "undefined" && window.location.pathname !== def.route) {
              return null;
            }
            return findVisibleTarget(def.selector);
          },
          title: def.title,
          content: def.content,
          placement: effectivePlacement,
          skipBeacon: true,
          isFixed: true,
          blockTargetInteraction: def.allowInteraction === false,
          targetWaitTimeout: 3000,
        };
      }),
    [activeDefs],
  );

  const handleEvent = useCallback(
    (data: EventData, tourControls: { next: () => void; stop: () => void }) => {
      const { status, type, index, size } = data;
      if (type === EVENTS.TARGET_NOT_FOUND || type === EVENTS.ERROR) {
        if (index + 1 < size) {
          tourControls.next();
        } else {
          tourControls.stop();
          setRun(false);
        }
        return;
      }
      if (
        type === EVENTS.TOUR_END ||
        status === STATUS.FINISHED ||
        status === STATUS.SKIPPED
      ) {
        if (user?.id && activeIdsRef.current.length > 0) {
          markStepsSeen(user.id, activeIdsRef.current);
        }
        const completed = status === STATUS.FINISHED;
        const cb = customOnEndRef.current;
        customOnEndRef.current = undefined;
        setRun(false);
        if (cb) cb(completed);
      }
    },
    [user?.id],
  );

  const { controls, state, Tour } = useJoyride({
    steps: joyrideSteps,
    run,
    continuous: true,
    scrollToFirstStep: true,
    tooltipComponent: SpacePointTourCard,
    floatingOptions: {
      hideArrow: true,
    },
    onEvent: handleEvent,
    options: {
      buttons: ["back", "close", "primary", "skip"],
      closeButtonAction: "skip",
      overlayClickAction: false,
      skipBeacon: true,
      primaryColor: "#38bdf8",
      overlayColor: "rgba(3, 7, 18, 0.72)",
      spotlightRadius: 12,
      spotlightPadding: 6,
      zIndex: 1000,
    },
  });

  // Perform route navigation or beforeStep actions reactively when `state.index`
  // changes, letting Joyride's built-in target poller wait for the new page element.
  useEffect(() => {
    if (!run) return;
    const currentDef = activeDefs[state.index];
    if (!currentDef) return;

    if (currentDef.route && window.location.pathname !== currentDef.route) {
      void navigateRef.current({ to: currentDef.route as never }).then(() => {
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
      });
    }
    if (currentDef.beforeStep) {
      void currentDef.beforeStep();
    }
  }, [run, activeDefs, state.index]);

  // When a step has `advanceOnClick: true`, clicking the highlighted DOM element
  // performs its real click action AND automatically advances the tour to the next step!
  useEffect(() => {
    if (!run) return;
    const currentDef = activeDefs[state.index];
    if (!currentDef?.advanceOnClick) return;
    const targetEl = findVisibleTarget(currentDef.selector);
    if (!targetEl) return;

    const onTargetClick = () => {
      window.setTimeout(() => {
        controls.next();
      }, 150);
    };

    targetEl.addEventListener("click", onTargetClick, { once: true });
    return () => {
      targetEl.removeEventListener("click", onTargetClick);
    };
  }, [run, activeDefs, state.index, controls]);

  const getAvailableActions = useCallback(
    () => resolveActionGuides(surface, activeRole, studentNavConfig),
    [surface, activeRole, studentNavConfig],
  );

  // Start or replay the full tutorial manually when the user clicks "Tutorial"
  const startTour = useCallback(() => {
    const candidates = resolveCandidateSteps(surface, activeRole, studentNavConfig, {
      isInternOnboarding,
    });
    if (candidates.length === 0) return;
    activeIdsRef.current = candidates.map((c) => c.id);
    setActiveDefs(candidates);
    setRun(true);
    setTimeout(() => {
      controls.reset(true);
    }, 50);
  }, [surface, activeRole, studentNavConfig, isInternOnboarding, controls]);

  // Start any custom multi-page or in-page action tour
  const startCustomTour = useCallback(
    (customSteps: TourStepDef[], onEnd?: (completed: boolean) => void) => {
      if (customSteps.length === 0) return;
      activeIdsRef.current = customSteps.map((c) => c.id);
      customOnEndRef.current = onEnd;
      setActiveDefs(customSteps);
      setRun(true);
      setTimeout(() => {
        controls.reset(true);
      }, 50);
    },
    [controls],
  );

  // Auto-start unseen steps (full onboarding on first visit, or mini-spotlight
  // when a previously hidden tab is unlocked for this user).
  const hasMissingProfileFields = (user?.missing_profile_fields?.length ?? 0) > 0;

  useEffect(() => {
    if (!user?.id) return;
    if (isAutoStartResolved) return;
    if (surface === "learn" && !studentNavQuery.isFetched) return;
    // Don't auto-pop on full-screen player / live quiz gameplay routes
    if (
      pathname.startsWith("/learn/courses/") ||
      pathname.startsWith("/learn/games/") ||
      pathname.startsWith("/learn/login") ||
      pathname.startsWith("/learn/signup")
    ) {
      setAutoStartResolvedKey(autoStartKey);
      return;
    }
    if (hasMissingProfileFields) {
      setAutoStartResolvedKey(autoStartKey);
      return;
    }

    const timer = window.setTimeout(() => {
      if (run) {
        setAutoStartResolvedKey(autoStartKey);
        return;
      }
      const candidates = resolveCandidateSteps(surface, activeRole, studentNavConfig, {
        isInternOnboarding,
      });
      if (candidates.length === 0) {
        setAutoStartResolvedKey(autoStartKey);
        return;
      }

      const seen = getSeenSteps(user.id);
      const unseen = candidates.filter((c) => !seen.has(c.id));
      if (unseen.length === 0) {
        setAutoStartResolvedKey(autoStartKey);
        return;
      }

      // Avoid running a tour that ONLY consists of the generic welcome/replay buttons
      // if the user already completed the main tour previously.
      const hasSeenAny = seen.size > 0;
      const stepsToRun = hasSeenAny
        ? unseen.filter(
            (s) =>
              !s.id.endsWith("-welcome") &&
              !s.id.endsWith("-tutorial-btn") &&
              !s.id.endsWith("-replay-tutorial"),
          )
        : unseen;

      if (stepsToRun.length === 0) {
        markStepsSeen(
          user.id,
          unseen.map((u) => u.id),
        );
        setAutoStartResolvedKey(autoStartKey);
        return;
      }

      activeIdsRef.current = unseen.map((u) => u.id);
      setActiveDefs(stepsToRun);
      setRun(true);
      setAutoStartResolvedKey(autoStartKey);
    }, 700);

    return () => window.clearTimeout(timer);
  }, [
    user?.id,
    hasMissingProfileFields,
    surface,
    activeRole,
    pathname,
    run,
    autoStartKey,
    isAutoStartResolved,
    studentNavQuery.isFetched,
    studentNavConfig,
    isInternOnboarding,
  ]);

  const value = useMemo<TourContextValue>(
    () => ({
      startTour,
      startCustomTour,
      getAvailableActions,
      isRunning: run,
      isAutoStartResolved,
    }),
    [startTour, startCustomTour, getAvailableActions, run, isAutoStartResolved],
  );

  return (
    <TourContext.Provider value={value}>
      {children}
      {Tour}
    </TourContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    return {
      startTour: () => {},
      startCustomTour: () => {},
      getAvailableActions: () => [],
      isRunning: false,
      isAutoStartResolved: true,
    };
  }
  return ctx;
}
