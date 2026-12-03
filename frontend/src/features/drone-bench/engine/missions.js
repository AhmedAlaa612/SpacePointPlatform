/* Flight Lab settings and pilot missions (ported from dflab.js / dsim.js). Positions in metres. */
export const ASSIST = {
  pos: { name: "Beginner", d: "Height and position hold: let go and the drone stops and hovers by itself. Arrows move it relative to the nose." },
  alt: { name: "Alt-hold", d: "Height hold only: the drone keeps its height but keeps drifting until you steer the other way, like a real angle-mode quad." },
  manual: { name: "Manual", d: "You set the throttle yourself (W/S move it and it stays there). The hardest mode." },
};
export const SPEED = {
  slow: { name: "Slow", v: 0.7, tilt: 0.38, climb: 0.45, yaw: 0.5, d: "Up to 0.7 m/s with gentle tilts. Start here." },
  normal: { name: "Normal", v: 1.4, tilt: 0.8, climb: 0.8, yaw: 0.75, d: "Up to 1.4 m/s." },
  fast: { name: "Fast", v: 2.2, tilt: 1, climb: 1.1, yaw: 1, d: "Up to 2.2 m/s. For confident pilots." },
};
export const WIND = { off: { name: "Off", v: 0, g: 0 }, light: { name: "Light", v: 1.2, g: 0.4 }, gusty: { name: "Gusty", v: 2.2, g: 1.2 } };

export const GATES = [[0, 1.0, -1.8], [1.2, 1.3, -3.6], [0, 1.0, -5.4]];   // gate centres: x, y, z
export const PAD_GATES = [0, 0, -6.8], PAD_LAND = [0, 0, -1.5];
/* gate frames as capsules (a, b, radius): solid, a fast hit crashes the drone */
export const gateObstacles = () => GATES.flatMap(([x, y, z]) => { const h = y + 0.54, lo = y - 0.52;
  return [{ a: [x - 0.52, 0, z], b: [x - 0.52, h + 0.02, z], r: 0.02 }, { a: [x + 0.52, 0, z], b: [x + 0.52, h + 0.02, z], r: 0.02 },
    { a: [x - 0.54, h, z], b: [x + 0.54, h, z], r: 0.02 }, { a: [x - 0.54, lo, z], b: [x + 0.54, lo, z], r: 0.02 }]; });

export const MISSIONS = {
  hover: { id: "hover", name: "Hover test", sub: "hold 1 m for 10 s", d: "Take off and hold 1.0 m (±0.15 m) inside the 0.6 m circle for 10 seconds in a row.", goal: "Hold 1.00 ± 0.15 m inside the circle for 10 s" },
  gates: { id: "gates", name: "Gate course", sub: "3 gates, then the pad", d: "Fly through the three gates in order (front to back), then land on the orange pad.", goal: "All 3 gates in order, landed on the pad" },
  land: { id: "land", name: "Precision landing", sub: "from 2 m, on the pad", start: "air", d: "You start hovering at 2 m. Land on the pad 1.5 m ahead: within 15 cm of its centre, touching down slower than 0.5 m/s.", goal: "≤ 15 cm from centre, ≤ 0.5 m/s at touchdown" },
  step: { id: "step", auto: true, name: "Step response", sub: "autopilot · PID test", d: "The autopilot climbs to 1 m and hovers. Then it switches to acro (rate) mode and commands a roll-rate doublet: +200 °/s for 0.15 s, then −200 °/s for 0.15 s, and levels again. This is how Betaflight pilots tune: you judge the rate PID by how the gyro follows the command. The flight log runs at 1000 Hz during the doublet.", goal: "Overshoot ≤ 15 %, rise time to 90 % ≤ 70 ms (≤ 120 ms for drones over 600 g), ringing ≤ ±20 °/s" },
  endure: { id: "endure", auto: true, fast: 20, name: "Endurance", sub: "autopilot · battery", d: "The autopilot hovers at 1 m until the battery reaches 3.3 V per cell under load, then lands. Time runs 20× faster.", goal: "Compare flight time with your prediction" },
  fault: { id: "fault", auto: true, alt: 1.5, name: "Motor fault", sub: "autopilot · find the weak motor", d: "The autopilot hovers at 1.5 m. A few seconds in, one motor loses part of its thrust, as with a chipped prop or a failing motor. Watch how the controller reacts, then use the motor plot to find which motor is weak.", goal: "Name the weak motor in Diagnose" },
  free: { id: "free", name: "Free flight", sub: "practice, no target", d: "No target. Practise take-off, hover, turns and landing; the flight is still logged.", goal: "Practise" },
  soccer: { id: "soccer", soccer: true, defs: 0, name: "Striker practice", sub: "empty arena · 3 min", d: "A 3-minute set in the netted arena, no defenders. Fly through the opponent’s ring from the front to score. After each goal, fly back over the centre line into your own half before you can score again.", goal: "Score 3 goals in one 3-minute set" },
  soccer_ai: { id: "soccer_ai", soccer: true, defs: 3, name: "Beat the defenders", sub: "3 AI defenders · 3 min", d: "The same set against three defender drones that move between you and the ring and bump you away. Collisions follow momentum: a heavier striker is pushed less, a lighter one is quicker around them.", goal: "Score 2 goals past the defenders in one 3-minute set" },
  soccer_mp: { id: "soccer_mp", soccer: true, mp: true, defs: 0, name: "Team match", sub: "classmates · 2 teams · live", d: "A live match against classmates. Everyone opens this bench, types the same match code in the Notebook’s Match lobby, picks Purple or Orange and striker or defender. The host starts the match; your drone takes the kick-off with everyone else. Only strikers score; defenders block.", goal: "Play the match to full time with a legal (≤ 110 g) drone" },
};

/* what students predict before each mission (Plan → Predict), compared with the flight in Analyze */
export const PREDS = {
  hover: [["thr", "Hover throttle", "%", "Throttle (motor command) needed to hover."], ["amps", "Hover current", "A", "Battery current while hovering."]],
  step: [["os", "Overshoot", "%", "How far the roll rate goes past 200 °/s, as a % of 200."], ["rise", "Rise time", "ms", "Time from the command until the roll rate first reaches 180 °/s (90 %)."]],
  gates: [["time", "Course time", "s", "From take-off to landing on the pad."]],
  land: [["vz", "Touchdown speed", "m/s", "Vertical speed when the legs touch."], ["err", "Distance from centre", "cm", "Horizontal miss distance."]],
  endure: [["ft", "Flight time", "min", "Hover time until the low-voltage cut-off."]],
  fault: [["yaw", "Largest yaw drift", "°", "How far will the nose turn before the controller catches it?"]],
  free: [],
  soccer: [["goals", "Goals in 3 min", "", ""], ["vmax", "Top speed", "m/s", ""]],
  soccer_ai: [["goals", "Goals in 3 min", "", ""], ["hits", "Collisions with defenders", "", "Each body-block counts once."]],
  soccer_mp: [["goals", "Your team's goals", "", "How many goals will your team score?"], ["hits", "Your collisions", "", "How often will you bump another drone?"]],
};
export const VIB = { low: { name: "Low", s: 0.3, a: 0.5 }, medium: { name: "Medium", s: 1.5, a: 4 }, high: { name: "High", s: 3, a: 12 } };
export const MPOS_NAME = { M1: "rear right", M2: "front right", M3: "rear left", M4: "front left" };
/* the engineering causes Diagnose offers (dflab.js, dsim2.js, dsoccer.js) */
export const CAUSES = {
  osc: { t: "Oscillation: rate P too high for the loop delay, or D too low", fix: "Lower rate P by 20–30 %, or raise D a little. Re-run the step response." },
  overshoot: { t: "Overshoot: not enough damping (D gain too low)", fix: "Raise D by 20–40 % until overshoot is under 15 %." },
  slow: { t: "Sluggish response: rate P gain too low", fix: "Raise rate P in 15 % steps; stop when overshoot starts to grow." },
  dhigh: { t: "Too much D: the damping fights the command (and amplifies gyro noise and delay)", fix: "Lower D back towards 100 %; D should damp overshoot, not slow the rise." },
  power: { t: "Too little thrust for the weight (low thrust-to-weight)", fix: "Lighter battery or frame, bigger motors or props, or more cells. Aim for T/W ≥ 2." },
  sag: { t: "Battery voltage sag: the pack cannot deliver the current", fix: "Use a higher C-rating or larger capacity pack, or reduce current (lighter build)." },
  sat: { t: "Motor saturation: a motor hit 100 % and the controller lost authority", fix: "Reduce weight, softer manoeuvres, or more thrust margin." },
  cg: { t: "Centre of gravity off the thrust centre", fix: "Move the battery to centre the CG (Mechanical phase), then re-check the motor balance." },
  drift: { t: "Pilot drift: the position was not held", fix: "Practise with small, early corrections; watch the circle, not the drone." },
  wind: { t: "Wind pushed the drone off its spot", fix: "Lean into the wind with small, early corrections, or use Beginner mode, which holds the position against the wind." },
  hard: { t: "Hard landing: descent too fast at touchdown", fix: "Slow to under 0.5 m/s in the last 30 cm; in Alt-hold, release the descent early." },
  tip: { t: "Tip-over: the drone touched down tilted or moving sideways", fix: "Stop horizontal motion before touchdown and land level." },
  gate: { t: "Missed gate: the drone passed outside the gate opening", fix: "Line up on the gate centre one metre before it; fly slower." },
  obstacle: { t: "Hit an obstacle (gate frame or pole) too fast", fix: "Slow down before obstacles, line up first, and use the mini-map and the height line to judge the gap." },
  integ: { t: "Integral windup: a steady error kept building the I-term", fix: "Fix the cause of the steady error (CG, trim) rather than raising I." },
  skid: { t: "Touched the ground while still moving sideways", fix: "Stop all horizontal motion first, then descend straight down slowly." },
  wash: { t: "Prop wash (vortex ring state): descended too fast straight down into the props' own downwash", fix: "Descend slower than 1 m/s, or descend while moving forward so the props reach clean air." },
  dnoise: { t: "Gyro noise from frame vibration, amplified by the D-term", fix: "Balance or replace the props and soft-mount the flight controller; then lower D or the gyro filter cutoff (cleaner, but adds delay)." },
  delay: { t: "Gyro filter cutoff too low: the added delay makes the loop oscillate", fix: "Raise the gyro filter cutoff, or lower P, until the ringing stops." },
  aim: { t: "Approach not lined up: the drone reached the ring off-centre or still moving sideways", fix: "Stop one metre in front of the ring, match its height, centre it left/right, then go straight forward. Or practise with the 80 cm ring first." },
  evade: { t: "Flew straight into the defenders' blocking line", fix: "Change height or side before the defenders close in; use the arena's width. A faster, lighter build helps." },
  timid: { t: "Flown too cautiously: the drone could go faster", fix: "Switch to Alt-hold for more speed, or push the stick further. The drone has the thrust for it." },
  legal: { t: "The drone is over the arena's mass limit", fix: "Remove mass until it is ≤ 110 g: carbon cage, smaller battery or lighter motors." },
  heavy: { t: "Too heavy for the thrust: slow acceleration and a high hover throttle", fix: "Lighter cage or battery, or stronger motors (and the matching battery voltage). Aim for thrust-to-weight ≥ 3 for soccer." },
};
for (const m of ["M1", "M2", "M3", "M4"]) CAUSES["f" + m] = { t: `${m} (${MPOS_NAME[m]}) lost thrust: damaged prop or weak motor`, fix: `Replace the ${m} prop first (cheapest), then check the motor: spin it by hand for grit, check its solder joints, or swap it to another arm to see if the fault follows.` };
