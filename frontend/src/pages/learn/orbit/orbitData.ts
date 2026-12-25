import rawCatalog from "./orbitCatalog.json";
import type { OrbitReviewItem } from "@/api/lms";

export interface LocalizedText {
  en: string;
}

export interface OrbitTeachingCard {
  emoji?: string;
  title: LocalizedText;
  body: LocalizedText;
  formula?: string;
  videoUrl?: string;
}

export type OrbitQuestionKind =
  | "mcq"
  | "tf"
  | "numeric"
  | "slider"
  | "order"
  | "match"
  | "hotspot"
  | "sim"
  | "template";

export interface OrbitQuestionRaw {
  id: string;
  kind: OrbitQuestionKind;
  prompt: LocalizedText;
  explain: LocalizedText;
  inDailyPool?: boolean;
  difficulty?: string;
  tags?: string[];
  source?: string;
  options?: LocalizedText[];
  correctIndex?: number;
  answer?: number;
  absTol?: number;
  relTol?: number;
  unit?: LocalizedText;
  min?: number;
  max?: number;
  step?: number;
  hint?: LocalizedText;
  items?: LocalizedText[];
  pairs?: [LocalizedText, LocalizedText][];
  diagram?: string;
  parts?: string[];
  labels?: LocalizedText[];
  sim?: "orbit-designer" | "eclipse-power" | "link-budget";
  tier?: "explore" | "design";
  formula?: string;
  where?: string;
  vars?: Record<string, [number, number, number]>;
  distractors?: string[];
  as?: "numeric" | "mcq";
  decimals?: number;
}

export interface OrbitResolvedQuestion {
  id: string;
  baseId: string;
  trackId: string;
  lessonId: string;
  kind: Exclude<OrbitQuestionKind, "template">;
  prompt: string;
  explain: string;
  options?: string[];
  optionIndices?: number[];
  correctIndex?: number;
  answer?: number;
  absTol?: number;
  relTol?: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  items?: string[];
  pairs?: [string, string][];
  diagram?: string;
  parts?: string[];
  labels?: string[];
  sim?: "orbit-designer" | "eclipse-power" | "link-budget";
  tier?: "explore" | "design";
}

export interface OrbitLesson {
  id: string;
  trackId: string;
  title: LocalizedText;
  level?: string;
  tier?: string;
  minutes?: number;
  drawCount?: number;
  cards?: OrbitTeachingCard[];
  questions: OrbitQuestionRaw[];
}

export interface OrbitTrackFull {
  id: string;
  audience?: string;
  fields?: string[];
  title: LocalizedText;
  description: LocalizedText;
  icon?: string;
  color: string;
  lessons: OrbitLesson[];
}

export interface OrbitMissionUnit {
  id: string;
  title: LocalizedText;
  subtitle: LocalizedText;
  lessonIds: string[];
}

interface OrbitCatalogJson {
  units: OrbitMissionUnit[];
  uniTopics: Record<
    string,
    { id: string; tier: string; title: LocalizedText; subtitle: LocalizedText; lessonIds: string[] }
  >;
  uniTracks: Record<string, string[]>;
  tracks: OrbitTrackFull[];
  hotspotDiagrams: Record<string, { title: LocalizedText; parts: { id: string; label: LocalizedText }[] }>;
}

const CATALOG = rawCatalog as unknown as OrbitCatalogJson;

export const ORBIT_MAX_FUEL = 5;
export const ORBIT_DAILY_MISSION_SIZE = 5;
export const ORBIT_MISSION_UNITS: OrbitMissionUnit[] = CATALOG.units;
export const ORBIT_FULL_TRACKS: OrbitTrackFull[] = CATALOG.tracks;
export const ORBIT_HOTSPOT_DIAGRAMS = CATALOG.hotspotDiagrams;

export const ORBIT_ALL_LESSONS: OrbitLesson[] = ORBIT_FULL_TRACKS.flatMap((tr) => tr.lessons);
const LESSON_MAP = new Map<string, OrbitLesson>(ORBIT_ALL_LESSONS.map((l) => [l.id, l]));
const TRACK_MAP = new Map<string, OrbitTrackFull>(ORBIT_FULL_TRACKS.map((tr) => [tr.id, tr]));
const QUESTION_INDEX = new Map<string, { q: OrbitQuestionRaw; lesson: OrbitLesson }>();
for (const lesson of ORBIT_ALL_LESSONS) {
  for (const q of lesson.questions) {
    QUESTION_INDEX.set(q.id, { q, lesson });
  }
}

export function getLessonById(lessonId: string): OrbitLesson | undefined {
  return LESSON_MAP.get(lessonId);
}

export function getTrackById(trackId: string): OrbitTrackFull | undefined {
  return TRACK_MAP.get(trackId);
}

export interface OrbitRuntimeCatalog {
  units: OrbitMissionUnit[];
  tracks: OrbitTrackFull[];
  allLessons: OrbitLesson[];
  lessonMap: Map<string, OrbitLesson>;
  trackMap: Map<string, OrbitTrackFull>;
  questionIndex: Map<string, { q: OrbitQuestionRaw; lesson: OrbitLesson }>;
}

export function buildOrbitCatalogIndex(
  raw?: { units?: unknown[]; tracks?: unknown[] } | null,
): OrbitRuntimeCatalog {
  const units = (raw?.units?.length ? raw.units : ORBIT_MISSION_UNITS) as OrbitMissionUnit[];
  const tracks = (raw?.tracks?.length ? raw.tracks : ORBIT_FULL_TRACKS) as OrbitTrackFull[];
  const allLessons = tracks.flatMap((tr) => tr.lessons);
  const lessonMap = new Map<string, OrbitLesson>(allLessons.map((l) => [l.id, l]));
  const trackMap = new Map<string, OrbitTrackFull>(tracks.map((tr) => [tr.id, tr]));
  const questionIndex = new Map<string, { q: OrbitQuestionRaw; lesson: OrbitLesson }>();
  for (const lesson of allLessons) {
    for (const q of lesson.questions) {
      questionIndex.set(q.id, { q, lesson });
    }
  }
  return { units, tracks, allLessons, lessonMap, trackMap, questionIndex };
}

export function txt(val: LocalizedText | string | undefined | null): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  return val.en || "";
}

function mulberry32(seedStr: string): () => number {
  let t = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    t = Math.imul(t ^ seedStr.charCodeAt(i), 3432918353);
    t = (t << 13) | (t >>> 19);
  }
  let a = t >>> 0;
  return () => {
    a = (a + 1831565813) | 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(arr: T[], seedStr: string): T[] {
  const rng = mulberry32(seedStr);
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const MATH_FNS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  log10: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  sin: (e) => Math.sin((e * Math.PI) / 180),
  cos: (e) => Math.cos((e * Math.PI) / 180),
  tan: (e) => Math.tan((e * Math.PI) / 180),
};
const MATH_CONSTS: Record<string, number> = { pi: Math.PI, g: 9.81 };

type ExprFn = (env: Record<string, number>) => number;

function tokenizeFormula(expr: string): { t: "num" | "id" | "op"; v: number | string }[] {
  const tokens: { t: "num" | "id" | "op"; v: number | string }[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|==|!=|&&|\|\||[-+*/%^(),<>!×÷−]))/gy;
  let pos = 0;
  while (pos < expr.length) {
    re.lastIndex = pos;
    const m = re.exec(expr);
    if (!m) {
      if (/^\s*$/.test(expr.slice(pos))) break;
      throw new Error(`Unexpected token near "${expr.slice(pos, pos + 8)}"`);
    }
    pos = re.lastIndex;
    if (m[1]) tokens.push({ t: "num", v: Number(m[1]) });
    else if (m[2]) tokens.push({ t: "id", v: m[2] });
    else tokens.push({ t: "op", v: ({ "×": "*", "÷": "/", "−": "-" } as Record<string, string>)[m[3]] || m[3] });
  }
  return tokens;
}

const COMPILED_CACHE = new Map<string, ExprFn>();

function compileFormula(expr: string): ExprFn {
  const cached = COMPILED_CACHE.get(expr);
  if (cached) return cached;
  const toks = tokenizeFormula(expr);
  let i = 0;
  const peek = () => toks[i];
  const take = (op: string) => {
    const t = toks[i];
    if (t && t.t === "op" && t.v === op) {
      i++;
      return t;
    }
    return null;
  };
  const expect = (op: string) => {
    if (!take(op)) throw new Error(`Expected ${op}`);
  };

  function parseOr(): ExprFn {
    let x = parseAnd();
    while (take("||")) {
      const y = parseAnd();
      const left = x;
      x = (env) => (left(env) || y(env) ? 1 : 0);
    }
    return x;
  }
  function parseAnd(): ExprFn {
    let x = parseCmp();
    while (take("&&")) {
      const y = parseCmp();
      const left = x;
      x = (env) => (left(env) && y(env) ? 1 : 0);
    }
    return x;
  }
  function parseCmp(): ExprFn {
    let x = parseAdd();
    for (;;) {
      const t = peek();
      if (!t || t.t !== "op" || !["<", ">", "<=", ">=", "==", "!="].includes(String(t.v))) return x;
      i++;
      const op = String(t.v);
      const y = parseAdd();
      const left = x;
      x = (env) => {
        const a = left(env);
        const b = y(env);
        if (op === "<") return a < b ? 1 : 0;
        if (op === ">") return a > b ? 1 : 0;
        if (op === "<=") return a <= b ? 1 : 0;
        if (op === ">=") return a >= b ? 1 : 0;
        if (op === "==") return Math.abs(a - b) < 1e-9 ? 1 : 0;
        return Math.abs(a - b) >= 1e-9 ? 1 : 0;
      };
    }
  }
  function parseAdd(): ExprFn {
    let x = parseMul();
    for (;;) {
      if (take("+")) {
        const y = parseMul();
        const left = x;
        x = (env) => left(env) + y(env);
      } else if (take("-")) {
        const y = parseMul();
        const left = x;
        x = (env) => left(env) - y(env);
      } else return x;
    }
  }
  function parseMul(): ExprFn {
    let x = parseUnary();
    for (;;) {
      if (take("*")) {
        const y = parseUnary();
        const left = x;
        x = (env) => left(env) * y(env);
      } else if (take("/")) {
        const y = parseUnary();
        const left = x;
        x = (env) => left(env) / y(env);
      } else if (take("%")) {
        const y = parseUnary();
        const left = x;
        x = (env) => left(env) % y(env);
      } else return x;
    }
  }
  function parseUnary(): ExprFn {
    if (take("-")) {
      const inner = parseUnary();
      return (env) => -inner(env);
    }
    if (take("+")) return parseUnary();
    if (take("!")) {
      const inner = parseUnary();
      return (env) => (inner(env) ? 0 : 1);
    }
    return parsePow();
  }
  function parsePow(): ExprFn {
    const x = parseAtom();
    if (take("^")) {
      const y = parseUnary();
      return (env) => Math.pow(x(env), y(env));
    }
    return x;
  }
  function parseAtom(): ExprFn {
    const tok = toks[i++];
    if (!tok) throw new Error("Unexpected end of formula");
    if (tok.t === "num") {
      const v = Number(tok.v);
      return () => v;
    }
    if (tok.t === "op" && tok.v === "(") {
      const inner = parseOr();
      expect(")");
      return inner;
    }
    if (tok.t === "id") {
      const name = String(tok.v);
      if (take("(")) {
        const fn = MATH_FNS[name];
        if (!fn) throw new Error(`Unknown fn ${name}`);
        const args: ExprFn[] = [];
        if (!take(")")) {
          do {
            args.push(parseOr());
          } while (take(","));
          expect(")");
        }
        return (env) => fn(...args.map((a) => a(env)));
      }
      if (name in MATH_CONSTS) {
        const c = MATH_CONSTS[name];
        return () => c;
      }
      return (env) => {
        if (!(name in env)) throw new Error(`Unknown var ${name}`);
        return env[name];
      };
    }
    throw new Error(`Unexpected token ${String(tok.v)}`);
  }

  const fn = parseOr();
  COMPILED_CACHE.set(expr, fn);
  return fn;
}

function decimalsOf(n: number): number {
  const s = String(n);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

function fmtNum(n: number, dec = 2): string {
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return n.toFixed(dec).replace(/0+$/, "").replace(/\.$/, "");
}

function interpolate(text: string, vals: Record<string, number>, ans: number, dec = 2): string {
  return String(text).replace(/\{(\w+)\}/g, (m, k) =>
    k === "ans" ? fmtNum(ans, dec) : k in vals ? fmtNum(vals[k], 6) : m,
  );
}

function seedBucket(id: string, seedStr: string): number {
  const rng = mulberry32(`${seedStr}:${id}`);
  return Math.floor(rng() * 10000);
}

export function resolveQuestion(
  q: OrbitQuestionRaw,
  lesson: OrbitLesson,
  seedStr = "default",
): OrbitResolvedQuestion | null {
  if (q.kind === "template") {
    try {
      const bucket = seedBucket(q.id, seedStr);
      const fn = compileFormula(q.formula || "0");
      const whereFn = q.where ? compileFormula(q.where) : null;
      const rng = mulberry32(`${q.id}#${bucket}`);
      const vars = q.vars || {};
      let values: Record<string, number> | null = null;
      let rawAns = 0;

      for (let attempt = 0; attempt < 60; attempt++) {
        const candidate: Record<string, number> = {};
        for (const [k, [minV, maxV, step]] of Object.entries(vars)) {
          const steps = Math.floor((maxV - minV) / step + 1e-9) + 1;
          const picked = minV + Math.floor(rng() * steps) * step;
          candidate[k] = Number(picked.toFixed(Math.max(decimalsOf(step), decimalsOf(minV))));
        }
        if (whereFn && !whereFn(candidate)) continue;
        const val = fn(candidate);
        if (Number.isFinite(val) && val > 0) {
          values = candidate;
          rawAns = val;
          break;
        }
      }
      if (!values) return null;

      const dec = q.decimals ?? 2;
      const ans = Number(fmtNum(rawAns, dec));
      const prompt = interpolate(txt(q.prompt), values, ans, dec);
      const explain = interpolate(txt(q.explain), values, ans, dec);
      const unitStr = txt(q.unit);

      if (q.as === "numeric") {
        return {
          id: `${q.id}#${bucket}`,
          baseId: q.id,
          trackId: lesson.trackId,
          lessonId: lesson.id,
          kind: "numeric",
          prompt,
          explain,
          answer: ans,
          relTol: q.relTol ?? 0.02,
          absTol: q.absTol,
          unit: unitStr,
          hint: txt(q.hint) || undefined,
        };
      }

      const fmtOpt = (v: number) => `${fmtNum(v, dec)}${unitStr ? ` ${unitStr}` : ""}`;
      const distractors = q.distractors ?? ["x * 2", "x / 2", "x * 1.2"];
      const nums = [ans];
      for (const expr of distractors) {
        const dFn = compileFormula(expr);
        const dv = Number(fmtNum(dFn({ x: ans }), dec));
        if (Number.isFinite(dv) && dv > 0 && !nums.some((x) => Math.abs(x - dv) < 1e-9)) {
          nums.push(dv);
        }
      }
      const order = seededShuffle(
        nums.map((v, idx) => ({ v, idx })),
        `${q.id}#${bucket}`,
      );
      return {
        id: `${q.id}#${bucket}`,
        baseId: q.id,
        trackId: lesson.trackId,
        lessonId: lesson.id,
        kind: "mcq",
        prompt,
        explain,
        options: order.map((o) => fmtOpt(o.v)),
        optionIndices: order.map((o) => o.idx),
        correctIndex: order.findIndex((o) => o.idx === 0),
        unit: unitStr,
      };
    } catch {
      return null;
    }
  }

  return {
    id: q.id,
    baseId: q.id,
    trackId: lesson.trackId,
    lessonId: lesson.id,
    kind: q.kind,
    prompt: txt(q.prompt),
    explain: txt(q.explain),
    options: q.options?.map((o) => txt(o)),
    correctIndex: q.correctIndex,
    answer: q.answer,
    absTol: q.absTol,
    relTol: q.relTol,
    unit: txt(q.unit) || undefined,
    min: q.min,
    max: q.max,
    step: q.step,
    hint: txt(q.hint) || undefined,
    items: q.items?.map((i) => txt(i)),
    pairs: q.pairs?.map(([l, r]) => [txt(l), txt(r)]),
    diagram: q.diagram,
    parts: q.parts,
    labels: q.labels?.map((l) => txt(l)),
    sim: q.sim,
    tier: q.tier,
  };
}

export function buildLessonQuestions(
  lesson: OrbitLesson,
  seedStr = "default",
): OrbitResolvedQuestion[] {
  const qs = lesson.questions;
  const draw =
    lesson.drawCount && lesson.drawCount < qs.length
      ? seededShuffle(qs, seedStr).slice(0, lesson.drawCount)
      : qs;
  const out: OrbitResolvedQuestion[] = [];
  for (const raw of draw) {
    const res = resolveQuestion(raw, lesson, seedStr);
    if (res) out.push(res);
  }
  const templates = qs.filter((q) => q.kind === "template");
  let extra = 1;
  while (lesson.drawCount && out.length < lesson.drawCount && templates.length > 0 && extra < 12) {
    const tpl = templates[extra % templates.length];
    const res = resolveQuestion(tpl, lesson, `${seedStr}:extra:${extra}`);
    if (res && !out.some((x) => x.id === res.id)) out.push(res);
    extra++;
  }
  return out;
}

export function buildDailyMissionQuestions(
  dueReviews: OrbitReviewItem[],
  completedLessonIds: string[],
  dateKey: string,
  salt = 0,
  catalog?: OrbitRuntimeCatalog,
): OrbitResolvedQuestion[] {
  const seed = `daily:${dateKey}:${salt}`;
  const selected: OrbitResolvedQuestion[] = [];
  const usedBase = new Set<string>();
  const qIndex = catalog?.questionIndex ?? QUESTION_INDEX;
  const allLessons = catalog?.allLessons ?? ORBIT_ALL_LESSONS;

  for (const rev of dueReviews) {
    if (selected.length >= ORBIT_DAILY_MISSION_SIZE) break;
    const hit = qIndex.get(rev.question_id);
    if (!hit) continue;
    const resolved = resolveQuestion(hit.q, hit.lesson, seed);
    if (resolved) {
      selected.push(resolved);
      usedBase.add(resolved.baseId);
    }
  }

  const completedSet = new Set(completedLessonIds);
  const completedPairs: { q: OrbitQuestionRaw; lesson: OrbitLesson }[] = [];
  const generalPairs: { q: OrbitQuestionRaw; lesson: OrbitLesson }[] = [];
  for (const lesson of allLessons) {
    for (const q of lesson.questions) {
      if (q.kind === "sim" || q.inDailyPool === false || usedBase.has(q.id)) continue;
      if (completedSet.has(lesson.id)) {
        completedPairs.push({ q, lesson });
      } else {
        generalPairs.push({ q, lesson });
      }
    }
  }

  for (const pair of seededShuffle(completedPairs, seed)) {
    if (selected.length >= ORBIT_DAILY_MISSION_SIZE) break;
    if (usedBase.has(pair.q.id)) continue;
    const resolved = resolveQuestion(pair.q, pair.lesson, seed);
    if (resolved) {
      selected.push(resolved);
      usedBase.add(pair.q.id);
    }
  }

  for (const pair of seededShuffle(generalPairs, `${seed}:pool`)) {
    if (selected.length >= ORBIT_DAILY_MISSION_SIZE) break;
    if (usedBase.has(pair.q.id)) continue;
    const resolved = resolveQuestion(pair.q, pair.lesson, seed);
    if (resolved) {
      selected.push(resolved);
      usedBase.add(pair.q.id);
    }
  }

  return selected;
}

export function parseLocalizedNumber(raw: string): number {
  const normalized = raw.trim().replace(/,/g, ".").replace(/−/g, "-").replace(/\s+/g, "");
  if (!normalized) return Number.NaN;
  return Number(normalized);
}

// ── Backwards-compatible summary exports for LmsProgressGrid analytics tab ─
export interface OrbitTrackSummary {
  id: string;
  title: string;
  subtitle: string;
  accentHex: string;
  questionIds: string[];
}

export interface OrbitQuestionSummary {
  id: string;
  trackId: string;
  type: OrbitQuestionKind;
  prompt: string;
}

export const ORBIT_TRACKS: OrbitTrackSummary[] = ORBIT_FULL_TRACKS.map((tr) => ({
  id: tr.id,
  title: tr.title.en,
  subtitle: tr.description.en,
  accentHex: tr.color,
  questionIds: tr.lessons.flatMap((l) => l.questions.map((q) => q.id)),
}));

export const ORBIT_QUESTIONS: OrbitQuestionSummary[] = ORBIT_ALL_LESSONS.flatMap((lesson) =>
  lesson.questions.map((q) => ({
    id: q.id,
    trackId: lesson.trackId,
    type: q.kind,
    prompt: q.prompt.en,
  })),
);
