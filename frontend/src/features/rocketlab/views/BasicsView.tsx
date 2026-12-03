import { useMemo, useState } from "react";
import { CheckCircle2, Play, RotateCcw } from "lucide-react";
import { BAS_SIM_DEFS, BAS_UNITS, type BasUnit } from "../data/basicsData";

export interface BasicsViewProps {
  completed: Record<string, boolean>;
  disabled?: boolean;
  onCompleteSubstep: (substepKey: BasUnit["id"]) => void;
}

function BasicsUnitDiagram({ unitId }: { unitId: BasUnit["id"] }) {
  return (
    <div className="rounded-xl border border-border/80 bg-background/70 p-4 flex items-center justify-center">
      {unitId === "forces" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <defs>
            <marker id="arr-up" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" className="fill-primary" />
            </marker>
            <marker id="arr-dn" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" className="fill-destructive" />
            </marker>
          </defs>
          <path d="M130 22 L144 50 L144 82 L116 82 L116 50 Z" className="fill-muted stroke-border" strokeWidth="1.5" />
          <path d="M116 70 L104 86 L116 82 Z M144 70 L156 86 L144 82 Z" className="fill-primary/40 stroke-primary" strokeWidth="1.2" />
          <line x1="130" y1="22" x2="130" y2="6" className="stroke-primary" strokeWidth="2.5" markerEnd="url(#arr-up)" />
          <line x1="130" y1="84" x2="130" y2="102" className="stroke-destructive" strokeWidth="2" markerEnd="url(#arr-dn)" />
          <text x="150" y="16" className="fill-primary text-[11px] font-bold">Thrust (T)</text>
          <text x="150" y="98" className="fill-destructive text-[11px] font-bold">Weight + Drag</text>
        </svg>
      )}
      {unitId === "thrust" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <rect x="34" y="34" width="76" height="42" rx="8" className="fill-muted stroke-border" strokeWidth="1.5" />
          <path d="M110 42 L134 48 L168 28 L168 82 L134 62 L110 68 Z" className="fill-primary/25 stroke-primary" strokeWidth="1.5" />
          <path d="M172 44 Q212 55 236 55 Q212 55 172 66 Z" className="fill-primary/60" />
          <text x="48" y="59" className="fill-foreground text-[10px] font-mono font-bold">Chamber</text>
          <text x="176" y="34" className="fill-primary text-[11px] font-bold">F = dm/dt · ve</text>
        </svg>
      )}
      {unitId === "rocketeq" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <rect x="28" y="36" width="84" height="36" rx="8" className="fill-primary/20 stroke-primary" strokeWidth="1.5" />
          <rect x="116" y="36" width="44" height="36" rx="8" className="fill-muted stroke-border" strokeWidth="1.5" />
          <path d="M164 36 L192 54 L164 72 Z" className="fill-emerald-500/30 stroke-emerald-500" strokeWidth="1.5" />
          <text x="40" y="58" className="fill-primary text-[10px] font-mono font-bold">Propellant</text>
          <text x="122" y="58" className="fill-foreground text-[10px] font-mono font-bold">Dry</text>
          <text x="72" y="96" className="fill-muted-foreground text-[10px] font-mono">dv = Isp·g0·ln(m0/mf)</text>
        </svg>
      )}
      {unitId === "phases" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <path d="M24 92 Q90 8 156 26 T236 90" fill="none" className="stroke-primary" strokeWidth="2.5" strokeDasharray="4 3" />
          <path d="M24 92 Q54 48 74 34" fill="none" className="stroke-emerald-500" strokeWidth="3" />
          <circle cx="122" cy="20" r="5" className="fill-primary" />
          <text x="32" y="80" className="fill-emerald-500 text-[10px] font-bold">Burn</text>
          <text x="104" y="13" className="fill-foreground text-[10px] font-bold">Apogee</text>
          <text x="186" y="64" className="fill-muted-foreground text-[10px] font-bold">Chute</text>
        </svg>
      )}
      {unitId === "stability" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <path d="M40 55 L64 42 L196 42 L196 68 L64 68 Z" className="fill-muted stroke-border" strokeWidth="1.5" />
          <path d="M174 42 L198 22 L202 42 Z M174 68 L198 88 L202 68 Z" className="fill-primary/35 stroke-primary" strokeWidth="1.2" />
          <circle cx="105" cy="55" r="6" className="fill-emerald-500" />
          <circle cx="160" cy="55" r="6" className="fill-primary" />
          <line x1="105" y1="68" x2="160" y2="68" className="stroke-foreground" strokeWidth="1.5" />
          <text x="97" y="34" className="fill-emerald-500 text-[10px] font-bold">CG</text>
          <text x="153" y="34" className="fill-primary text-[10px] font-bold">CP</text>
          <text x="106" y="92" className="fill-foreground text-[10px] font-mono">1.0 - 2.5 cal</text>
        </svg>
      )}
      {unitId === "recovery" && (
        <svg viewBox="0 0 260 110" className="w-full max-w-[260px] h-[96px]">
          <path d="M78 46 Q130 6 182 46 Z" className="fill-primary/30 stroke-primary" strokeWidth="2" />
          <line x1="88" y1="46" x2="130" y2="82" className="stroke-muted-foreground" strokeWidth="1.2" />
          <line x1="130" y1="46" x2="130" y2="82" className="stroke-muted-foreground" strokeWidth="1.2" />
          <line x1="172" y1="46" x2="130" y2="82" className="stroke-muted-foreground" strokeWidth="1.2" />
          <rect x="122" y="82" width="16" height="20" rx="3" className="fill-muted stroke-border" strokeWidth="1.5" />
          <text x="188" y="64" className="fill-emerald-500 text-[10px] font-mono font-bold">v &lt;= 5 m/s</text>
        </svg>
      )}
    </div>
  );
}

export function BasicsView({ completed, disabled = false, onCompleteSubstep }: BasicsViewProps) {
  const [unitId, setUnitId] = useState<BasUnit["id"]>("forces");
  const [tab, setTab] = useState<"learn" | "quiz" | "sim" | "review">("learn");
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [predictPick, setPredictPick] = useState<Record<string, number>>({});
  const [roundIdx, setRoundIdx] = useState<Record<string, number>>({});
  const [simFeedback, setSimFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [paramsByUnit, setParamsByUnit] = useState<Record<string, Record<string, number>>>(() => {
    const init: Record<string, Record<string, number>> = {};
    (Object.keys(BAS_SIM_DEFS) as BasUnit["id"][]).forEach((k) => {
      init[k] = Object.fromEntries(BAS_SIM_DEFS[k].params.map((p) => [p.id, p.v]));
    });
    return init;
  });

  const unit = BAS_UNITS.find((u) => u.id === unitId) || BAS_UNITS[0];
  const simDef = BAS_SIM_DEFS[unit.id];
  const curRound = roundIdx[unit.id] || 0;
  const activeRound = simDef.rounds[curRound] || simDef.rounds[simDef.rounds.length - 1];

  const effectiveParams = useMemo(() => {
    const base = { ...(paramsByUnit[unit.id] || {}) };
    if (activeRound) {
      Object.assign(base, activeRound.lock);
    }
    return base;
  }, [paramsByUnit, unit.id, activeRound]);

  const simOut = useMemo(() => simDef.compute(effectiveParams), [simDef, effectiveParams]);

  const setParam = (id: string, val: number) => {
    if (disabled) return;
    setParamsByUnit((prev) => ({
      ...prev,
      [unit.id]: { ...prev[unit.id], [id]: val },
    }));
    setSimFeedback(null);
  };

  const handleTestRound = () => {
    if (disabled) return;
    const passed = activeRound.ok(simOut, effectiveParams);
    if (passed) {
      const next = curRound + 1;
      setRoundIdx((prev) => ({ ...prev, [unit.id]: Math.min(next, simDef.rounds.length) }));
      if (next >= simDef.rounds.length) {
        onCompleteSubstep(unit.id);
        setSimFeedback({ ok: true, msg: `${unit.title} benchmark targets passed.` });
      } else {
        setSimFeedback({ ok: true, msg: `Target ${curRound + 1} passed. Proceed to target ${next + 1}.` });
      }
    } else {
      setSimFeedback({ ok: false, msg: activeRound.tip });
    }
  };

  const simRows = simDef.rows(simOut);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {BAS_UNITS.map((u) => {
          const isDone = Boolean(completed[u.id]);
          const isOn = u.id === unit.id;
          return (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                setUnitId(u.id);
                setSimFeedback(null);
              }}
              className={`text-left px-3.5 py-3 rounded-xl border transition-all ${
                isOn
                  ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                  : isDone
                    ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <span>Unit 0{u.no}</span>
                {isDone && <CheckCircle2 className="size-4 text-emerald-500 shrink-0" />}
              </div>
              <div className="text-sm font-semibold mt-1.5 leading-snug">{u.title}</div>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl border border-border bg-card p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-border/60 pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
              <span>Unit {unit.no}</span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">{unit.mins}</span>
            </div>
            <h3 className="text-2xl font-display font-bold tracking-tight text-foreground">{unit.title}</h3>
            <p className="text-sm text-muted-foreground max-w-2xl">{unit.q}</p>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-muted/60 border border-border self-start">
            {(
              [
                ["learn", "Concepts"],
                ["quiz", "Quick Check"],
                ["sim", "Interactive Lab"],
                ["review", "Evaluate & Mark"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors ${
                  tab === k
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {tab === "learn" && (
          <div className="space-y-5">
            <BasicsUnitDiagram unitId={unit.id} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {unit.learn.map((card) => (
                <div key={card.h} className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
                  <h4 className="text-base font-bold text-foreground">{card.h}</h4>
                  <p className="text-sm leading-relaxed text-muted-foreground">{card.t}</p>
                  <div className="rounded-xl bg-muted border border-border/70 px-4 py-2.5 font-mono text-sm font-semibold text-foreground">
                    {card.eq}
                  </div>
                  <ul className="space-y-1.5 pt-1">
                    {card.ex.map((line) => (
                      <li key={line} className="text-sm text-foreground flex items-start gap-2">
                        <span className="mt-1.5 size-1.5 rounded-full bg-primary shrink-0" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                  {card.note && <div className="text-sm font-medium text-primary pt-1">{card.note}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "quiz" && (
          <div className="space-y-5">
            {unit.quiz.map((q, qi) => {
              const key = `${unit.id}_${qi}`;
              const picked = quizAnswers[key];
              const isCorrect = picked === q.ans;
              return (
                <div key={key} className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
                  <div className="text-base font-semibold text-foreground">{q.q}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.opts.map((opt) => {
                      const active = picked === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={disabled}
                          onClick={() => setQuizAnswers((p) => ({ ...p, [key]: opt }))}
                          className={`text-left min-h-11 px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors ${
                            active
                              ? opt === q.ans
                                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500"
                                : "border-destructive/50 bg-destructive/15 text-destructive"
                              : "border-border bg-card text-foreground hover:bg-muted/50"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {picked && (
                    <div
                      className={`rounded-xl px-4 py-2.5 text-sm font-medium ${
                        isCorrect ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {isCorrect ? q.why : q.hint}
                    </div>
                  )}
                </div>
              );
            })}

            <div className="rounded-xl border border-border bg-background/70 p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-primary">Prediction Checkpoint</div>
              <div className="text-base font-semibold text-foreground">{unit.predict.q}</div>
              <div className="flex flex-wrap gap-2.5">
                {unit.predict.opts.map((opt, idx) => {
                  const chosen = predictPick[unit.id] === idx;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={disabled}
                      onClick={() => setPredictPick((p) => ({ ...p, [unit.id]: idx }))}
                      className={`h-11 px-4 rounded-xl border text-sm font-medium transition-colors ${
                        chosen
                          ? idx === unit.predict.ans
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-500"
                            : "border-destructive/50 bg-destructive/15 text-destructive"
                          : "border-border bg-card text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {predictPick[unit.id] != null && (
                <div className="rounded-xl bg-primary/10 px-4 py-3 text-sm text-foreground">
                  {unit.predict.reveal}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "sim" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-primary">
                    Target {Math.min(curRound + 1, simDef.rounds.length)} of {simDef.rounds.length}
                  </span>
                  {curRound >= simDef.rounds.length && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-500 text-xs font-semibold">
                      All Targets Passed
                    </span>
                  )}
                </div>
                <div className="text-base font-semibold text-foreground">
                  {curRound >= simDef.rounds.length ? "Unit simulation verified." : activeRound.t}
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-border bg-background/70 p-5">
                {simDef.params.map((p) => {
                  const locked = activeRound && curRound < simDef.rounds.length && p.id in activeRound.lock;
                  const val = effectiveParams[p.id] ?? p.v;
                  return (
                    <div key={p.id} className="space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-foreground">{p.l}</span>
                        <span className="font-mono font-bold text-primary">
                          {p.opts ? p.opts[val] : `${val.toFixed(p.d)} ${p.u}`.trim()}
                        </span>
                      </div>
                      {p.opts ? (
                        <div className="flex flex-wrap gap-2">
                          {p.opts.map((ol, oi) => (
                            <button
                              key={ol}
                              type="button"
                              disabled={disabled || locked}
                              onClick={() => setParam(p.id, oi)}
                              className={`h-10 px-3.5 rounded-xl border text-sm font-medium transition-colors ${
                                val === oi
                                  ? "bg-primary border-primary text-primary-foreground"
                                  : "bg-card border-border text-foreground hover:bg-muted/50"
                              }`}
                            >
                              {ol}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <input
                          type="range"
                          min={p.min}
                          max={p.max}
                          step={p.step}
                          value={val}
                          disabled={disabled || locked}
                          onChange={(e) => setParam(p.id, parseFloat(e.target.value))}
                          className="w-full h-2 accent-primary cursor-pointer"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {curRound < simDef.rounds.length ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={handleTestRound}
                    className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
                  >
                    <Play className="size-4" /> Test Configuration
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setRoundIdx((p) => ({ ...p, [unit.id]: 0 }));
                      setSimFeedback(null);
                    }}
                    className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-foreground"
                  >
                    <RotateCcw className="size-4" /> Replay Targets
                  </button>
                )}
                {!completed[unit.id] && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onCompleteSubstep(unit.id)}
                    className="h-11 px-4 rounded-xl border border-emerald-500/40 text-emerald-500 bg-emerald-500/15 hover:bg-emerald-500/20 text-sm font-semibold"
                  >
                    Mark Unit Complete
                  </button>
                )}
              </div>

              {simFeedback && (
                <div
                  className={`rounded-xl px-4 py-3 text-sm font-semibold ${
                    simFeedback.ok ? "bg-emerald-500/15 text-emerald-500" : "bg-destructive/15 text-destructive"
                  }`}
                >
                  {simFeedback.msg}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 space-y-4">
              <BasicsUnitDiagram unitId={unit.id} />

              {simRows.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {simRows.slice(0, 2).map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-border bg-background/70 p-4">
                      <div className="text-xs font-medium text-muted-foreground">{k}</div>
                      <div className="text-2xl font-extrabold font-mono text-foreground mt-1">{v}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-border bg-muted/50 p-5 space-y-4 text-foreground">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Full Physics Readout
                </div>
                <dl className="divide-y divide-border/70">
                  {simRows.map(([k, v]) => (
                    <div key={k} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="font-mono font-bold text-foreground">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="pt-3 border-t border-border/70 space-y-1.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-primary">Key Relationships</div>
                  {unit.science.map((s) => (
                    <div key={s} className="text-sm text-muted-foreground leading-relaxed">
                      {s}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "review" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-border bg-background/70 p-5 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-destructive">Risk Assessment</div>
                <div className="text-base font-semibold text-foreground">{unit.think.risk.q}</div>
                <div className="text-sm text-muted-foreground leading-relaxed">{unit.think.risk.model}</div>
              </div>
              <div className="rounded-xl border border-border bg-background/70 p-5 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-500">Trade-Off Benefit</div>
                <div className="text-base font-semibold text-foreground">{unit.think.benefit.q}</div>
                <div className="text-sm text-muted-foreground leading-relaxed">{unit.think.benefit.model}</div>
              </div>
            </div>
            <div className="rounded-xl border border-border bg-background/70 p-5 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-primary">
                Engineering Application ({unit.leadsTo})
              </div>
              <div className="text-base font-semibold text-foreground">{unit.create.prompt}</div>
              <div className="rounded-xl bg-muted border border-border/70 px-4 py-3 font-mono text-sm text-foreground">
                {unit.create.starter}
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onCompleteSubstep(unit.id)}
                className="h-11 px-6 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold disabled:opacity-50"
              >
                {completed[unit.id] ? "Unit Verified" : "Verify Unit Completion"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
