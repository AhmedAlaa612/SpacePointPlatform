/**
 * Generates an SVG path `d` string for a regular polygon inscribed in (w x h)
 * with smooth rounded corners using quadratic Bezier fillets.
 */
export function buildPolygonPathD(
  w: number,
  h: number,
  sides = 3,
  radius = 0,
): string {
  const n = Math.max(3, Math.min(12, Math.round(sides)));
  const width = Math.max(16, w);
  const height = Math.max(16, h);
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - 2;
  const ry = height / 2 - 2;

  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    pts.push({
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    });
  }

  const r = Math.max(0, radius);
  if (r <= 0.1) {
    return (
      pts
        .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
        .join(" ") + " Z"
    );
  }

  const cmds: string[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const l1 = Math.hypot(v1x, v1y) || 1;

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l2 = Math.hypot(v2x, v2y) || 1;

    // Clamp corner pullback so adjacent fillets never cross
    const d = Math.min(r, l1 * 0.45, l2 * 0.45);
    const sx = curr.x + (v1x / l1) * d;
    const sy = curr.y + (v1y / l1) * d;
    const ex = curr.x + (v2x / l2) * d;
    const ey = curr.y + (v2y / l2) * d;

    if (i === 0) {
      cmds.push(`M ${sx.toFixed(2)} ${sy.toFixed(2)}`);
    } else {
      cmds.push(`L ${sx.toFixed(2)} ${sy.toFixed(2)}`);
    }
    cmds.push(`Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${ex.toFixed(2)} ${ey.toFixed(2)}`);
  }
  cmds.push("Z");
  return cmds.join(" ");
}
