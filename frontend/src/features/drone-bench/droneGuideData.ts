import type { FieldGuideChapter } from "@/components/missions/MissionFieldGuideDrawer";

export const DRONE_FIELD_GUIDE_CHAPTERS: FieldGuideChapter[] = [
  {
    key: "basics",
    stepKey: "basics",
    title: "Drone Foundations & Kinematics",
    sections: [
      {
        heading: "Quad-X Control Axes & Torque Balance",
        body:
          "A Quad-X airframe balances vertical gravity with total propeller thrust and cancels net yaw torque by spinning diagonal pairs in opposite directions. Front-left (M4) and rear-right (M1) rotate clockwise (CW), while front-right (M2) and rear-left (M3) rotate counter-clockwise (CCW).",
        equation: "Roll: (M3 + M4) - (M1 + M2) | Pitch: (M1 + M3) - (M2 + M4) | Yaw: (M1 + M4) - (M2 + M3)",
        tip: "Never mount a CW propeller on a CCW motor: the airfoil must spin into its leading edge while pushing wash downward.",
      },
      {
        heading: "Thrust-to-Weight Margin & KV Selection",
        body:
          "A multirotor should generate at least twice its all-up weight at maximum throttle (T/W >= 2.0) for agile hover recovery, and >= 3.0 for competitive Drone Soccer collisions. Brushless motor KV gives unloaded RPM per volt applied.",
        equation: "RPM_unloaded = KV * V_pack | Hover_throttle ≈ sqrt(AUW / T_max)",
        hazard: "Adding oversized propellers to a high-KV motor increases current quadratically and can overheat ESC MOSFETs or sag a 1S/3S LiPo below brownout threshold.",
      },
      {
        heading: "ESP32 & CrazyF411 Kit Architectures",
        body:
          "Three build architectures share the same Quad-X flight physics: CrazyF411 AIO (integrated STM32 FC + four 20A BLHeli ESCs + ELRS RX on a 25.5 mm board), ESP32 Brushless (ESP32-WROOM DevKit + external PDB + 4 individual ESCs), and ESP32 Brushed Micro (1S 300 mAh coreless MOSFET drivers built onto the PCB frame).",
      },
    ],
  },
  {
    key: "electrical",
    stepKey: "electrical",
    title: "Power Rails, Smoke Stopper & Continuity",
    sections: [
      {
        heading: "Smoke Stopper First-Power Protocol",
        body:
          "Before connecting a LiPo directly to a freshly soldered quadcopter, always measure resistance across the battery lead in continuity mode (must read OL, never 0.1 ohm) and perform first power-up through a current-limiting smoke stopper.",
        hazard: "Soldered shorts or reversed XT30 polarity on a bare LiPo dump tens of amps instantaneously, destroying flight controller regulators and MOSFETs.",
      },
      {
        heading: "ESP32 GPIO & Strapping Hazards",
        body:
          "On ESP32-WROOM-32 DevKits, never assign PWM motor signals to strapping pins (GPIO0, 2, 5, 12, 15) which glitch or alter flash voltage at boot, nor input-only pins (GPIO34-39), nor SPI flash pins (GPIO6-11), nor USB UART0 (GPIO1, GPIO3).",
        equation: "Safe PWM outputs: GPIO 4, 13, 14, 18, 19, 23, 25, 26, 27, 32, 33 | ADC1 VBAT sense: GPIO35",
        tip: "Wire I2C MPU-6050 IMU to SDA GPIO21 and SCL GPIO22, and ELRS CRSF UART2 RX/TX crossed (RX->TX2, TX->RX2) on GPIO16/17.",
      },
    ],
  },
  {
    key: "pcb",
    stepKey: "pcb",
    title: "2-Layer PCB Layout & IPC-2221 Sizing",
    sections: [
      {
        heading: "Trace Width & Current Carrying Capacity",
        body:
          "Motor power traces carry 6-20 A and must be sized using IPC-2221 external-layer rules or flood-filled with copper pours rather than thin signal traces.",
        equation: "I = 0.048 * (dT ^ 0.44) * (A_mil2 ^ 0.725)",
        tip: "Flood B.Cu with GND as a continuous low-impedance return plane, keep decoupling capacitors within 3.5-5 mm of IC supply pins, and keep copper clear under the ESP32 PCB antenna.",
      },
    ],
  },
  {
    key: "mechanical",
    stepKey: "mechanical",
    title: "Airframe Assembly & Center of Gravity",
    sections: [
      {
        heading: "Fastener Stackup & Frame Diagonal Check",
        body:
          "Arm mounting screws must pass through the carbon/printed arm (4 mm) with thread engagement into the motor stator base without contacting copper stator windings (M2x6 mm exact fit). Measure opposite motor diagonals after torquing arm bolts (~190 mm symmetric X).",
        hazard: "Screws that are 2 mm too long short directly into motor phase windings and burn out ESCs on first spin.",
      },
      {
        heading: "Center of Gravity (CG) Balance",
        body:
          "Slide the battery along the longitudinal axis until the total moment sums near the motor thrust center so no motor pair has to carry constant static pitch trim.",
        equation: "r_CG = sum(m_i * r_i) / sum(m_i) | Target: |x_CG| <= 1 mm, -3 mm <= y_CG <= +7 mm",
      },
    ],
  },
  {
    key: "software",
    stepKey: "software",
    title: "Flight Firmware, Filtering & Mixers",
    sections: [
      {
        heading: "Complementary Attitude Estimation",
        body:
          "MEMS gyroscopes integrate angular velocity accurately over milliseconds but drift over seconds; accelerometers measure gravity tilt accurately at rest but suffer vibration noise. Combining high-pass gyro with low-pass accelerometer yields clean roll/pitch estimates.",
        equation: "angle = 0.98 * (angle + gyro * dt) + 0.02 * accel_angle",
      },
      {
        heading: "PID Control & Gyro Low-Pass Filter",
        body:
          "Rate P responds to angular rate error, Rate D damps overshoot from rotational inertia, and Angle P levels attitude in stabilized mode. Excessive D gain amplifies high-frequency propeller vibration into motor jitter.",
        tip: "If the step-response overshoot exceeds 15%, increase D in small steps; if motors buzz hot, lower gyro filter noise or balance props.",
      },
    ],
  },
  {
    key: "flight_lab",
    stepKey: "flight_lab",
    title: "Flight Test Engineering & Drone Soccer",
    sections: [
      {
        heading: "Plan -> Predict -> Fly -> Analyze -> Diagnose -> Improve",
        body:
          "Engineering flight testing commits to quantitative predictions (hover throttle, overshoot, rise time, endurance) before arming. Analyze compares flight telemetry against predictions to isolate root causes.",
        equation: "t_flight_min ≈ (0.80 * C_Ah / I_hover_A) * 60",
      },
      {
        heading: "Drone Soccer Arena Rules & Strategy",
        body:
          "Regulation spherical protective cage aircraft must stay <= 110 g all-up mass. Only designated Strikers score by flying forward through the opponent hoop; after each goal, the Striker must cross back over the center line into its own half to re-arm scoring. Momentum transfer during defender blocks scales with m * v.",
      },
    ],
  },
];
