/* The Software phase's learning views (ported from the learning core): the lesson sheet (goal, parts, pins, wiring,
   the commands in order, a checklist), the code reader (explore, guess-first tour, story, phrasebook) and the ESP32
   DevKit pin atlas with the pin checks. Logic and content: engine/learn/learn.js and engine/learn/drone.js. */
import { useMemo, useState } from "react";
import { droneLC } from "../engine/learn/drone.js";
import { LC_LEFT, LC_RIGHT, LC_POWER, LC_INONLY, LC_STRAP, LC_ADC1, LC_ADC2, LC_TOUCH, LC_WCOL, LC_WWORD, LC_WHERE, lcGotchas, lcDoc, lcUses, lcFacts, lcPinClass, lcCheck,
  rdParse, rdExplain, rdTour, rdQuiz, rdStory, rdPhrasebook, rdWordsIn } from "../engine/learn/learn.js";
import { hlCpp } from "../engine/soft/highlight.js";

/* the adapter for this lesson and build; trusted, internal HTML (bold, code) in banners */
const useLC = p => useMemo(() => droneLC({ kit: p.kit, kitName: p.kitName, diy: p.diy, pm: p.pm, l: p.l, source: p.source, mode: p.mode, store: p.store || {}, save: () => {}, runner: null, listening: p.listening, act: p.act }), [p.kit, p.diy, p.pm, p.l, p.source, p.mode, p.listening]);   // eslint-disable-line
const Rich = ({ html, className = "db-hint" }) => html ? <p className={className} dangerouslySetInnerHTML={{ __html: html }} /> : null;
const HL = ({ code, className = "" }) => <code className={"db-hl " + className} dangerouslySetInnerHTML={{ __html: hlCpp(code) }} />;
const copy = (t, set) => { try { navigator.clipboard.writeText(t).then(() => set(t), () => set("")); } catch (e) { set(""); } };

/* ---------- the DevKit drawing ---------- */
export function DevKit({ LC, hi, sel, filter, compact, onPick }) {
  const uses = lcUses(), W = 380, top = 34, dy = compact ? 24 : 30, H = top + 15 * dy + 44, bx = 150, bw = 80;
  const show = n => { if (!filter) return true; if (typeof n === "string") return false;
    return filter === "used" ? !!uses[n] : filter === "strap" ? LC_STRAP.includes(n) : filter === "in" ? LC_INONLY.includes(n) : filter === "adc1" ? LC_ADC1[n] !== undefined : filter === "adc2" ? LC_ADC2[n] !== undefined : filter === "touch" ? LC_TOUCH[n] !== undefined : true; };
  const pin = ([n, lab], i, side) => { const y = top + 12 + i * dy, x = side < 0 ? bx + 12 : bx + bw - 12, key = String(n), cls = lcPinClass(n), used = typeof n === "number" && uses[n];
    const dim = (hi && !hi.has(n)) || !show(n), tag = used ? uses[n].map(k => LC.label[k] || k).join(" · ") : "", lx = side < 0 ? bx - 8 : bx + bw + 8, anchor = side < 0 ? "end" : "start";
    const tw = Math.min(118, tag.length * 5.9 + 10), tx = side < 0 ? lx - 44 - tw : lx + 44;
    return <g key={key + side + i} className={`ap ap-${cls}${dim ? " dim" : ""}${sel === key ? " on" : ""}${hi && hi.has(n) ? " hot" : ""}`} data-pin={key}
      {...(onPick ? { tabIndex: 0, role: "button", "aria-label": `${typeof n === "number" ? `GPIO${n}` : lab}${tag ? `, used for ${tag}` : ""}`, onClick: () => onPick(key), onKeyDown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(key); } } } : {})}>
      <circle cx={x} cy={y} r={compact ? 6 : 7} /><text className="apl" x={lx} y={y + 4} textAnchor={anchor}>{lab}</text>
      {!compact && typeof n === "number" && lab !== `D${n}` && <text className="apn" x={side < 0 ? lx - 24 : lx + 24} y={y + 4} textAnchor={anchor}>{n}</text>}
      {tag && !compact && <><rect className="apt" x={tx} y={y - 8} width={tw} height="16" rx="4" /><text className="aptt" x={tx + tw / 2} y={y + 4} textAnchor="middle">{tag}</text></>}
      {tag && compact && <text className="aptt c" x={side < 0 ? lx - 34 : lx + 34} y={y + 4} textAnchor={anchor}>{tag}</text>}</g>; };
  return <svg className={"atlas" + (compact ? " compact" : "")} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="ESP32-WROOM-32 DevKit, 30 pins">
    <rect className="apb" x={bx} y="8" width={bw} height={H - 16} rx="8" /><rect className="apm" x={bx + 23} y="14" width={bw - 46} height={compact ? 66 : 84} rx="3" />
    <path className="apa" d={`M${bx + 27} 22v8h6v-5h6v5h6v-5h6v5`} />
    <text className="apmt" x={bx + bw / 2} y={compact ? 62 : 76} textAnchor="middle" style={{ fontSize: "7.5px" }}>WROOM</text><text className="apmt" x={bx + bw / 2} y={compact ? 71 : 86} textAnchor="middle" style={{ fontSize: "7.5px" }}>-32</text>
    <rect className="apu" x={bx + bw / 2 - 14} y={H - 24} width="28" height="14" rx="3" /><text className="apmt" x={bx + bw / 2} y={H - 30} textAnchor="middle">USB</text>
    {LC_LEFT.map((p, i) => pin(p, i, -1))}{LC_RIGHT.map((p, i) => pin(p, i, 1))}</svg>;
}

/* ---------- lesson sheet ---------- */
export function LessonSheet(p) {
  const LC = useLC(p), l = p.l, sh = LC.sheet(l), C = sh.commands, W = sh.wiring || [], pm = LC.pins(), hi = new Set((sh.keys || []).map(k => pm[k]).filter(n => n >= 0));
  const ticks = (p.store?.ticks || {})[l.id] || [], done = sh.steps.filter((_, i) => ticks[i]).length, [copied, setCopied] = useState("");
  const tick = (i, v) => { const t = [...ticks]; t[i] = v; p.setStore({ ticks: { ...(p.store?.ticks || {}), [l.id]: t } }); };
  const send = c => { if (!p.listening) { p.notify(l.id === LC.consoleId ? "Upload the sketch first, then press Send again." : `Upload ${LC.consoleSk}.ino first: it is the sketch that listens.`, "warn", 3400); return; } p.send(c.cmd + "\n"); };
  return <div className="db-lc">
    <div className="lhead"><div><span className="ref">{l.sk}.ino{sh.ref ? ` · ${sh.ref}` : ""}</span><h2>{sh.title || l.t}</h2></div><p className="brief">{sh.goal || ""}</p></div>
    <Rich html={sh.banner} className="hintbox lbanner" />
    <div className="sgrid">
      <section className="lcard"><h3>You will learn</h3><ul className="slearn">{sh.learn.map(x => <li key={x}>{x}</li>)}</ul>
        <h4 className="lh4">Parts</h4><p>{sh.parts.map(x => <span key={x} className="chip">{x}</span>)}</p></section>
      <section className="lcard spins"><h3>Pins <span className="ref">{hi.size ? `${hi.size} GPIO` : "USB only"}</span></h3>{sh.noAtlas ? <p className="hintbox">{sh.noAtlas}</p> : <DevKit LC={LC} compact hi={hi.size ? hi : new Set(["x"])} />}</section>
    </div>
    {W.length > 0 && <section className="lsec"><h3>Wiring <span className="ref">{LC.mapName()}</span></h3>
      <div className="tscroll"><table className="ltab"><thead><tr><th scope="col">Signal</th><th scope="col">From</th><th scope="col">To ESP32</th><th scope="col">Wire</th><th scope="col">Note</th></tr></thead><tbody>
        {W.map((r, i) => <tr key={i} className={r.lv || ""}><td><b>{r.sig}</b></td><td>{r.from}</td><td className="mono">{r.to}</td><td>{r.col && <><span className="wsw" style={{ background: LC_WCOL[r.col] || r.col }} />{LC_WWORD[r.col] || ""}</>}</td><td>{r.note || ""}</td></tr>)}</tbody></table></div></section>}
    <section className="lsec"><h3>Commands, in order <span className="ref">{C.length} steps</span></h3>
      <p className="hintbox">{sh.cmdIntro || "Bench steps run here. Terminal steps are for your real board, with arduino-cli (the Arduino IDE buttons do the same). Serial steps are typed into the Serial Monitor."}</p>
      <ol className="cmds">{C.map((c, i) => <li key={i} className={"cmd w-" + c.w}><div className="ctop"><span className="cn">{i + 1}</span><span className="cw">{LC_WHERE[c.w] || c.w}</span><code className="cc">{c.cmd}</code>
        {c.w === "terminal" ? <button className="btn sm" onClick={() => copy(c.cmd, setCopied)}>{copied === c.cmd ? "Copied" : "Copy"}</button> : c.w === "serial" ? <button className="btn sm primary" onClick={() => send(c)}>Send</button>
          : c.act ? <button className={"btn sm" + (c.act === "upload" ? " primary" : "")} onClick={() => LC.act(c.act)}>{c.actLabel || "Do it"}</button> : null}</div>
        <dl className="cdl"><dt>Does</dt><dd>{c.does}</dd><dt>You see</dt><dd>{c.see}</dd>{c.fix && c.fix !== "—" && <><dt>If not</dt><dd>{c.fix}</dd></>}</dl></li>)}</ol></section>
    <div className="sgrid">
      <section className="lcard"><h3>Checklist <span className="ref">{done}/{sh.steps.length}</span></h3><ul className="schk">{sh.steps.map((x, i) => <li key={i}><label><input type="checkbox" checked={!!ticks[i]} onChange={e => tick(i, e.target.checked)} /> <span>{x}</span></label></li>)}</ul>
        {(sh.auto || []).length > 0 && <><h4 className="lh4">Ticks by itself in the simulator</h4><ul className="sauto">{sh.auto.map(t => <li key={t}>{t}</li>)}</ul></>}</section>
      <section className="lcard snote"><h3>Good to know</h3><p>{sh.note || ""}</p>{sh.hint && <p className="hintbox"><b>Hint:</b> {sh.hint}</p>}</section>
    </div>
  </div>;
}

/* ---------- code reader ---------- */
const firstSig = M => { for (let i = 0; i < M.lines.length; i++) { const x = rdExplain(i, M); if (x && x.kind !== "comment") return i; } return 0; };
function CodeLines({ M, range, ctx = 0, sel, mark, onPick, label }) { const hl = hlCpp(M.lines.join("\n")).split("\n");
  return <ol className="rcode" aria-label={label}>{M.lines.map((ln, i) => { if (range && (i < range[0] - ctx || i > range[1] + ctx)) return null; const inR = !range || (i >= range[0] && i <= range[1]); const ex = onPick && rdExplain(i, M);
    const inner = <><span className="rn">{i + 1}</span><code className="hl" dangerouslySetInnerHTML={{ __html: hl[i] || " " }} /></>;
    return <li key={i} className={(inR ? "" : "ctx") + (sel === i ? " sel" : "") + (mark === i ? " mark" : "")} value={i + 1}>{ex ? <button className="rln" aria-pressed={sel === i} onClick={() => onPick(i)}>{inner}</button> : <span className="rln">{inner}</span>}</li>; })}</ol>; }
export function CodeReader(p) {
  const LC = useLC(p), l = p.l, [mode, setMode] = useState("explore"), [src, setSrc] = useState("mine"), [sel, setSel] = useState({}), [stop, setStop] = useState({}), [guess, setGuess] = useState({});
  const code = src === "starter" ? p.starter : p.source, M = useMemo(() => rdParse(code), [code]);
  let body;
  if (mode === "explore") { const cur = sel[l.id] ?? firstSig(M), x = rdExplain(cur, M), words = rdWordsIn(M.lines[cur] || "");
    const step = d => { let k = cur + d; while (k >= 0 && k < M.lines.length && !rdExplain(k, M)) k += d; if (k >= 0 && k < M.lines.length) setSel({ ...sel, [l.id]: k }); };
    body = <div className="rex"><div className="rexcode"><CodeLines M={M} sel={cur} onPick={k => setSel({ ...sel, [l.id]: k })} label="Sketch lines: tap one to explain it" /></div>
      <aside className="lcard rexcard" aria-live="polite"><span className="ref">Line {cur + 1}{M.owner[cur] ? ` · inside ${M.owner[cur]}()` : ""}</span><pre className="rline hl" dangerouslySetInnerHTML={{ __html: hlCpp(M.lines[cur] || "") }} />
        <p className="rsay">{x ? x.say : "An empty line, to make the code easier to read."}</p>
        {words.length > 0 && <div className="rwords"><span className="hintbox">Words on this line</span>{words.map(w => <details key={w.w} className="rw"><summary>{w.w}</summary><p>{w.d}</p></details>)}</div>}
        <div className="rnav"><button className="btn sm" onClick={() => step(-1)}>↑ Previous</button><button className="btn sm" onClick={() => step(1)}>Next ↓</button></div></aside></div>; }
  else if (mode === "tour") { const stops = rdTour(M), si = Math.min(stop[l.id] || 0, stops.length - 1), st = stops[si]; if (!st) body = <p className="hintbox">This sketch is empty.</p>; else {
    const q = rdQuiz(st, M, stops), gk = l.id + ":" + si + ":" + src, g = guess[gk], revealed = !q || g !== undefined; const go = d => setStop({ ...stop, [l.id]: Math.max(0, Math.min(stops.length - 1, si + d)) });
    body = <div className="rtour"><div className="rprog" role="group" aria-label="Tour stops">{stops.map((x, i) => <button key={i} className={"rdot" + (i === si ? " on" : "") + (guess[l.id + ":" + i + ":" + src] !== undefined ? " done" : "")} aria-label={`Stop ${i + 1}: ${x.title}`} aria-current={i === si} onClick={() => setStop({ ...stop, [l.id]: i })} />)}</div>
      <div className="lcard"><span className="ref">Stop {si + 1} of {stops.length} · lines {st.s + 1}{st.e > st.s ? `–${st.e + 1}` : ""}</span><h3>{st.title}</h3>
        <CodeLines M={M} range={[st.s, st.e]} ctx={1} mark={q ? q.line : null} />
        {q && <div className="rquiz"><p><b>Guess first.</b> What does line {q.line + 1} do?</p>{q.opts.map((o, i) => <button key={i} className={"ropt" + (g !== undefined ? (i === q.ans ? " right" : i === g ? " wrong" : "") : "")} disabled={g !== undefined} onClick={() => setGuess({ ...guess, [gk]: i })}>{o}</button>)}
          {g !== undefined && <p className={g === q.ans ? "bfok" : "bfno"}>{g === q.ans ? "Right." : "Not quite: the highlighted answer is what it does."}</p>}</div>}
        {revealed ? <div className="rexpl">{Array.from({ length: st.e - st.s + 1 }, (_, j) => st.s + j).map(k => { const x = rdExplain(k, M); return x && x.kind !== "end" ? <p key={k}><span className="rn">{k + 1}</span>{x.say}</p> : null; })}</div> : <p className="hintbox">Pick an answer to see the explanation of every line in this stop.</p>}
        <div className="rnav"><button className="btn sm" disabled={si === 0} onClick={() => go(-1)}>← Back</button><button className="btn sm primary" disabled={si >= stops.length - 1} onClick={() => go(1)}>Next stop →</button></div></div></div>; } }
  else if (mode === "story") { const S = rdStory(M);
    const item = (it, i) => <li key={i} style={{ "--ind": it.ind }}><HL code={it.code} /><span>{it.say}</span>{it.sub.map(x => <details key={x.name} className="rstep"><summary>Step into {x.name}()</summary><ol className="rstory">{x.items.map(item)}</ol></details>)}</li>;
    body = <div className="rstorywrap">{S.parts.map(x => <section key={x.title} className="lcard"><h3>{x.title}</h3><ol className="rstory">{x.items.length ? x.items.map(item) : <li><span>Nothing here: this function is empty.</span></li>}</ol></section>)}
      {M.funcs.loop && <p className="hintbox">{S.loopMs ? `One pass of loop() waits about ${S.loopMs >= 1000 ? +(S.loopMs / 1000).toFixed(2) + " s" : S.loopMs + " ms"} in delay() calls, so it repeats roughly ${Math.max(1, Math.round(60000 / S.loopMs))} times a minute.` : "loop() has no delay() at its top level: it repeats as fast as the chip can, thousands of times a second."}</p>}</div>; }
  else { const P = rdPhrasebook(l.id), ex = w => { const k = M.lines.findIndex(x => w.re.test(x)); return k >= 0 ? <><pre className="hl rline" dangerouslySetInnerHTML={{ __html: hlCpp(M.lines[k].trim()) }} /><span className="hintbox">line {k + 1}</span></> : null; };
    body = <div className="rwordsview"><p className="brief">Each sketch brings in a few new C++ words. Start with these three; the rest of the code reads like the sketches before it.</p>
      <div className="rwgrid">{P.now.length ? P.now.map((w, i) => <section key={w.w} className="lcard rwcard"><span className="ref">New word {i + 1}</span><h3 className="mono">{w.w}</h3><p>{w.d}</p>{ex(w)}</section>) : <section className="lcard"><p>No new words in this sketch: you have met every one before.</p></section>}</div>
      {P.later.length > 0 && <details className="lcard"><summary>Also new here ({P.later.length})</summary>{P.later.map(w => <p key={w.w}><b className="mono">{w.w}</b> {w.d}</p>)}</details>}
      {P.known.length > 0 && <p className="hintbox">Words you met in earlier sketches: {P.known.map(w => <span key={w.w} className="chip">{w.w}</span>)}</p>}</div>; }
  return <div className="db-lc">
    <div className="lhead"><div><span className="ref">{l.sk}.ino · code reader</span><h2>Read the code</h2></div>
      <div className="rbar"><div className="seg" role="group" aria-label="Reading mode">{[["explore", "Explore"], ["tour", "Tour"], ["story", "Story"], ["words", "Phrasebook"]].map(([k, t]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{t}</button>)}</div>
        {mode !== "words" && <div className="seg" role="group" aria-label="Which code">{[["mine", LC.mineLabel()], ["starter", LC.starterLabel || "Starter"]].map(([k, t]) => <button key={k} aria-pressed={src === k} onClick={() => setSrc(k)}>{t}</button>)}</div>}</div></div>
    {body}</div>;
}

/* ---------- pin atlas ---------- */
function Cite({ src }) { return <ul className="gsrc">{src.map(([d, sec], i) => { const D = lcDoc(d); return <li key={i}>{D.url ? <a href={D.url} target="_blank" rel="noopener noreferrer">{D.t}</a> : D.t} · <span>{sec}</span></li>; })}</ul>; }
function Gotcha({ g, open, onToggle }) { return <details className="gcard" open={open} onToggle={e => onToggle && onToggle(e.currentTarget.open)}><summary><b>{g.title}</b>{g.pins.length > 0 && <span className="gpins">{g.pins.map(p => `GPIO${p}`).join(" ")}</span>}</summary>
  <p className="gbite"><span>What you see</span>{g.bites}</p><p>{g.text}</p><Cite src={g.src} /></details>; }
function PinCard({ LC, k }) { const uses = lcUses();
  if (LC_POWER[k]) { const P = LC_POWER[k]; return <><h3>{P.name}</h3><p>{(LC.power && LC.power[k]) || P.what}</p></>; }
  const n = +k, facts = lcFacts(n), u = uses[n] || [], gs = lcGotchas().filter(g => g.pins.includes(n));
  const caps = [LC_INONLY.includes(n) ? "Input only" : "Input / output", LC_STRAP.includes(n) ? "Strapping pin" : null, [1, 3].includes(n) ? "UART0 (USB)" : null].filter(Boolean);
  return <><h3>GPIO{n} <span className="chip">{LC_LEFT.concat(LC_RIGHT).find(p => p[0] === n)?.[1] || ""}</span></h3>
    <p className="pcaps">{caps.map(c => <span key={c} className="chip">{c}</span>)}</p>
    <dl className="pdl"><dt>Functions</dt><dd>{facts.length ? facts.map((f, i) => <span key={i}>{f}<br /></span>) : "General-purpose I/O"}</dd>
      <dt>{LC.usedLabel || "Used for"}</dt><dd>{u.length ? u.map((x, i) => <b key={x}>{i ? ", " : ""}{LC.label[x] || x}</b>) : "Free"}</dd></dl>
    {gs.length ? <><h4 className="lh4">Watch out</h4>{gs.map(x => <Gotcha key={x.id} g={x} open={gs.length === 1} />)}</> : <p className="hintbox">No pitfalls specific to this pin.</p>}</>; }
export function PinAtlas(p) {
  const LC = useLC(p), G = lcGotchas(), chk = lcCheck(), errs = chk.filter(c => c.lv === "err").length, warns = chk.filter(c => c.lv === "warn").length;
  const [sel, setSel] = useState(() => { const u = Object.keys(lcUses()); return u.includes("21") ? "21" : u[0] || "21"; }), [filt, setFilt] = useState("used"), [hiG, setHiG] = useState(null);
  const F = [["used", LC.usedFilter || "Used pins"], ["all", "All"], ["strap", "Strapping"], ["in", "Input only"], ["adc1", "ADC1"], ["adc2", "ADC2"], ["touch", "Touch"]];
  const banner = LC.atlasBanner ? LC.atlasBanner() : "";
  return <div className="db-lc">
    <div className="lhead"><div><span className="ref">{LC.board || "ESP32-WROOM-32 DevKit · 30 pins"}</span><h2>Pin atlas</h2></div>
      <p className="hintbox">Tap a pin to see what it can do and how {LC.mapName()} uses it. Every warning names the document that states it.</p></div>
    <Rich html={banner} className="hintbox lbanner" />
    <div className="atl">
      <div className="atlboard"><div className="seg sm" role="group" aria-label="Highlight">{F.map(([k, t]) => <button key={k} aria-pressed={filt === k} onClick={() => { setFilt(k); setHiG(null); }}>{t}</button>)}</div>
        <DevKit LC={LC} sel={sel} filter={hiG ? null : filt === "all" ? null : filt} hi={hiG} onPick={k => { setSel(String(k)); setHiG(null); }} />
        <p className="aleg"><span><i className="k io" />I/O</span><span><i className="k strap" />Strapping</span><span><i className="k in" />Input only</span><span><i className="k uart" />USB serial</span><span><i className="k pwr" />Power</span></p></div>
      <div className="atlside">
        <section className="lcard" aria-live="polite"><PinCard LC={LC} k={sel} /></section>
        <section className="lcard"><h3>Check my pins <span className={"chip " + (errs ? "badc" : warns ? "" : "okc")}>{errs ? `${errs} error${errs > 1 ? "s" : ""}` : warns ? `${warns} warning${warns > 1 ? "s" : ""}` : "clean"}</span></h3>
          <p className="hintbox">{LC.mapNote()}</p>
          <ul className="achk">{chk.length ? chk.map((c, i) => <li key={i} className={c.lv}><button className="linkish" onClick={() => { setSel(String(c.n)); setHiG(null); }}>GPIO{c.n}</button> {c.msg}</li>) : <li className="ok">No pitfalls found.</li>}</ul></section>
      </div></div>
    <section className="lsec"><h3>Things that bite <span className="ref">{G.length} pitfalls · cited</span></h3><div className="gl">{G.map(g => <Gotcha key={g.id} g={g} onToggle={o => { if (o && g.pins.length) setHiG(new Set(g.pins)); }} />)}</div></section>
  </div>;
}
