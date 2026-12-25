import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import { isAxiosError } from "axios";
import {
  createOrbitQuestionApi,
  downloadOrbitQuestionQualityCsv,
  downloadOrbitQuestionTemplateXlsx,
  getOrbitCohortsApi,
  getOrbitLessonsLookupApi,
  getOrbitLessonsPagedApi,
  getOrbitOverviewApi,
  getOrbitQuestionQualityApi,
  getOrbitQuestionsPagedApi,
  getOrbitStudentsPagedApi,
  importOrbitQuestionsXlsxApi,
  updateOrbitQuestionApi,
  type OrbitCohortOption,
  type OrbitImportResult,
  type OrbitPeriod,
  type OrbitQuestionAdmin,
} from "@/api/lms_progress_grid";
import { EmptyState, Spinner } from "@/components/ui/primitives";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { SubNavTabs, type SubNavTabItem } from "@/components/ui/SubNavTabs";
import { useToast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DEFAULT_PAGE_SIZE } from "@/types/pagination";

type OrbitSubTab = "analysis" | "students" | "lessons" | "questions" | "quality";

const PERIOD_OPTIONS: readonly { key: OrbitPeriod; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This Week" },
  { key: "month", label: "This Month" },
];

const SUB_TABS_STAFF: readonly SubNavTabItem<OrbitSubTab>[] = [
  { key: "analysis", label: "Analysis" },
  { key: "students", label: "Students" },
  { key: "lessons", label: "Lessons" },
  { key: "questions", label: "Question Bank" },
  { key: "quality", label: "Quality Audit" },
];

const SUB_TABS_INSTRUCTOR: readonly SubNavTabItem<OrbitSubTab>[] = [
  { key: "analysis", label: "Analysis" },
  { key: "students", label: "Students" },
  { key: "lessons", label: "Lessons" },
];

function errorMsg(err: unknown, fallback: string): string {
  if (isAxiosError(err) && typeof err.response?.data?.detail === "string") {
    return err.response.data.detail;
  }
  return fallback;
}

export function OrbitPortalPanel({
  scope,
}: {
  scope: "admin" | "instructor";
  isOrgRole?: boolean;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isStaff = scope === "admin";

  const [subTab, setSubTab] = useState<OrbitSubTab>("analysis");
  const [period, setPeriod] = useState<OrbitPeriod>("today");
  const [cohortId, setCohortId] = useState("");

  // Students state
  const [stuQuery, setStuQuery] = useState("");
  const debouncedStuQuery = useDebouncedValue(stuQuery, 250);
  const [stuFilter, setStuFilter] = useState("all");
  const [stuPage, setStuPage] = useState(1);
  const [stuPageSize, setStuPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Lessons state
  const [lessonQuery, setLessonQuery] = useState("");
  const debouncedLessonQuery = useDebouncedValue(lessonQuery, 250);
  const [lessonPage, setLessonPage] = useState(1);
  const [lessonPageSize, setLessonPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Questions state
  const [qQuery, setQQuery] = useState("");
  const debouncedQQuery = useDebouncedValue(qQuery, 250);
  const [qPage, setQPage] = useState(1);
  const [qPageSize, setQPageSize] = useState(DEFAULT_PAGE_SIZE);

  // Modals
  const [importOpen, setImportOpen] = useState(false);
  const [questionModal, setQuestionModal] = useState<{ mode: "create" } | { mode: "edit"; row: OrbitQuestionAdmin } | null>(null);

  useEffect(() => setStuPage(1), [debouncedStuQuery, stuFilter, cohortId, period, stuPageSize]);
  useEffect(() => setLessonPage(1), [debouncedLessonQuery, cohortId, period, lessonPageSize]);
  useEffect(() => setQPage(1), [debouncedQQuery, qPageSize]);

  const { data: cohorts = [] } = useQuery<OrbitCohortOption[]>({
    queryKey: ["orbit-cohorts-filter", scope],
    queryFn: () => getOrbitCohortsApi(scope),
  });

  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ["orbit-overview", scope, period, cohortId],
    queryFn: () => getOrbitOverviewApi(scope, period, cohortId || undefined),
  });

  const { data: studentsPage, isLoading: studentsLoading } = useQuery({
    queryKey: ["orbit-students-paged", scope, period, cohortId, debouncedStuQuery, stuFilter, stuPage, stuPageSize],
    queryFn: () =>
      getOrbitStudentsPagedApi(scope, {
        period,
        cohort_id: cohortId || undefined,
        q: debouncedStuQuery.trim() || undefined,
        status_filter: stuFilter,
        page: stuPage,
        page_size: stuPageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: subTab === "students",
  });

  const { data: lessonsPage, isLoading: lessonsLoading } = useQuery({
    queryKey: ["orbit-lessons-paged", scope, period, cohortId, debouncedLessonQuery, lessonPage, lessonPageSize],
    queryFn: () =>
      getOrbitLessonsPagedApi(scope, {
        period,
        cohort_id: cohortId || undefined,
        q: debouncedLessonQuery.trim() || undefined,
        page: lessonPage,
        page_size: lessonPageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: subTab === "lessons",
  });

  const { data: lessonsLookup = [] } = useQuery({
    queryKey: ["orbit-lessons-lookup"],
    queryFn: getOrbitLessonsLookupApi,
    enabled: isStaff,
  });

  const { data: questionsPage, isLoading: questionsLoading } = useQuery({
    queryKey: ["orbit-questions-paged", debouncedQQuery, qPage, qPageSize],
    queryFn: () =>
      getOrbitQuestionsPagedApi({
        q: debouncedQQuery.trim() || undefined,
        include_inactive: true,
        page: qPage,
        page_size: qPageSize,
      }),
    placeholderData: keepPreviousData,
    enabled: isStaff && subTab === "questions",
  });

  const { data: qualityData, isLoading: qualityLoading } = useQuery({
    queryKey: ["orbit-question-quality"],
    queryFn: getOrbitQuestionQualityApi,
    enabled: isStaff && subTab === "quality",
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { in_daily_pool?: boolean; is_active?: boolean } }) =>
      updateOrbitQuestionApi(id, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["orbit-questions-paged"] });
      void queryClient.invalidateQueries({ queryKey: ["orbit-overview"] });
    },
    onError: (err) => toast.error(errorMsg(err, "Update failed.")),
  });

  const handleDownloadQualityCsv = async () => {
    try {
      const blob = await downloadOrbitQuestionQualityCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "orbit-question-quality.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMsg(err, "Could not download question quality CSV."));
    }
  };

  const periodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? "Today";

  return (
    <div className="flex flex-col gap-6">
      {/* Top Filter, Period Switcher & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-[10px] border border-border bg-card p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`h-8 cursor-pointer rounded-[10px] px-3 text-xs font-semibold transition-colors ${
                  period === opt.key
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={cohortId}
            onChange={(e) => setCohortId(e.target.value)}
            className="h-10 min-w-[220px] rounded-[10px] border border-border bg-card px-3 text-sm text-foreground focus:border-primary focus:outline-none cursor-pointer"
          >
            <option value="">{isStaff ? "All cohorts" : "All assigned cohorts"}</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 tabular-nums">
        <div className="rounded-[10px] border border-border bg-card p-5">
          <div className="text-xs font-medium text-muted-foreground">Active Learners ({periodLabel})</div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-foreground">
            {overview?.active_students ?? 0}
          </div>
          <div className="mt-1 text-xs text-green-600">
            {overview?.students_completed_today ?? 0} completed lesson today
          </div>
        </div>

        <div className="rounded-[10px] border border-border bg-card p-5">
          <div className="text-xs font-medium text-muted-foreground">Lessons Passed ({periodLabel})</div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-foreground">
            {overview?.total_lessons_passed ?? 0}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {overview?.avg_accuracy_pct != null
              ? `${overview.avg_accuracy_pct}% accuracy, ${overview.avg_minutes_per_learner}m avg/learner`
              : "No attempts yet"}
          </div>
        </div>

        <div className="rounded-[10px] border border-border bg-card p-5">
          <div className="text-xs font-medium text-muted-foreground">Daily Mission Refills ({periodLabel})</div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-foreground">
            {overview?.daily_missions_used ?? 0}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {overview?.daily_missions_refueled ?? 0} passed refill
          </div>
        </div>

        <div className="rounded-[10px] border border-border bg-card p-5">
          <div className="text-xs font-medium text-muted-foreground">Active Question Bank</div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-foreground">
            {overview?.active_questions ?? 0}
          </div>
          <div className="mt-1 text-xs text-primary">
            {overview?.daily_pool_questions ?? 0} in Daily Mission pool
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <SubNavTabs
        tabs={isStaff ? SUB_TABS_STAFF : SUB_TABS_INSTRUCTOR}
        active={subTab}
        onChange={setSubTab}
      />

      {/* ANALYSIS TAB */}
      {subTab === "analysis" && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            {overview && (
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>
                  Window: {overview.period_start === overview.period_end
                    ? overview.period_start
                    : `${overview.period_start} to ${overview.period_end}`}
                </span>
                <span>Asia/Dubai Orbit day</span>
              </div>
            )}

            {overviewLoading && !overview ? (
              <Spinner />
            ) : !overview || overview.daily_breakdown.length === 0 ? (
              <EmptyState title="No Orbit breakdown data available for this period" />
            ) : (() => {
              const chartData = [...overview.daily_breakdown]
                .reverse()
                .map((d) => {
                  const dt = new Date(`${d.date}T00:00:00Z`);
                  const shortLabel = Number.isNaN(dt.getTime())
                    ? d.date.slice(5)
                    : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
                  return {
                    ...d,
                    label: shortLabel,
                  };
                });
              const tooltipStyle = {
                borderRadius: "10px",
                border: "1px solid hsl(var(--border))",
                backgroundColor: "hsl(var(--popover))",
                color: "hsl(var(--popover-foreground))",
                fontSize: "12px",
              };
              const xAxisProps = {
                dataKey: "label",
                interval: "preserveStartEnd" as const,
                minTickGap: 22,
                tickMargin: 6,
                padding: { left: 10, right: 10 },
                tick: { fontSize: 11, fill: "currentColor" },
                axisLine: false,
                tickLine: false,
              };
              return (
                <div className="grid gap-4 xl:grid-cols-2 tabular-nums">
                  <div className="min-w-0 rounded-[10px] border border-border bg-card p-5">
                    <div className="mb-3 text-sm font-semibold text-foreground">
                      Learners &amp; Completions ({periodLabel})
                    </div>
                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-15" vertical={false} />
                          <XAxis {...xAxisProps} />
                          <YAxis width={32} allowDecimals={false} tick={{ fontSize: 11, fill: "currentColor" }} axisLine={false} tickLine={false} />
                          <Tooltip
                            cursor={{ fill: "rgba(101, 63, 132, 0.08)" }}
                            contentStyle={tooltipStyle}
                            labelFormatter={(_label, payload) => payload?.[0]?.payload?.date ?? _label}
                          />
                          <Legend wrapperStyle={{ fontSize: "11px" }} />
                          <Bar dataKey="active_students" name="Active Learners" fill="#653F84" radius={[6, 6, 0, 0]} maxBarSize={28} />
                          <Bar dataKey="lessons_passed" name="Lessons Passed" fill="#16a34a" radius={[6, 6, 0, 0]} maxBarSize={28} />
                          <Bar dataKey="daily_refills_used" name="Daily Refills" fill="#71717a" radius={[6, 6, 0, 0]} maxBarSize={28} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="min-w-0 rounded-[10px] border border-border bg-card p-5">
                    <div className="mb-3 text-sm font-semibold text-foreground">
                      Attempts &amp; Accuracy ({periodLabel})
                    </div>
                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="opacity-15" vertical={false} />
                          <XAxis {...xAxisProps} />
                          <YAxis yAxisId="left" width={32} allowDecimals={false} tick={{ fontSize: 11, fill: "currentColor" }} axisLine={false} tickLine={false} />
                          <YAxis
                            yAxisId="right"
                            orientation="right"
                            width={40}
                            domain={[0, 100]}
                            unit="%"
                            tick={{ fontSize: 11, fill: "currentColor" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            cursor={{ fill: "rgba(101, 63, 132, 0.08)" }}
                            contentStyle={tooltipStyle}
                            labelFormatter={(_label, payload) => payload?.[0]?.payload?.date ?? _label}
                            formatter={(val, name) => {
                              if (name === "Accuracy %") return val != null ? [`${val}%`, name] : ["—", name];
                              if (name === "Study Time") return [`${val} min`, name];
                              return [val, name];
                            }}
                          />
                          <Legend wrapperStyle={{ fontSize: "11px" }} />
                          <Bar yAxisId="left" dataKey="attempts" name="Attempts" fill="#653F84" radius={[6, 6, 0, 0]} maxBarSize={28} />
                          <Bar yAxisId="left" dataKey="minutes" name="Study Time" fill="#71717a" radius={[6, 6, 0, 0]} maxBarSize={28} />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="accuracy_pct"
                            name="Accuracy %"
                            stroke="#16a34a"
                            strokeWidth={2}
                            dot={{ r: 3, fill: "#16a34a" }}
                            connectNulls
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Hardest Questions & Common Wrong Picks */}
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-foreground">
              Hardest Questions ({periodLabel})
            </h3>
            {!overview || overview.hardest_questions.length === 0 ? (
              <div className="rounded-[10px] border border-border bg-card p-5 text-sm text-muted-foreground">
                Questions appear once at least 3 answers are recorded in this period.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Question</th>
                      <th className="px-4 py-3 font-semibold">Lesson</th>
                      <th className="px-4 py-3 font-semibold">Students</th>
                      <th className="px-4 py-3 font-semibold">Answers</th>
                      <th className="px-4 py-3 font-semibold">Accuracy</th>
                      <th className="px-4 py-3 font-semibold">Most-Picked Wrong Answer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.hardest_questions.map((hq) => (
                      <tr key={hq.question_id} className="border-b border-border/60 last:border-0 hover:bg-sp-high/50">
                        <td className="px-4 py-3 font-medium text-foreground max-w-md">
                          <div>{hq.prompt}</div>
                          <div className="mt-0.5 text-xs font-normal text-muted-foreground">{hq.question_id}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          <div className="font-medium text-foreground">{hq.lesson_title}</div>
                          <div>{hq.track_title}</div>
                        </td>
                        <td className="px-4 py-3">{hq.students}</td>
                        <td className="px-4 py-3">{hq.attempts}</td>
                        <td className={`px-4 py-3 font-semibold ${hq.accuracy_pct < 50 ? "text-rose-500" : "text-foreground"}`}>
                          {hq.accuracy_pct}%
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs">
                          {hq.top_wrong_choice_label ? (
                            <div>
                              <span className="font-medium text-foreground">{hq.top_wrong_choice_label}</span>
                              {hq.top_wrong_share_pct != null && (
                                <span className="ml-1.5 text-rose-500">({hq.top_wrong_share_pct}% of wrong)</span>
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STUDENTS ACTIVITY TAB */}
      {subTab === "students" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={stuQuery}
                onChange={(e) => setStuQuery(e.target.value)}
                placeholder="Search student name or email..."
                className="h-10 w-full rounded-[10px] border border-border bg-card pl-8 pr-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <select
              value={stuFilter}
              onChange={(e) => setStuFilter(e.target.value)}
              className="h-10 rounded-[10px] border border-border bg-card px-3 text-sm text-foreground focus:border-primary focus:outline-none cursor-pointer"
            >
              <option value="all">All students</option>
              <option value="active">With Orbit activity</option>
              <option value="completed_today">Passed a lesson today</option>
              <option value="out_of_fuel">Out of energy (0/5)</option>
            </select>
          </div>

          {studentsLoading && !studentsPage ? (
            <Spinner />
          ) : !studentsPage || studentsPage.items.length === 0 ? (
            <EmptyState title="No Orbit student activity matching these filters" />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Student</th>
                      <th className="px-4 py-3 font-semibold">Orbit Pts</th>
                      <th className="px-4 py-3 font-semibold">Streak</th>
                      <th className="px-4 py-3 font-semibold">Days Active</th>
                      <th className="px-4 py-3 font-semibold">Time</th>
                      <th className="px-4 py-3 font-semibold">Today</th>
                      <th className="px-4 py-3 font-semibold">Energy</th>
                      <th className="px-4 py-3 font-semibold">Daily Refill</th>
                      <th className="px-4 py-3 font-semibold">Lessons Passed</th>
                      <th className="px-4 py-3 font-semibold">Accuracy</th>
                      <th className="px-4 py-3 font-semibold">Last Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentsPage.items.map((row) => (
                      <tr
                        key={row.user_id}
                        className={`border-b border-border/60 last:border-0 hover:bg-sp-high/50 ${
                          row.days_active === 0 ? "opacity-60" : ""
                        }`}
                      >
                        <td className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => void navigate({ to: "/lms-authoring/students/$userId", params: { userId: row.user_id }, search: { from: "/lms-authoring/orbit" } as never })}
                            className="cursor-pointer text-left font-semibold text-foreground hover:text-primary hover:underline"
                          >
                            {row.full_name}
                          </button>
                          <div className="text-xs font-normal text-muted-foreground">{row.email}</div>
                        </td>
                        <td className="px-4 py-3 font-semibold text-primary">{row.orbit_points.toLocaleString()}</td>
                        <td className="px-4 py-3">{row.streak}d</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.period_window_days <= 7 ? (
                            <div className="flex items-center gap-2">
                              <span className="inline-flex gap-0.5" aria-hidden="true">
                                {Array.from({ length: row.period_window_days }).map((_, idx) => (
                                  <span
                                    key={idx}
                                    className={`size-2 rounded-[2px] ${
                                      idx < row.days_active ? "bg-primary" : "bg-sp-high"
                                    }`}
                                  />
                                ))}
                              </span>
                              <span>{row.days_active}</span>
                            </div>
                          ) : (
                            <span>
                              {row.days_active}/{row.period_window_days}d
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{row.minutes_spent}m</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-[10px] px-2.5 py-0.5 text-xs font-semibold ${
                              row.completed_today ? "bg-green-500/15 text-green-600" : "bg-sp-high text-muted-foreground"
                            }`}
                          >
                            {row.completed_today ? "Done" : "Pending"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={row.fuel === 0 ? "font-semibold text-rose-500" : "text-foreground"}>
                            {row.fuel}/5
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {row.daily_refill_used_today ? "Used" : "Unused"}
                        </td>
                        <td className="px-4 py-3 font-semibold">{row.lessons_passed}</td>
                        <td className="px-4 py-3">
                          {row.accuracy_pct != null ? `${row.accuracy_pct}%` : "—"}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                          {row.last_active_at ? new Date(row.last_active_at).toLocaleDateString() : "Never"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={studentsPage.page}
                pageSize={studentsPage.page_size}
                total={studentsPage.total}
                totalPages={studentsPage.total_pages}
                onPageChange={setStuPage}
                onPageSizeChange={setStuPageSize}
              />
            </div>
          )}
        </div>
      )}

      {/* LESSONS & DAILY STATS TAB */}
      {subTab === "lessons" && (
        <div className="flex flex-col gap-4">
          <div className="relative max-w-md">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={lessonQuery}
              onChange={(e) => setLessonQuery(e.target.value)}
              placeholder="Search track or lesson title..."
              className="h-10 w-full rounded-[10px] border border-border bg-card pl-8 pr-3 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          {lessonsLoading && !lessonsPage ? (
            <Spinner />
          ) : !lessonsPage || lessonsPage.items.length === 0 ? (
            <EmptyState title="No Orbit lessons found" />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Lesson</th>
                      <th className="px-4 py-3 font-semibold">Track</th>
                      <th className="px-4 py-3 font-semibold">Level</th>
                      <th className="px-4 py-3 font-semibold">Questions</th>
                      <th className="px-4 py-3 font-semibold">Attempted</th>
                      <th className="px-4 py-3 font-semibold">Passed</th>
                      <th className="px-4 py-3 font-semibold">Pass Rate</th>
                      <th className="px-4 py-3 font-semibold">Avg Best Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lessonsPage.items.map((ls) => (
                      <tr key={ls.lesson_id} className="border-b border-border/60 last:border-0 hover:bg-sp-high/50">
                        <td className="px-4 py-3 font-semibold text-foreground">{ls.lesson_title}</td>
                        <td className="px-4 py-3 text-muted-foreground">{ls.track_title}</td>
                        <td className="px-4 py-3 text-xs capitalize">{ls.level}</td>
                        <td className="px-4 py-3">{ls.question_count}</td>
                        <td className="px-4 py-3">{ls.students_attempted}</td>
                        <td className="px-4 py-3 font-semibold">{ls.students_passed}</td>
                        <td className="px-4 py-3">
                          {ls.pass_rate_pct != null ? `${ls.pass_rate_pct}%` : "—"}
                        </td>
                        <td className="px-4 py-3 font-semibold">
                          {ls.avg_score_pct != null ? (
                            <div className="flex items-center gap-2.5 min-w-[130px]">
                              <div className="h-2 w-20 overflow-hidden rounded-[10px] bg-sp-high">
                                <div
                                  className={`h-full ${
                                    ls.avg_score_pct < 50
                                      ? "bg-rose-500"
                                      : ls.avg_score_pct < 75
                                        ? "bg-primary"
                                        : "bg-green-600"
                                  }`}
                                  style={{ width: `${Math.min(100, Math.round(ls.avg_score_pct))}%` }}
                                />
                              </div>
                              <span
                                className={
                                  ls.avg_score_pct < 50
                                    ? "text-rose-500"
                                    : ls.avg_score_pct < 75
                                      ? "text-primary"
                                      : "text-green-600"
                                }
                              >
                                {ls.avg_score_pct}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-muted-foreground font-normal">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={lessonsPage.page}
                pageSize={lessonsPage.page_size}
                total={lessonsPage.total}
                totalPages={lessonsPage.total_pages}
                onPageChange={setLessonPage}
                onPageSizeChange={setLessonPageSize}
              />
            </div>
          )}
        </div>
      )}

      {/* QUESTION BANK TAB (OPS / ADMIN) */}
      {isStaff && subTab === "questions" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={qQuery}
                onChange={(e) => setQQuery(e.target.value)}
                placeholder="Search question prompt or ID..."
                className="h-10 w-full rounded-[10px] border border-border bg-card pl-8 pr-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-sp-high"
              >
                <FileSpreadsheet size={15} />
                Import Excel
              </button>
              <button
                type="button"
                onClick={() => setQuestionModal({ mode: "create" })}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
              >
                <Plus size={15} />
                Add Question
              </button>
            </div>
          </div>

          {questionsLoading && !questionsPage ? (
            <Spinner />
          ) : !questionsPage || questionsPage.items.length === 0 ? (
            <EmptyState title="No Orbit questions match your filter" />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Question</th>
                      <th className="px-4 py-3 font-semibold">Lesson</th>
                      <th className="px-4 py-3 font-semibold">Type</th>
                      <th className="px-4 py-3 font-semibold">Attempts</th>
                      <th className="px-4 py-3 font-semibold">Accuracy</th>
                      <th className="px-4 py-3 font-semibold">Lapses</th>
                      <th className="px-4 py-3 font-semibold">Daily Pool</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {questionsPage.items.map((row) => (
                      <tr key={row.id} className="border-b border-border/60 last:border-0 hover:bg-sp-high/50">
                        <td className="px-4 py-3 font-medium text-foreground max-w-md">{row.prompt}</td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          <div className="font-semibold text-foreground">{row.lesson_title}</div>
                          <div>{row.track_title}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs uppercase">{row.kind}</td>
                        <td className="px-4 py-3">{row.attempts}</td>
                        <td className="px-4 py-3">
                          {row.accuracy_pct != null ? (
                            <span className={row.accuracy_pct < 50 ? "font-semibold text-rose-500" : "font-semibold text-green-600"}>
                              {row.accuracy_pct}%
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3">{row.lapses}</td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            disabled={toggleMutation.isPending}
                            onClick={() =>
                              toggleMutation.mutate({ id: row.id, patch: { in_daily_pool: !row.in_daily_pool } })
                            }
                            className={`cursor-pointer rounded-[10px] px-2.5 py-1 text-xs font-semibold ${
                              row.in_daily_pool
                                ? "bg-primary/15 text-primary"
                                : "bg-sp-high text-muted-foreground"
                            }`}
                          >
                            {row.in_daily_pool ? "Included" : "Excluded"}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            disabled={toggleMutation.isPending}
                            onClick={() =>
                              toggleMutation.mutate({ id: row.id, patch: { is_active: !row.is_active } })
                            }
                            className={`cursor-pointer rounded-[10px] px-2.5 py-1 text-xs font-semibold ${
                              row.is_active
                                ? "bg-green-500/15 text-green-600"
                                : "bg-rose-500/15 text-rose-500"
                            }`}
                          >
                            {row.is_active ? "Active" : "Archived"}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {["mcq", "tf", "numeric", "slider", "order", "match"].includes(row.kind) && (
                            <button
                              type="button"
                              onClick={() => setQuestionModal({ mode: "edit", row })}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-[10px] border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-sp-high"
                            >
                              <Pencil size={12} />
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <PaginationBar
                page={questionsPage.page}
                pageSize={questionsPage.page_size}
                total={questionsPage.total}
                totalPages={questionsPage.total_pages}
                onPageChange={setQPage}
                onPageSizeChange={setQPageSize}
              />
            </div>
          )}
        </div>
      )}

      {/* QUALITY AUDIT TAB (OPS / ADMIN) */}
      {isStaff && subTab === "quality" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {qualityData ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {qualityData.total_answers_analyzed} answers across {qualityData.total_questions_analyzed} questions
              </span>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={handleDownloadQualityCsv}
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-sp-high"
            >
              <Download size={14} />
              Export CSV
            </button>
          </div>

          {qualityLoading && !qualityData ? (
            <Spinner />
          ) : (() => {
            const visibleItems = qualityData?.items ?? [];
            if (visibleItems.length === 0) {
              return (
                <EmptyState
                  title={`No flagged questions yet (reviewed after ${qualityData?.min_answers_threshold ?? 20}+ answers)`}
                />
              );
            }
            return (
              <div className="overflow-x-auto rounded-[10px] border border-border bg-card">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-semibold">Question</th>
                      <th className="px-4 py-3 font-semibold">Lesson</th>
                      <th className="px-4 py-3 font-semibold">Answers</th>
                      <th className="px-4 py-3 font-semibold">Accuracy</th>
                      <th className="px-4 py-3 font-semibold">Flags</th>
                      <th className="px-4 py-3 font-semibold">Unused Distractors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.map((item) => (
                      <tr key={item.question_id} className="border-b border-border/60 last:border-0 hover:bg-sp-high/50">
                        <td className="px-4 py-3 font-medium text-foreground max-w-md">
                          <div>{item.prompt}</div>
                          <div className="mt-0.5 text-xs font-normal text-muted-foreground">{item.question_id}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground">
                          <div className="font-medium text-foreground">{item.lesson_title}</div>
                          <div>{item.track_title}</div>
                        </td>
                        <td className="px-4 py-3">{item.answers}</td>
                        <td
                          className={`px-4 py-3 font-semibold ${
                            item.accuracy_pct < 25
                              ? "text-rose-500"
                              : item.accuracy_pct > 95
                                ? "text-green-600"
                                : "text-foreground"
                          }`}
                        >
                          {item.accuracy_pct}%
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {item.flags.map((flg) => (
                              <span
                                key={flg}
                                className={`inline-flex rounded-[10px] px-2 py-0.5 text-xs font-semibold ${
                                  flg === "too-hard"
                                    ? "bg-rose-500/15 text-rose-500"
                                    : flg === "too-easy"
                                      ? "bg-green-500/15 text-green-600"
                                      : "bg-primary/15 text-primary"
                                }`}
                              >
                                {flg === "too-hard" ? "Too hard" : flg === "too-easy" ? "Too easy" : "Unused option"}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground max-w-xs">
                          {item.unused_options.length > 0 ? item.unused_options.join(", ") : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {importOpen && (
        <OrbitExcelImportModal
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setImportOpen(false);
            void queryClient.invalidateQueries({ queryKey: ["orbit-questions-paged"] });
            void queryClient.invalidateQueries({ queryKey: ["orbit-overview"] });
          }}
        />
      )}

      {questionModal && (
        <OrbitQuestionEditorModal
          modal={questionModal}
          lessons={lessonsLookup}
          onClose={() => setQuestionModal(null)}
          onSaved={() => {
            setQuestionModal(null);
            void queryClient.invalidateQueries({ queryKey: ["orbit-questions-paged"] });
            void queryClient.invalidateQueries({ queryKey: ["orbit-overview"] });
          }}
        />
      )}
    </div>
  );
}

function OrbitExcelImportModal({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<OrbitImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleDownloadTemplate = async () => {
    try {
      const blob = await downloadOrbitQuestionTemplateXlsx();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "orbit_questions_template.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errorMsg(err, "Could not download Excel template."));
    }
  };

  const runImport = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const res = await importOrbitQuestionsXlsxApi(file, dryRun);
      setPreview(res);
      if (!dryRun) {
        toast.success(`Imported ${res.created} Orbit questions (${res.skipped_duplicates} skipped).`);
        onImported();
      }
    } catch (err) {
      toast.error(errorMsg(err, "Excel import failed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-[10px] border border-border bg-background p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-extrabold text-foreground">Import Excel (.xlsx)</h3>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-[10px] p-1.5 text-muted-foreground hover:bg-sp-high hover:text-foreground">
            <X size={16} />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[10px] border border-border bg-card p-3.5">
          <span className="text-sm font-medium text-foreground">Orbit Questions Template</span>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-sp-high"
          >
            <Download size={14} />
            Download Template (.xlsx)
          </button>
        </div>

        <input
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
          }}
          className="cursor-pointer rounded-[10px] border border-border bg-card p-4 text-sm text-foreground"
        />

        {preview && (
          <div className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4 text-sm tabular-nums">
            <div className="flex flex-wrap items-center gap-4">
              <span className="font-semibold text-green-600">{preview.created} ready to insert</span>
              <span className="text-muted-foreground">{preview.skipped_duplicates} duplicates skipped</span>
              {preview.errors.length > 0 && (
                <span className="font-semibold text-rose-500">{preview.errors.length} validation errors</span>
              )}
            </div>

            {preview.errors.length > 0 && (
              <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-[10px] bg-rose-500/10 p-3 text-xs text-rose-500">
                {preview.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}

            {preview.preview_rows.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-[10px] border border-border bg-background">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border bg-sp-high text-left text-muted-foreground">
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Lesson</th>
                      <th className="px-3 py-2">Kind</th>
                      <th className="px-3 py-2">Prompt</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.preview_rows.slice(0, 30).map((r) => (
                      <tr key={r.row_num} className="border-b border-border/60 last:border-0">
                        <td className="px-3 py-2">{r.row_num}</td>
                        <td className="px-3 py-2 font-mono">{r.lesson_id}</td>
                        <td className="px-3 py-2 font-mono uppercase">{r.kind}</td>
                        <td className="px-3 py-2">{r.prompt}</td>
                        <td className="px-3 py-2 font-semibold">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={!file || busy}
            onClick={() => runImport(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-sp-high disabled:opacity-40"
          >
            Preview
          </button>
          <button
            type="button"
            disabled={!file || busy}
            onClick={() => runImport(false)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            <Upload size={14} />
            Import Questions
          </button>
        </div>
      </div>
    </div>
  );
}

function txtVal(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (typeof v === "object" && "en" in v) return String((v as { en?: string }).en ?? "");
  return "";
}

function OrbitQuestionEditorModal({
  modal,
  lessons,
  onClose,
  onSaved,
}: {
  modal: { mode: "create" } | { mode: "edit"; row: OrbitQuestionAdmin };
  lessons: Array<{ id: string; track_id: string; track_title: string; title: string }>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const initial = modal.mode === "edit" ? modal.row : null;
  const initPayload = (initial?.payload ?? {}) as Record<string, unknown>;

  const [lessonId, setLessonId] = useState(initial?.lesson_id ?? lessons[0]?.id ?? "");
  const [kind, setKind] = useState<"mcq" | "tf" | "numeric" | "slider" | "order" | "match">(
    (initial?.kind as "mcq" | "tf" | "numeric" | "slider" | "order" | "match") ?? "mcq",
  );
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [explain, setExplain] = useState(initial?.explain ?? "");
  const [hint, setHint] = useState(initial?.hint ?? "");
  const [inDailyPool, setInDailyPool] = useState(initial?.in_daily_pool ?? true);

  const initOpts = Array.isArray(initPayload.options)
    ? (initPayload.options as unknown[]).map(txtVal)
    : Array.isArray(initPayload.items)
      ? (initPayload.items as unknown[]).map(txtVal)
      : Array.isArray(initPayload.pairs)
        ? (initPayload.pairs as [unknown, unknown][]).map(([l, r]) => `${txtVal(l)} -> ${txtVal(r)}`)
        : [];

  const [optA, setOptA] = useState(initOpts[0] ?? "");
  const [optB, setOptB] = useState(initOpts[1] ?? "");
  const [optC, setOptC] = useState(initOpts[2] ?? "");
  const [optD, setOptD] = useState(initOpts[3] ?? "");
  const [correctIndex, setCorrectIndex] = useState<number>(Number(initPayload.correctIndex ?? 0));
  const [answerNum, setAnswerNum] = useState<string>(initPayload.answer != null ? String(initPayload.answer) : "");
  const [absTol, setAbsTol] = useState<string>(initPayload.absTol != null ? String(initPayload.absTol) : "");
  const [unit, setUnit] = useState<string>(txtVal(initPayload.unit));
  const [minVal, setMinVal] = useState<string>(initPayload.min != null ? String(initPayload.min) : "0");
  const [maxVal, setMaxVal] = useState<string>(initPayload.max != null ? String(initPayload.max) : "100");
  const [stepVal, setStepVal] = useState<string>(initPayload.step != null ? String(initPayload.step) : "1");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!lessonId && lessons.length > 0) {
      setLessonId(lessons[0].id);
    }
  }, [lessonId, lessons]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSave = async () => {
    let payload: Record<string, unknown> = {};
    if (kind === "mcq") {
      const opts = [optA, optB, optC, optD].map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) {
        toast.error("MCQ requires at least 2 options.");
        return;
      }
      payload = {
        options: opts.map((o) => ({ en: o })),
        correctIndex: Math.max(0, Math.min(opts.length - 1, correctIndex)),
      };
    } else if (kind === "tf") {
      payload = {
        options: [{ en: "True" }, { en: "False" }],
        correctIndex: correctIndex === 1 ? 1 : 0,
      };
    } else if (kind === "numeric") {
      const ans = Number(answerNum);
      if (!Number.isFinite(ans)) {
        toast.error("Numeric answer must be a valid number.");
        return;
      }
      payload = {
        answer: ans,
        absTol: absTol.trim() ? Number(absTol) : Math.max(0.05, Math.abs(ans) * 0.03),
        ...(unit.trim() ? { unit: { en: unit.trim() } } : {}),
      };
    } else if (kind === "slider") {
      const ans = Number(answerNum);
      const min = Number(minVal);
      const max = Number(maxVal);
      const step = Number(stepVal);
      if (!Number.isFinite(ans) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
        toast.error("Slider requires valid answer, min, and max.");
        return;
      }
      payload = {
        answer: ans,
        min,
        max,
        step: step > 0 ? step : 1,
        absTol: absTol.trim() ? Number(absTol) : Math.max(1, (max - min) * 0.05),
        ...(unit.trim() ? { unit: { en: unit.trim() } } : {}),
      };
    } else if (kind === "order") {
      const items = [optA, optB, optC, optD].map((s) => s.trim()).filter(Boolean);
      if (items.length < 2) {
        toast.error("Order requires at least 2 items.");
        return;
      }
      payload = { items: items.map((it) => ({ en: it })) };
    } else if (kind === "match") {
      const pairs = [optA, optB, optC, optD]
        .map((s) => s.trim())
        .filter(Boolean)
        .map((line) => {
          const [l, r] = line.split("->").map((x) => x.trim());
          return l && r ? [{ en: l }, { en: r }] : null;
        });
      if (pairs.some((p) => !p) || pairs.length < 2) {
        toast.error("Match requires at least 2 'Left -> Right' entries.");
        return;
      }
      payload = { pairs };
    }

    setSaving(true);
    try {
      if (modal.mode === "create") {
        await createOrbitQuestionApi({
          lesson_id: lessonId,
          kind,
          prompt: prompt.trim(),
          explain: explain.trim(),
          hint: hint.trim() || null,
          payload,
          in_daily_pool: inDailyPool,
        });
        toast.success("Orbit question created.");
      } else {
        await updateOrbitQuestionApi(modal.row.id, {
          lesson_id: lessonId,
          kind,
          prompt: prompt.trim(),
          explain: explain.trim(),
          hint: hint.trim() || null,
          payload,
          in_daily_pool: inDailyPool,
        });
        toast.success("Orbit question updated.");
      }
      onSaved();
    } catch (err) {
      toast.error(errorMsg(err, "Could not save question."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-[10px] border border-border bg-background p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-extrabold text-foreground">
            {modal.mode === "create" ? "Add Orbit Question" : "Edit Orbit Question"}
          </h3>
          <button type="button" onClick={onClose} className="cursor-pointer rounded-[10px] p-1.5 text-muted-foreground hover:bg-sp-high hover:text-foreground">
            <X size={16} />
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
            Lesson
            <select
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
              className="h-10 rounded-[10px] border border-border bg-card px-3 text-sm"
            >
              {lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.track_title} / {l.title}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
            Question Type
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="h-10 rounded-[10px] border border-border bg-card px-3 text-sm"
            >
              <option value="mcq">MCQ</option>
              <option value="tf">True / False</option>
              <option value="numeric">Numeric</option>
              <option value="slider">Slider</option>
              <option value="order">Order steps</option>
              <option value="match">Match pairs</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
          Prompt
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            className="rounded-[10px] border border-border bg-card p-3 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </label>

        {(kind === "mcq" || kind === "order" || kind === "match") && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[
              { label: kind === "match" ? "Pair A (Left -> Right)" : kind === "order" ? "Step 1" : "Option A", val: optA, set: setOptA },
              { label: kind === "match" ? "Pair B (Left -> Right)" : kind === "order" ? "Step 2" : "Option B", val: optB, set: setOptB },
              { label: kind === "match" ? "Pair C (Left -> Right)" : kind === "order" ? "Step 3" : "Option C", val: optC, set: setOptC },
              { label: kind === "match" ? "Pair D (Left -> Right)" : kind === "order" ? "Step 4" : "Option D", val: optD, set: setOptD },
            ].map((f) => (
              <label key={f.label} className="flex flex-col gap-1 text-xs font-semibold text-foreground">
                {f.label}
                <input
                  value={f.val}
                  onChange={(e) => f.set(e.target.value)}
                  className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm"
                />
              </label>
            ))}
          </div>
        )}

        {(kind === "mcq" || kind === "tf") && (
          <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
            Correct Option
            <select
              value={correctIndex}
              onChange={(e) => setCorrectIndex(Number(e.target.value))}
              className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm"
            >
              {kind === "tf" ? (
                <>
                  <option value={0}>True</option>
                  <option value={1}>False</option>
                </>
              ) : (
                <>
                  <option value={0}>Option A</option>
                  <option value={1}>Option B</option>
                  <option value={2}>Option C</option>
                  <option value={3}>Option D</option>
                </>
              )}
            </select>
          </label>
        )}

        {(kind === "numeric" || kind === "slider") && (
          <div className="grid gap-2.5 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Target Answer
              <input value={answerNum} onChange={(e) => setAnswerNum(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Tolerance (±)
              <input value={absTol} onChange={(e) => setAbsTol(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Unit
              <input value={unit} onChange={(e) => setUnit(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
            </label>
            {kind === "slider" && (
              <>
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Min
                  <input value={minVal} onChange={(e) => setMinVal(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Max
                  <input value={maxVal} onChange={(e) => setMaxVal(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-semibold">
                  Step
                  <input value={stepVal} onChange={(e) => setStepVal(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
                </label>
              </>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
            Hint
            <input value={hint} onChange={(e) => setHint(e.target.value)} className="h-9 rounded-[10px] border border-border bg-card px-3 text-sm" />
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs font-semibold text-foreground cursor-pointer">
            <input type="checkbox" checked={inDailyPool} onChange={(e) => setInDailyPool(e.target.checked)} className="accent-primary" />
            Include in Daily Mission Pool
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-semibold text-foreground">
          Explanation
          <textarea
            rows={2}
            value={explain}
            onChange={(e) => setExplain(e.target.value)}
            className="rounded-[10px] border border-border bg-card p-3 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </label>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 cursor-pointer rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-sp-high"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!lessonId || !prompt.trim() || saving}
            onClick={handleSave}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            <CheckCircle2 size={14} />
            {modal.mode === "create" ? "Create Question" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
