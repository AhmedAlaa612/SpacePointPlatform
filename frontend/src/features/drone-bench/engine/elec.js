/* Phase 1 · Electrical (CrazyF411 AIO report build): the bench layout, the circuit model, the multimeter, the
   seven missions of Task 10, the fault hunt and every bench action. Ported from delec.js.
   Pure: functions take the bench state `e` and return new data; nothing here touches the DOM. */
import { EXP_DIR } from "./quad.js";

export const ES = 4, ESA = 6;                  // bench units per mm; the AIO is drawn larger so its pads are easy to hit
export const POSN = { RR: "rear right", FR: "front right", RL: "rear left", FL: "front left" };
export const OUT_POS = { M1: "RR", M2: "FR", M3: "RL", M4: "FL" };
export const EL = { aio: [700, 24, 420] };
export const LEADS = {
  xt: { label: "BATTERY XT30", type: "xt30", sock: [700, 740, 0], pins: { "+": [672, 600], "-": [728, 600] }, cols: { "+": "#d0262f", "-": "#1c1d21" } },
  l1: { label: "M1", type: "mt30", sock: [1030, 660, -0.8], pins: { A: [850, 590], B: [878, 576], C: [906, 562] } },
  l2: { label: "M2", type: "mt30", sock: [1030, 185, -2.3], pins: { A: [850, 250], B: [878, 264], C: [906, 278] } },
  l3: { label: "M3", type: "mt30", sock: [370, 660, 0.8], pins: { A: [550, 590], B: [522, 576], C: [494, 562] } },
  l4: { label: "M4", type: "mt30", sock: [370, 185, 2.3], pins: { A: [550, 250], B: [522, 264], C: [494, 278] } },
  cam: { label: "CAMERA 5V", type: "jst", sock: [385, 430, 1.57], pins: { "+": [520, 410], "-": [520, 450] }, cols: { "+": "#d0262f", "-": "#1c1d21" } },
};
export const MOTORS = { FR: { pos: [1205, 95], label: "M2" }, RR: { pos: [1205, 770], label: "M1" }, RL: { pos: [195, 770], label: "M3" }, FL: { pos: [195, 95], label: "M4" } };
export const PLUGS = {
  bat: { type: "xt30", home: [700, 858], from: [700, 905], contacts: ["bat.+", "bat.-"], label: "Battery XT30" },
  ssOut: { type: "xt30", home: [905, 812], from: [952, 872], contacts: ["ssO.+", "ssO.-"], label: "Stopper OUT" },
  camp: { type: "jst", home: [300, 430], from: [215, 430], contacts: ["camp.+", "camp.-"], label: "Camera plug" },
};
for (const [k, m] of Object.entries(MOTORS)) PLUGS[k] = { type: "mt30", home: [m.pos[0] + (m.pos[0] > 700 ? -120 : 120), m.pos[1] + (m.pos[1] > 400 ? -70 : 70)], from: m.pos, contacts: [k + ".A", k + ".B", k + ".C"], label: `Motor ${m.label} plug`, motor: k };
export const SOCKS = { xt: { type: "xt30", pos: LEADS.xt.sock, contacts: ["xt.+", "xt.-"], label: "BATTERY XT30" }, ssIn: { type: "xt30", pos: [1018, 900, 0], contacts: ["ssI.+", "ssI.-"], label: "Stopper IN" },
  cam: { type: "jst", pos: LEADS.cam.sock, contacts: ["cam.+", "cam.-"], label: "CAMERA 5V" } };
for (const k of ["l1", "l2", "l3", "l4"]) SOCKS[k] = { type: "mt30", pos: LEADS[k].sock, contacts: ["A", "B", "C"].map(p => k + "." + p), label: LEADS[k].label };
export const PARTS_INFO = {
  aio: { n: "Happymodel CrazyF411 ELRS AIO 20A", d: "Flight controller (STM32F411, ICM42688P/BMI270 gyro), four 20 A ESCs (Bluejay), ELRS 2.4 GHz receiver and a 5 V 1.5 A BEC on one 32 × 28 mm board. 2–4S input, 25.5 × 25.5 mm M2 mounting." },
  bat: { n: "3S 450 mAh LiPo", d: "11.1 V nominal, 12.6 V full. About 45 × 24 × 21 mm, 41 g. XT30 lead. Charge only on a balance charger under supervision." },
  motor: { n: "EMAX ECO Micro 1404 3700KV", d: "8.6 g brushless motor, 9 × 9 mm M2 pattern, three phase wires in one keyed MT30 plug. Swapping any two phases reverses it." },
  cam: { n: "ESP32-CAM (OV2640)", d: "Camera, processor and Wi-Fi on one board. Needs regulated 5 V from the CAMERA 5V plug. Never battery voltage." },
  ss: { n: "Smoke stopper", d: "A current-limiting bulb in series with the battery for the first power-up. If there is a short or reversed lead, the bulb lights up instead of the board burning." },
  xt: { n: "BATTERY XT30 lead", d: "Red to VBAT (+), black to GND (−). Connected last, under supervision." },
  lead: { n: "Motor lead (MT30)", d: "Three phase wires from one motor output to a keyed MT30 socket. The order of the three wires only sets the spin direction." },
  camlead: { n: "CAMERA 5V lead", d: "Red to the 5 V BEC pad, black to G. Measure about 5.0 V here before plugging in the camera." },
};
export const WIRE_COLORS = [["red", "#e5484d", "Red · +"], ["black", "#30343c", "Black · −"], ["yellow", "#f5c518", "Yellow · phase"], ["blue", "#3b82f6", "Blue · phase"], ["white", "#e3e6ec", "White · phase"]];
export const WIRE_HEX = Object.fromEntries(WIRE_COLORS.map(c => [c[0], c[1]]));
/* every solderable point and its label (AIO pads are added by the 3D view from the board model, so they are listed here too) */
const AIO_PAD_NAMES = ["VBAT", "GND", "5V", "G5", ...["M1", "M2", "M3", "M4"].flatMap(m => ["A", "B", "C"].map(p => m + p))];
export const pinLabel = id => { const [c, p] = id.split("."); if (c === "aio") return `AIO ${p}`; const L = LEADS[c]; return L ? `${L.label} ${p}` : id; };
export const ALL_PINS = [...AIO_PAD_NAMES.map(p => "aio." + p), ...Object.entries(LEADS).flatMap(([id, L]) => Object.keys(L.pins).map(p => `${id}.${p}`))];

export function elecFresh() { return { wires: [], mates: {}, color: "red", tool: "wire", mission: "id", completed: {}, burnt: {}, meas: [], idDone: {}, propsOff: false, obs: {}, faults: [],
  approved: false, camSeen: false, probe: {}, meter: "v", rev: { M1: false, M2: false, M3: false, M4: false } }; }

/* ---------- the circuit: union-find over wires and mated plugs ---------- */
export function nets(e) { const par = {}; const f = x => { par[x] ??= x; while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }; const u = (a, b) => { par[f(a)] = f(b); };
  for (const w of e.wires) u(w.a, w.b);
  for (const [pid, sid] of Object.entries(e.mates)) { const P = PLUGS[pid], S = SOCKS[sid]; P.contacts.forEach((c, i) => u(c, S.contacts[i])); }
  u("aio.GND", "aio.G5"); u("ssI.-", "ssO.-"); return f; }

export function simulate(e) { const N = nets(e); const s = { N, burntNow: [], lamp: 0, powered: false, via: null, v: {}, cam: "off", motors: {}, short: false, reversed: false };
  if (!e.mates.bat) return s; const viaSS = e.mates.bat === "ssIn"; const sp = viaSS ? (e.mates.ssOut ? N("ssO.+") : null) : N("bat.+"), sn = N("bat.-"); s.via = viaSS ? "ss" : "direct";
  if (viaSS && !e.mates.ssOut) return s; const VB = N("aio.VBAT"), GN = N("aio.GND");
  if (sp === sn) { s.short = true; if (viaSS) s.lamp = 1; else s.burntNow.push("bat"); return s; }
  if (VB === sn && GN === sp) { s.reversed = true; if (viaSS) s.lamp = 1; else if (!e.burnt.aio) s.burntNow.push("aio"); return s; }
  if (e.burnt.aio) { s.lamp = viaSS ? 0.15 : 0; return s; }
  if (VB === sp && GN === sn) { s.powered = true; s.lamp = viaSS ? 0.12 : 0; s.v[sp] = viaSS ? 12.05 : 12.2; s.v[sn] = 0; s.v[N("aio.5V")] = 5.02; } else if (VB === sp || GN === sn) s.half = true;
  if (e.mates.camp && s.powered) { const cp = N("camp.+"), cn = N("camp.-");
    if (cp === N("aio.5V") && cn === GN) s.cam = e.burnt.cam ? "dead" : "ok";
    else if (cp === sp || cn === sp || (cp === GN && cn === N("aio.5V"))) { s.cam = "dead"; if (!e.burnt.cam) s.burntNow.push("cam"); } }
  for (const out of ["M1", "M2", "M3", "M4"]) { const pads = ["A", "B", "C"].map(p => N(`aio.${out}${p}`));
    for (const k of Object.keys(MOTORS)) { const idx = ["A", "B", "C"].map(p => pads.indexOf(N(`${k}.${p}`))); const hit = idx.filter(i => i >= 0).length; if (!hit) continue;
      const full = hit === 3 && new Set(idx).size === 3; let dir = null;
      if (full) { const inv = (idx[0] > idx[1]) + (idx[0] > idx[2]) + (idx[1] > idx[2]); dir = inv % 2 === 0 ? "CW" : "CCW"; if (e.rev[out]) dir = dir === "CW" ? "CCW" : "CW"; }
      (s.motors[out] ||= []).push({ motor: k, full, dir, hit }); } }
  return s; }

/* the DMM-17: volts with power, continuity and shorts without */
export function measure(e, s) { const p = e.probe || {}; if (!p.r || !p.b) return null; const N = s.N, a = N(p.r), b = N(p.b);
  if (e.meter === "c") { if (s.powered || s.lamp) return { txt: "LIVE", unit: "Ω", warn: "Ohms mode on a powered circuit: unplug the battery first.", v: NaN };
    if (a === b) return { txt: "0.1", unit: "Ω", beep: true, v: 0.1 };
    const motorOf = n => Object.keys(MOTORS).filter(k => ["A", "B", "C"].some(q => N(`${k}.${q}`) === n)); const ma = motorOf(a), mb = motorOf(b);
    if (ma.some(k => mb.includes(k))) return { txt: "0.4", unit: "Ω", beep: true, v: 0.4 };
    const VB = N("aio.VBAT"), GN = N("aio.GND"); if ((a === VB && b === GN) || (a === GN && b === VB)) return { txt: "OL", unit: "MΩ", v: Infinity, note: "The input capacitor charges, then the reading climbs to OL: no short." };
    return { txt: "OL", unit: "MΩ", v: Infinity }; }
  const va = s.v[a], vb = s.v[b]; if (va === undefined || vb === undefined) return { txt: "0.00", unit: "V⎓", v: 0 }; const v = va - vb; return { txt: v.toFixed(2), unit: "V⎓", v }; }

/* ---------- missions ---------- */
const same = (s, a, b) => s.N(a) === s.N(b);
const leadOK = (s, id, pads) => { const ps = Object.keys(LEADS[id].pins); return ps.every(p => pads.includes(s.N(`${id}.${p}`))) && new Set(ps.map(p => s.N(`${id}.${p}`))).size === ps.length; };
const measured = (e, test) => e.meas.some(test);
export const OPEN = 1e9;   // an "OL" reading in the measurement log
export const EMISSIONS = [
  { id: "id", n: 1, title: "Know the electronics", short: "Table 25 · what each part does", brief: "Before anything is soldered, find each component on the bench. Use the Hand tool and click the part the notebook asks for.",
    steps: [["bat", "the 3S LiPo battery"], ["aio", "the CrazyF411 AIO (flight controller + 4 ESCs + receiver)"], ["motor", "a 1404 brushless motor"], ["cam", "the ESP32-CAM"], ["ss", "the smoke stopper"], ["xt", "the BATTERY XT30 lead"], ["lead", "a motor lead with its MT30 socket"]]
      .map(([k, l]) => ({ id: "id_" + k, t: `Find ${l}`, ref: "Table 25", d: PARTS_INFO[k]?.d || "", done: (s, e) => !!e.idDone[k] })) },
  { id: "harness", n: 2, title: "Prepare the harness", short: "Table 27 · instructor stage", brief: "Solder the prepared leads to the AIO pads. In class this is done by the instructor before the lesson; here you practise it safely. Red always goes to +, black to −.",
    steps: [{ id: "h_xt", t: "BATTERY XT30: red to VBAT, black to GND", ref: "Table 27", d: "Solder the XT30 lead’s red wire to the + (VBAT) pad and the black wire to the − (GND) pad at the back of the board.", done: s => same(s, "xt.+", "aio.VBAT") && same(s, "xt.-", "aio.GND") && !same(s, "aio.VBAT", "aio.GND") },
      ...["M1", "M2", "M3", "M4"].map((m, i) => ({ id: "h_" + m, t: `${m} lead: three wires to the ${m} pads`, ref: "Table 27", d: `The three wires of lead ${m} go to the three ${m} pads (${POSN[OUT_POS[m]]} corner). Their order only decides which way the motor spins, which you fix later in software.`,
        done: s => leadOK(s, "l" + (i + 1), ["A", "B", "C"].map(p => s.N(`aio.${m}${p}`))) })),
      { id: "h_cam", t: "CAMERA 5V: red to 5V, black to G", ref: "Table 27", d: "The camera lead goes to the regulated 5 V BEC pads on the left edge, never to VBAT.", done: s => same(s, "cam.+", "aio.5V") && same(s, "cam.-", "aio.G5") }] },
  { id: "check", n: 3, title: "Check before power", short: "Continuity and short check", brief: "With no battery connected, use the meter in Ω · ))) mode. Probe with the Probe tool: first click is the red probe, second the black.",
    steps: [{ id: "c_short", t: "No short: XT30 + to − reads OL", ref: "Table 27", d: "Red probe on the XT30 lead +, black on −. A beep means a short circuit: do not connect a battery.", done: (s, e) => measured(e, m => m.mode === "c" && [m.r, m.b].sort().join() === "xt.+,xt.-" && m.v >= OPEN) },
      { id: "c_cont", t: "Continuity: each motor lead reaches its pads", ref: "Table 27", d: "Probe a motor lead end and the AIO pad it is soldered to. A beep confirms the joint.",
        done: (s, e) => ["l1", "l2", "l3", "l4"].every(l => measured(e, m => m.mode === "c" && m.v < 1 && [m.r, m.b].some(x => x.startsWith(l + ".")) && [m.r, m.b].some(x => x.startsWith("aio.M")))) },
      { id: "c_vb", t: "Continuity: XT30 + to the VBAT pad", ref: "Table 27", d: "One beep from the lead to the pad shows the battery joint is good.", done: (s, e) => measured(e, m => m.mode === "c" && m.v < 1 && [m.r, m.b].sort().join() === "aio.VBAT,xt.+") }] },
  { id: "power", n: 4, title: "First power-up", short: "Through the smoke stopper", brief: "Connect the battery to the smoke stopper IN, and the stopper OUT to the BATTERY XT30 lead. If the bulb lights brightly, unplug at once.",
    steps: [{ id: "p_ss", t: "Battery → smoke stopper → BATTERY XT30", ref: "Table 27 · 5", d: "Pick the battery’s XT30 plug, then the stopper’s IN socket. Then the stopper OUT plug and the harness BATTERY XT30 socket.", done: (s, e) => e.mates.bat === "ssIn" && e.mates.ssOut === "xt" },
      { id: "p_vb", t: "Measure VBAT at the pads: 11.1–12.6 V", ref: "Table 27", d: "Volts mode. Red probe on the VBAT pad (or XT30 +), black on GND.", done: (s, e) => measured(e, m => m.mode === "v" && m.v > 11 && m.v < 12.7) },
      { id: "p_5v", t: "Measure CAMERA 5V: about 5.0 V", ref: "Table 27 · 5", d: "Red on the CAMERA 5V lead +, black on −, before the camera is connected.", done: (s, e) => measured(e, m => m.mode === "v" && Math.abs(m.v - 5) < 0.25 && [m.r, m.b].includes("cam.+")) },
      { id: "p_off", t: "Disconnect the battery and record the result", ref: "Table 27 · 7", d: "Unplug the battery. The prepared module is released to students only after this inspection.", done: (s, e) => !!e.approved }] },
  { id: "plugs", n: 5, title: "Six student plug connections", short: "Table 29", brief: "Battery disconnected. Match every label: motor M1 to lead M1 and so on, then the camera, and the battery last under supervision.",
    steps: [...["M1", "M2", "M3", "M4"].map((m, i) => ({ id: "s_" + m, t: `Motor ${m} → lead ${m}`, ref: "Table 29 · " + (i + 1), d: "Pick the motor’s MT30 plug, then the lead socket with the same label.", done: (s, e) => e.mates[OUT_POS[m]] === "l" + (i + 1) })),
      { id: "s_cam", t: "ESP32-CAM → CAMERA 5V", ref: "Table 29 · 5", d: "The keyed two-pin plug. Only after the 5 V output was measured.", done: (s, e) => e.mates.camp === "cam" },
      { id: "s_bat", t: "Battery XT30 last, under supervision", ref: "Table 29 · 6", d: "Smoke stopper removed now that the first power-up passed. Battery plug straight into BATTERY XT30.", done: (s, e) => e.mates.bat === "xt" && s.powered }] },
  { id: "test", n: 6, title: "Motor and camera test", short: "Instructor power and system test", brief: "Open the Motor test tab. Propellers off. Spin each output at low power, note which motor turns and which way, and correct the direction in the ESC settings (never by swapping plugs).",
    steps: [{ id: "t_props", t: "Confirm the propellers are removed", ref: "Safety 1", d: "Tick the box in the Motor test tab.", done: (s, e) => e.propsOff },
      ...["M1", "M2", "M3", "M4"].map(m => ({ id: "t_" + m, t: `${m} turns the ${POSN[OUT_POS[m]]} motor, ${EXP_DIR[m]}`, ref: "Instructor test · 5–6", d: `Only the ${POSN[OUT_POS[m]]} motor may turn, ${EXP_DIR[m] === "CW" ? "clockwise" : "counter-clockwise"} seen from above (Betaflight props in).`, done: (s, e) => !!(e.obs[m] && e.obs[m].ok) })),
      { id: "t_cam", t: "Camera image is stable", ref: "Instructor test · 7", d: "Open the camera view in the Motor test tab with the camera powered.", done: (s, e) => e.camSeen }] },
  { id: "fault", n: 7, title: "Fault hunt", short: "Find what the harness hides", brief: "A prepared module failed its inspection. Use the meter, the Inspect tab and the motor test to find each fault, then fix it the right way. Faults stay hidden until they are fixed.", steps: [] },
];
export const EFAULTS = {
  swap23: { t: "Motor plugs M2 and M3 swapped", fix: "Plugs back on matching labels: the wrong motor turned in the motor test.", apply: e => { e.mates.FR = "l3"; e.mates.RL = "l2"; }, done: e => e.mates.FR === "l2" && e.mates.RL === "l3" },
  dirM4: { t: "M4 spins the wrong way", fix: "Fixed in the ESC settings (reversed), not by swapping wires or plugs.", apply: e => { const a = e.wires.find(w => w.a === "l4.A"), b = e.wires.find(w => w.a === "l4.B"); if (a && b) { const x = a.b; a.b = b.b; b.b = x; } },
    done: (e, s) => { const m = (s.motors.M4 || []).find(x => x.full); return !!m && m.dir === EXP_DIR.M4; } },
  coldM1: { t: "Cold joint on lead M1, wire B", fix: "Resoldered: the continuity beep proves it, the motor no longer stutters.", apply: e => { e.wires = e.wires.filter(w => w.a !== "l1.B"); }, done: (e, s) => leadOK(s, "l1", ["A", "B", "C"].map(p => s.N(`aio.M1${p}`))) },
  camRev: { t: "CAMERA 5V lead reversed at the pads", fix: "Red back on 5V, black on G. The meter read −5.0 V before the camera was plugged in.", apply: e => { for (const w of e.wires) { if (w.a === "cam.+") w.b = "aio.G5"; else if (w.a === "cam.-") w.b = "aio.5V"; } }, done: (e, s) => same(s, "cam.+", "aio.5V") && same(s, "cam.-", "aio.G5") },
  bridge: { t: "Solder bridge between VBAT and GND", fix: "Bridge removed: the Ω check from XT30 + to − reads OL again.", apply: e => { e.wires.push({ a: "aio.VBAT", b: "aio.GND", color: "white", id: 999, bridge: true }); }, done: (e, s) => !same(s, "aio.VBAT", "aio.GND") },
};
export const faultDone = (f, e, s) => { try { return !!EFAULTS[f].done(e, s); } catch (x) { return false; } };
export function missionSteps(m, e, s) { if (m.id !== "fault") return m.steps;
  return e.faults.length ? e.faults.map((f, i) => { const d = faultDone(f, e, s); return { id: "f_" + f, t: d ? EFAULTS[f].t : `Fault ${i + 1}: not found yet`, ref: "Table 31", d: d ? EFAULTS[f].fix : "Symptoms first: measure, inspect, spin the motors.", done: () => d }; })
    : [{ id: "f_start", t: "Start a fault hunt", ref: "Table 31", d: "Loads a prepared harness with three hidden faults. Battery and plugs disconnected.", done: () => false }]; }
export const stepDone = (st, e, s) => { try { return !!st.done(s, e); } catch (x) { return false; } };
export const missionOf = e => EMISSIONS.find(m => m.id === e.mission) || EMISSIONS[0];

/* ---------- inspection: what a careful technician would flag ---------- */
export function inspect(e, s) { const L = [], add = (sv, t, d) => L.push({ s: sv, t, d });
  for (const w of e.wires) { const ends = [w.a, w.b]; const plus = ends.some(x => /\.\+$/.test(x) || x === "aio.VBAT" || x === "aio.5V"), minus = ends.some(x => /\.-$/.test(x) || x === "aio.GND" || x === "aio.G5"), phase = ends.some(x => /aio\.M\d|^l\d\./.test(x));
    if (plus && w.color !== "red" && !minus) add("w", `${pinLabel(w.a)} ↔ ${pinLabel(w.b)} is not red`, "Positive supply wires are red, so nobody can mistake them.");
    if (minus && w.color !== "black" && !plus) add("w", `${pinLabel(w.a)} ↔ ${pinLabel(w.b)} is not black`, "Ground wires are black.");
    if (phase && (w.color === "red" || w.color === "black")) add("w", `Motor phase wire in ${w.color}`, "Red and black mean power and ground. Use yellow, blue or white for motor phases."); }
  const N = s.N;
  if (N("aio.VBAT") === N("aio.GND")) add("e", "VBAT is joined to GND", "A dead short across the battery. Remove the bridging wire before any power.");
  if (N("aio.5V") === N("aio.VBAT")) add("e", "5V pad joined to VBAT", "Battery voltage would reach the camera and the receiver.");
  if (N("cam.+") === N("aio.VBAT")) add("e", "CAMERA 5V lead on VBAT", "Never connect 3S battery voltage to the ESP32-CAM (Safety 7).");
  if (N("cam.+") === N("aio.G5") && N("cam.-") === N("aio.5V")) add("e", "CAMERA 5V lead reversed", "Red belongs on 5V. Reversed, it destroys the camera.");
  if (N("xt.+") === N("aio.GND")) add("e", "Battery lead reversed", "Red to VBAT (+), black to GND (−).");
  for (const m of ["M1", "M2", "M3", "M4"]) { const pads = ["A", "B", "C"].map(p => N(`aio.${m}${p}`)); const leads = ["l1", "l2", "l3", "l4"].filter(l => ["A", "B", "C"].some(p => pads.includes(N(`${l}.${p}`))));
    if (leads.length > 1) add("e", `${m} pads wired to two leads`, "Each motor output has exactly one lead.");
    if (leads.length === 1 && leads[0] !== "l" + m[1]) add("w", `${m} pads go to lead ${LEADS[leads[0]].label}`, "The label on the lead must match the output, or the wrong motor will turn.");
    if (new Set(pads).size < 3) add("e", `${m} phase pads bridged`, "Two phase pads joined together short the ESC output."); }
  for (const pid in PLUGS) { const P = PLUGS[pid], so = e.mates[pid]; if (P.motor && so && LEADS[so].label !== MOTORS[P.motor].label) add("e", `Motor ${MOTORS[P.motor].label} plugged into lead ${LEADS[so].label}`, "Labels must match (Table 29). Do not swap plugs to fix a motor order."); }
  if (e.mates.bat === "xt" && !e.approved) add("w", "Battery connected without the smoke stopper", "The first power-up of a new harness goes through the smoke stopper (Safety 5).");
  if (e.mates.camp === "cam" && !e.meas.some(m => m.mode === "v" && Math.abs(m.v - 5) < 0.25)) add("w", "Camera plugged in before the 5 V check", "Measure about 5.0 V on the CAMERA 5V lead first.");
  for (const k in e.burnt) if (e.burnt[k]) add("e", `${({ aio: "The AIO", cam: "The ESP32-CAM", bat: "The battery" })[k]} is damaged`, "Replace it from the Part tab after fixing the cause.");
  return L; }

/* ---------- prepared harness and the fault hunt ---------- */
export function harnessWires() { let id = 1; const W = [], w = (a, b, c) => W.push({ a, b, color: c, id: id++ });
  w("xt.+", "aio.VBAT", "red"); w("xt.-", "aio.GND", "black"); w("cam.+", "aio.5V", "red"); w("cam.-", "aio.G5", "black");
  ["M1", "M2", "M3", "M4"].forEach((m, i) => ["A", "B", "C"].forEach((p, j) => w(`l${i + 1}.${p}`, `aio.${m}${p}`, ["yellow", "blue", "white"][j]))); return W; }
export function faultHunt(e0) { const e = { ...e0, wires: harnessWires(), burnt: {}, approved: true, mates: {}, obs: {} };
  const ids = Object.keys(EFAULTS).sort(() => Math.random() - 0.5).slice(0, 3); if (!ids.includes("swap23") && Math.random() < 0.5) ids[2] = "swap23";
  e.mates = { RR: "l1", FR: "l2", RL: "l3", FL: "l4" }; e.rev = { M1: false, M2: true, M3: true, M4: false }; for (const f of ids) EFAULTS[f].apply(e); e.faults = ids; e.mission = "fault"; return e; }

/* ---------- actions: every click on the bench, the meter or the notebook ----------
   elecAct(e, action) → { e, msgs:[{text,kind}], penalties:[[pts,why]], sound } ; then settle() applies damage. */
const clone = o => JSON.parse(JSON.stringify(o));
export function elecAct(e0, a) { let e = clone(e0); const msgs = [], penalties = [], say = (text, kind = "info") => msgs.push({ text, kind }); let sound = null;
  const s0 = simulate(e0);
  switch (a.type) {
    case "tool": e.tool = a.tool; break;
    case "color": e.color = a.color; break;
    case "mission": e.mission = a.id; break;
    case "identify": { const m = missionOf(e); if (m.id !== "id") break; const want = m.steps.find(st => !stepDone(st, e, s0)); if (!want) break; const k = want.id.slice(3);
      if (k === a.part) { e.idDone[k] = true; say(`Correct: ${PARTS_INFO[k].n}.`, "ok"); } else { penalties.push([5, "Wrong part identified"]); say(`That is the ${PARTS_INFO[a.part]?.n || a.part}. Look for ${want.t.replace("Find ", "")}. −5`, "warn"); } break; }
    case "solder": { if (e.wires.some(w => (w.a === a.a && w.b === a.b) || (w.a === a.b && w.b === a.a))) break;
      if (s0.powered || s0.lamp) { say("Never solder with the battery connected (Safety 2). Unplug it first.", "err"); penalties.push([20, "Soldered with power on"]); break; }
      e.wires.push({ a: a.a, b: a.b, color: e.color, id: e.wires.reduce((m, w) => Math.max(m, w.id), 0) + 1 }); sound = "solder"; break; }
    case "cut": e.wires = e.wires.filter(w => w.id !== a.id); break;
    case "probe": { const p = { r: e.probe?.r || null, b: e.probe?.b || null }, id = a.id;
      if (p.b === id) { p.b = null; say("Black probe lifted. Pick another pin for it."); } else if (p.r === id) { p.r = null; say("Red probe lifted. Pick a pin to place it again."); }
      else if (!p.r) p.r = id; else if (!p.b) p.b = id; else { p.r = id; p.b = null; }
      e.probe = p; if (p.r && p.b) sound = record(e, s0); break; }
    case "meter": e.meter = a.mode; if (e.probe?.r && e.probe?.b) sound = record(e, s0); break;
    case "clearProbe": e.probe = {}; break;
    case "unplug": { const was = e.mates[a.pid]; if (!was) break; delete e.mates[a.pid];
      if (a.pid === "bat" && was === "ssIn" && e.mission === "power" && EMISSIONS[3].steps.slice(0, 3).every(st => stepDone(st, e0, s0))) { e.approved = true; say("First power-up recorded. The module is approved for the student plug connections.", "ok"); } break; }
    case "mate": { const P = PLUGS[a.pid], S = SOCKS[a.sid];
      if (P.type !== S.type) { say(`A ${P.type.toUpperCase()} plug does not fit a ${S.type.toUpperCase()} socket. Do not force a plug (Safety 8).`, "warn"); break; }
      if (Object.values(e.mates).includes(a.sid)) { say(`${S.label} already has a plug in it.`, "warn"); break; }
      if (a.pid === "bat" && a.sid === "xt" && !e.approved) { say("The first power-up of a new harness goes through the smoke stopper. Plug the battery into the stopper IN.", "warn"); penalties.push([10, "Skipped the smoke stopper"]); }
      if (P.motor && LEADS[a.sid].label !== MOTORS[P.motor].label) say(`Label check: motor ${MOTORS[P.motor].label} into lead ${LEADS[a.sid].label}. They should match (Table 29).`, "warn");
      e.mates[a.pid] = a.sid; sound = "click"; break; }
    case "harness": e.wires = harnessWires(); e.burnt = {}; e.approved = true; e.mates = {}; say("Prepared harness loaded: every lead soldered and checked. Battery and plugs are not connected."); break;
    case "faultHunt": e = faultHunt(e); say("Fault hunt: three faults are hidden in this module. Find the symptoms first.", "warn"); break;
    case "reset": e = { ...elecFresh(), tool: e.tool, color: e.color }; break;
    case "propsOff": e.propsOff = a.v; break;
    case "rev": e.rev[a.out] = a.v; delete e.obs[a.out]; break;
    case "observe": { const truth = (s0.motors[a.out] || []).filter(x => x.full), real = truth.length === 1 ? truth[0] : null, saw = a.pos === "none" ? null : a.pos;
      const honest = real ? (saw === real.motor && a.dir === real.dir) : saw === null;
      if (!honest) { penalties.push([10, "Motor test observation wrong"]); say("Look again: watch which bell turns and its arrow in the 3D view. −10", "warn"); break; }
      const ok = !!real && real.motor === OUT_POS[a.out] && real.dir === EXP_DIR[a.out];
      e.obs[a.out] = { ok, posTxt: real ? `${POSN[real.motor]} · ${real.dir}${ok ? "" : real.motor !== OUT_POS[a.out] ? " · wrong motor" : " · wrong direction"}` : "nothing turned" };
      if (!ok) say(real && real.motor !== OUT_POS[a.out] ? "The wrong motor turns. Stop. Check the M labels on the plugs and the harness (Table 31)." : real ? "Wrong direction. Tick reversed for this output and test again." : "Nothing turned. Check the lead joints and the plug (Table 31).", "warn"); break; }
    case "camSeen": e.camSeen = true; break;
    case "replace": delete e.burnt[a.part]; penalties.push([50, "Replaced a damaged part"]); say("Replaced with a spare."); break;
    case "wires": e.wires = a.wires; break;
    default: break;
  }
  /* settle: anything the new circuit destroys, and the smoke stopper bulb */
  const s = simulate(e);
  for (const k of s.burntNow) { if (e.burnt[k]) continue; e.burnt[k] = true; penalties.push([150, `${k} damaged`]); sound = "bang";
    say(k === "bat" ? "Battery short circuit. Without the smoke stopper the LiPo dumps its full current into the short: heat, smoke, fire risk. −150" : k === "aio" ? "AIO destroyed. Reverse polarity without the smoke stopper. −150" : "ESP32-CAM destroyed. It needs regulated 5 V. −150", "err"); }
  const s2 = simulate(e); if (s2.lamp >= 1 && !(s0.lamp >= 1)) { say("The smoke stopper bulb is bright. Short or reversed polarity: unplug the battery and inspect. The bulb saved the board.", "warn"); sound = "warn"; }
  return { e, msgs, penalties, sound }; }
function record(e, s) { const m = measure(e, s); if (!m) return null; e.meas.push({ r: e.probe.r, b: e.probe.b, mode: e.meter || "v", v: m.v === Infinity ? OPEN : m.v, t: Date.now() });   /* OL kept as a number so it survives JSON */ if (e.meas.length > 80) e.meas.splice(0, e.meas.length - 80); return m.beep ? "beep" : null; }
