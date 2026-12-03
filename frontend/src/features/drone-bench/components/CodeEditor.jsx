/* A small C++ editor: a textarea over a highlighted copy, line numbers, Tab inserts two spaces, the error line marked. */
import { useEffect, useRef } from "react";
import { hlCpp } from "../engine/soft/highlight.js";

export function Highlight({ code, className = "" }) {
  return <pre className={"db-hl " + className} dangerouslySetInnerHTML={{ __html: hlCpp(code) + "\n" }} />;
}

export default function CodeEditor({ value, onChange, errorLine, readOnly, label = "Sketch source" }) {
  const ta = useRef(null), hi = useRef(null), gut = useRef(null);
  const n = value.split("\n").length;
  const sync = () => { const t = ta.current; if (!t) return; if (hi.current) { hi.current.scrollTop = t.scrollTop; hi.current.scrollLeft = t.scrollLeft; } if (gut.current) gut.current.scrollTop = t.scrollTop; };
  useEffect(sync, [value]);
  const key = e => { if (e.key === "Tab" && !readOnly) { e.preventDefault(); const t = ta.current, a = t.selectionStart, b = t.selectionEnd; const v = t.value.slice(0, a) + "  " + t.value.slice(b); onChange(v); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 2; }); } };
  return <div className="db-code">
    <div className="db-gutter" ref={gut} aria-hidden="true">{Array.from({ length: n }, (_, i) => <div key={i} className={errorLine === i + 1 ? "err" : ""}>{i + 1}</div>)}</div>
    <div className="db-codebox">
      <pre className="db-hl" ref={hi} aria-hidden="true" dangerouslySetInnerHTML={{ __html: hlCpp(value) + "\n" }} />
      <textarea ref={ta} value={value} readOnly={readOnly} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-label={label}
        onChange={e => onChange(e.target.value)} onScroll={sync} onKeyDown={key} />
    </div>
  </div>;
}
