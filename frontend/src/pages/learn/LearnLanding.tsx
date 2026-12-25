import { useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, List } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  fetchCatalog,
  fetchLearningPaths,
  fetchMyCourses,
  fetchPublicCatalog,
  fetchPublicPaths,
  // fetchUpcomingPrograms,
} from "@/api/lms";
import { SatkitAssembly } from "@/components/satkit/SatkitAssembly";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
// Programs hidden for now.
// import {
//   UpcomingProgramCompactCard,
//   UpcomingProgramFeaturedCard,
// } from "./UpcomingProgramRow";
// import { cn } from "@/lib/utils";

function formatPrice(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

export default function LearnLanding() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAuthed = !!user;

  const { data: dashboard } = useQuery({
    queryKey: ["lms-my-courses"],
    queryFn: fetchMyCourses,
    enabled: isAuthed,
  });
  const { data: catalog } = useQuery({
    queryKey: ["lms-catalog"],
    queryFn: () => fetchCatalog(),
    enabled: isAuthed,
  });
  const { data: publicCatalog } = useQuery({
    queryKey: ["public-catalog"],
    queryFn: () => fetchPublicCatalog(),
    enabled: !isAuthed,
  });
  const { data: paths } = useQuery({
    queryKey: ["lms-learning-paths"],
    queryFn: fetchLearningPaths,
    enabled: isAuthed,
  });
  const { data: publicPaths } = useQuery({
    queryKey: ["public-learning-paths"],
    queryFn: fetchPublicPaths,
    enabled: !isAuthed,
  });
  /* Programs hidden for now.
  const { data: programs } = useQuery({
    queryKey: ["lms-upcoming-programs"],
    queryFn: fetchUpcomingPrograms,
  });
  */

  const pathsRailRef = useRef<HTMLDivElement | null>(null);
  const coursesRailRef = useRef<HTMLDivElement | null>(null);

  const scrollRail = (el: HTMLDivElement | null, dir: -1 | 1) => {
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.75));
    el.scrollBy({ left: dir * step, behavior: "smooth" });
  };

  const fullCatalog = catalog ?? publicCatalog ?? [];
  const catalogMap = new Map(fullCatalog.map((c) => [c.id, c]));

  const myPaths = paths?.filter((p) => p.enrolled) ?? [];
  const visiblePaths = isAuthed ? paths : publicPaths;
  const otherPaths = (visiblePaths ?? []).filter((p) => !p.enrolled);
  const displayedPaths = [...myPaths, ...otherPaths];

  const myCourses = dashboard?.courses ?? [];
  const visibleCatalog = isAuthed ? catalog : publicCatalog;
  const enrolledCourseIds = new Set(myCourses.map((c) => c.course_id));
  const otherCourses = (visibleCatalog ?? []).filter((c) => !c.enrolled && !enrolledCourseIds.has(c.id));
  const displayedCourses = [...myCourses, ...otherCourses];

  /* Programs hidden for now.
  const upcoming = programs?.slice(0, 3) ?? [];
  const featuredProgram = upcoming[0] ?? null;
  const otherUpcoming = upcoming.slice(1);
  */

  return (
    <div className="mx-auto max-w-[1240px] px-6 sm:px-10 lg:px-12 py-10 sm:py-16 flex flex-col gap-16 sm:gap-20">
      {/* Hero */}
      <section className="grid lg:grid-cols-[1.05fr_.95fr] gap-10 items-center">
        <div className="flex flex-col">
          <h1 className="font-display text-[40px] sm:text-[48px] font-extrabold leading-[1.06] tracking-[-1.2px] text-foreground">
            Build satellites.
            <br />
            Start with one module.
          </h1>

          <div className="h-16 sm:h-24 lg:h-28" aria-hidden="true" />

          <div className="flex flex-wrap items-center gap-4">
            {isAuthed ? (
              <>
                <Button
                  size="xl"
                  className="rounded-[10px] gap-2"
                  onClick={() => void navigate({ to: "/learn/my-courses" })}
                >
                  Continue learning <ArrowRight className="size-4" />
                </Button>
                <Button
                  size="xl"
                  variant="outline"
                  className="rounded-[10px] border-2 border-sp-control"
                  onClick={() => void navigate({ to: "/learn/catalog" })}
                >
                  Explore courses
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="xl"
                  className="rounded-[10px] gap-2"
                  onClick={() => void navigate({ to: "/learn/catalog" })}
                >
                  Explore courses <ArrowRight className="size-4" />
                </Button>
                <Button
                  size="xl"
                  variant="outline"
                  className="rounded-[10px] border-2 border-sp-control"
                  onClick={() => void navigate({ to: "/learn/signup" })}
                >
                  Get Started
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="h-80 sm:h-[32rem]">
          <SatkitAssembly height="100%" />
        </div>
      </section>

      {/* Learning Paths (horizontal scroll shelf) */}
      {displayedPaths.length > 0 && (
        <section className="flex flex-col">
          <div className="flex items-end justify-between gap-4 mb-6">
            <h2 className="font-display text-2xl sm:text-[28px] font-extrabold text-foreground tracking-[-0.8px]">
              Learning paths
            </h2>
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Scroll learning paths left"
                  onClick={() => scrollRail(pathsRailRef.current, -1)}
                  className="inline-flex size-8 items-center justify-center rounded-[10px] border border-border bg-card px-0 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Scroll learning paths right"
                  onClick={() => scrollRail(pathsRailRef.current, 1)}
                  className="inline-flex size-8 items-center justify-center rounded-[10px] border border-border bg-card px-0 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: "/learn/catalog", search: { tab: "paths" } as never })
                }
                className="text-xs sm:text-sm font-semibold text-muted-foreground hover:text-sp-cta dark:hover:text-sp-accent inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                View all paths <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          <div
            ref={pathsRailRef}
            className="-mx-6 sm:-mx-10 lg:-mx-12 px-6 sm:px-10 lg:px-12 overflow-x-auto snap-x scroll-pl-6 sm:scroll-pl-10 lg:scroll-pl-12 pb-3 [scrollbar-width:thin]"
          >
            <div className="flex items-stretch gap-6">
              {displayedPaths.map((path) => (
                <Card
                  key={path.id}
                  onClick={() => void navigate({ to: `/learn/paths/${path.id}` })}
                  className="w-[85vw] sm:w-[380px] md:w-[440px] lg:w-[480px] shrink-0 snap-start overflow-hidden rounded-[10px] flex flex-col justify-between cursor-pointer group p-0"
                >
                <div className="h-56 sm:h-64 w-full border-b border-border relative overflow-hidden bg-sp-high flex items-center justify-center">
                  {path.image_url ? (
                    <img
                      src={path.image_url}
                      alt={path.title}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <span className="text-[10px] font-bold tracking-widest text-sp-cta dark:text-sp-accent uppercase">
                      CURATED TRACK
                    </span>
                  )}
                </div>

                <div className="p-6 sm:p-7 flex flex-col flex-1 justify-between gap-6">
                  <div className="flex flex-col gap-3">
                    <h3 className="font-display font-extrabold text-xl sm:text-2xl text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                      {path.title}
                    </h3>
                    {path.description && (
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                        {path.description}
                      </p>
                    )}
                    <div className="flex items-center gap-3 text-xs text-muted-foreground pt-1 flex-wrap tabular-nums">
                      <span>
                        {path.course_count} course{path.course_count === 1 ? "" : "s"}
                      </span>
                      {path.mission_count > 0 && (
                        <span>
                          {path.mission_count} mission{path.mission_count === 1 ? "" : "s"}
                        </span>
                      )}
                      {path.access_mode === "paid" && path.price_cents != null ? (
                        <span className="font-semibold text-sp-cta dark:text-sp-accent">
                          {formatPrice(path.price_cents, path.currency)}
                        </span>
                      ) : (
                        <span>Certificate included</span>
                      )}
                    </div>
                  </div>

                  {path.enrolled ? (
                    <div className="flex flex-col gap-2 pt-4 border-t border-border">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground font-medium">Path progress</span>
                        <strong className="font-display font-bold text-sp-cta dark:text-sp-accent tabular-nums">
                          {path.pct}%
                        </strong>
                      </div>
                      <div className="h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                          style={{ width: `${path.pct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="pt-4 border-t border-border">
                      <Button
                        variant="outline"
                        className="w-full h-11 rounded-[10px] border-2 border-sp-control text-xs sm:text-sm gap-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          void navigate({ to: `/learn/paths/${path.id}` });
                        }}
                      >
                        Explore path <ArrowRight className="size-4" />
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
            </div>
          </div>
        </section>
      )}

      {/* Courses (horizontal scroll shelf) */}
      {displayedCourses.length > 0 && (
        <section className="flex flex-col">
          <div className="flex items-end justify-between gap-4 mb-6">
            <h2 className="font-display text-2xl sm:text-[28px] font-extrabold text-foreground tracking-[-0.8px]">
              Courses
            </h2>
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Scroll courses left"
                  onClick={() => scrollRail(coursesRailRef.current, -1)}
                  className="inline-flex size-8 items-center justify-center rounded-[10px] border border-border bg-card px-0 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Scroll courses right"
                  onClick={() => scrollRail(coursesRailRef.current, 1)}
                  className="inline-flex size-8 items-center justify-center rounded-[10px] border border-border bg-card px-0 text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: "/learn/catalog", search: { tab: "courses" } as never })
                }
                className="text-xs sm:text-sm font-semibold text-muted-foreground hover:text-sp-cta dark:hover:text-sp-accent inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                View all courses <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          <div
            ref={coursesRailRef}
            className="-mx-6 sm:-mx-10 lg:-mx-12 px-6 sm:px-10 lg:px-12 overflow-x-auto snap-x scroll-pl-6 sm:scroll-pl-10 lg:scroll-pl-12 pb-3 [scrollbar-width:thin]"
          >
            <div className="flex items-stretch gap-6">
              {displayedCourses.map((course) => {
                const courseId = "course_id" in course ? course.course_id : course.id;
                const catalogItem = catalogMap.get(courseId);
                const imageUrl =
                  "image_url" in course && course.image_url
                    ? course.image_url
                    : catalogItem?.image_url;
                const description =
                  "description" in course && course.description
                    ? course.description
                    : catalogItem?.description;
                const modulesTotal =
                  "modules_total" in course && course.modules_total > 0 ? course.modules_total : null;
                const hasProgress = "pct" in course && course.pct != null;

                return (
                  <Card
                    key={courseId}
                    onClick={() => void navigate({ to: `/learn/courses/${courseId}` })}
                    className="w-[82vw] sm:w-[320px] md:w-[350px] lg:w-[370px] shrink-0 snap-start overflow-hidden rounded-[10px] flex flex-col justify-between cursor-pointer group p-0"
                  >
                  <div className="h-56 sm:h-64 w-full border-b border-border relative overflow-hidden bg-sp-high flex items-center justify-center">
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt={course.title}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-full border border-sp-accent/40 flex items-center justify-center">
                        <div className="w-5 h-5 rounded-full border border-sp-accent/60" />
                      </div>
                    )}
                  </div>

                  <div className="p-6 flex flex-col flex-1 justify-between gap-5">
                    <div className="flex flex-col gap-2.5">
                      <h3 className="font-display font-extrabold text-lg sm:text-xl text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                        {course.title}
                      </h3>
                      {description && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {description}
                        </p>
                      )}

                      {modulesTotal !== null && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1 tabular-nums">
                          <List className="size-3.5 text-sp-cta dark:text-sp-accent" />
                          <span>{modulesTotal} modules</span>
                        </div>
                      )}
                    </div>

                    {hasProgress ? (
                      <div className="flex flex-col gap-2 pt-4 border-t border-border">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground font-medium">Course progress</span>
                          <strong className="font-display font-bold text-sp-cta dark:text-sp-accent tabular-nums">
                            {course.pct}%
                          </strong>
                        </div>
                        <div className="h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                            style={{ width: `${course.pct}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="pt-4 border-t border-border flex items-center justify-between text-xs font-semibold text-muted-foreground group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                        <span>View course</span>
                        <ArrowRight className="size-3.5" />
                      </div>
                    )}
                  </div>
                </Card>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Programs hidden for now.
      <section className="flex flex-col">
        <div className="flex items-end justify-between gap-4 mb-6">
          <h2 className="font-display text-2xl sm:text-[28px] font-extrabold text-foreground tracking-[-0.8px]">
            Upcoming programs
          </h2>
          <button
            type="button"
            onClick={() =>
              void navigate({ to: "/learn/catalog", search: { tab: "programs" } as never })
            }
            className="text-xs sm:text-sm font-semibold text-muted-foreground hover:text-sp-cta dark:hover:text-sp-accent inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            See all programs <ArrowRight className="size-3.5" />
          </button>
        </div>

        {featuredProgram ? (
          <div
            className={cn(
              "grid grid-cols-1 items-stretch gap-5",
              otherUpcoming.length > 0 && "lg:grid-cols-[1.35fr_1fr]",
            )}
          >
            <UpcomingProgramFeaturedCard program={featuredProgram} />
            {otherUpcoming.length > 0 && (
              <div className="flex flex-col gap-4">
                {otherUpcoming.map((p) => (
                  <UpcomingProgramCompactCard key={p.cohort_id} program={p} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <Card className="p-6 rounded-[10px] text-center text-sm text-muted-foreground">
            No public programs open right now.
          </Card>
        )}
      </section>
      */}
    </div>
  );
}
