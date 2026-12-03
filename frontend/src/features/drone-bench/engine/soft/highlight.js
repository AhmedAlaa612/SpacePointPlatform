/* C++ syntax highlighting for the editor and the read-only previews (ported from dsoft.js). hlCpp(src) → escaped HTML. */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HL_KW=new Set("if else for while do return break continue switch case default true false new const static void int long float double byte bool boolean char short unsigned signed String auto uint8_t uint16_t uint32_t int16_t int32_t size_t".split(" "));
export function hlCpp(src){ return esc(src).split("\n").map(line=>{ if(/^\s*#/.test(line)) return `<span class="pp">${line}</span>`;
  return line.replace(/(\/\/.*$)|(&quot;(?:[^&]|&(?!quot;))*?&quot;)|\b(0x[0-9A-Fa-f]+|\d+\.?\d*)\b|\b([A-Za-z_]\w*)\b(?=\s*\()|\b([A-Za-z_]\w*)\b/g,(m,c,s,n,f,id)=>{ if(c) return `<span class="cm">${c}</span>`; if(s) return `<span class="st">${s}</span>`; if(n) return `<span class="nu">${n}</span>`;
    if(f) return HL_KW.has(f)?`<span class="kw">${f}</span>`:`<span class="fn">${f}</span>`; if(id) return HL_KW.has(id)?`<span class="kw">${id}</span>`:/^[A-Z][A-Z0-9_]+$/.test(id)?`<span class="cn">${id}</span>`:id; return m; }); }).join("\n"); }
