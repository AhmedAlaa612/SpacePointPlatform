import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BookOpen, CheckCircle2, Lock, Search, X } from "lucide-react";
import {
  fetchCatalog,
  fetchLearningPaths,
  fetchMyCourses,
  fetchPublicCatalog,
  fetchPublicPaths,
  // fetchUpcomingPrograms,
} from "@/api/lms";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
// import { UpcomingProgramRow } from "./UpcomingProgramRow";
import { LearningPathCard } from "./LearnPaths";

function formatPrice(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

type CatalogTab = "courses" | "programs" | "paths";
type StatusFilter = "all" | "in_progress" | "available" | "completed";

export default function LearnCatalog() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAuthed = !!user;

  const [tab, setTab] = useState<CatalogTab>(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // Programs tab hidden for now.
    // if (t === "programs") return "programs";
    if (t === "paths") return "paths";
    return "courses";
  });

  const [searchInput, setSearchInput] = useState(
    () => new URLSearchParams(window.location.search).get("q") ?? "",
  );
  const [search, setSearch] = useState(searchInput);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const { data: catalog, isLoading: catalogLoading } = useQuery({
    queryKey: [isAuthed ? "lms-catalog" : "public-catalog", search],
    queryFn: () =>
      isAuthed ? fetchCatalog(search || undefined) : fetchPublicCatalog(search || undefined),
  });

  /* Programs hidden for now.
  const { data: programs, isLoading: programsLoading } = useQuery({
    queryKey: ["lms-upcoming-programs"],
    queryFn: fetchUpcomingPrograms,
  });
  */

  const { data: paths, isLoading: pathsLoading } = useQuery({
    queryKey: [isAuthed ? "lms-learning-paths" : "public-learning-paths"],
    queryFn: () => (isAuthed ? fetchLearningPaths() : fetchPublicPaths()),
  });

  const { data: dashboard } = useQuery({
    queryKey: ["lms-my-courses"],
    queryFn: fetchMyCourses,
    enabled: isAuthed,
  });

  const enrolledMap = useMemo(() => {
    const map = new Map<
      string,
      { status: string; pct: number; modules_done: number; modules_total: number }
    >();
    for (const c of dashboard?.courses ?? []) {
      map.set(c.course_id, c);
    }
    return map;
  }, [dashboard]);

  const handleTabChange = (nextTab: CatalogTab) => {
    setTab(nextTab);
    const sp = new URLSearchParams(window.location.search);
    sp.set("tab", nextTab);
    window.history.replaceState(null, "", `?${sp.toString()}`);
  };

  const filteredCourses = useMemo(() => {
    if (!catalog) return [];
    return catalog.filter((course) => {
      const enrolledInfo = enrolledMap.get(course.id);
      const isEnrolled = course.enrolled || !!enrolledInfo;
      const isCompleted = enrolledInfo?.status === "completed" || enrolledInfo?.pct === 100;

      if (statusFilter === "in_progress") return isEnrolled && !isCompleted;
      if (statusFilter === "available") return !isEnrolled;
      if (statusFilter === "completed") return isEnrolled && isCompleted;
      return true;
    });
  }, [catalog, enrolledMap, statusFilter]);

  return (
    <div className="mx-auto max-w-[1240px] px-6 sm:px-10 lg:px-12 py-10 sm:py-14 flex flex-col gap-8">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-tight text-foreground">
          {tab === "courses" && "Build skills for space."}
          {/* {tab === "programs" && "Live programs, real momentum."} */}
          {tab === "paths" && "Structured learning paths."}
        </h1>
      </div>

      {/* Switcher Tabs */}
      <div className="flex items-center gap-2.5 flex-wrap">
        {(
          [
            { key: "courses", label: "Courses", count: catalog?.length },
            // { key: "programs", label: "Upcoming programs", count: programs?.length },
            { key: "paths", label: "Learning paths", count: paths?.length },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => handleTabChange(item.key)}
            className={cn(
              "h-10 px-5 rounded-[10px] text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center gap-2 select-none",
              tab === item.key
                ? "bg-sp-cta text-white"
                : "bg-transparent text-muted-foreground border-2 border-sp-control hover:text-foreground hover:border-sp-accent",
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="tabular-nums text-xs opacity-80">{item.count}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "courses" && (
        <div className="flex flex-col gap-6">
          {!isAuthed && (
            <Card className="p-5 sm:p-6 rounded-[10px] flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1">
                <div className="font-display text-base font-semibold">
                  Log in to browse the full course catalog
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  Courses unlock after sign-up.
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button
                  variant="outline"
                  onClick={() => void navigate({ to: "/learn/login" })}
                  className="rounded-[10px]"
                >
                  Log in
                </Button>
                <Button
                  onClick={() => void navigate({ to: "/learn/signup" })}
                  className="rounded-[10px]"
                >
                  Sign up
                </Button>
              </div>
            </Card>
          )}

          {/* Search & Status Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative max-w-sm w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search courses..."
                className="w-full h-10 pl-9 pr-9 rounded-[10px] text-sm"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {isAuthed && (
              <div className="flex items-center gap-2 flex-wrap">
                {(
                  [
                    { key: "all", label: "All" },
                    { key: "in_progress", label: "In progress" },
                    { key: "available", label: "Available" },
                    { key: "completed", label: "Completed" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setStatusFilter(f.key)}
                    className={cn(
                      "h-8 px-3 rounded-[10px] text-xs font-semibold transition-colors cursor-pointer",
                      statusFilter === f.key
                        ? "bg-sp-cta text-white"
                        : "border-2 border-sp-control text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {catalogLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
          {!catalogLoading && filteredCourses.length === 0 && (
            <EmptyState
              title={search ? `No courses match "${search}"` : "No courses available"}
              hint="Try a different search or filter."
            />
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => {
              const enrolledInfo = enrolledMap.get(course.id);
              const enrolled = course.enrolled || !!enrolledInfo;
              return (
                <Card
                  key={course.id}
                  className="cursor-pointer rounded-[10px] overflow-hidden flex flex-col justify-between group p-0"
                  onClick={() => void navigate({ to: `/learn/courses/${course.id}` })}
                >
                  <div
                    className="h-44 bg-sp-high flex items-start justify-end p-3 overflow-hidden border-b border-border"
                    style={
                      course.image_url
                        ? {
                            backgroundImage: `url(${course.image_url})`,
                            backgroundSize: "cover",
                            backgroundPosition: "center",
                          }
                        : undefined
                    }
                  >
                    {enrolled ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-white bg-emerald-600 px-2.5 py-1 rounded-[10px]">
                        <CheckCircle2 className="size-3" /> Enrolled
                      </span>
                    ) : course.access_mode !== "open" ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-foreground bg-background/90 px-2.5 py-1 rounded-[10px]">
                        <Lock className="size-3" />
                        {course.access_mode === "paid"
                          ? course.price_cents != null
                            ? formatPrice(course.price_cents, course.currency)
                            : "Paid"
                          : "Invite only"}
                      </span>
                    ) : null}
                  </div>

                  <div className="p-5 flex flex-col flex-1 justify-between gap-4">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpen className="size-3.5 text-sp-cta dark:text-sp-accent" />
                          <span>{course.kind === "mission" ? "Mission" : "Course"}</span>
                        </span>
                        {course.level && <span className="capitalize">{course.level}</span>}
                        {course.average_rating !== undefined && course.average_rating !== null && (
                          <span className="ml-auto font-medium text-sp-cta dark:text-sp-accent tabular-nums">
                            {course.average_rating.toFixed(1)}
                          </span>
                        )}
                      </div>

                      <h3 className="font-display text-lg font-extrabold leading-snug group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                        {course.title}
                      </h3>

                      {course.description && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {course.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-border text-xs font-bold text-sp-cta dark:text-sp-accent">
                      <span>{enrolled ? "Continue" : "View details"}</span>
                      <ArrowRight className="size-4" />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Programs hidden for now.
      {tab === "programs" && (
        <div className="flex flex-col gap-4">
          {programsLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
          {!programsLoading && programs && programs.length === 0 && (
            <EmptyState
              title="No public programs open right now"
              hint="Check back soon for upcoming SpacePoint cohorts."
            />
          )}
          {programs && programs.length > 0 && (
            <Card className="p-2 sm:p-3 rounded-[10px]">
              {programs.map((p) => (
                <div key={p.cohort_id} className="px-3">
                  <UpcomingProgramRow program={p} />
                </div>
              ))}
            </Card>
          )}
        </div>
      )}
      */}

      {tab === "paths" && (
        <div className="flex flex-col gap-4">
          {pathsLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
          {!pathsLoading && paths && paths.length === 0 && (
            <EmptyState
              title="No learning paths yet"
              hint="Curated course sequences will appear here."
            />
          )}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {paths?.map((path) => (
              <LearningPathCard
                key={path.id}
                path={path}
                onOpen={() => void navigate({ to: `/learn/paths/${path.id}` })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
