/* Phase 3 · Mechanical assembly: state, the ten steps of Table 28, the centre of gravity and every assembly action.
   Ported from dmech.js. Pure: actions take a state and return { m, msgs, penalty } without touching the DOM. */
import { EXP_DIR } from "./quad.js";

export const CORNERS = { FR: { yaw: 0, label: "M2", x: 1, z: -1 }, FL: { yaw: Math.PI / 2, label: "M4", x: -1, z: -1 }, RL: { yaw: Math.PI, label: "M3", x: -1, z: 1 }, RR: { yaw: -Math.PI / 2, label: "M1", x: 1, z: 1 } };
export const POSN = { RR: "rear right", FR: "front right", RL: "rear left", FL: "front left" };
export const MASS = { frame: 42, motors: 34.4, aio: 5, battery: 41, gear: 15, mount: 18, cam: 10 };   // Task 9, Table 20/21
export const GEAR_HOLES = { Lf: [-27, -18], Lr: [-27, 18], Rf: [27, -18], Rr: [27, 18] };
const DIAG_PAIRS = [["Lf", "Rr"], ["Rf", "Lr"]];
const KEYS = Object.keys(CORNERS);

export function mechFresh() { return { inspected: {}, crack: KEYS[Math.floor(Math.random() * 4)], spare: false, flip: false, gear: { L: false, R: false }, gs: {}, gOrder: [], corners: false,
  motors: {}, mscrew: {}, bell: {}, arms: {}, ascrew: {}, diag: {}, len: {}, aio: { placed: false, rot: 0, screws: 0, adapter: false }, top: { placed: false, screws: 0 },
  plugs: {}, cam: { placed: false, screws: 0, plug: false }, bat: { placed: false, y: 0, x: 0, strap: false }, xt: false, props: {}, sel: null, pre: {}, balance: false }; }

export function finishedAirframe() { const m = mechFresh(); m.inspected = { frame: 1, FR: 1, FL: 1, RL: 1, RR: 1, gearL: 1, gearR: 1 }; m.spare = true; m.gear = { L: true, R: true };
  for (const k in GEAR_HOLES) m.gs[k] = 2; m.corners = true;
  for (const k of KEYS) { m.motors[k] = true; m.mscrew[k] = 6; m.bell[k] = true; m.arms[k] = true; m.ascrew[k] = true; m.plugs[k] = CORNERS[k].label; }
  m.diag = { a: "190.1", b: "189.9" }; m.aio = { placed: true, rot: 0, screws: 4, adapter: true }; m.top = { placed: true, screws: 4 }; m.cam = { placed: true, screws: 2, plug: true };
  m.bat = { placed: true, y: -12, x: 0, strap: true }; return m; }

/* ctx: { kit, propsOut (Betaflight "motor direction reversed"), motorTestOk } */
export const propWant = (k, ctx = {}) => { let d = EXP_DIR[CORNERS[k].label]; if (ctx.propsOut) d = d === "CW" ? "CCW" : "CW"; return d; };

export const MSTEPS = [
  { id: "inspect", n: 1, t: "Inspect the printed parts", ref: "Table 28 · 1", d: "Click every printed part: the centre frame, the four arms, the spare and both landing gears. Look for cracks, incomplete layers or warping.",
    done: m => ["frame", "FR", "FL", "RL", "RR", "gearL", "gearR"].every(k => m.inspected[k]) && m.spare },
  { id: "gear", n: 2, t: "Install the landing gear", ref: "Landing gear 1–7", d: "Turn the frame upside down (FLIP). Place both gears, start all four M2 screws, then tighten them in a diagonal pattern. Flip it back: both skids must sit evenly.",
    done: m => m.gear.L && m.gear.R && Object.keys(GEAR_HOLES).every(k => m.gs[k] === 2) && m.corners && !m.flip },
  { id: "motors", n: 3, t: "Install the motors on the arms", ref: "Motor and arm 1–3", d: "Four M2 screws per motor. They must grip the motor without reaching the copper windings. Then turn each bell by hand: it must spin freely.",
    done: m => KEYS.every(k => m.motors[k] && m.mscrew[k] === 6 && m.bell[k]) },
  { id: "arms", n: 4, t: "Install the arms in the centre frame", ref: "Motor and arm 4–6", d: "Slide each arm tongue onto its ledge, fit two M2 screws and locknuts, then measure both motor diagonals: about 190 mm.",
    done: m => KEYS.every(k => m.arms[k] && m.ascrew[k]) && m.diag.a && m.diag.b },
  { id: "aio", n: 5, t: "Install the AIO on the standoffs", ref: "Flight controller 1–4", d: "Arrow facing forward, USB port reachable, no wire over the gyro. The V2 frame’s standoffs are on a 30.5 mm pattern, so the CrazyF411 (25.5 mm) sits on its printed adapter.",
    tBL: "Install the PDB and your ESP32 FC", dBL: "Your PCB was designed on the frame’s own 30.5 mm pattern, so it needs no adapter. PDB at the bottom of the stack, nylon spacers, then the FC with the IMU’s Y arrow forward. Four M3 screws, snug.",
    done: (m, ctx) => m.aio.placed && m.aio.screws >= 4 && (m.aio.adapter || ctx.kit === "bl") },
  { id: "plugs", n: 6, t: "Connect M1, M2, M3 and M4", ref: "Table 29 · 1–4", d: "Every arm label matches its lead label. Service loop at each arm, wires inside the arm channel.",
    done: m => Object.entries(CORNERS).every(([k, c]) => m.plugs[k] === c.label) },
  { id: "cam", n: 7, t: "Install the ESP32-CAM and connect CAMERA 5V", ref: "ESP32-CAM 1–5", d: "Camera in the fixed front mount, lens in the opening, mount on the front tab outside the propeller discs. Then the keyed CAMERA 5V plug.",
    done: m => m.cam.placed && m.cam.screws >= 2 && m.cam.plug },
  { id: "bat", n: 8, t: "Battery in its holder · check the balance", ref: "Battery and CG 1–6", d: "Insert the 3S pack, strap it, then balance the airframe on two points (Balance tab). Move the pack until the CG is close to the motor-pattern centre.",
    done: (m, ctx) => m.bat.placed && m.bat.strap && cgOK(m, ctx) },
  { id: "xt", n: 9, t: "Connect the XT30 under supervision", ref: "Table 28 · 9", d: "Propellers off. Connect last, watch for heat, smell, smoke or warnings.", done: m => m.xt },
  { id: "props", n: 10, t: "Propellers, after approval", ref: "Propeller installation", d: "Only after the motor test confirmed order and direction. Two CW, two CCW, matching the Betaflight diagram, each pushing air down.",
    done: (m, ctx) => KEYS.every(k => m.props[k] === propWant(k, ctx)) },
];
export const stepTitle = (s, ctx) => (ctx.kit === "bl" && s.tBL) || s.t;
export const stepText = (s, ctx) => (ctx.kit === "bl" && s.dBL) || s.d;
export const stepDone = (s, m, ctx) => { try { return !!s.done(m, ctx); } catch (e) { return false; } };
export const curStep = (m, ctx) => MSTEPS.find(s => !stepDone(s, m, ctx)) || MSTEPS[MSTEPS.length - 1];

/* Task 9: r_CG = Σ(m·r) / Σm. Origin at the motor-pattern centre, +y forward, +z up (mm). */
export function cgCalc(m, ctx = {}) { const items = [["Centre frame + arms", MASS.frame, 0, 0, 0], ["Four 1404 motors", MASS.motors, 0, 0, 4],
    ctx.kit === "bl" ? ["PDB + ESP32 FC + 4 ESCs", 31, 0, 0, 9] : ["CrazyF411 AIO", MASS.aio, 0, 0, 8], ["Landing gear", MASS.gear, 0, 0, -27]];
  if (m.cam.placed) items.push(["Fixed-front mount", MASS.mount, 0, 52, 0], ["ESP32-CAM (OV2640)", MASS.cam, 0, 58, 0]);
  if (m.bat.placed) items.push(["3S 450 mAh battery", MASS.battery, m.bat.x, m.bat.y, -12]);
  const M = items.reduce((a, i) => a + i[1], 0); const [x, y, z] = [2, 3, 4].map(k => items.reduce((a, i) => a + i[1] * i[k], 0) / M); return { items, M, x, y, z }; }
export const cgOK = (m, ctx) => { const c = cgCalc(m, ctx); return m.bat.placed && Math.abs(c.x) <= 1 && c.y <= 7.0 && c.y >= -3; };

/* the manual's preflight list; the last two are the student's own confirmation */
export function preflight(m, ctx) { return [
  ["Arms secure, no cracks or layer separation", KEYS.every(k => m.arms[k] && m.ascrew[k]) && m.spare],
  ["Motors turn freely, no screw touches a winding", KEYS.every(k => m.bell[k] && m.mscrew[k] === 6)],
  ["Both skids secure, no rocking", !!m.corners], ["AIO secure on the standoffs, USB reachable", m.aio.screws >= 4 && m.aio.rot % 2 === 0],
  ["M1–M4 on matching labels", Object.entries(CORNERS).every(([k, c]) => m.plugs[k] === c.label)], ["CAMERA 5V seated, mount secure", m.cam.plug && m.cam.screws >= 2],
  ["Battery retained by the holder", !!m.bat.strap], ["CG close to the motor-pattern centre", cgOK(m, ctx)], ["ELRS link and failsafe tested", !!(ctx.bfBound && ctx.bfFailsafe)],
  ["Motor order, direction and propeller type confirmed", !!ctx.motorTestOk && stepDone(MSTEPS[9], m, ctx)],
  ["No loose tool, fastener or wire near a propeller", !!m.pre.clear, "clear"], ["Instructor approved the test area", !!m.pre.area, "area"]]; }

/* ---------- actions: every click on the bench or in the tray ---------- */
const clone = o => JSON.parse(JSON.stringify(o));
export function mechAct(m0, a, ctx) { const m = clone(m0), msgs = [], say = (text, kind = "info") => msgs.push({ text, kind }); let penalty = null; const cur = curStep(m0, ctx).id;
  switch (a.type) {
    case "inspect": { const k = a.part; if (k === "spare") { if (!m.inspected[m.crack]) { say("The spare is fine. Keep it until you find a damaged part."); break; }
        m.spare = true; say("Cracked arm swapped for the spare. That is why a spare is on the parts list.", "ok"); break; }
      m.inspected[k] = 1; if (k === m.crack) say(`Crack found on the ${POSN[k]} arm, near the motor pad. Replace it with the spare arm.`, "warn");
      else say(`${({ frame: "Centre frame", gearL: "Left landing gear", gearR: "Right landing gear" })[k] || POSN[k] + " arm"}: no cracks, layers complete, flat.`, "ok"); break; }
    case "gear": if (!m.flip) { say("Turn the frame upside down first (FLIP): the gear bolts in from underneath."); break; } m.gear[a.side] = true; break;
    case "gearScrew": { const k = a.hole, s = m.gs[k] || 0; if (s === 0) { m.gs[k] = 1; break; }
      if (s === 1) { if (Object.keys(GEAR_HOLES).some(h => !m.gs[h])) { say("Start all four screws before tightening any.", "warn"); penalty = [5, "Tightened before starting all screws"]; break; }
        const prev = m.gOrder[m.gOrder.length - 1]; if (prev) { const opp = DIAG_PAIRS.find(p => p.includes(prev)).find(x => x !== prev);
          if (k !== opp && m.gs[opp] !== 2) { say(`Diagonal pattern: after ${prev} tighten ${opp}, the opposite corner.`, "warn"); penalty = [5, "Gear screws not tightened diagonally"]; break; } }
        m.gs[k] = 2; m.gOrder.push(k); } break; }
    case "flip": m.flip = !m.flip; m.balance = false; break;
    case "flipBack": if (m.flip) m.flip = false; else { m.corners = true; say("Both skids touch the table evenly. No rocking.", "ok"); } break;
    case "len": m.len[a.k] = a.l; break;
    case "fitMotor": { const l = m.len[a.k]; if (!l) { say("Choose a screw length first."); break; } m.motors[a.k] = true; m.mscrew[a.k] = l; m.bell[a.k] = false;
      if (l === 4) { say("M2×4 does not even pass through the 4 mm arm: no thread engagement. Use M2×6.", "err"); penalty = [10, "Motor screws too short"]; m.motors[a.k] = false; delete m.mscrew[a.k]; }
      else if (l === 8) say("Fitted. Now turn the bell by hand and listen."); else say("Motor fitted with M2×6. Turn the bell by hand.", "ok"); break; }
    case "bell": { const k = a.k; if (!m.mscrew[k]) { say("Screw the motor down first."); break; }
      if (m.mscrew[k] > 6) { say("The bell scrapes: the screws are too long and touch the windings. Swap to M2×6.", "err"); penalty = [15, "Motor screws too long"]; break; }
      m.bell[k] = true; say(`${POSN[k]} motor turns freely.`, "ok"); break; }
    case "selectArm": m.sel = a.k; break;
    case "placeArm": if (!m.motors[a.k]) { say("Fit the motor on this arm first (step 3)."); break; } m.arms[a.k] = true; m.sel = null; break;
    case "armScrews": m.ascrew[a.k] = true; break;
    case "diag": { const opp = { FR: "RL", RL: "FR", FL: "RR", RR: "FL" }; if (opp[a.a] !== a.b) { say("Measure across the diagonal: opposite corners."); break; }
      const d = (190 + (Math.random() - 0.5) * 0.6).toFixed(1); m.diag[(a.a === "FR" || a.a === "RL") ? "a" : "b"] = d; say(`Diagonal ${POSN[a.a]} → ${POSN[a.b]}: ${d} mm (target 190).`, "ok"); break; }
    case "adapter": m.aio.adapter = true; break;
    case "rot": m.aio.rot = a.r; break;
    case "placeAio": m.aio.placed = true; m.aio.screws = 0; if (m.aio.rot !== 0) say("The arrow is not facing forward. Betaflight would need a board-alignment correction, and the USB port moves. Face it forward when you can.", "warn"); break;
    case "aioScrews": m.aio.screws = 4; break;
    case "top": m.top = { placed: true, screws: 4 }; break;
    case "plug": m.plugs[a.k] = a.l; if (a.l !== CORNERS[a.k].label) say(`Arm ${CORNERS[a.k].label} on lead ${a.l}: the labels don’t match. The wrong motor would turn.`, "warn"); break;
    case "cam": m.cam.placed = true; break; case "camScrews": m.cam.screws = 2; break; case "camPlug": m.cam.plug = true; break;
    case "bat": m.bat.placed = true; break; case "strap": m.bat.strap = true; break;
    case "batPos": m.bat[a.axis] = a.v; break; case "balance": m.balance = !m.balance; break;
    case "propsOff": m.pre.propsOff = a.v; break;
    case "xt": if (!m.pre.propsOff) { say("Confirm the propellers are off first.", "warn"); break; } m.xt = true; say("XT30 connected under supervision: no heat, smell or warning.", "ok"); break;
    case "prop": if (!ctx.motorTestOk) { say("Not approved yet: finish the motor test first (Electrical mission 6, or the Betaflight Motors tab).", "warn"); break; }
      m.props[a.k] = a.d; if (a.d !== propWant(a.k, ctx)) say(`A ${a.d} propeller on ${CORNERS[a.k].label} would push air up: the drone flips at take-off.`, "warn"); break;
    case "pre": m.pre[a.key] = a.v; break;
    default: break;
  }
  void cur; return { m, msgs, penalty }; }
