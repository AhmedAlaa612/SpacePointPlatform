import { useMemo } from "react";

export interface PlotSeries {
  label: string;
  color: string;
  pts: [number, number][];
  dashed?: boolean;
}

export interface PlotHLine {
  y: number;
  label: string;
  color: string;
}

export function RocketSvgPlot({
  title,
  xLabel,
  yLabel,
  series,
  hLines = [],
  cursorX,
  height = 170,
  onPickX,
}: {
  title: string;
  xLabel: string;
  yLabel: string;
  series: PlotSeries[];
  hLines?: PlotHLine[];
  cursorX?: number;
  height?: number;
  onPickX?: (x: number) => void;
}) {
  const layout = useMemo(() => {
    const W = 520;
    const H = height;
    const pl = 48;
    const pr = 14;
    const pt = 22;
    const pb = 26;
    let xMin = 0;
    let xMax = 1;
    let yMin = 0;
    let yMax = 1;
    let hasData = false;
    series.forEach((s) => {
      s.pts.forEach(([x, y]) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (!hasData) {
          xMin = x;
          xMax = x;
          yMin = Math.min(0, y);
          yMax = Math.max(0, y);
          hasData = true;
        } else {
          xMin = Math.min(xMin, x);
          xMax = Math.max(xMax, x);
          yMin = Math.min(yMin, y);
          yMax = Math.max(yMax, y);
        }
      });
    });
    hLines.forEach((hl) => {
      if (Number.isFinite(hl.y)) {
        yMin = Math.min(yMin, hl.y);
        yMax = Math.max(yMax, hl.y);
      }
    });
    if (xMax <= xMin) xMax = xMin + 1;
    if (yMax <= yMin) yMax = yMin + 1;
    const yPad = (yMax - yMin) * 0.08;
    yMax += yPad;
    if (yMin < 0) yMin -= yPad;

    const sx = (x: number) => pl + ((x - xMin) / (xMax - xMin)) * (W - pl - pr);
    const sy = (y: number) => H - pb - ((y - yMin) / (yMax - yMin)) * (H - pt - pb);
    return { W, H, pl, pr, pt, pb, xMin, xMax, yMin, yMax, sx, sy, hasData };
  }, [series, hLines, height]);

  const { W, H, pl, pr, pt, pb, xMin, xMax, yMin, yMax, sx, sy } = layout;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));
  const xTicks = [0, 0.33, 0.67, 1].map((f) => xMin + f * (xMax - xMin));

  const formatNum = (v: number) => {
    if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
    if (Math.abs(v) >= 10) return v.toFixed(0);
    return v.toFixed(1);
  };

  return (
    <div className="rounded-[10px] border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-xs font-semibold text-foreground">{title}</span>
        <div className="flex flex-wrap items-center gap-3">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <span className="w-2.5 h-2.5 rounded-[10px] inline-block" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full rounded-[10px] bg-[#09090B] select-none"
        style={{ height }}
        onClick={(e) => {
          if (!onPickX) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          const ratio = Math.max(0, Math.min(1, (px - pl) / (W - pl - pr)));
          onPickX(xMin + ratio * (xMax - xMin));
        }}
      >
        {yTicks.map((yv, idx) => (
          <g key={idx}>
            <line x1={pl} x2={W - pr} y1={sy(yv)} y2={sy(yv)} stroke="#27272A" strokeWidth={1} />
            <text x={pl - 6} y={sy(yv) + 3} fill="#A1A1AA" fontSize="9.5" textAnchor="end" fontFamily="monospace">
              {formatNum(yv)}
            </text>
          </g>
        ))}

        {xTicks.map((xv, idx) => (
          <g key={idx}>
            <line x1={sx(xv)} x2={sx(xv)} y1={pt} y2={H - pb} stroke="#18181B" strokeWidth={1} />
            <text x={sx(xv)} y={H - 8} fill="#A1A1AA" fontSize="9.5" textAnchor="middle" fontFamily="monospace">
              {formatNum(xv)} {xLabel}
            </text>
          </g>
        ))}

        {hLines.map((hl) => (
          <g key={hl.label}>
            <line
              x1={pl}
              x2={W - pr}
              y1={sy(hl.y)}
              y2={sy(hl.y)}
              stroke={hl.color}
              strokeDasharray="4 4"
              strokeWidth={1.2}
            />
            <text x={W - pr - 4} y={sy(hl.y) - 4} fill={hl.color} fontSize="9.5" textAnchor="end" fontFamily="monospace">
              {hl.label}
            </text>
          </g>
        ))}

        {series.map((s) => {
          const validPts = s.pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
          if (!validPts.length) return null;
          const stride = Math.max(1, Math.floor(validPts.length / 260));
          const d = validPts
            .filter((_, i) => i % stride === 0 || i === validPts.length - 1)
            .map(([x, y], i) => `${i === 0 ? "M" : "L"}${sx(x).toFixed(1)},${sy(y).toFixed(1)}`)
            .join(" ");
          return (
            <path
              key={s.label}
              d={d}
              fill="none"
              stroke={s.color}
              strokeWidth={1.8}
              strokeDasharray={s.dashed ? "5 3" : undefined}
            />
          );
        })}

        {cursorX != null && Number.isFinite(cursorX) && (
          <line
            x1={sx(cursorX)}
            x2={sx(cursorX)}
            y1={pt}
            y2={H - pb}
            stroke="#FFFFFF"
            strokeWidth={1.2}
          />
        )}

        <text x={pl} y={13} fill="#A1A1AA" fontSize="9.5" fontFamily="monospace">
          {yLabel}
        </text>
      </svg>
    </div>
  );
}
