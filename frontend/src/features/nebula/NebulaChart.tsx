import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { NebulaCanvasElement, NebulaThemeTokens } from "@/types/nebula";
import { normalizeChartData } from "@/features/nebula/chartUtils";

interface NebulaChartProps {
  el: NebulaCanvasElement;
  th: NebulaThemeTokens;
}

export function NebulaChart({ el, th }: NebulaChartProps) {
  const ct = el.chartType || "bar";
  const accent = el.color || th.accent || "#A880FF";
  const ink = th.ink || "#FFFFFF";
  const muted = th.muted || "#D6C7E1";
  const panel = el.fill || th.deep || "#1A0F26";
  const border = th.border || "#653F84";
  const unit = el.chartUnit ? ` ${el.chartUnit}` : "";
  const data = normalizeChartData(el, accent);
  const total = data.reduce((acc, d) => acc + Math.max(0, d.value), 0) || 1;

  const tooltipStyle = {
    backgroundColor: panel,
    border: `1px solid ${border}`,
    borderRadius: 8,
    color: ink,
    fontSize: 13,
  };

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: "transparent",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        boxSizing: "border-box",
      }}
    >
      {el.chartTitle && (
        <div
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: ink,
            lineHeight: 1.2,
            flexShrink: 0,
          }}
        >
          {el.chartTitle}
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", gap: 16 }}>
        {ct === "pie" || ct === "donut" ? (
          <>
            <div style={{ flex: 1, height: "100%", minWidth: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={ct === "donut" ? "52%" : 0}
                    outerRadius="86%"
                    stroke="none"
                    isAnimationActive={false}
                  >
                    {data.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: unknown) => [`${v}${unit}`, ""]}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                minWidth: 160,
                maxWidth: "42%",
              }}
            >
              {data.map((d, idx) => {
                const pct = Math.round((Math.max(0, d.value) / total) * 100);
                return (
                  <div
                    key={idx}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 15,
                      color: ink,
                    }}
                  >
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 3,
                        backgroundColor: d.fill,
                        flexShrink: 0,
                      }}
                    />
                    <span>
                      {d.name}: <strong>{d.value}{unit}</strong>{" "}
                      <span style={{ color: muted }}>({pct}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        ) : ct === "line" ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: -12 }}>
              <CartesianGrid stroke={border} strokeOpacity={0.35} strokeDasharray="4 4" vertical={false} />
              <XAxis dataKey="name" stroke={muted} tick={{ fill: muted, fontSize: 14 }} axisLine={{ stroke: muted }} tickLine={false} />
              <YAxis stroke={muted} tick={{ fill: muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${v}${unit}`, ""]} />
              <Line
                type="monotone"
                dataKey="value"
                stroke={accent}
                strokeWidth={4}
                dot={{ r: 5, fill: accent, stroke: panel, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : ct === "area" ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: -12 }}>
              <CartesianGrid stroke={border} strokeOpacity={0.35} strokeDasharray="4 4" vertical={false} />
              <XAxis dataKey="name" stroke={muted} tick={{ fill: muted, fontSize: 14 }} axisLine={{ stroke: muted }} tickLine={false} />
              <YAxis stroke={muted} tick={{ fill: muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${v}${unit}`, ""]} />
              <Area
                type="monotone"
                dataKey="value"
                stroke={accent}
                strokeWidth={3}
                fill={accent}
                fillOpacity={0.22}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: -12 }}>
              <CartesianGrid stroke={border} strokeOpacity={0.35} strokeDasharray="4 4" vertical={false} />
              <XAxis dataKey="name" stroke={muted} tick={{ fill: muted, fontSize: 14 }} axisLine={{ stroke: muted }} tickLine={false} />
              <YAxis stroke={muted} tick={{ fill: muted, fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${v}${unit}`, ""]} />
              <Bar dataKey="value" fill={accent} radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
