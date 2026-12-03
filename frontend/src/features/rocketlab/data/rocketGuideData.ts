import type { FieldGuideChapter } from "@/components/missions/MissionFieldGuideDrawer";

export const ROCKET_FIELD_GUIDE_CHAPTERS: FieldGuideChapter[] = [
  {
    key: "basics",
    stepKey: "basics",
    title: "Rocketry Foundations & Kinematics",
    sections: [
      {
        heading: "Forces, Thrust & Tsiolkovsky Rocket Equation",
        body: "At lift-off a rocket must exceed T/W > 1 to climb, and unguided vehicles need T/W >= 5 (~15 m/s rail exit) for passive fin authority. Specific impulse I_sp converts exhaust velocity to propellant weight efficiency, while staging sheds dead structural tankage to surpass the ~7.2 km/s single-stage ceiling.",
        equation: "T = m_dot * v_e + (p_e - p_a) * A_e | delta_v = v_e * ln(m_0 / m_f)",
        tip: "Coast altitude scales roughly with v_bo^2/(2g), making burnout velocity twice as influential as burn height.",
      },
      {
        heading: "Static Stability & Recovery Sizing",
        body: "Static margin measures the distance between Centre of Pressure (CP) and Centre of Gravity (CG) in body calibers. Keep SM between 1.0 and 2.5 cal from rail exit through burnout to prevent tumbling or extreme weathercocking.",
        equation: "SM = (x_CP - x_CG) / d | v_t = sqrt(2*m*g / (rho * C_d * A))",
        hazard: "Using fixed delays longer than the drag-shortened coast causes canopy deployment during rapid descent, risking zipper damage.",
      },
    ],
  },
  {
    key: "dynamics",
    stepKey: "dynamics",
    title: "Aircraft vs Rocket Flight Dynamics",
    sections: [
      {
        heading: "Sustained Cruise vs Transient Ascent",
        body: "Aircraft maintain near-equilibrium flight (L = W, T = D) for hours using steady wing lift at 2-8 deg AoA. Rockets operate continuously out of equilibrium: powered acceleration (T - D - W > 0), steep coast deceleration (> 1 g), low-dynamic-pressure apogee pitch-over, and parachute terminal equilibrium.",
        equation: "Coast: a = -g - D/m | Control: Passive fins, TVC, Canards, RCS",
      },
    ],
  },
  {
    key: "propulsion_lab",
    stepKey: "propulsion_lab",
    title: "Propulsion Trade Studies",
    sections: [
      {
        heading: "Selecting by Mission Regime",
        body: "Atmospheric launch demands high T/W (>= 5 for unguided airframes). Orbital delta-v favours high exhaust velocity electric systems (Ion/Hall) when mass matters and burn time is flexible, whereas atmospheric cruise UAVs achieve 10x+ endurance over rockets by using air as both oxidizer and reaction mass.",
        equation: "I_sp_chem ~ 200-465 s | I_sp_electric ~ 1500-4000 s",
      },
    ],
  },
  {
    key: "engines_vehicles",
    stepKey: "engines_vehicles",
    title: "Liquid Cycles & Orbital Ascent",
    sections: [
      {
        heading: "Power Cycles & Staging Ascent",
        body: "Gas generator cycles dump turbine exhaust overboard; staged combustion and full-flow engines feed preburner gas into the main chamber for maximum chamber pressure and efficiency. Nozzle exit pressure should remain >= 0.35 * p_a at sea level to prevent flow separation.",
        equation: "m_dot = F / v_e | A_t = m_dot * c* / p_c | F_SL = F_vac - p_0 * A_e",
      },
    ],
  },
  {
    key: "vehicle_design",
    stepKey: "vehicle_design",
    title: "Airframe, Propulsion & Avionics Bay",
    sections: [
      {
        heading: "Integrated Vehicle Architecture",
        body: "Verify positive static margin across the entire propellant burn window, confirm T/W >= 5 (or >= 15 m/s rail exit), and size recovery parachutes below 6 m/s touchdown velocity.",
        hazard: "If electronics deployment is active, confirm I2C/SPI/UART pinouts, regulator headroom, and pyro GPIO continuity in the Avionics Bench.",
      },
    ],
  },
  {
    key: "flight_campaign",
    stepKey: "flight_campaign",
    title: "6-DOF Flight Campaign & Root-Cause Analysis",
    sections: [
      {
        heading: "Prediction, Simulation & Anomaly Diagnosis",
        body: "Commit to quantitative pre-flight predictions, fly the 6-DOF integration across wind gusts and launch rail tilt, inspect altitude/velocity/AoA traces, isolate physical root causes, and iterate safely.",
        equation: "q = 0.5 * rho * v^2 | D = q * C_d * A | SM_min >= 1.0 cal",
      },
    ],
  },
  {
    key: "r2s",
    stepKey: "r2s",
    title: "Race 2 Space: Hybrid Static Fire Pathway",
    sections: [
      {
        heading: "Self-Pressurizing N2O Hybrid & Range Safety",
        body: "Size nitrous oxide ullage (>= 10%), injector stiffness (>= 15% of chamber pressure to suppress chugging), fuel grain web thickness, and pressure vessel burst safety factors. Execute cold flow to measure true C_d before requesting GO/NO-GO approval and executing bunker hot fire.",
        equation: "r = a * G_ox^n | P_burst = sigma_UTS * t / r | c* = A_t * integral(Pc dt) / m_p",
        hazard: "Opening the main oxidizer valve before confirmed igniter light-off causes liquid N2O pooling and catastrophic hard start.",
      },
    ],
  },
];
