import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  List,
  Rocket,
  Ticket,
  Users,
} from "lucide-react";
import { isAxiosError } from "axios";
import {
  fetchCatalog,
  fetchLearningPaths,
  fetchMyChecklists,
  fetchMyCourses,
  fetchPublicCatalog,
  redeemInviteCodeApi,
  type CourseCatalogItem,
} from "@/api/lms";
import { fetchMyTeams } from "@/api/missions";
import { fetchMe } from "@/api/auth";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Mascot } from "@/components/Mascot";
import { getMascotSheets } from "@/lib/mascots";
import { cn } from "@/lib/utils";
import { RedeemInviteModal } from "./components/RedeemInviteModal";

type TabKey = "all" | "programs" | "courses" | "completed";

export default function LearnMyCourses() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentUser, user, setCurrentUser } = useAuth();
  const isAuthed = !!user;

  const [tab, setTab] = useState<TabKey>("all");
  const [redeemModalOpen, setRedeemModalOpen] = useState(false);
  const [inlineCode, setInlineCode] = useState("");
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const { data: dashboard, isLoading: coursesLoading } = useQuery({
    queryKey: ["lms-my-courses"],
    queryFn: fetchMyCourses,
    enabled: isAuthed,
  });

  const { data: checklists, isLoading: programsLoading } = useQuery({
    queryKey: ["lms-my-checklists"],
    queryFn: fetchMyChecklists,
    enabled: isAuthed,
  });

  const { data: paths } = useQuery({
    queryKey: ["lms-learning-paths"],
    queryFn: fetchLearningPaths,
    enabled: isAuthed,
  });

  const { data: teams } = useQuery({
    queryKey: ["missions-my-teams"],
    queryFn: fetchMyTeams,
    enabled: isAuthed,
  });

  const { data: catalog } = useQuery({
    queryKey: ["lms-catalog"],
    queryFn: () => (isAuthed ? fetchCatalog() : fetchPublicCatalog()),
  });

  const catalogMap = useMemo(() => {
    const map = new Map<string, CourseCatalogItem>();
    for (const item of catalog ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  const firstName = currentUser?.full_name?.split(" ")[0] ?? "there";

  const enrolledPaths = useMemo(() => paths?.filter((p) => p.enrolled) ?? [], [paths]);
  const activePrograms = useMemo(() => checklists ?? [], [checklists]);
  const enrolledCourses = useMemo(() => dashboard?.courses ?? [], [dashboard]);
  const completedCourses = useMemo(
    () => enrolledCourses.filter((c) => c.status === "completed"),
    [enrolledCourses],
  );
  const completedPrograms = useMemo(
    () => activePrograms.filter((p) => p.pct === 100),
    [activePrograms],
  );

  const primaryResume = dashboard?.resume ?? null;
  const topProgram = activePrograms.find((p) => p.pct < 100) ?? activePrograms[0] ?? null;

  const handleInlineRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineCode.trim().toUpperCase();
    if (!trimmed) return;
    setInlineLoading(true);
    setInlineError(null);
    try {
      const res = await redeemInviteCodeApi(trimmed);
      try {
        const me = await fetchMe();
        setCurrentUser(me);
      } catch {
        // ignore
      }
      await queryClient.invalidateQueries({ queryKey: ["lms-my-checklists"] });
      await queryClient.invalidateQueries({ queryKey: ["lms-my-courses"] });
      await queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      setInlineCode("");
      if (res.redirect_to) {
        void navigate({ to: res.redirect_to as never });
      }
    } catch (err: unknown) {
      if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
        setInlineError(err.response.data.detail);
      } else {
        setInlineError("Could not redeem code. Please check and try again.");
      }
    } finally {
      setInlineLoading(false);
    }
  };

  const isLoading = coursesLoading || programsLoading;
  const mascotSheets = currentUser?.mascot_id
    ? getMascotSheets(currentUser.mascot_id, "bust")
    : null;
  const resumePct = primaryResume?.mandatory_total
    ? Math.round((100 * primaryResume.mandatory_completed) / primaryResume.mandatory_total)
    : 0;

  return (
    <div className="mx-auto max-w-[1240px] px-6 sm:px-10 lg:px-12 py-10 sm:py-14 flex flex-col gap-10">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          {mascotSheets && (
            <Mascot
              directions={mascotSheets.directions}
              reactions={mascotSheets.reactions}
              size={84}
              className="hidden sm:inline-block shrink-0"
            />
          )}
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-tight text-foreground">
            Keep moving, {firstName}.
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <Button
            variant="outline"
            onClick={() => setRedeemModalOpen(true)}
            className="h-11 px-5 rounded-[10px] border-2 border-sp-control gap-2"
          >
            <Ticket className="size-4" />
            Redeem code
          </Button>
        </div>
      </div>

      {/* Primary Resume Hero */}
      {primaryResume ? (
        <Card
          onClick={() =>
            void navigate({
              to: `/learn/courses/${primaryResume.course_id}/learn`,
              search: { item: primaryResume.next_item_id ?? undefined } as never,
            })
          }
          className="p-6 sm:p-8 rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-6 cursor-pointer group transition-colors"
        >
          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-sp-cta dark:text-sp-accent">
              Pick up where you left off
            </span>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
              {primaryResume.module_title}
            </h2>
            <div className="flex items-center gap-4 max-w-md mt-1">
              <div className="flex-1 h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                  style={{ width: `${resumePct}%` }}
                />
              </div>
              <span className="font-display font-bold text-xs text-sp-cta dark:text-sp-accent tabular-nums whitespace-nowrap">
                {resumePct}%
              </span>
            </div>
          </div>

          <Button
            size="xl"
            className="rounded-[10px] shrink-0 gap-2"
            onClick={(e) => {
              e.stopPropagation();
              void navigate({
                to: `/learn/courses/${primaryResume.course_id}/learn`,
                search: { item: primaryResume.next_item_id ?? undefined } as never,
              });
            }}
          >
            Resume lesson <ArrowRight className="size-4" />
          </Button>
        </Card>
      ) : topProgram ? (
        <Card
          onClick={() =>
            void navigate({
              to: "/learn/checklists/$assignmentId",
              params: { assignmentId: topProgram.assignment_id },
            })
          }
          className="p-6 sm:p-8 rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-6 cursor-pointer group transition-colors"
        >
          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-sp-cta dark:text-sp-accent">
                Active program cohort
              </span>
              {topProgram.cohort_name && (
                <span className="text-xs font-medium text-muted-foreground">
                  {topProgram.cohort_name}
                </span>
              )}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
              {topProgram.name}
            </h2>
            <div className="flex items-center gap-4 max-w-md mt-1">
              <div className="flex-1 h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                  style={{ width: `${topProgram.pct}%` }}
                />
              </div>
              <span className="font-display font-bold text-xs text-sp-cta dark:text-sp-accent tabular-nums whitespace-nowrap">
                {topProgram.pct}%
              </span>
            </div>
          </div>

          <Button
            size="xl"
            className="rounded-[10px] shrink-0 gap-2"
            onClick={(e) => {
              e.stopPropagation();
              void navigate({
                to: "/learn/checklists/$assignmentId",
                params: { assignmentId: topProgram.assignment_id },
              });
            }}
          >
            Open checklist <ArrowRight className="size-4" />
          </Button>
        </Card>
      ) : null}

      {/* Switcher Tabs */}
      <div className="flex items-center gap-2.5 flex-wrap">
        {(
          [
            { key: "all", label: "All" },
            { key: "programs", label: "Programs", count: activePrograms.length },
            { key: "courses", label: "Courses", count: dashboard?.courses.length ?? 0 },
            // Completed option removed for now.
            // { key: "completed", label: "Completed", count: completedCourses.length + completedPrograms.length },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={cn(
              "h-10 px-4 rounded-[10px] text-xs sm:text-sm font-bold transition-colors cursor-pointer inline-flex items-center gap-2 select-none",
              tab === item.key
                ? "bg-sp-cta text-white"
                : "bg-transparent text-muted-foreground border-2 border-sp-control hover:text-foreground hover:border-sp-accent",
            )}
          >
            <span>{item.label}</span>
            {"count" in item && (
              <span className="tabular-nums text-xs opacity-80">{item.count}</span>
            )}
          </button>
        ))}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading your learning dashboard...</p>}

      {/* SECTION 1: PROGRAMS */}
      {(tab === "all" || tab === "programs") && (
        <section className="flex flex-col gap-5">
          <h2 className="font-display text-2xl font-extrabold text-foreground tracking-tight">
            Programs
          </h2>

          {activePrograms.length === 0 ? (
            <Card className="p-6 sm:p-8 rounded-[10px] flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="flex flex-col gap-1.5 max-w-md">
                <h3 className="font-display text-base font-bold text-foreground">
                  No programs assigned yet
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Enter an invite code from your cohort or program to unlock your checklist.
                </p>
              </div>

              <div className="flex flex-col gap-1.5 w-full sm:w-auto">
                <form onSubmit={handleInlineRedeem} className="flex items-center gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    value={inlineCode}
                    onChange={(e) => {
                      setInlineCode(e.target.value);
                      if (inlineError) setInlineError(null);
                    }}
                    placeholder="Enter code..."
                    className="h-10 px-3.5 rounded-[10px] border-2 border-sp-control bg-transparent text-foreground text-xs uppercase tracking-wider font-mono w-40 sm:w-48"
                  />
                  <Button
                    type="submit"
                    disabled={inlineLoading || !inlineCode.trim()}
                    className="h-10 px-5 rounded-[10px] text-xs font-bold shrink-0"
                  >
                    {inlineLoading ? "Redeeming..." : "Redeem"}
                  </Button>
                </form>
                {inlineError && <p className="text-xs text-destructive">{inlineError}</p>}
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {activePrograms.map((p) => {
                const programTeam = p.cohort_id
                  ? teams?.find((t) => t.cohort_id === p.cohort_id) ?? null
                  : null;
                return (
                <Card
                  key={p.assignment_id}
                  onClick={() =>
                    void navigate({
                      to: "/learn/checklists/$assignmentId",
                      params: { assignmentId: p.assignment_id },
                    })
                  }
                  className="p-6 rounded-[10px] flex flex-col justify-between gap-6 cursor-pointer group transition-colors"
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sp-cta dark:text-sp-accent">
                        <Rocket className="size-3.5" />
                        {p.cohort_name ?? "Program checklist"}
                      </span>
                      {p.mode && (
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded-[10px] border border-sp-control text-muted-foreground uppercase">
                          {p.mode}
                        </span>
                      )}
                    </div>

                    <h3 className="font-display font-extrabold text-xl text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors leading-snug">
                      {p.name}
                    </h3>

                    {p.next_item_title ? (
                      <p className="text-xs text-muted-foreground">
                        Next task: <span className="text-foreground font-medium">{p.next_item_title}</span>
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">All current milestones up to date.</p>
                    )}

                    {programTeam && (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                        <Users className="size-3.5 text-sp-cta dark:text-sp-accent" />
                        <span>
                          Team: <strong className="font-semibold text-foreground">{programTeam.name}</strong>
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-4 pt-4 border-t border-border">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground font-medium tabular-nums">
                          {p.items_done} of {p.items_total} tasks done
                        </span>
                        <strong className="font-display font-bold text-sp-cta dark:text-sp-accent tabular-nums">
                          {p.pct}%
                        </strong>
                      </div>
                      <div className="h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                          style={{ width: `${p.pct}%` }}
                        />
                      </div>
                    </div>

                    <Button
                      variant="outline"
                      className="w-full h-10 rounded-[10px] border-2 border-sp-control text-xs font-bold gap-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        void navigate({
                          to: "/learn/checklists/$assignmentId",
                          params: { assignmentId: p.assignment_id },
                        });
                      }}
                    >
                      Open checklist <ArrowRight className="size-4" />
                    </Button>
                  </div>
                </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: COURSES */}
      {(tab === "all" || tab === "courses") && (
        <section className="flex flex-col gap-5">
          <div className="flex items-end justify-between gap-4">
            <h2 className="font-display text-2xl font-extrabold text-foreground tracking-tight">
              Courses
            </h2>
            <button
              type="button"
              onClick={() => void navigate({ to: "/learn/catalog" })}
              className="text-xs sm:text-sm font-semibold text-muted-foreground hover:text-sp-cta dark:hover:text-sp-accent inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              Browse catalog <ArrowRight className="size-3.5" />
            </button>
          </div>

          {enrolledCourses.length === 0 ? (
            <Card className="p-10 rounded-[10px] text-center flex flex-col items-center justify-center gap-3">
              <h3 className="font-display text-base font-bold text-foreground">
                No active courses right now
              </h3>
              <p className="text-xs text-muted-foreground max-w-sm">
                Explore the catalog to enroll in CubeSat and space engineering courses.
              </p>
              <Button
                onClick={() => void navigate({ to: "/learn/catalog" })}
                className="h-10 px-5 rounded-[10px] text-xs font-bold mt-2 gap-2"
              >
                Browse catalog <ArrowRight className="size-4" />
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {enrolledCourses.map((course) => {
                const catItem = catalogMap.get(course.course_id);
                const imageUrl = catItem?.image_url;
                const description = catItem?.description;
                const isDone = course.status === "completed" || course.pct === 100;

                return (
                  <Card
                    key={course.course_id}
                    onClick={() => void navigate({ to: `/learn/courses/${course.course_id}` })}
                    className="overflow-hidden rounded-[10px] flex flex-col justify-between cursor-pointer group p-0"
                  >
                    <div className="h-44 w-full border-b border-border relative overflow-hidden bg-sp-high flex items-center justify-center">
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
                        {course.modules_total > 0 && (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                            <List className="size-3.5 text-sp-cta dark:text-sp-accent" />
                            <span>{course.modules_total} modules</span>
                          </div>
                        )}

                        <h3 className="font-display font-extrabold text-lg text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors leading-snug">
                          {course.title}
                        </h3>

                        {description && (
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 pt-4 border-t border-border">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground font-medium tabular-nums">
                            {isDone
                              ? "Completed"
                              : `${course.modules_done} of ${course.modules_total} modules`}
                          </span>
                          <strong className="font-display font-bold text-sp-cta dark:text-sp-accent tabular-nums">
                            {isDone ? "100%" : `${course.pct}%`}
                          </strong>
                        </div>
                        <div className="h-1.5 rounded-[10px] bg-foreground/10 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-sp-cta dark:bg-sp-accent rounded-[10px] transition-all duration-300"
                            style={{ width: `${isDone ? 100 : course.pct}%` }}
                          />
                        </div>

                        <Button
                          className="w-full h-10 mt-2 rounded-[10px] text-xs font-bold gap-2"
                          onClick={(e) => {
                            e.stopPropagation();
                            void navigate({ to: `/learn/courses/${course.course_id}/learn` });
                          }}
                        >
                          {isDone ? "Review course" : "Resume course"} <ArrowRight className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: ENROLLED LEARNING PATHS */}
      {(tab === "all" || tab === "courses") && enrolledPaths.length > 0 && (
        <section className="flex flex-col gap-5">
          <h2 className="font-display text-2xl font-extrabold text-foreground tracking-tight">
            Enrolled Learning Paths
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {enrolledPaths.map((path) => (
              <Card
                key={path.id}
                onClick={() => void navigate({ to: `/learn/paths/${path.id}` })}
                className="overflow-hidden rounded-[10px] flex flex-col justify-between cursor-pointer group p-0"
              >
                <div className="h-44 w-full border-b border-border relative overflow-hidden bg-sp-high flex items-center justify-center">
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

                <div className="p-6 flex flex-col flex-1 justify-between gap-6">
                  <div className="flex flex-col gap-2">
                    <h3 className="font-display font-extrabold text-xl text-foreground tracking-tight group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                      {path.title}
                    </h3>
                    {path.description && (
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                        {path.description}
                      </p>
                    )}
                  </div>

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
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 4: COMPLETED */}
      {tab === "completed" && (
        <section className="flex flex-col gap-5">
          <h2 className="font-display text-2xl font-extrabold text-foreground tracking-tight">
            Completed
          </h2>

          {completedCourses.length === 0 && completedPrograms.length === 0 ? (
            <Card className="p-8 rounded-[10px] text-center flex flex-col items-center justify-center gap-2">
              <p className="font-display text-base font-bold text-foreground">
                No completed courses or programs yet
              </p>
              <p className="text-xs text-muted-foreground">
                Keep progressing through your active modules to earn certificates.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {completedCourses.map((c) => (
                <Card
                  key={c.course_id}
                  onClick={() => void navigate({ to: `/learn/courses/${c.course_id}` })}
                  className="p-6 rounded-[10px] flex flex-col justify-between gap-4 cursor-pointer group"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="size-4" />
                    <span>Course completed</span>
                  </div>
                  <h3 className="font-display font-bold text-lg text-foreground group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                    {c.title}
                  </h3>
                  <Button variant="outline" className="h-9 px-4 rounded-[10px] text-xs font-semibold gap-1.5">
                    Review course <ArrowRight className="size-3.5" />
                  </Button>
                </Card>
              ))}
              {completedPrograms.map((p) => (
                <Card
                  key={p.assignment_id}
                  onClick={() =>
                    void navigate({
                      to: "/learn/checklists/$assignmentId",
                      params: { assignmentId: p.assignment_id },
                    })
                  }
                  className="p-6 rounded-[10px] flex flex-col justify-between gap-4 cursor-pointer group"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="size-4" />
                    <span>Program completed</span>
                  </div>
                  <h3 className="font-display font-bold text-lg text-foreground group-hover:text-sp-cta dark:group-hover:text-sp-accent transition-colors">
                    {p.name}
                  </h3>
                  <Button variant="outline" className="h-9 px-4 rounded-[10px] text-xs font-semibold gap-1.5">
                    Open checklist <ArrowRight className="size-3.5" />
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      <RedeemInviteModal open={redeemModalOpen} onOpenChange={setRedeemModalOpen} />
    </div>
  );
}
