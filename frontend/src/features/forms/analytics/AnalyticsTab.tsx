import { useMemo, useState } from "react";
import { ArrowDown } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Spinner } from "@/components/ui/primitives";
import { useFormAnalytics } from "../api/formsApi";
import { resolveText } from "../engine/bilingual";
import type {
  ChoiceBreakdownOption,
  DailyCountItem,
  FormLang,
  FormRecord,
} from "../schema/types";

type RangeDays = 14 | 30;

interface DailyChartPoint {
  date: string;
  shortLabel: string;
  fullLabel: string;
  count: number;
}

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const FULL_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s === 0 ? `${m}m` : `${m}m ${s}s`;
}

function formatRate(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function formatLanguageLabel(code: string): string {
  const normalized = code.trim().toLowerCase();
  if (normalized === "en") return "English";
  if (normalized === "ar") return "Arabic";
  return code.toUpperCase();
}

function buildDailySeries(items: DailyCountItem[], days: RangeDays): DailyChartPoint[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = String(item.date).slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + (Number(item.count) || 0));
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const series: DailyChartPoint[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dt = new Date(todayUtc - offset * 86_400_000);
    const iso = dt.toISOString().slice(0, 10);
    series.push({
      date: iso,
      shortLabel: SHORT_DATE_FMT.format(dt),
      fullLabel: FULL_DATE_FMT.format(dt),
      count: counts.get(iso) ?? 0,
    });
  }

  return series;
}

function computeWeightedAverage(options: ChoiceBreakdownOption[]): number | null {
  let weightedSum = 0;
  let totalCount = 0;
  for (const opt of options) {
    const numericVal = Number(opt.option_id);
    if (!Number.isFinite(numericVal) || opt.count <= 0) continue;
    weightedSum += numericVal * opt.count;
    totalCount += opt.count;
  }
  if (totalCount === 0) return null;
  return Math.round((weightedSum / totalCount) * 10) / 10;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function DailyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ value?: number; payload?: DailyChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  const count = Number(payload[0]?.value ?? point?.count ?? 0);
  if (!point) return null;

  return (
    <div className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs text-foreground">
      <div className="font-medium text-muted-foreground">{point.fullLabel}</div>
      <div className="mt-1 flex items-center justify-between gap-4">
        <span className="text-muted-foreground">Submissions</span>
        <span className="font-bold tabular-nums text-foreground">
          {count.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

export function AnalyticsTab({
  form,
  previewLang,
}: {
  form: FormRecord;
  previewLang: FormLang;
}) {
  const { data, isLoading } = useFormAnalytics(form.id);
  const [rangeDays, setRangeDays] = useState<RangeDays>(14);

  const dailySeries = useMemo(
    () => buildDailySeries(data?.daily_submissions ?? [], rangeDays),
    [data?.daily_submissions, rangeDays]
  );

  const windowTotal = useMemo(
    () => dailySeries.reduce((acc, point) => acc + point.count, 0),
    [dailySeries]
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-12 text-center text-sm text-muted-foreground">
        No analytics available.
      </div>
    );
  }

  const maxFunnel = Math.max(
    data.total_views,
    data.total_starts,
    data.total_submissions,
    1
  );

  const funnelStages = [
    {
      key: "views",
      label: "Views",
      count: data.total_views,
      pctOfViews: data.total_views > 0 ? 100 : 0,
      barWidth: clampPct((data.total_views / maxFunnel) * 100),
      colorClass: "bg-affair",
      stepRateFromPrev: null as number | null,
      stepLabel: null as string | null,
    },
    {
      key: "starts",
      label: "Starts",
      count: data.total_starts,
      pctOfViews: formatRate(data.total_starts, data.total_views),
      barWidth: clampPct((data.total_starts / maxFunnel) * 100),
      colorClass: "bg-primary",
      stepRateFromPrev: formatRate(data.total_starts, data.total_views),
      stepLabel: "Start rate",
    },
    {
      key: "submissions",
      label: "Submissions",
      count: data.total_submissions,
      pctOfViews: formatRate(data.total_submissions, data.total_views),
      barWidth: clampPct((data.total_submissions / maxFunnel) * 100),
      colorClass: "bg-green-600",
      stepRateFromPrev: formatRate(data.total_submissions, data.total_starts),
      stepLabel: "Finish rate",
    },
  ];

  const langTotal = data.by_language.reduce((sum, item) => sum + item.count, 0);
  const utmTotal = data.by_utm_source.reduce((sum, item) => sum + item.count, 0);
  const contentDir = previewLang === "ar" ? "rtl" : "ltr";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-6">
      {/* 5-card KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: "Views", value: data.total_views.toLocaleString() },
          { label: "Starts", value: data.total_starts.toLocaleString() },
          { label: "Submissions", value: data.total_submissions.toLocaleString() },
          { label: "Completion", value: `${data.completion_rate}%` },
          { label: "Avg Time", value: formatDuration(data.avg_duration_ms) },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-[10px] border border-border bg-card px-5 py-4"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {kpi.label}
            </div>
            <div className="mt-2 text-3xl font-bold tracking-tight tabular-nums text-foreground">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Daily Submissions Timeline */}
      <section className="rounded-[10px] border border-border bg-card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-bold text-foreground">
              Daily Submissions
            </h3>
            <span className="inline-flex rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
              {windowTotal.toLocaleString()} in {rangeDays}d
            </span>
          </div>

          <div
            className="inline-flex items-center rounded-[10px] border border-border p-0.5"
            role="group"
            aria-label="Timeline range"
          >
            {([14, 30] as const).map((days) => {
              const active = rangeDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => setRangeDays(days)}
                  aria-pressed={active}
                  className={
                    active
                      ? "rounded-[10px] border border-affair bg-affair px-3 py-1 text-xs font-semibold tabular-nums text-white transition-colors"
                      : "rounded-[10px] border border-transparent bg-transparent px-3 py-1 text-xs font-semibold tabular-nums text-muted-foreground transition-colors hover:text-foreground"
                  }
                >
                  {days}d
                </button>
              );
            })}
          </div>
        </div>

        <div className="h-[240px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height={240}>
            <BarChart
              data={dailySeries}
              margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="hsl(var(--border))"
              />
              <XAxis
                dataKey="shortLabel"
                tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                axisLine={{ stroke: "hsl(var(--border))" }}
                tickLine={false}
                interval={rangeDays === 30 ? 4 : 1}
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                axisLine={false}
                tickLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: "hsl(var(--secondary))", opacity: 0.65 }}
                content={<DailyTooltip />}
              />
              <Bar
                dataKey="count"
                fill="#653F84"
                radius={[6, 6, 0, 0]}
                maxBarSize={rangeDays === 14 ? 34 : 18}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Conversion Funnel */}
      <section className="rounded-[10px] border border-border bg-card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-foreground">Conversion Funnel</h3>
          <span className="inline-flex rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-semibold tabular-nums text-foreground">
            {data.completion_rate}% completion
          </span>
        </div>

        <div className="flex flex-col gap-3">
          {funnelStages.map((stage, idx) => (
            <div key={stage.key} className="flex flex-col gap-3">
              {idx > 0 && stage.stepRateFromPrev !== null && (
                <div className="flex items-center gap-2 ps-1">
                  <ArrowDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-transparent px-2.5 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                    <span>{stage.stepLabel}</span>
                    <span className="text-foreground">{stage.stepRateFromPrev}%</span>
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-foreground">{stage.label}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-xs font-medium text-muted-foreground">
                      {stage.pctOfViews}% of views
                    </span>
                    <span className="min-w-[3.5rem] text-end font-bold text-foreground">
                      {stage.count.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-[10px] bg-secondary">
                  <div
                    style={{ width: `${stage.barWidth}%` }}
                    className={`h-full transition-all duration-300 ${stage.colorClass}`}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Per-Question Drop-off */}
      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <h3 className="text-base font-bold text-foreground">Question Drop-off</h3>
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">
            {data.block_dropoffs.length} questions
          </span>
        </div>

        {data.block_dropoffs.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-muted-foreground">
            No question drop-off data yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="px-6 py-3 text-start">Question</th>
                  <th className="px-4 py-3 text-end">Views</th>
                  <th className="px-4 py-3 text-end">Answered</th>
                  <th className="w-60 px-6 py-3 text-start">Drop-off</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.block_dropoffs.map((row) => {
                  const rate = clampPct(row.drop_off_rate);
                  return (
                    <tr key={row.block_id} className="hover:bg-secondary/40">
                      <td
                        dir={contentDir}
                        className="max-w-[360px] px-6 py-3 font-medium text-foreground break-words"
                      >
                        {resolveText(row.label, previewLang) || row.block_id}
                      </td>
                      <td className="px-4 py-3 text-end font-medium tabular-nums text-foreground">
                        {row.views.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-end font-medium tabular-nums text-foreground">
                        {row.answered.toLocaleString()}
                      </td>
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-3">
                          <div className="h-2 flex-1 overflow-hidden rounded-[10px] bg-secondary">
                            <div
                              style={{ width: `${rate}%` }}
                              className="h-full bg-rose-500 transition-all duration-300"
                            />
                          </div>
                          <span
                            className={`min-w-[3.25rem] text-end text-xs font-semibold tabular-nums ${
                              rate > 0 ? "text-rose-500" : "text-muted-foreground"
                            }`}
                          >
                            {row.drop_off_rate}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Language & UTM Source Breakdowns */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-[10px] border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-foreground">By Language</h3>
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
              {langTotal.toLocaleString()}
            </span>
          </div>
          {data.by_language.length === 0 ? (
            <p className="text-sm text-muted-foreground">No submissions yet</p>
          ) : (
            <div className="space-y-3.5">
              {data.by_language.map((item) => {
                const pct = formatRate(item.count, langTotal);
                return (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-foreground break-words">
                        {formatLanguageLabel(item.key)}
                      </span>
                      <div className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="text-xs font-medium text-muted-foreground">
                          {pct}%
                        </span>
                        <span className="min-w-[2.5rem] text-end font-bold text-foreground">
                          {item.count.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-[10px] bg-secondary">
                      <div
                        style={{ width: `${clampPct(pct)}%` }}
                        className="h-full bg-affair transition-all duration-300"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-[10px] border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-foreground">By Source</h3>
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
              {utmTotal.toLocaleString()}
            </span>
          </div>
          {data.by_utm_source.length === 0 ? (
            <p className="text-sm text-muted-foreground">No submissions yet</p>
          ) : (
            <div className="space-y-3.5">
              {data.by_utm_source.map((item) => {
                const pct = formatRate(item.count, utmTotal);
                return (
                  <div key={item.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-medium text-foreground break-words">
                        {item.key}
                      </span>
                      <div className="flex shrink-0 items-center gap-3 tabular-nums">
                        <span className="text-xs font-medium text-muted-foreground">
                          {pct}%
                        </span>
                        <span className="min-w-[2.5rem] text-end font-bold text-foreground">
                          {item.count.toLocaleString()}
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-[10px] bg-secondary">
                      <div
                        style={{ width: `${clampPct(pct)}%` }}
                        className="h-full bg-primary transition-all duration-300"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Question Choice / Rating / Scale Breakdowns */}
      {data.choice_breakdowns.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-foreground">Question Breakdown</h3>
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">
              {data.choice_breakdowns.length} questions
            </span>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {data.choice_breakdowns.map((q) => {
              const isNumericScale =
                q.block_type === "rating" || q.block_type === "scale";
              const weightedAvg = isNumericScale
                ? computeWeightedAverage(q.options)
                : null;

              return (
                <div
                  key={q.block_id}
                  className="flex flex-col gap-4 rounded-[10px] border border-border bg-card p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h4
                      dir={contentDir}
                      className="text-sm font-bold text-foreground break-words"
                    >
                      {resolveText(q.label, previewLang) || q.block_id}
                    </h4>
                    <div className="flex shrink-0 items-center gap-2">
                      {weightedAvg !== null && (
                        <span className="inline-flex rounded-[10px] border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                          Avg {weightedAvg.toFixed(1)}
                        </span>
                      )}
                      <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                        {q.total_answers.toLocaleString()} answers
                      </span>
                    </div>
                  </div>

                  {q.options.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No answers yet</p>
                  ) : (
                    <div className="space-y-3">
                      {q.options.map((opt) => (
                        <div key={opt.option_id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span
                              dir={contentDir}
                              className="font-medium text-foreground break-words"
                            >
                              {resolveText(opt.label, previewLang) || opt.option_id}
                            </span>
                            <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                              <span className="font-semibold text-foreground">
                                {opt.count.toLocaleString()}
                              </span>
                              <span className="min-w-[2.75rem] text-end text-muted-foreground">
                                {opt.percentage}%
                              </span>
                            </div>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-[10px] bg-secondary">
                            <div
                              style={{ width: `${clampPct(opt.percentage)}%` }}
                              className={`h-full transition-all duration-300 ${
                                isNumericScale ? "bg-affair" : "bg-primary"
                              }`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
