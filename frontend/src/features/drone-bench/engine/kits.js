/* The three Drone Bench builds: airframe physics and the battery/vehicle numbers the Flight Lab uses.
   Values come from the Drone Bench (dkit.js and the Real builds calculator). */
export const KITS = {
  aio: { id: "aio", name: "CrazyF411 AIO", tag: "Report build", long: "SpacePoint build · CrazyF411 AIO (Betaflight)",
    sub: "Ready-made flight controller, ESCs and receiver on one board. Brushless 1404 motors, 3S.",
    phys: { mass: 0.165, arm: 0.0672, tmax: 2.6, km: 0.016, tau: 0.025, I: [2.6e-4, 4.4e-4, 2.6e-4], drag: 0.12, adrag: 0.0009 },
    veh: { name: "SpacePoint kit", cells: 3, mah: 850, C: 75, Q: 0.85, Rc: 0.0235, Iav: 0.65, imax: 12, hoverRc: 0.33, auw: 209, T: 1320, tw: 6.32, ftEst: 11.1, hoverThrEst: 0.316, IhovEst: 3.67 } },
  bl: { id: "bl", name: "ESP32 brushless", tag: "DIY", long: "DIY · ESP32 flight controller, brushless",
    sub: "ESP32 DevKit + MPU-6050 + four BLHeli_S ESCs and a power board on the 190 mm frame. 3S. Your own PCB.",
    phys: { mass: 0.205, arm: 0.0672, tmax: 2.6, km: 0.016, tau: 0.025, I: [3.2e-4, 5.4e-4, 3.2e-4], drag: 0.14, adrag: 0.0011 },
    veh: { name: "ESP32 brushless", cells: 3, mah: 850, C: 75, Q: 0.85, Rc: 0.0235, Iav: 0.65, imax: 12, hoverRc: 0.38, auw: 209, T: 1320, tw: 6.32, ftEst: 11.1, hoverThrEst: 0.316, IhovEst: 3.67 } },
  br: { id: "br", name: "ESP32 micro", tag: "DIY", long: "DIY · ESP32 micro, brushed (ESP-Drone style)",
    sub: "ESP32 + MPU-6050, four 716 coreless motors switched by MOSFETs, 1S. The PCB you design is the frame.",
    phys: { mass: 0.036, arm: 0.032, tmax: 0.17, km: 0.009, tau: 0.04, I: [1.0e-5, 1.8e-5, 1.0e-5], drag: 0.028, adrag: 3.5e-5 },
    veh: { name: "ESP32 micro kit", cells: 1, mah: 350, C: 20, Q: 0.35, Rc: 0.214, Iav: 0.25, imax: 1.4, hoverRc: 0.85, auw: 31.5, T: 68, tw: 2.16, ftEst: 8.34, hoverThrEst: 0.618, IhovEst: 2.01 } },
};
export const kitOf = id => KITS[id] || KITS.aio;
