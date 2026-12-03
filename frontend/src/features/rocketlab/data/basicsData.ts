import { G0 } from "../engine/rocketPhysics";

export interface BasQuizQ {
  q: string;
  opts: string[];
  ans: string;
  why: string;
  hint: string;
}

export interface BasSimParam {
  id: string;
  l: string;
  min: number;
  max: number;
  step: number;
  v: number;
  u: string;
  d: number;
  opts?: string[];
}

export interface BasSimRound {
  t: string;
  lock: Record<string, number>;
  ok: (r: Record<string, unknown>, p: Record<string, number>) => boolean;
  tip: string;
}

export interface BasUnit {
  id: "forces" | "thrust" | "rocketeq" | "phases" | "stability" | "recovery";
  no: number;
  title: string;
  mins: string;
  q: string;
  leadsTo: string;
  learn: { h: string; t: string; eq: string; ex: string[]; note?: string }[];
  quiz: BasQuizQ[];
  predict: { q: string; opts: string[]; ans: number; reveal: string };
  brief: { scenario: string; goals: string[] };
  science: string[];
  analyze: { q: string; opts: string[]; ans: string; why: string };
  think: {
    risk: { q: string; opts: string[]; ans: number; model: string };
    benefit: { q: string; opts: string[]; ans: number; model: string };
  };
  create: { prompt: string; starter: string };
}

export const BAS_UNITS: BasUnit[] = [
  {
    id: "forces",
    no: 1,
    title: "Forces on a rocket",
    mins: "20 min",
    q: "Why does a rocket leave the pad, and how fast does it accelerate?",
    leadsTo: "Vehicle Design",
    learn: [
      {
        h: "Four forces",
        t: "In flight a rocket feels four forces: thrust from the engine, weight from gravity, aerodynamic drag, and lifting normal force once tilted. At lift-off speed is zero, so drag is zero.",
        eq: "W = m * g   (g = 9.81 m/s^2)",
        ex: ["0.80 kg water rocket weighs W = 0.80 x 9.81 = 7.85 N"],
        note: "Weight acts at CG; aerodynamic forces act at CP. Relative location governs static stability.",
      },
      {
        h: "Newton's second law",
        t: "Net force along the trajectory governs acceleration. Mass falls as propellant expels, so acceleration climbs during a constant-thrust burn.",
        eq: "a = (T - W - D) / m",
        ex: ["T = 60 N, W = 7.85 N -> net = 52.2 N -> a = 65 m/s^2 (6.6 g)"],
      },
      {
        h: "Thrust-to-weight ratio",
        t: "Lift-off requires T/W > 1. Orbital vehicles launch near 1.2 - 1.5; unguided rockets require T/W >= 5 so they reach stabilizing speed before leaving the rail.",
        eq: "T/W = T / (m * g) > 1",
        ex: ["Falcon 9: 7607 kN / 5386 kN -> T/W = 1.41"],
      },
    ],
    quiz: [
      {
        q: "A 2.0 kg rocket has 30 N thrust at lift-off. What is net upward force?",
        opts: ["10.4 N", "30 N", "49.6 N", "15 N"],
        ans: "10.4 N",
        why: "Weight = 2.0 x 9.81 = 19.6 N, so net = 30 - 19.6 = 10.4 N.",
        hint: "Subtract weight m*g from thrust.",
      },
      {
        q: "A rocket has T/W = 0.9. What happens at ignition?",
        opts: ["It stays on the pad", "It climbs slowly", "It accelerates at 0.9 g"],
        ans: "It stays on the pad",
        why: "Thrust is less than weight, so gravity holds it on the launch lug stop.",
        hint: "Compare upward push with downward weight.",
      },
      {
        q: "Thrust stays constant while propellant burns. How does acceleration change?",
        opts: ["It increases", "It stays constant", "It decreases"],
        ans: "It increases",
        why: "As propellant mass decreases, the same net force accelerates a lighter vehicle.",
        hint: "Check what happens to m in a = (T - mg)/m.",
      },
    ],
    predict: {
      q: "A rocket lifts off with T/W = 1.5. You double its thrust. Lift-off acceleration becomes...",
      opts: ["About 2x larger", "About 4x larger", "Unchanged"],
      ans: 1,
      reveal: "At T/W = 1.5, net excess force is 0.5*W (a = 0.5 g). Doubling thrust gives T/W = 3, net = 2*W (a = 2 g): four times greater.",
    },
    brief: {
      scenario: "Tune thrust and mass on the pad to satisfy three lift-off requirements.",
      goals: ["Lift off (a > 0)", "Hit 5 g (+/-0.5 g) on 1.0 kg frame", "Leave 2 m rail >= 15 m/s with T/W < 10"],
    },
    science: [
      "Only net excess force accelerates the rocket: a = g * (T/W - 1).",
      "Rail-exit speed is v_rail = sqrt(2 * a * L). Fins need ~15 m/s airflow.",
      "Lower lift-off T/W on large launchers limits peak structural dynamic pressure.",
    ],
    analyze: {
      q: "Why did a heavier rocket need disproportionately more thrust to reach 15 m/s at rail exit?",
      opts: [
        "Required thrust scales with m*(a + g) to cover both acceleration and weight",
        "Weight does not act once the rail begins",
        "Heavier tubes double skin drag on the rail",
      ],
      ans: "Required thrust scales with m*(a + g) to cover both acceleration and weight",
      why: "Both inertial force m*a and weight m*g increase linearly with mass.",
    },
    think: {
      risk: {
        q: "Primary risk of launching a passive-fin rocket at T/W = 2?",
        opts: ["Leaves rail too slowly and weathercocks dangerously", "Motor overheats", "Exits stratosphere"],
        ans: 0,
        model: "Low rail-exit speed leaves fins stalled while crosswind introduces high initial AoA.",
      },
      benefit: {
        q: "Benefit of moderate lift-off T/W (~1.3) on orbital launch vehicles?",
        opts: ["Lighter engines and lower aerodynamic pressure loads", "Zero gravity losses", "No staging needed"],
        ans: 0,
        model: "Lower thrust saves engine dry mass and reduces max-Q loads through the troposphere.",
      },
    },
    create: {
      prompt: "Specify minimum thrust for a 0.6 kg water rocket leaving a 1.5 m rail at >= 15 m/s.",
      starter: "a >= 15^2 / (2 * 1.5) = 75 m/s^2 -> T >= 0.6 * (75 + 9.81) = 50.9 N (T/W = 8.6)",
    },
  },
  {
    id: "thrust",
    no: 2,
    title: "Where thrust comes from",
    mins: "20 min",
    q: "How does expelling reaction mass generate thrust?",
    leadsTo: "Propulsion Lab",
    learn: [
      {
        h: "Momentum flux",
        t: "Thrust equals exhaust mass flow rate multiplied by effective exhaust speed.",
        eq: "T = m_dot * v_e + (p_e - p_a) * A_e",
        ex: ["1.8 kg/s water at 28 m/s -> T = 50.4 N"],
        note: "Vacuum thrust exceeds sea-level thrust by p_a * A_e.",
      },
      {
        h: "Bernoulli water jet",
        t: "For compressed-air water rockets, Bernoulli gives jet speed from over-pressure.",
        eq: "v_e = sqrt(2 * delta_p / rho),   T = 2 * A * delta_p",
        ex: ["4 bar over-pressure, 9 mm throat -> v_e = 28.3 m/s, T = 50.9 N"],
      },
      {
        h: "Specific & total impulse",
        t: "Specific impulse measures momentum per unit propellant weight; total impulse sets motor letter class.",
        eq: "I_sp = v_e / g_0,   I_total = integral(T dt) = m_p * v_e",
        ex: ["Water ~3 s, BP solid ~80 s, APCP solid ~200 s, Hydrolox ~450 s"],
      },
    ],
    quiz: [
      {
        q: "Double the water rocket air over-pressure delta_p. Exhaust velocity becomes...",
        opts: ["sqrt(2) ~= 1.41x faster", "2x faster", "4x faster", "unchanged"],
        ans: "sqrt(2) ~= 1.41x faster",
        why: "v_e = sqrt(2*delta_p/rho) scales with sqrt(delta_p), while T = 2*A*delta_p doubles.",
        hint: "Check the square root on delta_p.",
      },
      {
        q: "Which propellant has highest specific impulse?",
        opts: ["RL10 hydrolox (465 s)", "Merlin kerolox (311 s)", "Estes BP (80 s)", "Water (3 s)"],
        ans: "RL10 hydrolox (465 s)",
        why: "Higher exhaust velocity yields more impulse per kilogram of propellant.",
        hint: "Compare I_sp values directly.",
      },
    ],
    predict: {
      q: "At fixed pressure you double nozzle diameter. Thrust becomes...",
      opts: ["2x higher", "4x higher", "Unchanged"],
      ans: 1,
      reveal: "Area quadruples when diameter doubles, so T = 2*A*delta_p is 4x higher while propellant empties 4x faster.",
    },
    brief: {
      scenario: "Operate the regulated 1 L water test stand to hit three impulse targets.",
      goals: ["Generate >= 40 N thrust", "Hold 55 - 65 N for >= 0.40 s", "Deliver >= 35 Ns total impulse"],
    },
    science: [
      "Thrust scales with nozzle area times gauge pressure.",
      "Larger nozzles burn faster; total impulse for fixed water mass depends only on jet speed.",
      "High exhaust velocity maximizes delta-v per kilogram of propellant.",
    ],
    analyze: {
      q: "Why did nozzle diameter leave total impulse unchanged for a fixed 1 L of water?",
      opts: [
        "Total impulse equals water mass times jet speed, set only by pressure",
        "Water density increases in wider nozzles",
        "Air drag cancels wider nozzles",
      ],
      ans: "Total impulse equals water mass times jet speed, set only by pressure",
      why: "Area increases mass flow and cuts burn time in equal inverse proportion.",
    },
    think: {
      risk: {
        q: "Main safety hazard when over-pressurizing PET bottles?",
        opts: ["Creep fatigue or hoop-stress burst above 8-10 bar", "Water freezing", "Heavy bottle weight"],
        ans: 0,
        model: "PET workshop operations remain capped below 6 bar with blast shields and pressure relief.",
      },
      benefit: {
        q: "Advantage of smaller nozzle at higher pressure?",
        opts: ["Longer burn with higher jet velocity and total impulse", "Zero drag", "Zero water needed"],
        ans: 0,
        model: "Higher pressure lifts v_e while smaller orifice extends burn duration.",
      },
    },
    create: {
      prompt: "Specify pressure, nozzle throat, and water load for a 0.5 kg dry water rocket.",
      starter: "4.5 bar, 16 mm orifice, 0.35 L water -> balances burn duration and total impulse safely below 6 bar.",
    },
  },
  {
    id: "rocketeq",
    no: 3,
    title: "The rocket equation & staging",
    mins: "25 min",
    q: "How much speed can propellant deliver, and why drop empty stages?",
    leadsTo: "Engines & Vehicles",
    learn: [
      {
        h: "Orbital delta-v budget",
        t: "Low Earth orbit demands ~7.8 km/s horizontal velocity plus ~1.6 km/s for gravity and drag losses (~9.4 km/s total).",
        eq: "delta_v = v_e * ln(m_0 / m_f)",
        ex: ["v_e = 3000 m/s, MR = 10 -> delta_v = 6908 m/s"],
      },
      {
        h: "Single-stage ceiling & staging",
        t: "Because structural tankage stays attached on a single stage, even huge tanks hit an asymptote. Dropping spent tanks resets the mass ratio.",
        eq: "delta_v_total = sum(v_e,i * ln(m_0,i / m_f,i))",
        ex: ["With 10% structural fraction, 1 kerolox stage saturates at 3000*ln(11) = 7.19 km/s."],
      },
    ],
    quiz: [
      {
        q: "With v_e = 2500 m/s and mass ratio 4, what is ideal delta-v?",
        opts: ["~3466 m/s", "~10000 m/s", "~625 m/s"],
        ans: "~3466 m/s",
        why: "delta_v = 2500 * ln(4) = 2500 * 1.3863 = 3466 m/s.",
        hint: "Multiply 2500 by ln(4).",
      },
      {
        q: "Why do orbital rockets shed stages?",
        opts: ["To avoid accelerating empty tanks and big first-stage engines", "To reduce gravity", "For aerodynamic lift"],
        ans: "To avoid accelerating empty tanks and big first-stage engines",
        why: "Dropping dead mass raises effective mass ratio for the upper stage.",
        hint: "Consider inert structural mass ratio m_f.",
      },
    ],
    predict: {
      q: "Can a single kerosene stage (structure = 10% of propellant) with 1 t payload reach 9.4 km/s?",
      opts: ["Yes, if scaled large enough", "No, never", "Only with wide fins"],
      ans: 1,
      reveal: "No. Mass ratio cannot exceed (1 + 1/0.1) = 11, capping delta-v at 3000 * ln(11) = 7.19 km/s.",
    },
    brief: {
      scenario: "Size 1-stage and 2-stage rockets carrying 1 t payload (10% structural tank factor).",
      goals: ["Reach 6.5 km/s single stage", "Reach 9.4 km/s with 2 kerosene stages <= 80 t", "Reach 9.4 km/s with LH2 upper stage <= 30 t"],
    },
    science: [
      "Single-stage asymptote is v_e * ln(1 + 1/epsilon).",
      "Upper-stage mass multiplies exponentially into lower-stage size (growth factor).",
      "High-Isp upper stages drastically reduce total lift-off mass.",
    ],
    analyze: {
      q: "Why did switching Stage 2 to hydrogen cut total launch mass nearly threefold?",
      opts: [
        "Higher exhaust velocity shrinks upper-stage mass the lower stage must lift",
        "Hydrogen weighs zero in orbit",
        "First-stage drag disappeared",
      ],
      ans: "Higher exhaust velocity shrinks upper-stage mass the lower stage must lift",
      why: "Payload leverage makes upper-stage Isp the strongest multiplier in stack mass.",
    },
    think: {
      risk: {
        q: "Engineering risk of adding more stages?",
        opts: ["Each stage adds separation and vacuum ignition failure modes", "Less delta-v", "Too little tank pressure"],
        ans: 0,
        model: "Reliability trades against delta-v gain; most launch vehicles converge on 2 stages.",
      },
      benefit: {
        q: "Primary benefit of reserving propellant for first-stage landing?",
        opts: ["Reflies expensive booster hardware despite modest payload penalty", "Increases orbital speed", "Eliminates heat shields"],
        ans: 0,
        model: "Falcon 9 recovers its first stage at ~23% payload reduction.",
      },
    },
    create: {
      prompt: "Propose a two-stage split for a 2 t LEO satellite (~9.4 km/s delta-v).",
      starter: "Stage 1: 90 t RP-1/LOX -> ~4.2 km/s; Stage 2: 20 t LH2/LOX -> ~5.3 km/s; Total = 9.5 km/s.",
    },
  },
  {
    id: "phases",
    no: 4,
    title: "Flight phases & kinematics",
    mins: "20 min",
    q: "What drives altitude from ignition to parachute touchdown?",
    leadsTo: "Flight Campaign",
    learn: [
      {
        h: "Flight sequence",
        t: "Ignition -> rail boost -> burnout -> coast -> apogee -> recovery deployment -> descent.",
        eq: "h_bo = 0.5*a*t_b^2,   h_apo = h_bo + v_bo^2/(2*g)  (no drag)",
        ex: ["v_bo = 60 m/s -> coast adds 60^2 / 19.62 = 183 m over 6.1 s"],
        note: "Drag reduces real coast height by 20-50%.",
      },
    ],
    quiz: [
      {
        q: "Vertical velocity at apogee equals...",
        opts: ["Zero", "Burnout speed", "Max velocity"],
        ans: "Zero",
        why: "Apogee is the apex where vertical velocity reverses sign.",
        hint: "Definition of highest point.",
      },
      {
        q: "Burnout at 50 m/s (vacuum). Approximate coast duration to apogee?",
        opts: ["5.1 s", "2.5 s", "10 s"],
        ans: "5.1 s",
        why: "t = v/g = 50 / 9.81 = 5.1 s.",
        hint: "Gravity removes 9.81 m/s per second.",
      },
    ],
    predict: {
      q: "With equal acceleration, doubling burn time t_b multiplies vacuum apogee by...",
      opts: ["2x", "4x", "Unchanged"],
      ans: 1,
      reveal: "v_bo doubles and h ~ v_bo^2/(2g) quadruples.",
    },
    brief: {
      scenario: "Tune thrust, burn time, and delay on a 0.35 kg rocket.",
      goals: ["Vacuum apogee 150 m (+/-10%)", "Deploy within 1 s of apogee (no drag)", "Drag ON: reach 100 m (+/-10%) and deploy within 1 s"],
    },
    science: [
      "Coast deceleration is (g + D/m), so real coast stops earlier than v_bo/g.",
      "High-speed deployment after late/early triggers generates severe shroud loads.",
    ],
    analyze: {
      q: "With air drag ON, why did the vacuum ejection delay fire too late?",
      opts: [
        "Drag slows ascent faster than 1 g, so apogee arrives sooner",
        "Motor burned twice as long",
        "Parachute fell upward",
      ],
      ans: "Drag slows ascent faster than 1 g, so apogee arrives sooner",
      why: "Total downward deceleration is g + D/m during coast.",
    },
    think: {
      risk: {
        q: "Failure mode of an over-long motor ejection delay?",
        opts: ["Parachute opens at high downward speed and tears shrouds", "Apogee rises too high", "Motor re-lights"],
        ans: 0,
        model: "Deploying past apogee subjects canopies to dynamic pressure spikes.",
      },
      benefit: {
        q: "Advantage of barometric/IMU flight computers over fixed delays?",
        opts: ["Detects true zero-vertical velocity regardless of motor variance or wind", "Needs no parachute", "Zero battery"],
        ans: 0,
        model: "Closed-loop sensing prevents premature or late deployment.",
      },
    },
    create: {
      prompt: "Plan thrust, burn time, and delay for a 120 m flight with atmospheric drag.",
      starter: "18 N x 1.2 s -> v_bo ~45 m/s, delay ~3.6 s for clean apogee deployment near 120 m.",
    },
  },
  {
    id: "stability",
    no: 5,
    title: "Stability: CG and CP",
    mins: "25 min",
    q: "What restores a rocket nose-first into the airflow?",
    leadsTo: "Vehicle Design",
    learn: [
      {
        h: "CG, CP & Static Margin",
        t: "CG is the mass balance point; CP is where aerodynamic normal forces concentrate. Stable weathervane restoring torque demands CG ahead of CP.",
        eq: "SM = (x_CP - x_CG) / d   (target 1.0 - 2.0 calibers)",
        ex: ["CG at 40 cm, CP at 48 cm, d = 6 cm -> SM = 1.33 cal (stable)"],
      },
    ],
    quiz: [
      {
        q: "CG is at 35 cm, CP at 44 cm, diameter 6 cm. Static margin?",
        opts: ["1.5 cal", "9 cal", "0.67 cal", "-1.5 cal"],
        ans: "1.5 cal",
        why: "(44 - 35) / 6 = 1.50 calibers.",
        hint: "Divide CG-CP distance by body diameter.",
      },
      {
        q: "Adding nose ballast shifts...",
        opts: ["CG forward, raising static margin", "CP forward", "Nothing"],
        ans: "CG forward, raising static margin",
        why: "Mass shifts CG; shape shifts CP.",
        hint: "Ballast alters mass distribution.",
      },
    ],
    predict: {
      q: "Doubling fin span pushes static margin...",
      opts: ["Higher", "Lower", "Unchanged"],
      ans: 0,
      reveal: "Fin lift slope grows roughly with span squared, pulling CP sharply aft.",
    },
    brief: {
      scenario: "Adjust nose ballast and fin span on the stability bench.",
      goals: ["Hit 1 - 2 cal using ballast only (4 cm fins)", "Hit 1 - 2 cal using fins only (0 g ballast)", "Hit 1.0 - 1.5 cal with total mass <= 140 g"],
    },
    science: [
      "Fins move CP aft with minimal mass penalty compared to heavy nose lead.",
      "Above ~2.5 calibers, excess margin triggers severe weathercocking in crosswind.",
    ],
    analyze: {
      q: "Why did enlarging fins slightly beat heavy nose ballast in the mass-limited round?",
      opts: ["Fins shift CP strongly aft for just a few grams", "Fins reduce CG", "Ballast pulls CP aft"],
      ans: "Fins shift CP strongly aft for just a few grams",
      why: "Geometric restoring area leverages the moment arm at tiny mass cost.",
    },
    think: {
      risk: {
        q: "Safety danger of launching with static margin <= 0.3 cal?",
        opts: ["AERODYNAMIC DIVERGENCE (tumbling / erratic trajectory)", "Excessive apogee", "Soft landing"],
        ans: 0,
        model: "Marginal/negative stability invalidates passive pitch stability immediately at rail exit.",
      },
      benefit: {
        q: "Benefit of mounting heavy avionics high inside the payload bay?",
        opts: ["Provides passive static margin without dead ballast", "Cuts drag to zero", "Doubles motor Isp"],
        ans: 0,
        model: "Smart mass distribution improves stability at zero mass penalty.",
      },
    },
    create: {
      prompt: "Diagnose SM = 0.6 cal and justify whether you adjust fin span or nose mass.",
      starter: "Increase fin span +2 cm and shift avionics 8 cm forward -> lifts SM to 1.4 cal without heavy ballast.",
    },
  },
  {
    id: "recovery",
    no: 6,
    title: "Drag & recovery",
    mins: "20 min",
    q: "How do drag and canopy geometry govern safe landing speeds?",
    leadsTo: "Vehicle Design",
    learn: [
      {
        h: "Drag & terminal descent",
        t: "Aerodynamic drag rises with air density and velocity squared. Under parachute, weight equals drag at steady terminal sink speed.",
        eq: "v_t = sqrt((2 * m * g) / (rho * C_d * A))",
        ex: ["0.5 kg under 0.6 m hemispherical chute (Cd 1.5) -> v_t = 4.3 m/s"],
      },
    ],
    quiz: [
      {
        q: "Doubling airspeed multiplies aerodynamic drag by...",
        opts: ["4x", "2x", "0.5x"],
        ans: "4x",
        why: "D = 0.5 * rho * v^2 * C_d * A scales with speed squared.",
        hint: "Exponent on v is 2.",
      },
      {
        q: "Doubling canopy diameter scales descent rate by...",
        opts: ["0.5x (half speed)", "0.25x", "2x"],
        ans: "0.5x (half speed)",
        why: "Area quadruples and v_t scales inversely with sqrt(A).",
        hint: "A proportional to D^2.",
      },
    ],
    predict: {
      q: "Rocket mass doubles while canopy stays unchanged. Landing speed becomes...",
      opts: ["~2x faster", "~1.41x faster", "Unchanged"],
      ans: 1,
      reveal: "v_t scales with sqrt(m), so 2x mass impacts at 1.414x speed (twice the kinetic energy).",
    },
    brief: {
      scenario: "Size parachute diameter and canopy type for Earth and Mars recovery drops.",
      goals: ["Land 0.5 kg on Earth <= 5 m/s", "Land 1.2 kg at 4 - 6 m/s with diameter <= 78 cm", "Land 0.5 kg on Mars (rho 0.020) <= 10 m/s"],
    },
    science: [
      "Hemispherical domes (Cd ~1.5) require half the cloth area of flat sheets (Cd ~0.8).",
      "Ultra-large canopies drift far downwind; dual deployment trades fast drogue descent for tight main touchdown.",
    ],
    analyze: {
      q: "How did a dome canopy stay <= 78 cm while holding 1.2 kg within 4 - 6 m/s?",
      opts: ["Nearly double drag coefficient (Cd 1.5 vs 0.8) cuts needed area in half", "It lowers gravity", "It removes mass"],
      ans: "Nearly double drag coefficient (Cd 1.5 vs 0.8) cuts needed area in half",
      why: "A = 2*m*g / (rho * Cd * v^2) is inversely proportional to Cd.",
    },
    think: {
      risk: {
        q: "Risk of oversizing a single main canopy on a breezy field?",
        opts: ["Excessive downwind drift off range", "Too fast landing", "Zero opening force"],
        ans: 0,
        model: "Drift equals horizontal wind times total descent duration.",
      },
      benefit: {
        q: "Why do high-power rockets deploy a small drogue at apogee and main at 150-300 m AGL?",
        opts: ["Keeps descent fast at high altitude to limit drift, then slows gently before touchdown", "Saves fuel", "Removes fins"],
        ans: 0,
        model: "Dual deployment minimizes range radius while preserving soft ground impact.",
      },
    },
    create: {
      prompt: "Specify canopy type, diameter, and drift estimate for your flight vehicle.",
      starter: "1.2 kg dry mass -> 65 cm hemispherical chute -> v_t = 4.9 m/s, ~122 m drift from 150 m in 4 m/s wind.",
    },
  },
];

export const BAS_SIM_DEFS: Record<
  BasUnit["id"],
  {
    params: BasSimParam[];
    compute: (p: Record<string, number>) => Record<string, number>;
    rows: (r: Record<string, number>) => [string, string][];
    rounds: BasSimRound[];
  }
> = {
  forces: {
    params: [
      { id: "m", l: "Rocket mass", min: 0.3, max: 3, step: 0.05, v: 0.8, u: " kg", d: 2 },
      { id: "T", l: "Thrust", min: 0, max: 200, step: 1, v: 20, u: " N", d: 0 },
    ],
    compute(p) {
      const W = p.m * G0;
      const a = (p.T - W) / p.m;
      const L = 2;
      return { W, a, TW: p.T / W, net: p.T - W, vr: a > 0 ? Math.sqrt(2 * a * L) : 0, L };
    },
    rows: (r) => [
      ["Weight W", `${r.W.toFixed(2)} N`],
      ["Net force (T - W)", `${r.net.toFixed(1)} N`],
      ["Acceleration", `${r.a.toFixed(1)} m/s^2 (${(r.a / G0).toFixed(2)} g)`],
      ["T/W", r.TW.toFixed(2)],
      ["Speed exiting 2 m rail", r.a > 0 ? `${r.vr.toFixed(1)} m/s` : "Stays on pad"],
    ],
    rounds: [
      { t: "Make the 0.8 kg rocket leave the pad.", lock: { m: 0.8 }, ok: (r) => Number(r.a) > 0, tip: "Thrust must exceed m*g." },
      { t: "Mass 1.0 kg: hit 5 g (+/-0.5 g) lift-off acceleration.", lock: { m: 1.0 }, ok: (r) => Math.abs(Number(r.a) / G0 - 5) <= 0.5, tip: "T = m*(a + g) with a = 5 * 9.81." },
      { t: "Mass 1.5 kg: leave 2 m rail >= 15 m/s with T/W < 10.", lock: { m: 1.5 }, ok: (r) => Number(r.vr) >= 15 && Number(r.TW) < 10, tip: "v^2 = 2*a*L -> a >= 56.25 m/s^2." },
    ],
  },
  thrust: {
    params: [
      { id: "P", l: "Air over-pressure", min: 1, max: 7, step: 0.1, v: 3, u: " bar", d: 1 },
      { id: "dn", l: "Nozzle diameter", min: 5, max: 22, step: 0.5, v: 9, u: " mm", d: 1 },
    ],
    compute(p) {
      const A = Math.PI * Math.pow(p.dn / 2000, 2);
      const dp = p.P * 1e5;
      const ve = Math.sqrt((2 * dp) / 1000);
      const md = 1000 * A * ve;
      const T = md * ve;
      const tb = 1 / md;
      return { A, ve, md, T, tb, I: T * tb, Isp: ve / G0 };
    },
    rows: (r) => [
      ["Jet velocity v_e", `${r.ve.toFixed(1)} m/s`],
      ["Mass flow", `${r.md.toFixed(2)} kg/s`],
      ["Thrust T", `${r.T.toFixed(1)} N`],
      ["Burn time (1 L)", `${r.tb.toFixed(2)} s`],
      ["Total impulse I", `${r.I.toFixed(1)} Ns`],
      ["Isp", `${r.Isp.toFixed(1)} s`],
    ],
    rounds: [
      { t: "Produce at least 40 N of thrust.", lock: {}, ok: (r) => Number(r.T) >= 40, tip: "Raise pressure or open nozzle." },
      { t: "Hold 55 - 65 N for >= 0.40 s.", lock: {}, ok: (r) => Number(r.T) >= 55 && Number(r.T) <= 65 && Number(r.tb) >= 0.4, tip: "Higher pressure with smaller nozzle extends burn time." },
      { t: "Deliver >= 35 Ns total impulse from 1 L.", lock: {}, ok: (r) => Number(r.I) >= 35, tip: "Raise pressure to increase jet velocity." },
    ],
  },
  rocketeq: {
    params: [
      { id: "ns", l: "Stages", min: 1, max: 2, step: 1, v: 1, u: "", d: 0 },
      { id: "p1", l: "Stage 1 propellant", min: 1, max: 300, step: 1, v: 20, u: " t", d: 0 },
      { id: "p2", l: "Stage 2 propellant", min: 0.5, max: 60, step: 0.5, v: 5, u: " t", d: 1 },
      { id: "f2", l: "Stage 2 fuel", min: 0, max: 1, step: 1, v: 0, u: "", d: 0, opts: ["Kerosene (3.0 km/s)", "Hydrogen (4.4 km/s)"] },
    ],
    compute(p) {
      const pay = 1;
      const st = [{ p: p.p1, ve: 3000 }];
      if (p.ns >= 2) st.push({ p: p.p2, ve: p.f2 ? 4400 : 3000 });
      let m = pay + st.reduce((a, s) => a + 1.1 * s.p, 0);
      const m0 = m;
      let dv = 0;
      st.forEach((s) => {
        const mf = m - s.p;
        dv += s.ve * Math.log(m / mf);
        m = mf - 0.1 * s.p;
      });
      return { dv, m0 };
    },
    rows: (r) => [
      ["Total delta-v", `${(r.dv / 1000).toFixed(2)} km/s`],
      ["Lift-off mass (1 t payload)", `${r.m0.toFixed(1)} t`],
      ["LEO target", "9.40 km/s"],
    ],
    rounds: [
      { t: "1 kerosene stage: reach >= 6.5 km/s.", lock: { ns: 1 }, ok: (r) => Number(r.dv) >= 6500, tip: "Increase stage 1 propellant." },
      { t: "2 kerosene stages: reach >= 9.4 km/s under 80 t.", lock: { ns: 2, f2: 0 }, ok: (r) => Number(r.dv) >= 9400 && Number(r.m0) <= 80, tip: "Balance ~45 t S1 and ~7 t S2." },
      { t: "LH2 upper stage: reach >= 9.4 km/s under 30 t.", lock: { ns: 2, f2: 1 }, ok: (r) => Number(r.dv) >= 9400 && Number(r.m0) <= 30, tip: "Use ~10-15 t S1 and ~6-8 t LH2 S2." },
    ],
  },
  phases: {
    params: [
      { id: "T", l: "Average thrust", min: 5, max: 40, step: 0.5, v: 14, u: " N", d: 1 },
      { id: "tb", l: "Burn time", min: 0.4, max: 3, step: 0.1, v: 1.2, u: " s", d: 1 },
      { id: "dl", l: "Ejection delay", min: 1, max: 10, step: 0.5, v: 5, u: " s", d: 1 },
      { id: "dr", l: "Air drag", min: 0, max: 1, step: 1, v: 0, u: "", d: 0, opts: ["Off (vacuum)", "On (Cd 0.5)"] },
    ],
    compute(p) {
      const m = 0.35;
      const A = Math.PI * Math.pow(0.025, 2);
      const Cd = 0.5;
      let t = 0;
      let h = 0;
      let v = 0;
      let tA: number | null = null;
      let hA = 0;
      let vbo = 0;
      let hbo = 0;
      const dt = 0.005;
      for (let i = 0; i < 12000; i++) {
        const T = t < p.tb ? p.T : 0;
        const D = p.dr ? 0.5 * 1.225 * v * Math.abs(v) * Cd * A : 0;
        const a = (T - D) / m - G0;
        v += a * dt;
        h += v * dt;
        t += dt;
        if (h < 0 && t > 0.2) break;
        if (h < 0) {
          h = 0;
          v = Math.max(0, v);
        }
        if (Math.abs(t - p.tb) < dt / 2) {
          vbo = v;
          hbo = h;
        }
        if (tA == null && t > p.tb && v <= 0) {
          tA = t;
          hA = h;
        }
        if (tA != null && t > Math.max(p.tb + p.dl, tA) + 0.5) break;
      }
      const tDep = p.tb + p.dl;
      const apoT = tA ?? t;
      return { hA, tA: apoT, vbo, hbo, tDep, miss: tDep - apoT };
    },
    rows: (r) => [
      ["Burnout", `${r.vbo.toFixed(1)} m/s at ${r.hbo.toFixed(0)} m`],
      ["Apogee", `${r.hA.toFixed(1)} m at ${r.tA.toFixed(1)} s`],
      ["Ejection timing", `${r.miss >= 0 ? "+" : ""}${r.miss.toFixed(1)} s from apogee`],
    ],
    rounds: [
      { t: "Vacuum: hit 150 m apogee (+/-10%).", lock: { dr: 0 }, ok: (r) => Math.abs(Number(r.hA) - 150) <= 15, tip: "Adjust thrust or burn time." },
      { t: "Vacuum: eject within 1 s of apogee.", lock: { dr: 0 }, ok: (r) => Math.abs(Number(r.miss)) <= 1, tip: "Delay ~= v_bo / 9.81." },
      { t: "Drag ON: reach 100 m (+/-10%) and eject within 1 s.", lock: { dr: 1 }, ok: (r) => Math.abs(Number(r.hA) - 100) <= 10 && Math.abs(Number(r.miss)) <= 1, tip: "Drag cuts coast time significantly." },
    ],
  },
  stability: {
    params: [
      { id: "b", l: "Nose ballast", min: 0, max: 120, step: 1, v: 0, u: " g", d: 0 },
      { id: "s", l: "Fin span", min: 2, max: 12, step: 0.25, v: 4, u: " cm", d: 2 },
    ],
    compute(p) {
      const d = 6;
      const R = 3;
      const Ln = 12;
      const L = 60;
      const cr = 8;
      const ct = 4;
      const xr = 4;
      const N = 3;
      const s = p.s;
      const lm = Math.sqrt(s * s + Math.pow(xr + ct / 2 - cr / 2, 2));
      const cnf = ((1 + R / (s + R)) * (4 * N * Math.pow(s / d, 2))) / (1 + Math.sqrt(1 + Math.pow((2 * lm) / (cr + ct), 2)));
      const xb = L - cr;
      const xf = xb + ((xr / 3) * (cr + 2 * ct)) / (cr + ct) + (1 / 6) * (cr + ct - (cr * ct) / (cr + ct));
      const cp = (2 * 0.466 * Ln + cnf * xf) / (2 + cnf);
      const finM = 0.06 * N * ((cr + ct) / 2) * s;
      const M = [
        [25, 7],
        [60, 36],
        [45, 54],
        [finM, 56],
        [p.b, 4],
      ];
      const mt = M.reduce((a, q) => a + q[0], 0);
      const cg = M.reduce((a, q) => a + q[0] * q[1], 0) / mt;
      return { cp, cg, sm: (cp - cg) / d, mt, cnf };
    },
    rows: (r) => [
      ["CG from nose tip", `${r.cg.toFixed(1)} cm`],
      ["CP from nose tip", `${r.cp.toFixed(1)} cm`],
      ["Static margin", `${r.sm.toFixed(2)} cal`],
      ["Total mass", `${r.mt.toFixed(0)} g`],
    ],
    rounds: [
      { t: "4 cm fins: reach 1 - 2 cal using ballast only.", lock: { s: 4 }, ok: (r) => Number(r.sm) >= 1 && Number(r.sm) <= 2, tip: "Add nose clay." },
      { t: "0 g ballast: reach 1 - 2 cal using fins only.", lock: { b: 0 }, ok: (r) => Number(r.sm) >= 1 && Number(r.sm) <= 2, tip: "Increase fin span." },
      { t: "Windy setup: 1.0 - 1.5 cal with mass <= 140 g.", lock: {}, ok: (r) => Number(r.sm) >= 1 && Number(r.sm) <= 1.5 && Number(r.mt) <= 140, tip: "Extend fins slightly with minimal ballast." },
    ],
  },
  recovery: {
    params: [
      { id: "m", l: "Rocket mass", min: 0.2, max: 2, step: 0.05, v: 0.5, u: " kg", d: 2 },
      { id: "ty", l: "Canopy type", min: 0, max: 1, step: 1, v: 0, u: "", d: 0, opts: ["Flat (Cd 0.8)", "Dome (Cd 1.5)"] },
      { id: "D", l: "Canopy diameter", min: 20, max: 250, step: 1, v: 50, u: " cm", d: 0 },
      { id: "pl", l: "Planet", min: 0, max: 1, step: 1, v: 0, u: "", d: 0, opts: ["Earth", "Mars"] },
    ],
    compute(p) {
      const rho = p.pl ? 0.02 : 1.225;
      const g = p.pl ? 3.71 : G0;
      const Cd = p.ty ? 1.5 : 0.8;
      const A = Math.PI * Math.pow(p.D / 200, 2);
      const v = Math.sqrt((2 * p.m * g) / (rho * Cd * A));
      return { v, A, drift: (4 * 150) / v, ke: 0.5 * p.m * v * v };
    },
    rows: (r) => [
      ["Canopy area", `${r.A.toFixed(3)} m^2`],
      ["Terminal descent speed", `${r.v.toFixed(2)} m/s`],
      ["Drift from 150 m (4 m/s wind)", `${r.drift.toFixed(0)} m`],
    ],
    rounds: [
      { t: "Earth 0.5 kg: land <= 5 m/s.", lock: { m: 0.5, pl: 0 }, ok: (r) => Number(r.v) <= 5, tip: "Increase chute diameter." },
      { t: "Earth 1.2 kg: 4 - 6 m/s with canopy <= 78 cm.", lock: { m: 1.2, pl: 0 }, ok: (r, p) => Number(r.v) >= 4 && Number(r.v) <= 6 && p.D <= 78, tip: "Switch to high-Cd dome canopy." },
      { t: "Mars 0.5 kg: land <= 10 m/s.", lock: { m: 0.5, pl: 1 }, ok: (r) => Number(r.v) <= 10, tip: "Thin Martian atmosphere needs > 125 cm dome." },
    ],
  },
};
