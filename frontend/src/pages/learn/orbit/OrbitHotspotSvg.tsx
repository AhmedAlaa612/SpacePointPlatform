import { useMemo } from "react";
import type { ReactNode } from "react";

const U = {
  metal: "#c9cbe0",
  metalDark: "#6b6f91",
  panel: "#2f4fd8",
  cell: "#7d97ff",
  gold: "#e2b24a",
  goldDark: "#b4862a",
  white: "#f4f4fb",
  red: "#e4574b",
  earth: "#3a7bd5",
  land: "#47b27a",
  sun: "#ffcf4a",
  line: "#9aa0c8",
};

const STARS: [number, number][] = [
  [18, 14],
  [52, 30],
  [290, 18],
  [236, 40],
  [304, 160],
  [24, 176],
  [270, 104],
  [120, 12],
];

function MiniSat(x: number, y: number, scale = 1): ReactNode {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <rect x={-14} y={-3} width={9} height={6} fill={U.panel} stroke={U.cell} strokeWidth={0.8} />
      <rect x={5} y={-3} width={9} height={6} fill={U.panel} stroke={U.cell} strokeWidth={0.8} />
      <rect x={-5} y={-5} width={10} height={10} rx={1.5} fill={U.gold} stroke={U.goldDark} />
    </g>
  );
}

interface PartSpec {
  draw: ReactNode;
  hit: ReactNode;
}

interface DiagramSpec {
  viewBox: string;
  backdrop?: ReactNode;
  parts: Record<string, PartSpec>;
}

const DIAGRAMS: Record<string, DiagramSpec> = {
  satellite: {
    viewBox: "0 0 320 200",
    parts: {
      bus: {
        draw: (
          <g>
            <rect x={128} y={68} width={64} height={64} rx={4} fill={U.gold} stroke={U.goldDark} strokeWidth={2} />
            <path d="M136 80h20M136 92h26M136 104h18M136 116h24" stroke={U.goldDark} strokeWidth={1.5} />
          </g>
        ),
        hit: <rect x={124} y={64} width={72} height={72} rx={8} />,
      },
      solar: {
        draw: (
          <g>
            <path d="M116 100h12M192 100h12" stroke={U.metalDark} strokeWidth={4} />
            {[16, 204].map((x) => (
              <g key={x}>
                <rect x={x} y={82} width={100} height={36} rx={2} fill={U.panel} stroke={U.cell} strokeWidth={1.5} />
                {[1, 2, 3, 4].map((t) => (
                  <path key={t} d={`M${x + t * 20} 82v36`} stroke={U.cell} strokeWidth={1} />
                ))}
                <path d={`M${x} 100h100`} stroke={U.cell} strokeWidth={1} />
              </g>
            ))}
          </g>
        ),
        hit: (
          <g>
            <rect x={11} y={77} width={110} height={46} rx={6} />
            <rect x={199} y={77} width={110} height={46} rx={6} />
          </g>
        ),
      },
      radiator: {
        draw: (
          <g>
            <rect x={170} y={74} width={16} height={52} rx={2} fill={U.white} stroke={U.metalDark} />
            <path d="M174 80v40M178 80v40M182 80v40" stroke={U.metal} strokeWidth={1.2} />
          </g>
        ),
        hit: <rect x={166} y={70} width={24} height={60} rx={4} />,
      },
      dish: {
        draw: (
          <g>
            <path d="M160 68v-12" stroke={U.metalDark} strokeWidth={3} />
            <path d="M136 40 Q160 66 184 40 Z" fill={U.white} stroke={U.metalDark} strokeWidth={1.5} />
            <circle cx={160} cy={47} r={2.5} fill={U.metalDark} />
          </g>
        ),
        hit: <rect x={130} y={30} width={60} height={36} rx={8} />,
      },
      camera: {
        draw: (
          <g>
            <rect x={150} y={132} width={20} height={16} fill={U.metalDark} />
            <ellipse cx={160} cy={150} rx={12} ry={4} fill="#1b1e3a" stroke={U.metal} strokeWidth={1.5} />
            <ellipse cx={160} cy={150} rx={5} ry={1.6} fill="#5fd0ff" />
          </g>
        ),
        hit: <rect x={142} y={130} width={36} height={28} rx={6} />,
      },
      thruster: {
        draw: (
          <g>
            <path d="M128 124 l-12 -4 v12 z" fill={U.metalDark} stroke={U.metal} />
            <path d="M115 126 l-9 0" stroke="#ff9a52" strokeWidth={2} strokeDasharray="2 2" />
          </g>
        ),
        hit: <circle cx={116} cy={126} r={13} />,
      },
    },
  },
  cubesat: {
    viewBox: "0 0 320 200",
    parts: {
      frame: {
        draw: (
          <g>
            <rect x={130} y={28} width={60} height={150} rx={3} fill="#8d92b8" stroke={U.metalDark} strokeWidth={2} />
            {[78, 128].map((y) => (
              <path key={y} d={`M130 ${y}h60`} stroke={U.metalDark} strokeWidth={1.5} />
            ))}
            <rect x={130} y={28} width={7} height={150} fill={U.metal} />
            <rect x={183} y={28} width={7} height={150} fill={U.metal} />
          </g>
        ),
        hit: <rect x={126} y={24} width={68} height={158} rx={6} />,
      },
      solar: {
        draw: (
          <g>
            {[44, 196].map((x) => (
              <g key={x}>
                <rect x={x} y={40} width={80} height={126} rx={2} fill={U.panel} stroke={U.cell} strokeWidth={1.5} />
                {[1, 2, 3].map((t) => (
                  <path key={t} d={`M${x} ${40 + t * 31.5}h80`} stroke={U.cell} />
                ))}
                <path d={`M${x + 40} 40v126`} stroke={U.cell} />
              </g>
            ))}
            <path d="M124 60h6M190 60h6M124 146h6M190 146h6" stroke={U.metal} strokeWidth={3} />
          </g>
        ),
        hit: (
          <g>
            <rect x={39} y={35} width={90} height={136} rx={6} />
            <rect x={191} y={35} width={90} height={136} rx={6} />
          </g>
        ),
      },
      antenna: {
        draw: <path d="M140 28 L112 6 M180 28 L208 6" stroke={U.white} strokeWidth={2.5} strokeLinecap="round" />,
        hit: (
          <g>
            <rect x={100} y={0} width={44} height={30} rx={6} />
            <rect x={176} y={0} width={44} height={30} rx={6} />
          </g>
        ),
      },
      "sun-sensor": {
        draw: (
          <g>
            <rect x={152} y={42} width={16} height={16} rx={2} fill="#1b1e3a" stroke={U.metal} />
            <circle cx={160} cy={50} r={3} fill={U.sun} />
          </g>
        ),
        hit: <rect x={146} y={36} width={28} height={28} rx={6} />,
      },
      lens: {
        draw: (
          <g>
            <circle cx={160} cy={152} r={13} fill="#1b1e3a" stroke={U.metal} strokeWidth={2} />
            <circle cx={160} cy={152} r={6} fill="#5fd0ff" />
            <circle cx={157} cy={149} r={2} fill={U.white} />
          </g>
        ),
        hit: <circle cx={160} cy={152} r={18} />,
      },
    },
  },
  rocket: {
    viewBox: "0 0 200 290",
    parts: {
      stage1: {
        draw: (
          <g>
            <rect x={78} y={150} width={44} height={96} fill={U.white} stroke={U.metalDark} strokeWidth={2} />
            <rect x={78} y={190} width={44} height={8} fill={U.red} />
          </g>
        ),
        hit: <rect x={73} y={150} width={54} height={96} rx={4} />,
      },
      fins: {
        draw: (
          <g fill={U.red} stroke="#a33a31">
            <path d="M78 212 L56 250 L78 246 Z" />
            <path d="M122 212 L144 250 L122 246 Z" />
          </g>
        ),
        hit: (
          <g>
            <rect x={48} y={208} width={32} height={48} rx={6} />
            <rect x={120} y={208} width={32} height={48} rx={6} />
          </g>
        ),
      },
      interstage: {
        draw: <rect x={78} y={136} width={44} height={14} fill="#3b3f63" stroke={U.metalDark} strokeWidth={2} />,
        hit: <rect x={73} y={133} width={54} height={20} rx={4} />,
      },
      stage2: {
        draw: <rect x={78} y={82} width={44} height={54} fill={U.white} stroke={U.metalDark} strokeWidth={2} />,
        hit: <rect x={73} y={80} width={54} height={54} rx={4} />,
      },
      fairing: {
        draw: <path d="M78 82 L78 60 Q78 22 100 10 Q122 22 122 60 L122 82 Z" fill={U.metal} stroke={U.metalDark} strokeWidth={2} />,
        hit: <path d="M72 82 L72 58 Q72 16 100 4 Q128 16 128 58 L128 82 Z" />,
      },
      nozzle: {
        draw: (
          <g>
            <path d="M90 246 L110 246 L116 268 L84 268 Z" fill={U.metalDark} stroke="#3b3f63" strokeWidth={2} />
            <path d="M88 270 Q100 290 112 270" fill="#ff9a52" opacity={0.85} />
          </g>
        ),
        hit: <rect x={78} y={244} width={44} height={34} rx={6} />,
      },
    },
  },
  orbits: {
    viewBox: "0 0 320 220",
    backdrop: (
      <g fill="none" stroke={U.line} strokeDasharray="3 4" strokeWidth={1.2}>
        <circle cx={160} cy={110} r={42} />
        <circle cx={160} cy={110} r={70} />
        <circle cx={160} cy={110} r={100} />
      </g>
    ),
    parts: {
      earth: {
        draw: (
          <g>
            <circle cx={160} cy={110} r={26} fill={U.earth} />
            <path d="M145 98 q8 -6 14 2 q-2 8 -10 8 z M162 116 q10 -4 14 4 q-4 10 -12 6 z" fill={U.land} />
          </g>
        ),
        hit: <circle cx={160} cy={110} r={30} />,
      },
      leo: { draw: MiniSat(196, 89), hit: <circle cx={196} cy={89} r={15} /> },
      meo: { draw: MiniSat(94, 134), hit: <circle cx={94} cy={134} r={15} /> },
      geo: { draw: MiniSat(210, 23), hit: <circle cx={210} cy={23} r={15} /> },
    },
  },
  "solar-system": {
    viewBox: "0 0 340 160",
    backdrop: <path d="M0 80h340" stroke={U.line} strokeDasharray="2 5" />,
    parts: {
      sun: { draw: <circle cx={-14} cy={80} r={62} fill={U.sun} />, hit: <circle cx={-14} cy={80} r={66} /> },
      mercury: { draw: <circle cx={66} cy={80} r={4} fill="#a9a3a0" />, hit: <circle cx={66} cy={80} r={11} /> },
      venus: { draw: <circle cx={90} cy={80} r={7} fill="#e8c98a" />, hit: <circle cx={90} cy={80} r={12} /> },
      earth: {
        draw: (
          <g>
            <circle cx={118} cy={80} r={7.5} fill={U.earth} />
            <circle cx={116} cy={78} r={2.5} fill={U.land} />
          </g>
        ),
        hit: <circle cx={118} cy={80} r={12} />,
      },
      mars: { draw: <circle cx={145} cy={80} r={5.5} fill="#d0643a" />, hit: <circle cx={145} cy={80} r={12} /> },
      belt: {
        draw: (
          <g fill="#a39b93">
            {[
              [168, 62],
              [175, 92],
              [181, 74],
              [187, 101],
              [172, 110],
              [192, 58],
              [196, 84],
              [178, 50],
              [201, 70],
              [185, 118],
              [199, 104],
              [170, 80],
            ].map(([cx, cy], idx) => (
              <circle key={idx} cx={cx} cy={cy} r={idx % 3 === 0 ? 2.2 : 1.5} />
            ))}
          </g>
        ),
        hit: <rect x={160} y={42} width={48} height={84} rx={10} />,
      },
      jupiter: {
        draw: (
          <g>
            <circle cx={246} cy={80} r={27} fill="#d9a066" />
            <path d="M221 72h50M220 84h52M224 94h44" stroke="#b07a45" strokeWidth={3} />
            <ellipse cx={256} cy={90} rx={5} ry={3} fill="#c0563b" />
          </g>
        ),
        hit: <circle cx={246} cy={80} r={31} />,
      },
      saturn: {
        draw: (
          <g>
            <ellipse cx={312} cy={80} rx={30} ry={7} fill="none" stroke="#d8c48e" strokeWidth={3} />
            <circle cx={312} cy={80} r={17} fill="#e6cf91" />
            <path d="M296 76h32" stroke="#c9b06e" strokeWidth={2} />
          </g>
        ),
        hit: <circle cx={312} cy={80} r={26} />,
      },
    },
  },
  "data-link": {
    viewBox: "0 0 320 200",
    backdrop: (
      <g>
        <path d="M0 176h320" stroke={U.land} strokeWidth={3} />
        <path d="M74 46 L96 140" stroke="#5fd0ff" strokeWidth={2} strokeDasharray="5 5" />
        <path d="M112 168 L172 168" stroke={U.line} strokeWidth={2.5} />
        <path d="M252 140 q8 -8 16 0 M246 132 q14 -14 28 0" fill="none" stroke="#5fd0ff" strokeWidth={2} />
      </g>
    ),
    parts: {
      satellite: { draw: MiniSat(68, 36, 2), hit: <circle cx={68} cy={36} r={32} /> },
      station: {
        draw: (
          <g>
            <path d="M96 176 L100 152 L104 176 Z" fill={U.metalDark} />
            <path d="M80 140 Q96 166 120 138 Z" fill={U.white} stroke={U.metalDark} strokeWidth={1.5} />
            <circle cx={100} cy={146} r={2} fill={U.metalDark} />
          </g>
        ),
        hit: <rect x={74} y={130} width={50} height={48} rx={8} />,
      },
      datacenter: {
        draw: (
          <g>
            <rect x={172} y={124} width={64} height={52} rx={3} fill="#3b3f63" stroke={U.line} strokeWidth={1.5} />
            {[184, 200, 216].map((x) => (
              <g key={x}>
                <rect x={x - 6} y={132} width={12} height={38} rx={1} fill="#1b1e3a" />
                {[138, 146, 154, 162].map((y) => (
                  <circle key={y} cx={x - 2} cy={y} r={1.3} fill={U.land} />
                ))}
              </g>
            ))}
          </g>
        ),
        hit: <rect x={166} y={118} width={76} height={62} rx={8} />,
      },
      phone: {
        draw: (
          <g>
            <rect x={252} y={142} width={22} height={34} rx={4} fill="#1b1e3a" stroke={U.metal} strokeWidth={2} />
            <rect x={255} y={147} width={16} height={22} fill="#5fd0ff" opacity={0.7} />
          </g>
        ),
        hit: <rect x={244} y={124} width={38} height={56} rx={8} />,
      },
    },
  },
  eclipse: {
    viewBox: "0 0 340 200",
    backdrop: (
      <g>
        <path d="M40 30 L190 68 M40 170 L190 132 M50 100 H120" stroke={U.sun} strokeOpacity={0.35} strokeWidth={2} />
        <rect x={190} y={68} width={150} height={64} fill="#000" opacity={0.45} />
        <circle cx={190} cy={100} r={66} fill="none" stroke={U.line} strokeDasharray="3 4" strokeWidth={1.2} />
      </g>
    ),
    parts: {
      sun: { draw: <circle cx={-10} cy={100} r={52} fill={U.sun} />, hit: <circle cx={-10} cy={100} r={56} /> },
      earth: {
        draw: (
          <g>
            <circle cx={190} cy={100} r={32} fill={U.earth} />
            <path d="M190 68 A32 32 0 0 1 190 132 Z" fill="#000" opacity={0.45} />
            <path d="M172 92 q8 -6 14 2 q-2 8 -10 8 z" fill={U.land} />
          </g>
        ),
        hit: <circle cx={190} cy={100} r={35} />,
      },
      "sat-day": { draw: MiniSat(124, 100, 1.2), hit: <circle cx={124} cy={100} r={17} /> },
      "sat-dusk": { draw: MiniSat(190, 34, 1.2), hit: <circle cx={190} cy={34} r={17} /> },
      "sat-shadow": {
        draw: <g opacity={0.75}>{MiniSat(256, 100, 1.2)}</g>,
        hit: <circle cx={256} cy={100} r={17} />,
      },
    },
  },
  circuit: {
    viewBox: "0 0 320 200",
    backdrop: (
      <path
        d="M60 80 V40 H140 M180 40 H270 V70 M270 130 V170 H174 M146 170 H60 V120"
        fill="none"
        stroke={U.line}
        strokeWidth={3}
        strokeLinejoin="round"
      />
    ),
    parts: {
      battery: {
        draw: (
          <g stroke={U.white} strokeLinecap="round">
            <path d="M42 80 H78" strokeWidth={4} />
            <path d="M50 92 H70" strokeWidth={7} />
            <path d="M42 104 H78" strokeWidth={4} />
            <path d="M50 116 H70" strokeWidth={7} />
          </g>
        ),
        hit: <rect x={34} y={72} width={52} height={54} rx={8} />,
      },
      switch: {
        draw: (
          <g>
            <circle cx={140} cy={40} r={4} fill={U.white} />
            <circle cx={180} cy={40} r={4} fill={U.white} />
            <path d="M140 40 L176 22" stroke={U.white} strokeWidth={3} strokeLinecap="round" />
          </g>
        ),
        hit: <rect x={128} y={10} width={64} height={42} rx={8} />,
      },
      resistor: {
        draw: (
          <path
            d="M270 70 l-10 5 l20 8 l-20 8 l20 8 l-20 8 l20 8 l-10 5 v10"
            fill="none"
            stroke={U.gold}
            strokeWidth={3}
            strokeLinejoin="round"
          />
        ),
        hit: <rect x={250} y={64} width={40} height={72} rx={8} />,
      },
      led: {
        draw: (
          <g>
            <path d="M146 158 L146 182 L170 170 Z" fill="#ff6b6b" stroke={U.white} strokeWidth={1.5} />
            <path d="M174 156 V184" stroke={U.white} strokeWidth={3} />
            <path d="M160 152 l8 -12 M168 156 l8 -12" stroke="#ff9a9a" strokeWidth={2} />
          </g>
        ),
        hit: <rect x={138} y={136} width={48} height={52} rx={8} />,
      },
    },
  },
};

export function OrbitHotspotSvg({
  diagramId = "satellite",
  parts = [],
  labels = [],
  selectedIndex,
  checked,
  correctIndex = 0,
  onSelect,
}: {
  diagramId?: string;
  parts?: string[];
  labels?: string[];
  selectedIndex: number | null;
  checked: boolean;
  correctIndex?: number;
  onSelect: (idx: number) => void;
}) {
  const spec = useMemo(() => DIAGRAMS[diagramId] ?? DIAGRAMS.satellite, [diagramId]);

  return (
    <div className="flex flex-col gap-3">
      <span className="text-xs font-semibold text-[var(--orbit-muted)] px-1">
        Tap the right part in the diagram
      </span>
      <div className="rounded-[1.6rem] bg-[#0d1030] p-3">
        <svg viewBox={spec.viewBox} className="mx-auto max-h-[300px] w-full select-none">
          {STARS.map(([cx, cy], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={0.9} fill="#fff" opacity={0.5} />
          ))}
          {spec.backdrop}
          {parts.map((partKey, idx) => {
            const p = spec.parts[partKey];
            if (!p) return null;
            const state = checked
              ? idx === correctIndex
                ? "right"
                : idx === selectedIndex
                  ? "wrong"
                  : "idle"
              : idx === selectedIndex
                ? "on"
                : "idle";
            const stroke =
              state === "right"
                ? "#3ddc97"
                : state === "wrong"
                  ? "#ff6b6b"
                  : state === "on"
                    ? "#ffc857"
                    : "transparent";
            return (
              <g
                key={partKey}
                role="button"
                tabIndex={checked ? -1 : 0}
                aria-label={labels[idx] ?? partKey}
                onClick={() => !checked && onSelect(idx)}
                onKeyDown={(e) => {
                  if (!checked && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onSelect(idx);
                  }
                }}
                className={checked ? "" : "cursor-pointer"}
              >
                {p.draw}
                <g
                  fill={state === "idle" ? "transparent" : stroke}
                  fillOpacity={state === "idle" ? 0 : 0.16}
                  stroke={stroke}
                  strokeWidth={state === "idle" ? 1.5 : 2.8}
                  strokeDasharray={state === "on" ? "6 4" : undefined}
                  style={{ pointerEvents: "all" }}
                >
                  {p.hit}
                </g>
              </g>
            );
          })}
        </svg>
      </div>
      {labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {labels.map((lbl, idx) => {
            const active = selectedIndex === idx;
            const isRight = checked && idx === correctIndex;
            const isWrong = checked && active && !isRight;
            return (
              <button
                key={lbl + idx}
                type="button"
                disabled={checked}
                onClick={() => onSelect(idx)}
                className={`cursor-pointer rounded-2xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isRight
                    ? "bg-[var(--orbit-success-soft)] text-[var(--orbit-ink)] ring-2 ring-[var(--orbit-success)]"
                    : isWrong
                      ? "bg-[var(--orbit-error-soft)] text-[var(--orbit-ink)] ring-2 ring-[var(--orbit-error)]"
                      : active
                        ? "bg-[var(--orbit-primary)] text-white"
                        : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] hover:brightness-95"
                }`}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
