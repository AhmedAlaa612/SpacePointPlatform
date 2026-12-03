/* The ESP32 builds' pin map, as the Software lessons, FlightIO.h and the pin atlas use it: from the DIY electrical
   bench when its wiring is complete, else the recommended pins (ported from ddiy.js diyPinMap). */
export const DIY_DEFAULT = { M1: 4, M2: 33, M3: 32, M4: 25, vbat: 35 };
let bench = null;   // set by engine/diy/bench.js once the DIY bench model is loaded: (state) => pin map | null
export const setBenchPinMap = f => { bench = f; };
export function diyPinMap(state) { try { const m = bench && bench(state); if (m) return m; } catch (e) {} return { ...DIY_DEFAULT, fromBench: false }; }
export const diyDivRatio = state => (state && state.kit === "bl" ? 2.7 / 12.7 : 0.5);
