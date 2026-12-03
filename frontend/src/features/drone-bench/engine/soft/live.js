/* Live drone: the real hardware drives the 3D model (ported from dlive.js). Two sources over Web Serial
   (Chrome / Edge on a computer):
   • CrazyF411 flight controller over USB: Betaflight MSP v1. MSP_ATTITUDE (108): roll and pitch in 0.1°, yaw in degrees.
     MSP_MOTOR (104): motor outputs 1000–2000. MSP_FC_VARIANT (2) identifies "BTFL".
   • ESP32 + MPU-6050 running 03_attitude_stream.ino: text lines "ATT,roll,pitch,yaw" (degrees).
   A demo source moves the model without hardware. One LiveLink is shared by the whole bench (LIVE). */
export const MSP = { ATTITUDE: 108, MOTOR: 104, FC_VARIANT: 2, API: 1 };
export function mspFrame(cmd, payload = []) { const n = payload.length; let c = n ^ cmd; for (const b of payload) c ^= b; return new Uint8Array([36, 77, 60, n, cmd, ...payload, c]); }
export function liveSupport() { if (typeof navigator === "undefined" || !("serial" in navigator)) return "nobrowser";
  try { const fp = document.permissionsPolicy || document.featurePolicy; if (fp && fp.allowsFeature && !fp.allowsFeature("serial")) return "blocked"; } catch (e) {} return "ok"; }
export const LIVE_MSG = { nobrowser: "This browser has no Web Serial. Use Chrome or Edge on a Windows, Mac, Linux or ChromeOS computer (not Safari, Firefox, iPad or phone).",
  blocked: "The browser isn't letting this page open a USB port from where it is running (inside claude.ai). The demo source still works; for the real link, open this page from a SpacePoint web address or locally." };

export class LiveLink {
  constructor() { Object.assign(this, { on: false, src: null, port: null, reader: null, att: null, motors: null, hz: 0, n: 0, t0: 0, fc: "", buf: [], text: "", yaw0: 0, log: [], inv: {}, msg: "", subs: new Set() });
    if (typeof navigator !== "undefined") navigator.serial?.addEventListener?.("disconnect", e => { if (this.port && e.target === this.port) { this.stop(true); this.msg = "The live board was unplugged."; this.emit(); } }); }
  subscribe(f) { this.subs.add(f); return () => this.subs.delete(f); }
  emit() { for (const f of this.subs) f(this); }
  async connect(src, any = false) { const sup = liveSupport(); if (sup !== "ok") { this.msg = LIVE_MSG[sup]; this.emit(); return; }
    let port; const filters = src === "fc" ? [{ usbVendorId: 0x0483 }] : [{ usbVendorId: 0x10c4 }, { usbVendorId: 0x1a86 }, { usbVendorId: 0x0403 }, { usbVendorId: 0x303a }];
    try { port = await navigator.serial.requestPort(any ? {} : { filters }); } catch (e) { if (e.name === "NotFoundError") return; this.msg = e.name === "SecurityError" ? LIVE_MSG.blocked : "Could not open the port picker: " + e.message; this.emit(); return; }
    try { await port.open({ baudRate: 115200, bufferSize: 16384 }); } catch (e) { this.msg = `The port would not open: ${e.message}. Close Betaflight Configurator or the Arduino Serial Monitor first: only one program can use it.`; this.emit(); return; }
    await this.stop(true); Object.assign(this, { port, src, on: true, n: 0, t0: performance.now(), fc: "", buf: [], text: "", msg: "" }); this.read(); if (src === "fc") this.poll(); this.emit(); }
  async read() { const dec = new TextDecoder();
    while (this.port && this.port.readable && this.on) { this.reader = this.port.readable.getReader();
      try { for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (!value) continue; if (this.src === "fc") this.mspParse(value); else this.textParse(dec.decode(value, { stream: true })); } }
      catch (e) { if (this.on) { await this.stop(true); this.msg = "The live link was lost (board unplugged?)."; this.emit(); } return; }
      finally { try { this.reader.releaseLock(); } catch (e) {} } } }
  async poll() { let i = 0; if (!this.port || !this.port.writable) return; const wr = this.port.writable.getWriter();
    try { await wr.write(mspFrame(MSP.FC_VARIANT)); while (this.on && this.src === "fc") { await wr.write(mspFrame(i++ % 3 === 2 ? MSP.MOTOR : MSP.ATTITUDE)); await new Promise(r => setTimeout(r, 25)); } } catch (e) {} finally { try { wr.releaseLock(); } catch (e) {} } }
  mspParse(bytes) { const B = this.buf; for (const b of bytes) B.push(b);
    while (B.length >= 6) { const i = B.findIndex((x, j) => x === 36 && B[j + 1] === 77 && (B[j + 2] === 62 || B[j + 2] === 33)); if (i < 0) { B.length = 0; return; } if (i > 0) B.splice(0, i); if (B.length < 6) return;
      const n = B[3], cmd = B[4]; if (B.length < 6 + n) return; const pl = B.slice(5, 5 + n); let c = n ^ cmd; for (const x of pl) c ^= x; const ok = c === B[5 + n] && B[2] === 62; B.splice(0, 6 + n); if (!ok) continue;
      const dv = new DataView(new Uint8Array(pl).buffer);
      if (cmd === MSP.ATTITUDE && n >= 6) this.attitude(dv.getInt16(0, true) / 10, dv.getInt16(2, true) / 10, dv.getInt16(4, true));
      else if (cmd === MSP.MOTOR) { const m = {}; for (let k = 0; k < 4 && k * 2 + 1 < n; k++) m["M" + (k + 1)] = Math.max(0, Math.min(1, (dv.getUint16(k * 2, true) - 1000) / 1000)); this.motors = m; }
      else if (cmd === MSP.FC_VARIANT) { this.fc = String.fromCharCode(...pl); this.emit(); } } }
  /* Betaflight attitude: roll + = right side down, pitch + = nose up, heading 0–360° clockwise (same as this app) */
  textParse(s) { this.text += s; let i; while ((i = this.text.indexOf("\n")) >= 0) { const line = this.text.slice(0, i).trim(); this.text = this.text.slice(i + 1); this.log.push(line); if (this.log.length > 8) this.log.shift();
      const m = line.match(/^ATT\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*(?:,\s*(-?[\d.]+))?/); if (m) this.attitude(+m[1], +m[2], m[3] !== undefined ? +m[3] : 0); } if (this.text.length > 2000) this.text = ""; }
  attitude(roll, pitch, yaw) { const I = this.inv; if (I.roll) roll = -roll; if (I.pitch) pitch = -pitch; this.att = { roll, pitch, yaw: yaw - this.yaw0, rawYaw: yaw }; this.n++;
    const dt = (performance.now() - this.t0) / 1000; if (dt > 1) { this.hz = Math.round(this.n / dt); this.n = 0; this.t0 = performance.now(); this.emit(); } }
  async stop(quiet) { this.on = false; if (this.demo) { clearInterval(this.demo); this.demo = null; } try { await this.reader?.cancel(); } catch (e) {} try { await this.port?.close(); } catch (e) {}
    this.port = null; this.src = null; this.att = null; this.motors = null; if (!quiet) this.emit(); }
  async runDemo() { await this.stop(true); this.on = true; this.src = "demo"; this.t0 = performance.now(); this.n = 0; const t0 = performance.now();
    this.demo = setInterval(() => { const k = (performance.now() - t0) / 1000; this.attitude(28 * Math.sin(k * 0.9), 18 * Math.sin(k * 0.6 + 1), (k * 20) % 360); const th = 0.3 + 0.1 * Math.sin(k * 2); this.motors = { M1: th, M2: th, M3: th, M4: th }; }, 20); this.emit(); }
  zero() { if (this.att) this.yaw0 = this.att.rawYaw; }
}
export const LIVE = new LiveLink();
