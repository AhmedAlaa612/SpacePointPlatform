/* The ESP32 micro's mechanical phase (ported from dmicro.js): the PCB from the PCB phase is the airframe; motors press
   into holders at the arm tips, leads are soldered to the square + pads, the 1S pack hangs underneath for balance,
   props A/B go on last, then the preflight. Pure functions of the assembly state m (microFresh()). */
import { EXP_DIR } from "../quad.js";
export const UCORN = { M1: [1, 1], M2: [1, -1], M3: [-1, 1], M4: [-1, -1] };
export function microFresh() { return { inspected: false, motors: {}, leads: {}, bat: false, batY: 6, strap: false, props: {}, pre: {} }; }
export function uCG(m) { const items = [["PCB frame + parts", 9, 0, 0], ["Four 716 motors", 4 * 3.1, 0, 0], ["1S 300 mAh", m.bat ? 8.2 : 0, 0, m.batY], ["Props", 4 * 0.4, 0, 0]], M = items.reduce((a, i) => a + i[1], 0);
  return { items, M, y: items.reduce((a, i) => a + i[1] * i[3], 0) / M }; }
export const USTEPS = [
  { id: "inspect", n: 1, t: "Inspect your PCB frame", d: "This is the board you designed, as JLCPCB would make it. Click it and check the arms: no cracks at the arm roots, no solder bridges at the MOSFETs.", done: m => m.inspected },
  { id: "motors", n: 2, t: "Press the motors into the arm holders", d: "Props in, Betaflight Quad X: M1 (rear right) and M4 (front left) turn clockwise, M2 and M3 counter-clockwise. CW motors have red/blue leads, CCW motors white/black.", done: m => Object.keys(UCORN).every(k => m.motors[k] === EXP_DIR[k]) },
  { id: "leads", n: 3, t: "Solder the motor leads", d: "The + pad is the square one. Red (CW) or white (CCW) goes to +. The wrong way round, the motor turns backwards: exactly what the bench motor test showed you.", done: m => Object.keys(UCORN).every(k => m.leads[k] === "+") },
  { id: "bat", n: 4, t: "Battery under the frame · balance", d: "The 1S pack hangs under the board on a strap. Slide it until the centre of gravity is within 1.5 mm of the motor centre.", done: m => m.bat && m.strap && Math.abs(uCG(m).y) <= 1.5 },
  { id: "props", n: 5, t: "Propellers A and B", d: "46 mm props. Type A for clockwise motors, type B for counter-clockwise, each pushing air down. Only after the motor test.", done: m => Object.keys(UCORN).every(k => m.props[k] === EXP_DIR[k]) },
  { id: "pre", n: 6, t: "Preflight", d: "The last look before the first hover.", done: m => ["arms", "holders", "bat", "fs"].every(k => m.pre[k]) },
];
export const UPRE = [["arms", "Arms straight, no cracks at the roots"], ["holders", "Motors seated, bells spin freely"], ["bat", "Battery strapped, lead away from the props"], ["fs", "Failsafe tested: transmitter off → motors stop (props off)"]];
export const uCur = m => USTEPS.find(s => !s.done(m)) || USTEPS[USTEPS.length - 1];
/* one action → { m, msgs, penalties }; a = {type:"inspect"} | {type:"corner", k, sel, lead} | {type:"bat"} | {type:"strap"} | {type:"batY", v} | {type:"pre", k, v} */
export function microAct(m0, a) { const m = JSON.parse(JSON.stringify(m0 || microFresh())), cur = uCur(m0 || microFresh()), out = { m, msgs: [], penalties: [] }; const msg = (t, k = "info", ms = 3200) => out.msgs.push({ t, k, ms });
  if (a.type === "inspect") { if (!m.inspected) { m.inspected = true; msg("Board inspected: arms intact, no bridges.", "ok", 2200); } }
  if (a.type === "corner") { const k = a.k;
    if (cur.id === "motors") { const t = a.sel || "CW"; m.motors[k] = t; if (t !== EXP_DIR[k]) { msg(`${k} must turn ${EXP_DIR[k]} (props in). That motor would fight the others.`, "warn", 3600); out.penalties.push({ p: 5, why: `Wrong motor type at ${k}` }); } }
    else if (cur.id === "leads") { m.leads[k] = a.lead || "+"; if (m.leads[k] !== "+") msg(`${k}: the ${m.motors[k] === "CW" ? "red" : "white"} lead belongs on the square + pad. It would spin backwards.`, "warn", 3600); }
    else if (cur.id === "props") { const t = a.sel || "CW"; m.props[k] = t; if (t !== EXP_DIR[k]) msg(`${k} needs a ${EXP_DIR[k] === "CW" ? "type A (CW)" : "type B (CCW)"} prop.`, "warn", 3200); } }
  if (a.type === "bat") m.bat = true; if (a.type === "strap" && m.bat) m.strap = true; if (a.type === "batY") m.batY = a.v; if (a.type === "pre") m.pre[a.k] = a.v;
  return out; }
