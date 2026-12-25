import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FlaskConical,
  Puzzle,
  Radio,
  RotateCcw,
  Sliders,
  Wrench,
  XCircle,
} from "lucide-react";
import rawGames from "./orbitGamesCatalog.json";
import { OrbitGamesLabCircuit } from "./OrbitGamesLabCircuit";
import { OrbitGamesLabGuide, ORBIT_GUIDES, type OrbitGuideId } from "./OrbitGamesLabGuide";
import { OrbitGamesLabNineLabs, SATKIT_LABS, type SatKitLabId } from "./OrbitGamesLabNineLabs";
import { ORBIT_ALL_LESSONS, buildLessonQuestions, txt, type LocalizedText } from "./orbitData";
import { OrbitQuestionCard } from "./OrbitQuestionCard";

interface CubePart {
  id: string;
  cat: "frame" | "power" | "battery" | "core" | "comms" | "adcs" | "payload";
  name: LocalizedText;
  massG: number;
  vol: number;
  powerW: number;
  capU?: number;
  massLimitG?: number;
  batteryWh?: number;
  data?: "low" | "high";
  pointing?: "coarse" | "fine";
  needsPointing?: "coarse" | "fine";
  needsData?: "low" | "high";
  note: LocalizedText;
}

interface BuildMission {
  id: string;
  title: LocalizedText;
  brief: LocalizedText;
  payloads: string[];
  maxU?: number;
}

interface GroundChannel {
  id: string;
  name: LocalizedText;
  unit: string;
  limit?: { value: number; below?: boolean };
  values: number[];
}

interface GroundScenario {
  id: string;
  title: LocalizedText;
  story: LocalizedText;
  minutes: number;
  step: number;
  channels: GroundChannel[];
  decisions: {
    prompt: LocalizedText;
    options: LocalizedText[];
    correct: number;
    explain: LocalizedText;
  }[];
}

interface GamesCatalogJson {
  parts: CubePart[];
  buildMissions: BuildMission[];
  assemblySteps: { id: string; text: LocalizedText; unsafe?: boolean }[];
  groundScenarios: GroundScenario[];
}

const GAMES = rawGames as unknown as GamesCatalogJson;
const EXPECTED_SAFE_IDS = GAMES.assemblySteps.filter((s) => !s.unsafe).map((s) => s.id);

type LabFilter = "all" | "missions" | "labs";

interface LabCardDef {
  id: OrbitGuideId;
  group: "missions" | "labs";
  badge: string;
  title: string;
  summary: string;
  icon: typeof Cpu;
}

const LAB_CARDS: LabCardDef[] = [
  {
    id: "circuit",
    group: "missions",
    badge: "Circuit Bench",
    title: "Circuit Lab",
    summary: "Wire series & parallel resistors on a live breadboard, read colour bands, and pass a 5-question check.",
    icon: Cpu,
  },
  {
    id: "build",
    group: "missions",
    badge: "Mission Builder",
    title: "Build Sprint",
    summary: "Assemble a 1U–3U CubeSat inside mass, volume, power, and safe ESD assembly constraints.",
    icon: Wrench,
  },
  {
    id: "ground",
    group: "missions",
    badge: "Anomaly Ops",
    title: "Ground Control",
    summary: "Inspect telemetry plots from live satellite anomalies and choose the right recovery commands.",
    icon: Radio,
  },
  {
    id: "daily",
    group: "missions",
    badge: "Daily Puzzle",
    title: "Mission of the Day",
    summary: "Solve today's orbital engineering calculation in up to 6 tries using live hints.",
    icon: Puzzle,
  },
  {
    id: "adaptive",
    group: "missions",
    badge: "Adaptive Quiz",
    title: "Adaptive Question Bank",
    summary: "Preview item-response difficulty for every lesson question bank and launch targeted drills.",
    icon: Sliders,
  },
  ...SATKIT_LABS.map((lab) => ({
    id: lab.id as OrbitGuideId,
    group: "labs" as const,
    badge: "Science Lab",
    title: lab.title,
    summary: lab.blurb,
    icon: FlaskConical,
  })),
];

const MU_E = 398600.4418;
function dayRng(dateKey: string) {
  let t = 2166136261;
  for (const ch of `daily:${dateKey}`) t = Math.imul(t ^ ch.charCodeAt(0), 16777619);
  return () => {
    t ^= t << 13;
    t ^= t >>> 17;
    t ^= t << 5;
    return ((t >>> 0) % 1e6) / 1e6;
  };
}

function buildDailyPuzzle(dateKey: string) {
  const rng = dayRng(dateKey);
  const modes = ["period", "battery", "orbits-per-day", "light-delay"] as const;
  const epochDay = Math.floor(Date.parse(`${dateKey}T00:00:00Z`) / 86400000);
  const mode = modes[((epochDay % modes.length) + modes.length) % modes.length];

  if (mode === "period") {
    const T = 90 + Math.round(rng() * 14);
    const ans = Math.cbrt(MU_E * ((T * 60) / (2 * Math.PI)) ** 2) - 6371;
    return {
      title: "Set the Orbit Altitude",
      prompt: `A weather CubeSat must orbit Earth every ${T} minutes. At what altitude (km) should it fly?`,
      unit: "km",
      answer: Math.round(ans),
      tol: 25,
      clue: (g: number) => {
        const r = 6371 + Math.max(120, g);
        const p = (2 * Math.PI * Math.sqrt(r ** 3 / MU_E)) / 60;
        return `At ${g} km, period ≈ ${p.toFixed(1)} min.`;
      },
      explain: `Kepler's 3rd Law: T = 2π√(r³/μ). For ${T} min, altitude ≈ ${Math.round(ans)} km.`,
    };
  }
  if (mode === "battery") {
    const eclipseMin = 30 + Math.round(rng() * 8);
    const drawW = 4 + Math.round(rng() * 6);
    const dodPct = 20 + Math.round(rng() * 10);
    const needWh = (drawW * eclipseMin) / 60;
    const ans = needWh / (dodPct / 100);
    return {
      title: "Size the Eclipse Battery",
      prompt: `A satellite uses ${drawW} W during a ${eclipseMin}-min eclipse with max ${dodPct}% depth of discharge. Minimum battery capacity (Wh)?`,
      unit: "Wh",
      answer: Number(ans.toFixed(1)),
      tol: 0.8,
      clue: (g: number) => `At ${g} Wh, eclipse uses ${(g > 0 ? (needWh / g) * 100 : 100).toFixed(1)}% of capacity.`,
      explain: `Eclipse energy = ${drawW} × (${eclipseMin}/60) = ${needWh.toFixed(2)} Wh. Dividing by ${(dodPct / 100).toFixed(2)} gives ${ans.toFixed(1)} Wh.`,
    };
  }
  if (mode === "orbits-per-day") {
    const alt = 400 + Math.round(rng() * 4) * 100;
    const r = 6371 + alt;
    const pMin = (2 * Math.PI * Math.sqrt(r ** 3 / MU_E)) / 60;
    const ans = 1440 / pMin;
    return {
      title: "Orbits Per Day",
      prompt: `At ${alt} km altitude (period ${pMin.toFixed(1)} min), how many full orbits does the CubeSat complete in 24 hours?`,
      unit: "orbits",
      answer: Number(ans.toFixed(1)),
      tol: 0.4,
      clue: (g: number) => `In 24 h, ${g} orbits means ${(1440 / Math.max(1, g)).toFixed(1)} min per orbit.`,
      explain: `1,440 min ÷ ${pMin.toFixed(1)} min = ${ans.toFixed(1)} orbits/day.`,
    };
  }
  const distMKm = 80 + Math.round(rng() * 20) * 10;
  const ans = (distMKm * 1e6) / 300000 / 60;
  return {
    title: "Deep-Space Radio Delay",
    prompt: `The UAE Hope Probe is ${distMKm} million km away. How many minutes does a one-way radio command take?`,
    unit: "min",
    answer: Number(ans.toFixed(1)),
    tol: 0.4,
    clue: (g: number) => `At ${g} min, light covers ${(g * 60 * 0.3).toFixed(0)} million km.`,
    explain: `${distMKm}M km ÷ 300,000 km/s = ${ans.toFixed(1)} minutes.`,
  };
}

function itemDifficulty(id: string): number {
  let t = 2166136261;
  for (const ch of id) t = Math.imul(t ^ ch.charCodeAt(0), 16777619);
  t ^= t >>> 15;
  t = Math.imul(t, 2246822507);
  t ^= t >>> 13;
  const acc = 0.3 + ((t >>> 0) % 650) / 1000;
  return Math.log((1 - acc) / acc);
}

export function OrbitGamesLab({ dateKey }: { dateKey: string }) {
  const [filter, setFilter] = useState<LabFilter>("all");
  const [activeId, setActiveId] = useState<OrbitGuideId | null>(null);
  const labTab = activeId;

  // Build Sprint state + Assembly sequence
  const defaultMission = useMemo(() => {
    let h = 0;
    for (const c of `build:${dateKey}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return GAMES.buildMissions[h % GAMES.buildMissions.length].id;
  }, [dateKey]);
  const [missionId, setMissionId] = useState(defaultMission);
  const mission = GAMES.buildMissions.find((m) => m.id === missionId) ?? GAMES.buildMissions[0];
  const [selectedPartIds, setSelectedPartIds] = useState<string[]>(["frame-3u", "eps", "obc"]);
  const [assemblyPicked, setAssemblyPicked] = useState<string[]>([]);
  const [buildChecked, setBuildChecked] = useState(false);

  // Ground Control state
  const [gcIdx, setGcIdx] = useState(0);
  const [gcAnswers, setGcAnswers] = useState<Record<number, number>>({});
  const [gcChecked, setGcChecked] = useState(false);

  // Mission of the Day state (with date picker & Share tile string)
  const [puzzleDay, setPuzzleDay] = useState(dateKey);
  const dailyPuzzle = useMemo(() => buildDailyPuzzle(puzzleDay), [puzzleDay]);
  const [dailyInput, setDailyInput] = useState("");
  const [dailyGuesses, setDailyGuesses] = useState<{ val: number; heat: number; dir: string | null; clue: string; win: boolean }[]>([]);
  const [copiedShare, setCopiedShare] = useState(false);

  // Adaptive Question Bank Explorer state
  const [adLessonId, setAdLessonId] = useState(ORBIT_ALL_LESSONS[0]?.id ?? "uae-1");
  const [studentSkill, setStudentSkill] = useState(0);
  const [adPlay, setAdPlay] = useState(false);
  const [adIdx, setAdIdx] = useState(0);
  const adLesson = ORBIT_ALL_LESSONS.find((l) => l.id === adLessonId) ?? ORBIT_ALL_LESSONS[0];
  const adQuestions = useMemo(() => (adLesson ? buildLessonQuestions(adLesson, `adaptive:${adLesson.id}`) : []), [adLesson]);

  const togglePart = (p: CubePart) => {
    setBuildChecked(false);
    setSelectedPartIds((prev) => {
      if (prev.includes(p.id)) return prev.filter((x) => x !== p.id);
      if (p.cat === "frame" || p.cat === "battery") {
        return [...prev.filter((id) => GAMES.parts.find((x) => x.id === id)?.cat !== p.cat), p.id];
      }
      return [...prev, p.id];
    });
  };

  const activeCard = LAB_CARDS.find((c) => c.id === activeId) ?? null;
  const visibleCards = LAB_CARDS.filter((c) => filter === "all" || c.group === filter);

  if (!activeId || !activeCard) {
    return (
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
        <div className="flex flex-wrap gap-1.5 self-start rounded-[2rem] bg-[var(--orbit-card)] p-1.5">
          {(
            [
              { id: "all", label: `All (${LAB_CARDS.length})` },
              { id: "missions", label: "Missions & Tools (5)" },
              { id: "labs", label: "Science Labs (9)" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`cursor-pointer rounded-[2rem] px-3.5 py-1.5 font-display text-xs font-bold transition-colors ${
                filter === f.id
                  ? "bg-[var(--orbit-primary)] text-white"
                  : "text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {visibleCards.map((card) => {
            const Icon = card.icon;
            const guide = ORBIT_GUIDES.guides[card.id];
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setActiveId(card.id)}
                className="group flex cursor-pointer flex-col justify-between gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-6 text-left transition-colors hover:bg-[var(--orbit-card-high)]"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-[1.5px] text-[var(--orbit-primary)]">
                      {card.badge}
                    </span>
                    <Icon className="size-4 text-[var(--orbit-muted)] group-hover:text-[var(--orbit-primary)]" />
                  </div>
                  <h3 className="font-display text-xl font-extrabold text-[var(--orbit-ink)]">{card.title}</h3>
                  <p className="text-sm leading-6 text-[var(--orbit-muted)]">{card.summary}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 text-xs font-bold text-[var(--orbit-primary)]">
                  <span className="truncate font-normal text-[var(--orbit-subtle)]">{guide?.book}</span>
                  <span className="shrink-0">Open Guide &amp; Lab →</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <OrbitGamesLabGuide
      guideId={activeId}
      headerTitle={activeCard.title}
      onBackToGrid={() => setActiveId(null)}
    >
      <div className="flex flex-col gap-5">
        {SATKIT_LABS.some((l) => l.id === activeId) && (
          <OrbitGamesLabNineLabs fixedLab={activeId as SatKitLabId} />
        )}

        {labTab === "circuit" && <OrbitGamesLabCircuit seedKey={dateKey} />}

      {labTab === "build" && (() => {
        const picked = selectedPartIds.map((id) => GAMES.parts.find((p) => p.id === id)).filter((p): p is CubePart => !!p);
        const frame = picked.find((p) => p.cat === "frame");
        const capU = frame?.capU ?? 0;
        const massG = picked.reduce((s, p) => s + p.massG, 0);
        const volU = picked.reduce((s, p) => s + p.vol, 0);
        const genW = picked.reduce((s, p) => s + (p.powerW > 0 ? (p.id === "cells" ? Math.max(1, capU) * p.powerW : p.powerW) : 0), 0);
        const useW = picked.reduce((s, p) => s + (p.powerW < 0 ? Math.abs(p.powerW) : 0), 0);
        const batWh = picked.reduce((s, p) => s + (p.batteryWh ?? 0), 0);
        const eclipseWh = useW * (35.7 / 60);
        const dod = batWh > 0 ? eclipseWh / batWh : 1;
        const margin = useW > 0 ? genW / useW - 1 : 0;

        const reqPayloads = mission.payloads.map((id) => GAMES.parts.find((p) => p.id === id)!).filter(Boolean);
        const rank = { none: 0, coarse: 1, low: 1, fine: 2, high: 2 };
        const maxData = Math.max(0, ...picked.map((p) => (p.data ? rank[p.data] : 0)));
        const maxPt = Math.max(0, ...picked.map((p) => (p.pointing ? rank[p.pointing] : 0)));
        const reqData = Math.max(1, ...reqPayloads.map((p) => (p.needsData ? rank[p.needsData] : 0)));
        const reqPt = Math.max(0, ...reqPayloads.map((p) => (p.needsPointing ? rank[p.needsPointing] : 0)));

        const checks = [
          { label: "Frame volume fits", ok: !!frame && volU <= capU && (!mission.maxU || capU <= mission.maxU), detail: `${volU.toFixed(2)} U / ${mission.maxU ? Math.min(capU, mission.maxU) : capU} U` },
          { label: "Under mass limit", ok: !!frame && massG <= (frame.massLimitG ?? 0), detail: `${(massG / 1000).toFixed(2)} kg / ${((frame?.massLimitG ?? 0) / 1000).toFixed(2)} kg` },
          { label: "Core avionics (EPS + OBC)", ok: selectedPartIds.includes("eps") && selectedPartIds.includes("obc"), detail: selectedPartIds.includes("eps") && selectedPartIds.includes("obc") ? "OK" : "Missing EPS/OBC" },
          { label: "Mission payloads onboard", ok: mission.payloads.every((id) => selectedPartIds.includes(id)), detail: reqPayloads.map((p) => txt(p.name)).join(", ") },
          { label: "Comms & pointing match payload", ok: maxData >= reqData && maxPt >= reqPt, detail: `Comms ${maxData}/${reqData} · ADCS ${maxPt}/${reqPt}` },
          { label: "Power margin ≥ 20%", ok: useW > 0 && margin >= 0.2, detail: `${genW.toFixed(1)} W gen vs ${useW.toFixed(1)} W used` },
          { label: "Eclipse battery (≤ 30% DoD)", ok: batWh > 0 && dod <= 0.3001, detail: `${eclipseWh.toFixed(1)} Wh (${batWh ? `${(dod * 100).toFixed(0)}%` : "none"})` },
        ];
        const safeAssemblyOk =
          assemblyPicked.length === EXPECTED_SAFE_IDS.length &&
          assemblyPicked.every((id, i) => id === EXPECTED_SAFE_IDS[i]);

        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <label className="flex items-center gap-2 text-xs font-bold text-[var(--orbit-muted)]">
                Mission brief:
                <select
                  value={missionId}
                  onChange={(e) => {
                    setMissionId(e.target.value);
                    setBuildChecked(false);
                  }}
                  className="orbit-input h-9 px-3 text-xs font-semibold text-[var(--orbit-ink)]"
                >
                  {GAMES.buildMissions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {txt(m.title)} {m.id === defaultMission ? "(today)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="rounded-[2rem] bg-[var(--orbit-hero)] p-6 text-white shadow-[inset_0_2px_0_0_rgba(255,255,255,0.16)]">
              <span className="text-[11px] font-bold uppercase tracking-[2px] text-white/75">Mission Brief</span>
              <h3 className="mt-1 font-display text-2xl font-extrabold">{txt(mission.title)}</h3>
              <p className="mt-1 text-sm text-white/80">{txt(mission.brief)}</p>
            </div>

            {/* Live Engineering Meters */}
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                { label: "Mass", val: `${(massG / 1000).toFixed(2)} kg`, pct: frame?.massLimitG ? Math.min(100, (massG / frame.massLimitG) * 100) : 0, ok: !!frame && massG <= (frame.massLimitG ?? 0) },
                { label: "Volume", val: `${volU.toFixed(1)} / ${capU} U`, pct: capU ? Math.min(100, (volU / capU) * 100) : 0, ok: !!frame && volU <= capU },
                { label: "Power Margin", val: `${(margin * 100).toFixed(0)}%`, pct: Math.min(100, Math.max(0, genW / Math.max(0.1, useW * 1.2) * 100)), ok: useW > 0 && margin >= 0.2 },
                { label: "Eclipse DoD", val: `${(dod * 100).toFixed(0)}%`, pct: Math.min(100, (dod / 0.3) * 100), ok: batWh > 0 && dod <= 0.3001 },
              ].map((m) => (
                <div key={m.label} className="rounded-2xl bg-[var(--orbit-card)] p-3.5 text-xs">
                  <div className="flex justify-between font-bold">
                    <span>{m.label}</span>
                    <span className={`font-mono ${m.ok ? "text-[var(--orbit-success)]" : "text-[var(--orbit-streak)]"}`}>{m.val}</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--orbit-card-high)]">
                    <div className={`h-full rounded-full ${m.ok ? "bg-[var(--orbit-success)]" : "bg-[var(--orbit-streak)]"}`} style={{ width: `${m.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {GAMES.parts.map((part) => {
                const active = selectedPartIds.includes(part.id);
                return (
                  <button
                    key={part.id}
                    type="button"
                    onClick={() => togglePart(part)}
                    className={`cursor-pointer rounded-[1.6rem] p-4 text-left transition-colors ${
                      active
                        ? "bg-[var(--orbit-primary)] text-white"
                        : "bg-[var(--orbit-card)] text-[var(--orbit-ink)] hover:bg-[var(--orbit-card-high)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-bold">{txt(part.name)}</span>
                      <span className={`font-mono text-[10px] uppercase ${active ? "text-white/80" : "text-[var(--orbit-muted)]"}`}>
                        {part.cat}
                      </span>
                    </div>
                    <p className={`mt-1 text-xs leading-5 ${active ? "text-white/80" : "text-[var(--orbit-muted)]"}`}>
                      {txt(part.note)}
                    </p>
                    <div className={`mt-2.5 font-mono text-[11px] ${active ? "text-white/90" : "text-[var(--orbit-subtle)]"}`}>
                      {part.massG}g · {part.vol}U {part.powerW ? `· ${part.powerW > 0 ? "+" : ""}${part.powerW}W` : ""}
                      {part.batteryWh ? ` · ${part.batteryWh}Wh` : ""}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Safe Assembly Step Sequence */}
            <div className="flex flex-col gap-3 rounded-[2rem] bg-[var(--orbit-card)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-lg font-extrabold text-[var(--orbit-ink)]">Safe Assembly Checklist</h4>
                  <p className="text-xs text-[var(--orbit-muted)]">Tap the safe assembly steps in order (skip unsafe traps).</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssemblyPicked([])}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--orbit-card-high)] px-3 py-1.5 text-xs font-bold"
                >
                  <RotateCcw className="size-3" /> Reset order
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {GAMES.assemblySteps.map((st) => {
                  const pos = assemblyPicked.indexOf(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setBuildChecked(false);
                        setAssemblyPicked((prev) =>
                          prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id],
                        );
                      }}
                      className={`cursor-pointer rounded-2xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                        pos >= 0
                          ? "bg-[var(--orbit-primary)] text-white"
                          : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)] hover:brightness-95"
                      }`}
                    >
                      {pos >= 0 ? `${pos + 1}. ` : ""}
                      {txt(st.text)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-[2rem] bg-[var(--orbit-card)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="font-display text-lg font-extrabold text-[var(--orbit-ink)]">Engineering Design Audit</h4>
                <button
                  type="button"
                  onClick={() => setBuildChecked(true)}
                  className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white transition hover:brightness-110"
                >
                  Run Flight Readiness Check
                </button>
              </div>
              {buildChecked && (
                <div className="flex flex-col gap-2">
                  {[
                    ...checks,
                    {
                      label: "Safe ESD & battery-last integration sequence",
                      ok: safeAssemblyOk,
                      detail: `${assemblyPicked.length}/${EXPECTED_SAFE_IDS.length} steps`,
                    },
                  ].map((c) => (
                    <div
                      key={c.label}
                      className={`flex items-center justify-between rounded-2xl px-4 py-3 text-xs ${
                        c.ok ? "bg-[var(--orbit-success-soft)]" : "bg-[var(--orbit-error-soft)]"
                      }`}
                    >
                      <span className="flex items-center gap-2 font-bold text-[var(--orbit-ink)]">
                        {c.ok ? <CheckCircle2 className="size-4 text-[var(--orbit-success)]" /> : <XCircle className="size-4 text-[var(--orbit-error)]" />}
                        {c.label}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--orbit-muted)]">{c.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {labTab === "ground" && (() => {
        const scenario = GAMES.groundScenarios[gcIdx];
        const allAnswered = scenario.decisions.every((_, i) => gcAnswers[i] !== undefined);
        const score = gcChecked
          ? Math.round((100 * scenario.decisions.filter((d, i) => gcAnswers[i] === d.correct).length) / scenario.decisions.length)
          : 0;

        return (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-bold text-[var(--orbit-muted)]">
                Scenario:
                <select
                  value={gcIdx}
                  onChange={(e) => {
                    setGcIdx(Number(e.target.value));
                    setGcAnswers({});
                    setGcChecked(false);
                  }}
                  className="orbit-input h-9 px-3 text-xs font-semibold text-[var(--orbit-ink)]"
                >
                  {GAMES.groundScenarios.map((sc, idx) => (
                    <option key={sc.id} value={idx}>
                      #{idx + 1}: {txt(sc.title)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="rounded-[2rem] bg-[var(--orbit-card)] p-6">
              <span className="text-[11px] font-bold uppercase tracking-[2px] text-[var(--orbit-secondary)]">
                Telemetry Anomaly Case #{gcIdx + 1} · {scenario.minutes} min pass
              </span>
              <h3 className="mt-1 font-display text-2xl font-extrabold text-[var(--orbit-ink)]">{txt(scenario.title)}</h3>
              <p className="mt-1 text-sm text-[var(--orbit-muted)]">{txt(scenario.story)}</p>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {scenario.channels.map((ch) => {
                  const vals = ch.values;
                  const min = Math.min(...vals, ch.limit?.value ?? vals[0]);
                  const max = Math.max(...vals, ch.limit?.value ?? vals[0]);
                  const span = Math.max(0.01, max - min);
                  const pts = vals
                    .map((v, i) => `${(i / Math.max(1, vals.length - 1)) * 280},${58 - ((v - min) / span) * 48}`)
                    .join(" ");
                  const limitY = ch.limit ? 58 - ((ch.limit.value - min) / span) * 48 : null;
                  return (
                    <div key={ch.id} className="rounded-2xl bg-[var(--orbit-card-high)] p-4">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span>{txt(ch.name)}</span>
                        <span className="font-mono text-[var(--orbit-muted)]">
                          {vals[vals.length - 1]} {ch.unit}
                        </span>
                      </div>
                      <svg viewBox="0 0 280 64" className="mt-2 h-16 w-full">
                        {limitY !== null && (
                          <line x1={0} y1={limitY} x2={280} y2={limitY} stroke="var(--orbit-error)" strokeDasharray="4 4" strokeWidth={1.5} />
                        )}
                        <polyline fill="none" stroke="var(--orbit-primary)" strokeWidth={2.2} points={pts} />
                      </svg>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-4">
              {scenario.decisions.map((d, dIdx) => (
                <div key={dIdx} className="rounded-[2rem] bg-[var(--orbit-card)] p-6">
                  <p className="font-display text-base font-bold text-[var(--orbit-ink)]">{txt(d.prompt)}</p>
                  <div className="mt-3 flex flex-col gap-2">
                    {d.options.map((opt, oIdx) => {
                      const sel = gcAnswers[dIdx] === oIdx;
                      const right = gcChecked && d.correct === oIdx;
                      const wrong = gcChecked && sel && !right;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          disabled={gcChecked}
                          onClick={() => setGcAnswers((prev) => ({ ...prev, [dIdx]: oIdx }))}
                          className={`cursor-pointer rounded-2xl px-4 py-3 text-left text-xs font-semibold transition-colors ${
                            right ? "bg-[var(--orbit-success)] text-white" : wrong ? "bg-[var(--orbit-error)] text-white" : sel ? "bg-[var(--orbit-primary)] text-white" : "bg-[var(--orbit-card-high)] text-[var(--orbit-ink)]"
                          }`}
                        >
                          {txt(opt)}
                        </button>
                      );
                    })}
                  </div>
                  {gcChecked && <p className="mt-3 text-xs leading-5 text-[var(--orbit-muted)]">{txt(d.explain)}</p>}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                disabled={!allAnswered || gcChecked}
                onClick={() => setGcChecked(true)}
                className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white disabled:opacity-40"
              >
                Submit Diagnosis
              </button>
              {gcChecked && <span className="font-mono text-base font-extrabold text-[var(--orbit-ink)]">Score: {score}/100</span>}
            </div>
          </div>
        );
      })()}

      {labTab === "daily" && (() => {
        const won = dailyGuesses.some((g) => g.win);
        const over = won || dailyGuesses.length >= 6;
        const shareStr = `SpacePoint Orbit ${puzzleDay}: ${won ? `${dailyGuesses.length}/6` : "X/6"} (${dailyPuzzle.title})`;

        const submitGuess = () => {
          const val = Number(dailyInput.trim());
          if (!Number.isFinite(val) || over) return;
          const diff = val - dailyPuzzle.answer;
          const win = Math.abs(diff) <= dailyPuzzle.tol;
          const heat = win ? 3 : Math.abs(diff) <= dailyPuzzle.tol * 3 ? 2 : Math.abs(diff) <= dailyPuzzle.tol * 10 ? 1 : 0;
          const dir = win ? null : diff < 0 ? "Higher" : "Lower";
          setDailyGuesses((prev) => [...prev, { val, heat, dir, clue: dailyPuzzle.clue(val), win }]);
          setDailyInput("");
        };

        return (
          <div className="flex flex-col gap-5">
            <label className="flex items-center gap-2 text-xs font-bold text-[var(--orbit-muted)]">
              Day:
              <input
                type="date"
                value={puzzleDay}
                onChange={(e) => {
                  if (e.target.value) {
                    setPuzzleDay(e.target.value);
                    setDailyGuesses([]);
                    setDailyInput("");
                    setCopiedShare(false);
                  }
                }}
                className="orbit-input h-9 px-3 text-xs font-semibold text-[var(--orbit-ink)]"
              />
            </label>

            <div className="flex flex-col gap-5 rounded-[2rem] bg-[var(--orbit-card)] p-6 sm:p-8">
              <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--orbit-muted)]">
                <span className="text-[var(--orbit-streak)]">{dailyPuzzle.title} · {puzzleDay}</span>
                <span className="font-mono tabular-nums">{dailyGuesses.length} / 6 tries</span>
              </div>
              <h3 className="font-display text-xl font-extrabold text-[var(--orbit-ink)]">{dailyPuzzle.prompt}</h3>

              {!over && (
                <div className="flex gap-2.5">
                  <input
                    type="number"
                    step="any"
                    value={dailyInput}
                    onChange={(e) => setDailyInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitGuess()}
                    placeholder={`Guess in ${dailyPuzzle.unit}`}
                    className="orbit-input h-12 flex-1 px-4 font-mono text-base"
                  />
                  <button
                    type="button"
                    onClick={submitGuess}
                    className="cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                  >
                    Try
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {dailyGuesses.map((g, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between rounded-2xl px-4 py-3 text-xs ${
                      g.heat === 3 ? "bg-[var(--orbit-success-soft)]" : g.heat === 2 ? "bg-[var(--orbit-streak-soft)]" : "bg-[var(--orbit-card-high)]"
                    }`}
                  >
                    <span className="flex items-center gap-2 font-mono font-bold">
                      {g.dir === "Higher" ? <ArrowUp className="size-3.5" /> : g.dir === "Lower" ? <ArrowDown className="size-3.5" /> : <Check className="size-3.5" />}
                      #{idx + 1}: {g.val} {dailyPuzzle.unit}
                    </span>
                    <span className="text-[var(--orbit-muted)]">{g.clue}</span>
                  </div>
                ))}
              </div>

              {over && (
                <div className="flex flex-col gap-3 rounded-2xl bg-[var(--orbit-card-high)] p-4 text-sm text-[var(--orbit-ink)]">
                  <div>
                    <strong>{won ? "Solved!" : `Answer: ${dailyPuzzle.answer} ${dailyPuzzle.unit}`}</strong> — {dailyPuzzle.explain}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs">{shareStr}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shareStr).then(() => setCopiedShare(true)).catch(() => {});
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--orbit-card)] px-3.5 py-1.5 text-xs font-bold"
                    >
                      <Copy className="size-3.5" /> {copiedShare ? "Copied" : "Share result"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {labTab === "adaptive" && (
        <div className="flex flex-col gap-5">
          {adPlay && adQuestions[adIdx] ? (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => setAdPlay(false)}
                className="w-fit cursor-pointer text-xs font-semibold text-[var(--orbit-muted)] hover:text-[var(--orbit-ink)]"
              >
                ← Back to Adaptive Bank settings
              </button>
              <OrbitQuestionCard
                question={adQuestions[adIdx]}
                spendsFuel={false}
                onResult={() => {}}
                onNext={() => {
                  if (adIdx + 1 < adQuestions.length) setAdIdx((i) => i + 1);
                  else setAdPlay(false);
                }}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-5 rounded-[2rem] bg-[var(--orbit-card)] p-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-bold">
                  Lesson Question Bank ({ORBIT_ALL_LESSONS.length} lessons)
                  <select
                    value={adLessonId}
                    onChange={(e) => setAdLessonId(e.target.value)}
                    className="orbit-input h-10 px-3 text-xs font-semibold"
                  >
                    {ORBIT_ALL_LESSONS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {txt(l.title)} ({l.questions.length} Qs)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-bold">
                  Student skill level: {studentSkill.toFixed(1)}
                  <input
                    type="range"
                    min={-2}
                    max={2.5}
                    step={0.1}
                    value={studentSkill}
                    onChange={(e) => setStudentSkill(Number(e.target.value))}
                    className="mt-2 accent-[var(--orbit-primary)]"
                  />
                </label>
              </div>

              <div className="overflow-hidden rounded-[1.6rem] bg-[var(--orbit-card-high)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[var(--orbit-muted)]">
                      <th className="p-3">#</th>
                      <th className="p-3">Question</th>
                      <th className="p-3 text-right">Predicted % Right</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adQuestions.map((q, i) => {
                      const d = itemDifficulty(q.baseId);
                      const prob = 1 / (1 + Math.exp(-(studentSkill - d)));
                      return (
                        <tr key={q.id} className="odd:bg-[var(--orbit-card)]">
                          <td className="p-3 font-mono">{i + 1}</td>
                          <td className="p-3">{q.prompt.slice(0, 95)}</td>
                          <td className={`p-3 text-right font-mono font-bold ${prob < 0.65 ? "text-[var(--orbit-streak)]" : "text-[var(--orbit-success)]"}`}>
                            {Math.round(prob * 100)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {adQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdIdx(0);
                    setAdPlay(true);
                  }}
                  className="w-fit cursor-pointer rounded-[2rem] bg-[var(--orbit-primary)] px-6 py-3 font-display text-sm font-bold text-white"
                >
                  Practice This Bank ({adQuestions.length} Qs)
                </button>
              )}
            </div>
          )}
        </div>
      )}
      </div>
    </OrbitGamesLabGuide>
  );
}
