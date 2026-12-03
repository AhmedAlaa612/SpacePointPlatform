/* I²C / SPI bus monitor model (ported from learncore/lc_bus.js). The runner reports each transaction
   ({bus:"i2c", dev, addr, ok, w:[bytes], r:[bytes], say} or {bus:"spi", dev, ok, mosi, miso, say}); BusLog groups repeats,
   and i2cWave / spiWave turn one transaction into SVG paths and labels for <BusMonitor/>. */
export const hx = b => "0x" + (b & 255).toString(16).toUpperCase().padStart(2, "0");
const hx2 = b => (b & 255).toString(16).toUpperCase().padStart(2, "0");

export class BusLog {
  constructor() { this.list = []; this.n = 0; this.t0 = performance.now(); }
  add(tx) { const now = performance.now(); tx = { ...tx, t: now }; this.n++;
    const key = tx.bus + "|" + tx.dev + "|" + (tx.addr ?? "") + "|" + (tx.w || tx.mosi || []).slice(0, 1).join(",") + "|" + tx.ok, last = this.list[this.list.length - 1];
    if (last && last.key === key && now - last.t < 150) Object.assign(last, tx, { key, rep: (last.rep || 1) + 1 });
    else { tx.key = key; tx.id = this.n; this.list.push(tx); if (this.list.length > 120) this.list.splice(0, this.list.length - 120); } }
  clear() { this.list = []; }
}
export function busBytes(t) { if (t.bus === "i2c") { let s = t.addr !== undefined ? hx(t.addr) : ""; if (t.w && t.w.length) s += ` W ${t.w.map(hx2).join(" ")}`; if (!t.ok) return s + " ?";
    if (t.r && t.r.length) s += ` R ${t.r.slice(0, 6).map(hx2).join(" ")}${t.r.length > 6 ? ` +${t.r.length - 6}` : ""}`; else if (!(t.w && t.w.length)) s += " W"; return s; }
  const m = t.mosi || [], i = t.miso || []; return `→ ${m.slice(0, 6).map(hx2).join(" ")}${m.length > 6 ? " …" : ""}  ← ${i.slice(0, 6).map(hx2).join(" ")}${i.length > 6 ? " …" : ""}`; }

/* I²C timing diagram: { vb:[x,y,w,h], W, H, paths:[{c,d}], texts:[{c,x,y,t,a}] } */
export function i2cWave(t) {
  const C = [], bits = (b, who, lab) => { for (let i = 7; i >= 0; i--) C.push({ k: "b", v: (b >> i) & 1, who, lab: i === 7 ? lab : null }); }, ack = (v, who) => C.push({ k: "a", v, who });
  C.push({ k: "S" }); bits((t.addr << 1) | 0, "c", `${hx(t.addr)} W`);
  if (!t.ok) { ack(1, "none"); C.push({ k: "P" }); }
  else { ack(0, "d"); const W = t.w || []; W.forEach(b => { bits(b, "c", hx(b)); ack(0, "d"); });
    const R = t.r || []; if (R.length) { C.push({ k: "Sr" }); bits((t.addr << 1) | 1, "c", `${hx(t.addr)} R`); ack(0, "d"); R.slice(0, 4).forEach((b, i) => { bits(b, "d", hx(b)); ack(i === R.length - 1 ? 1 : 0, "c"); }); if (R.length > 4) C.push({ k: "more", n: R.length - 4 }); }
    C.push({ k: "P" }); }
  const bw = 11, ew = 16, x0 = 44; let x = x0; const cells = C.map(c => { const w = c.k === "b" || c.k === "a" ? bw : c.k === "more" ? 44 : ew; const o = { ...c, x, w }; x += w; return o; }); const W = x + 10;
  const Hc = 18, Lc = 32, Hd = 52, Ld = 66; let scl = `M6 ${Hc} H${x0}`, sda = `M6 ${Hd} H${x0}`; const paths = [], texts = []; let lv = 1;
  for (const c of cells) { const m = c.x + c.w / 2;
    if (c.k === "S") { scl += ` H${c.x + c.w}`; sda += ` H${m} V${Ld} H${c.x + c.w}`; scl += ` V${Lc}`; lv = 0; texts.push({ c: "bl", x: m, y: Ld + 14, t: "S", a: "middle" }); }
    else if (c.k === "Sr") { scl += ` H${c.x + c.w * 0.25} V${Hc} H${c.x + c.w} V${Lc}`; sda += ` V${Hd} H${m} V${Ld} H${c.x + c.w}`; lv = 0; texts.push({ c: "bl", x: m, y: Ld + 14, t: "Sr", a: "middle" }); }
    else if (c.k === "P") { scl += ` H${c.x + c.w * 0.35} V${Hc} H${c.x + c.w} H${W - 4}`; sda += ` V${Ld} H${m} V${Hd} H${W - 4}`; texts.push({ c: "bl", x: m, y: Ld + 14, t: "P", a: "middle" }); }
    else if (c.k === "more") { scl += ` H${c.x + c.w}`; sda += ` H${c.x + c.w}`; texts.push({ c: "bl", x: m, y: (Hd + Ld) / 2 + 4, t: `+${c.n} B`, a: "middle" }); }
    else { const y = c.v ? Hd : Ld; sda += ` H${c.x} V${y} H${c.x + c.w}`; lv = c.v; paths.push({ c: "bo " + c.who, d: `M${c.x} ${y} H${c.x + c.w}` });
      scl += ` H${c.x + c.w * 0.3} V${Hc} H${c.x + c.w * 0.8} V${Lc} H${c.x + c.w}`;
      if (c.k === "a") texts.push({ c: "bl " + (c.v ? "nk" : "ak"), x: m, y: Ld + 14, t: c.v ? "N" : "A", a: "middle" });
      if (c.lab) { paths.push({ c: "bbr", d: `M${c.x + 1} 10 V6 H${c.x + 8 * bw - 1} V10` }); texts.push({ c: "blb", x: c.x + 4 * bw, y: 4, t: c.lab, a: "middle" }); } } }
  return { vb: [0, -6, W, Ld + 24], W, H: Ld + 30, paths: [{ c: "bw scl", d: scl }, { c: "bw", d: sda }, ...paths], texts: [{ c: "bn", x: 4, y: Hc + 9, t: "SCL" }, { c: "bn", x: 4, y: Hd + 9, t: "SDA" }, ...texts],
    legend: ["ESP32 drives SDA", "the device drives SDA", "A = ACK, N = NACK (after the last byte it wants, the ESP32 answers N)", "SDA changes while SCL is low and is read while SCL is high"] }; }

/* SPI timing diagram (mode 0) */
export function spiWave(t) { const M = (t.mosi || []).slice(0, 5), I = (t.miso || []).slice(0, 5), n = Math.max(M.length, I.length), bw = 10, x0 = 48, gap = 6;
  const W = x0 + 10 + n * (8 * bw + gap) + 20, R = { cs: [10, 22], sck: [34, 46], mo: [66, 78], mi: [90, 102] };
  let cs = `M6 ${R.cs[0]} H${x0 - 6} V${R.cs[1]}`, sck = `M6 ${R.sck[1]} H${x0}`, mo = `M6 ${R.mo[0]} H${x0}`, mi = `M6 ${R.mi[0]} H${x0}`; const texts = []; let x = x0;
  for (let k = 0; k < n; k++) { const mb = M[k] ?? 0xFF, ib = I[k] ?? 0xFF; texts.push({ c: "blb", x: x + 4 * bw, y: R.mo[0] - 4, t: hx(mb), a: "middle" }, { c: "blb d", x: x + 4 * bw, y: R.mi[1] + 11, t: hx(ib), a: "middle" });
    for (let i = 7; i >= 0; i--) { const a = (mb >> i) & 1, b = (ib >> i) & 1; mo += ` H${x} V${a ? R.mo[0] : R.mo[1]} H${x + bw}`; mi += ` H${x} V${b ? R.mi[0] : R.mi[1]} H${x + bw}`; sck += ` H${x + bw * 0.5} V${R.sck[0]} H${x + bw} V${R.sck[1]}`; x += bw; }
    x += gap; sck += ` H${x}`; mo += ` H${x}`; mi += ` H${x}`; }
  cs += ` H${x + 4} V${R.cs[0]} H${W - 4}`; sck += ` H${W - 4}`; mo += ` H${W - 4}`; mi += ` H${W - 4}`;
  const more = Math.max((t.mosi || []).length, (t.miso || []).length) - n; if (more > 0) texts.push({ c: "bl", x: x + 8, y: R.mo[1], t: `+${more} bytes` });
  return { vb: [0, 0, W, 118], W, H: 118, paths: [{ c: "bw", d: cs }, { c: "bw scl", d: sck }, { c: "bw c", d: mo }, { c: "bw d", d: mi }],
    texts: [{ c: "bn", x: 4, y: R.cs[0] + 9, t: "CS" }, { c: "bn", x: 4, y: R.sck[0] + 9, t: "SCK" }, { c: "bn", x: 4, y: R.mo[0] + 9, t: "MOSI" }, { c: "bn", x: 4, y: R.mi[0] + 9, t: "MISO" }, ...texts],
    legend: ["MOSI: ESP32 → card", "MISO: card → ESP32", "CS low selects the card · one bit per clock"] }; }
