/* The blocks editor: palette, setup() and loop(), nested blocks, fields, drag and drop, move up/down, delete,
   new variables. The program is the same object the C++ generator reads (engine/soft/blocks.js genCpp). */
import { useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { SENSORS, BLOCKS, CATS, findParent, findList, mkBlock, containsId } from "../engine/soft/blocks.js";
import { CPP_TYPES, JS_KEYWORDS, ENV_NAMES } from "../engine/soft/cpp.js";
import { POSN, OUT_POS } from "../engine/elec.js";

const OPS = [">", "<", ">=", "<=", "==", "!="];

function ExprField({ b, k, prog, change }) {
  const e = b[k] || { k: "none" }, vars = prog.vars || [];
  const val = e.k === "none" ? "none" : e.k === "num" ? "num" : `${e.k}:${e.v}`;
  return <>
    <select className="db-bx" aria-label={k} value={val} onChange={ev => { const v = ev.target.value; b[k] = v === "none" ? { k: "none" } : v === "num" ? { k: "num", v: 0 } : { k: v.split(":")[0], v: v.split(":")[1] }; change(true); }}>
      {k === "val" && <option value="none">(nothing)</option>}<option value="num">number</option>
      {vars.length > 0 && <optgroup label="Variables">{vars.map(v => <option key={v} value={"var:" + v}>{v}</option>)}</optgroup>}
      <optgroup label="Sensors and sticks">{SENSORS.map(s => <option key={s[0]} value={"sensor:" + s[0]}>{s[1]}</option>)}</optgroup>
    </select>
    {e.k === "num" && <input className="db-bx num" type="number" step="any" aria-label="number" value={e.v} onChange={ev => { b[k] = { k: "num", v: ev.target.value }; change(false); }} />}
  </>;
}

function Field({ b, f, prog, change }) {
  const set = (v, re = true) => { b[f] = v; change(re); };
  switch (f) {
    case "baud": return <select className="db-bx" value={b.baud} onChange={e => set(+e.target.value)}>{[9600, 115200].map(x => <option key={x} value={x}>{x}</option>)}</select>;
    case "label": return <input className="db-bx txt" aria-label="label" value={b.label} onChange={e => set(e.target.value, false)} />;
    case "text": return <input className="db-bx txt wide" aria-label="note" value={b.text} onChange={e => set(e.target.value, false)} />;
    case "val": case "a": case "b": return <ExprField b={b} k={f} prog={prog} change={change} />;
    case "nl": return <label className="db-bchk"><input type="checkbox" checked={!!b.nl} onChange={e => set(e.target.checked)} /> new line</label>;
    case "ms": case "n": return <input className="db-bx num" type="number" min="0" aria-label={f} value={b[f]} onChange={e => set(e.target.value, false)} />;
    case "op": return <select className="db-bx" value={b.op} onChange={e => set(e.target.value)}>{OPS.map(x => <option key={x}>{x}</option>)}</select>;
    case "f": return <input className="db-bx txt wide mono" aria-label="formula" spellCheck={false} value={b.f} onChange={e => set(e.target.value, false)} />;
    case "mn": return <select className="db-bx" value={b.mn} onChange={e => set(+e.target.value)}>{[1, 2, 3, 4].map(x => <option key={x} value={x}>M{x} · {POSN[OUT_POS["M" + x]]}</option>)}</select>;
    case "name": return <select className="db-bx" value={b.name} onChange={e => set(e.target.value)}><option value="">choose…</option>{(prog.vars || []).map(v => <option key={v}>{v}</option>)}</select>;
    default: return null;
  }
}

function Block({ b, prog, ui }) {
  const d = BLOCKS[b.type], col = CATS[d.cat].c; const parts = d.label.split(/(\[\w+\])/);
  return <div className="db-blk" style={{ "--bc": col }} data-id={b.id}>
    <div className="db-bhead">
      <span className="db-grip" draggable onDragStart={e => { ui.drag.current = { id: b.id }; e.dataTransfer.setData("text/plain", b.id); e.dataTransfer.effectAllowed = "move"; e.stopPropagation(); }} title="Drag to move" aria-hidden="true">⋮⋮</span>
      <span className="db-blabel">{parts.map((p, i) => { const m = p.match(/^\[(\w+)\]$/); return m ? <Field key={i} b={b} f={m[1]} prog={prog} change={ui.change} /> : <span key={i}>{p}</span>; })}</span>
      <span className="db-bctl">
        {b.type === "if" && <label className="db-bchk"><input type="checkbox" checked={!!b.hasElse} onChange={e => { b.hasElse = e.target.checked; ui.change(true); }} /> else</label>}
        <button className="db-bbtn" aria-label="Move up" onClick={() => ui.move(b.id, -1)}><ArrowUp size={12} /></button><button className="db-bbtn" aria-label="Move down" onClick={() => ui.move(b.id, 1)}><ArrowDown size={12} /></button>
        <button className="db-bbtn" aria-label="Delete block" onClick={() => ui.del(b.id)}><X size={12} /></button></span>
    </div>
    {(d.slots || []).map(s => s === "else" && !b.hasElse ? null : <div key={s}>{s === "else" && <div className="db-belse">else</div>}<BList list={b[s]} path={`${b.id}.${s}`} prog={prog} ui={ui} nested /></div>)}
  </div>;
}

function BList({ list, path, prog, ui, nested }) {
  const [over, setOver] = useState(false);
  const drop = e => { e.preventDefault(); e.stopPropagation(); setOver(false); const L = e.currentTarget; const kids = [...L.children].filter(c => c.classList.contains("db-blk")); let idx = kids.length;
    for (let i = 0; i < kids.length; i++) { const r = kids[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { idx = i; break; } } ui.drop(path, idx); };
  return <div className={"db-blist" + (nested ? " nested" : "") + (ui.focus === path ? " focus" : "") + (over ? " over" : "")}
    onClick={e => { if (e.target.closest("input,select,button,label")) return; if (e.target.closest(".db-blist") !== e.currentTarget) return; ui.setFocus(path); }}
    onDragOver={e => { if (e.target.closest(".db-blist") !== e.currentTarget) return; e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { if (e.target.closest(".db-blist") !== e.currentTarget) return; drop(e); }}>
    {list.map(b => <Block key={b.id} b={b} prog={prog} ui={ui} />)}
    <div className="db-bdrop">{list.length ? "" : "drop or click a block in the palette"}</div>
  </div>;
}

export default function BlocksEditor({ prog, onChange, notify }) {
  const [focus, setFocus] = useState("loop"); const [nv, setNv] = useState(""); const drag = { current: null };
  const dragRef = useState(() => ({ current: null }))[0];
  const change = (re = true) => onChange(re);
  const ui = { focus, setFocus, drag: dragRef, change,
    del: id => { const p = findParent(prog, id); if (p) { p.list.splice(p.i, 1); change(); } },
    move: (id, d) => { const p = findParent(prog, id); if (!p) return; const j = p.i + d; if (j < 0 || j >= p.list.length) return; const [x] = p.list.splice(p.i, 1); p.list.splice(j, 0, x); change(); },
    drop: (path, idx) => { const target = findList(prog, path); const D = dragRef.current; dragRef.current = null; if (!target || !D) return;
      if (D.type) target.splice(idx, 0, mkBlock(D.type));
      else { const par = findParent(prog, D.id); if (!par) return; const blk = par.list[par.i];
        if (path.includes(".") && containsId(blk, path.split(".")[0])) { notify && notify("A block can't go inside itself.", "info", 1800); return; }
        par.list.splice(par.i, 1); if (par.list === target && par.i < idx) idx--; target.splice(idx, 0, blk); }
      setFocus(path); change(); } };
  const addVar = () => { const n = nv.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) { notify && notify("Variable names start with a letter and use letters, digits and _ only (C++ rules).", "warn", 3000); return; }
    if (CPP_TYPES.has(n) || JS_KEYWORDS.has(n) || ENV_NAMES.includes(n)) { notify && notify(`"${n}" is a reserved word.`, "warn", 2400); return; }
    prog.vars ||= []; if (!prog.vars.includes(n)) prog.vars.push(n); setNv(""); change(); };
  return <div className="db-blocks">
    <div className="db-palette" aria-label="Block palette">{Object.entries(CATS).map(([k, c]) => <div key={k} className="db-pcat"><h5 style={{ color: c.c }}>{c.l}</h5>
      {Object.entries(BLOCKS).filter(([, d]) => d.cat === k).map(([t, d]) => <button key={t} className="db-pblk" style={{ "--bc": c.c }} draggable
        onDragStart={e => { dragRef.current = { type: t }; e.dataTransfer.setData("text/plain", t); e.dataTransfer.effectAllowed = "copy"; }}
        onClick={() => { (findList(prog, focus) || prog.loop).push(mkBlock(t)); change(); }}>{d.label.replace(/\[(\w+)\]/g, "…")}</button>)}
      {k === "vars" && <><div className="db-newvar"><input placeholder="new variable" aria-label="New variable name" maxLength={20} value={nv} onChange={e => setNv(e.target.value)} onKeyDown={e => e.key === "Enter" && addVar()} /><button className="db-btn sm" onClick={addVar}>Add</button></div>
        <div className="db-varlist">{(prog.vars || []).map(v => <span key={v} className="db-chip">{v}</span>)}</div></>}
    </div>)}</div>
    <div className="db-ws">
      <div className="db-bsec"><div className="db-bsech"><b>setup()</b> runs once at power-on</div><BList list={prog.setup} path="setup" prog={prog} ui={ui} /></div>
      <div className="db-bsec"><div className="db-bsech"><b>loop()</b> repeats forever</div><BList list={prog.loop} path="loop" prog={prog} ui={ui} /></div>
    </div>
  </div>;
}
