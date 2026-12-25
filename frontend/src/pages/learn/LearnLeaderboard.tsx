import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, BookOpen, Flame, Gamepad2, Orbit, Rocket, Trophy, Users } from "lucide-react";
import { fetchMyChecklists, getLeaderboardApi } from "@/api/lms";
import { useAuth } from "@/context/AuthContext";
import { Card } from "@/components/ui/card";
import { MascotAvatar } from "@/components/MascotAvatar";
import { cn } from "@/lib/utils";

function getInitials(name?: string | null): string {
  if (!name) return "EX";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

const POINT_RULES = [
  { icon: BookOpen, label: "Course completion", value: "+500" },
  { icon: Rocket, label: "Space mission", value: "+500" },
  { icon: BookOpen, label: "Program checklist item", value: "+50" },
  { icon: BookOpen, label: "Book exercise", value: "+15" },
  { icon: Orbit, label: "Orbit track lesson", value: "+10 / lesson" },
  { icon: Orbit, label: "Orbit Daily Mission", value: "+10 / day" },
  { icon: Flame, label: "Orbit 7-day streak", value: "+100" },
  { icon: Trophy, label: "Orbit 30-day milestone", value: "+1000" },
  { icon: Gamepad2, label: "Live Quiz podium", value: "500 / 300 / 100" },
  { icon: Gamepad2, label: "Arcade Explorer / Engineer", value: "+10 / +5" },
];

const INITIALS_AVATAR =
  "flex shrink-0 items-center justify-center rounded-[10px] border border-sp-control bg-sp-high font-display font-extrabold text-sp-cta dark:text-sp-accent";

export default function LearnLeaderboard() {
  const { currentUser, user } = useAuth();
  const isAuthed = !!user;

  const { data: myChecklists = [] } = useQuery({
    queryKey: ["lms-my-checklists"],
    queryFn: fetchMyChecklists,
    enabled: isAuthed,
  });

  const availableCohorts = useMemo(() => {
    const list: { id: string; name: string }[] = [];
    const seen = new Set<string>();
    for (const c of myChecklists) {
      if (c.cohort_id && !seen.has(c.cohort_id)) {
        seen.add(c.cohort_id);
        list.push({ id: c.cohort_id, name: c.cohort_name || c.name });
      }
    }
    return list;
  }, [myChecklists]);

  const [scope, setScope] = useState<"global" | "cohort">("global");
  const [selectedCohortId, setSelectedCohortId] = useState<string | undefined>(undefined);
  const activeCohortId = selectedCohortId || availableCohorts[0]?.id;

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["lms-leaderboard", scope, scope === "cohort" ? activeCohortId : "all"],
    queryFn: () => getLeaderboardApi(scope, scope === "cohort" ? activeCohortId : undefined),
  });

  const myEntry = useMemo(() => {
    if (!currentUser?.id) return null;
    return rows.find((r) => r.user_id === currentUser.id) || null;
  }, [rows, currentUser]);

  const topThree = useMemo(
    () => ({
      first: rows[0] || null,
      second: rows[1] || null,
      third: rows[2] || null,
    }),
    [rows],
  );

  const restRows = useMemo(() => rows.slice(3), [rows]);

  const scopeButtonClass = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-xs font-bold transition-colors cursor-pointer select-none sm:text-sm",
      active
        ? "bg-sp-cta text-white"
        : "bg-transparent text-sp-muted hover:text-sp-ink",
    );

  const currentDisplayName = myEntry?.display_name || currentUser?.full_name || "Explorer";

  return (
    <div className="mx-auto max-w-[1240px] px-6 sm:px-10 lg:px-12 py-10 sm:py-14 flex flex-col gap-8">
      {/* Header + scope controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="font-display text-3xl sm:text-4xl lg:text-[44px] font-extrabold tracking-tight text-foreground">
          Leaderboard
        </h1>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-[10px] bg-sp-high p-1">
            <button
              type="button"
              onClick={() => setScope("global")}
              className={scopeButtonClass(scope === "global")}
            >
              <Users className="size-4" />
              <span>Global</span>
              {scope === "global" && (
                <span className="tabular-nums text-[11px] font-semibold opacity-80">{rows.length}</span>
              )}
            </button>

            {availableCohorts.length > 0 && (
              <button
                type="button"
                onClick={() => setScope("cohort")}
                className={scopeButtonClass(scope === "cohort")}
              >
                <Rocket className="size-4" />
                <span>My Program</span>
                {scope === "cohort" && (
                  <span className="tabular-nums text-[11px] font-semibold opacity-80">{rows.length}</span>
                )}
              </button>
            )}
          </div>

          {scope === "cohort" && availableCohorts.length > 1 && (
            <select
              value={activeCohortId}
              onChange={(e) => setSelectedCohortId(e.target.value)}
              className="h-10 px-3 rounded-[10px] text-xs font-semibold"
            >
              {availableCohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Your standing — dark banner */}
      {isAuthed && (
        <div className="rounded-[10px] bg-[#231134] px-6 py-7 text-white sm:px-9 sm:py-9">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-6 sm:flex-nowrap sm:gap-x-10">
            <div className="order-1 flex flex-col gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-white/55 sm:text-xs">
                Your rank
              </span>
              <div className="flex items-baseline gap-2.5">
                <strong className="font-display text-4xl font-extrabold leading-none tracking-tight tabular-nums sm:text-5xl">
                  {myEntry ? `#${myEntry.rank}` : "—"}
                </strong>
                <span className="text-sm font-medium text-white/65 tabular-nums sm:text-base">
                  {myEntry ? `of ${rows.length}` : "Not ranked yet"}
                </span>
              </div>
            </div>

            <div aria-hidden className="order-2 hidden h-14 w-px bg-white/15 sm:block sm:h-16" />

            <div className="order-3 flex w-full min-w-0 items-center gap-4 sm:order-3 sm:w-auto sm:flex-1">
              {currentUser?.mascot_id ? (
                <MascotAvatar mascotId={currentUser.mascot_id} size={64} />
              ) : (
                <div className="flex size-14 shrink-0 items-center justify-center rounded-[10px] border border-white/15 bg-white/10 font-display text-lg font-extrabold text-sp-accent sm:size-16 sm:text-xl">
                  {getInitials(currentUser?.full_name)}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-display text-lg font-bold leading-tight break-words sm:text-2xl">
                  {currentDisplayName}
                </div>
              </div>
            </div>

            <div className="order-2 flex flex-col items-start gap-2 sm:order-4 sm:items-end">
              <span className="text-[11px] font-bold uppercase tracking-wider text-white/55 sm:text-xs">
                Total points
              </span>
              <strong className="font-display text-4xl font-extrabold leading-none tracking-tight tabular-nums sm:text-5xl">
                {(myEntry?.points ?? 0).toLocaleString()}{" "}
                <span className="text-sm font-bold text-sp-accent sm:text-base">PTS</span>
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 flex flex-col gap-6">
            <div className="h-56 rounded-[10px] bg-sp-high animate-pulse" />
            <div className="h-64 rounded-[10px] bg-sp-high animate-pulse" />
          </div>
          <div className="lg:col-span-4">
            <div className="h-56 rounded-[10px] bg-sp-high animate-pulse" />
          </div>
        </div>
      ) : rows.length === 0 ? (
        <Card className="p-12 rounded-[10px] text-center flex flex-col items-center gap-3">
          <Trophy className="size-10 text-muted-foreground/50" />
          <h3 className="font-display text-lg font-bold text-foreground">No rankings yet</h3>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-sm">
            Be the first to score points by completing courses, missions, Orbit daily missions, and live quizzes.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 flex flex-col gap-6">
            {/* Real podium: 2nd left, 1st tallest in the middle, 3rd right */}
            <div className="grid grid-cols-3 items-end gap-3 sm:gap-4">
              {topThree.second ? (
                <Card className="podium-card min-h-[190px] sm:min-h-[220px] rounded-[10px] px-3 sm:px-6 pt-5 pb-6 flex flex-col items-center justify-end text-center gap-2.5">
                  {topThree.second.mascot_id ? (
                    <MascotAvatar mascotId={topThree.second.mascot_id} size={54} />
                  ) : (
                    <div className={cn(INITIALS_AVATAR, "size-12 text-sm sm:size-14 sm:text-base")}>
                      {getInitials(topThree.second.display_name)}
                    </div>
                  )}
                  <span className="font-display text-xs sm:text-sm font-extrabold text-muted-foreground tabular-nums">
                    #2
                  </span>
                  <h3 className="w-full font-display text-sm sm:text-base font-bold leading-snug text-foreground break-words">
                    {topThree.second.display_name}
                  </h3>
                  <strong className="font-display text-xs sm:text-sm font-extrabold text-foreground tabular-nums">
                    {topThree.second.points.toLocaleString()}{" "}
                    <span className="text-[10px] font-semibold text-muted-foreground">pts</span>
                  </strong>
                </Card>
              ) : (
                <Card className="min-h-[150px] rounded-[10px] flex items-center justify-center opacity-40 text-xs text-muted-foreground">
                  —
                </Card>
              )}

              {topThree.first ? (
                <div className="min-h-[236px] sm:min-h-[272px] rounded-[10px] border border-sp-control bg-sp-high px-3 sm:px-6 pt-5 pb-7 sm:pb-8 flex flex-col items-center justify-end text-center gap-2.5">
                  {topThree.first.mascot_id ? (
                    <MascotAvatar mascotId={topThree.first.mascot_id} size={64} />
                  ) : (
                    <div className={cn(INITIALS_AVATAR, "size-14 text-base sm:size-16 sm:text-lg")}>
                      {getInitials(topThree.first.display_name)}
                    </div>
                  )}
                  <span className="font-display text-base sm:text-lg font-extrabold text-sp-cta dark:text-sp-accent tabular-nums">
                    #1
                  </span>
                  <h3 className="w-full font-display text-sm sm:text-base font-bold leading-snug text-foreground break-words">
                    {topThree.first.display_name}
                  </h3>
                  <strong className="font-display text-sm sm:text-base font-extrabold text-foreground tabular-nums">
                    {topThree.first.points.toLocaleString()}{" "}
                    <span className="text-[10px] font-semibold text-muted-foreground">pts</span>
                  </strong>
                </div>
              ) : null}

              {topThree.third ? (
                <Card className="min-h-[160px] sm:min-h-[186px] rounded-[10px] px-3 sm:px-6 pt-5 pb-5 flex flex-col items-center justify-end text-center gap-2.5">
                  {topThree.third.mascot_id ? (
                    <MascotAvatar mascotId={topThree.third.mascot_id} size={54} />
                  ) : (
                    <div className={cn(INITIALS_AVATAR, "size-12 text-sm sm:size-14 sm:text-base")}>
                      {getInitials(topThree.third.display_name)}
                    </div>
                  )}
                  <span className="font-display text-xs sm:text-sm font-extrabold text-muted-foreground tabular-nums">
                    #3
                  </span>
                  <h3 className="w-full font-display text-sm sm:text-base font-bold leading-snug text-foreground break-words">
                    {topThree.third.display_name}
                  </h3>
                  <strong className="font-display text-xs sm:text-sm font-extrabold text-foreground tabular-nums">
                    {topThree.third.points.toLocaleString()}{" "}
                    <span className="text-[10px] font-semibold text-muted-foreground">pts</span>
                  </strong>
                </Card>
              ) : (
                <Card className="min-h-[130px] rounded-[10px] flex items-center justify-center opacity-40 text-xs text-muted-foreground">
                  —
                </Card>
              )}
            </div>

            {/* Rankings 4+ */}
            {restRows.length > 0 && (
              <Card className="overflow-hidden rounded-[10px] p-0">
                <div className="grid grid-cols-12 items-center border-b border-border px-5 py-3.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground sm:px-6">
                  <span className="col-span-2">Rank</span>
                  <span className="col-span-7">Learner</span>
                  <span className="col-span-3 text-right">Points</span>
                </div>
                <div>
                  {restRows.map((person, index) => {
                    const isMe = person.user_id === currentUser?.id;
                    return (
                      <div
                        key={person.user_id}
                        className={cn(
                          "relative grid grid-cols-12 items-center px-5 py-3.5 transition-colors sm:px-6",
                          index > 0 && "border-t border-border",
                          isMe ? "bg-sp-high" : "hover:bg-sp-high",
                        )}
                      >
                        {isMe && (
                          <span
                            aria-hidden
                            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-[10px] bg-sp-cta dark:bg-sp-accent"
                          />
                        )}
                        <span className="col-span-2 font-display text-sm font-extrabold text-muted-foreground tabular-nums">
                          #{person.rank}
                        </span>
                        <div className="col-span-7 flex min-w-0 items-center gap-3 pr-2">
                          {person.mascot_id ? (
                            <MascotAvatar mascotId={person.mascot_id} size={34} />
                          ) : (
                            <div className={cn(INITIALS_AVATAR, "size-8 text-xs")}>
                              {getInitials(person.display_name)}
                            </div>
                          )}
                          <span className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground sm:text-sm">
                            {person.display_name}
                            {isMe && (
                              <span className="rounded-[10px] bg-sp-cta px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                                You
                              </span>
                            )}
                          </span>
                        </div>
                        <span className="col-span-3 text-right font-display text-xs font-extrabold text-foreground tabular-nums sm:text-sm">
                          {person.points.toLocaleString()} pts
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </div>

          {/* Right rail: how points work */}
          <aside className="lg:col-span-4 flex flex-col gap-6">
            <Card className="p-6 rounded-[10px] flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <Award className="size-5 text-sp-cta dark:text-sp-accent" />
                <h2 className="font-display text-lg font-bold text-foreground">How points work</h2>
              </div>
              <div className="flex flex-col">
                {POINT_RULES.map((item, index) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className={cn(
                        "flex items-center justify-between gap-3 py-3",
                        index > 0 && "border-t border-border",
                      )}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="size-4 shrink-0 text-sp-cta dark:text-sp-accent" />
                        <span className="text-xs font-semibold text-foreground">{item.label}</span>
                      </div>
                      <strong className="whitespace-nowrap font-display text-xs font-extrabold text-sp-cta dark:text-sp-accent tabular-nums">
                        {item.value}
                      </strong>
                    </div>
                  );
                })}
              </div>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
