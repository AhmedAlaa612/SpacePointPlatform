/* Live drone dialog: the real hardware drives a 3D model over Web Serial (Chrome / Edge on a computer).
   CrazyF411 over USB speaks Betaflight MSP; an ESP32 + MPU-6050 running 03_attitude_stream.ino sends "ATT,r,p,y" lines.
   The protocol parsing and the shared LIVE link are in engine/soft/live.js; the Software simulator and the Betaflight
   panels read LIVE.att too. */
import { useEffect, useReducer, useRef, useState } from "react";
import { X } from "lucide-react";
import { FlightView, drawHud } from "../engine/render3d.js";
import { LIVE, LIVE_MSG as MSG, liveSupport } from "../engine/soft/live.js";
import { RigSim } from "../engine/soft/rig.js";

export default function LiveDrone({ onClose }) {
  const host = useRef(null), hud = useRef(null), [msg, setMsg] = useState(""), [, tick] = useReducer(x => x + 1, 0); const L = LIVE; const sup = liveSupport(); useEffect(() => L.subscribe(() => { setMsg(L.msg || ""); tick(); }), []);   // eslint-disable-line
  useEffect(() => { let v; try { v = new FlightView(host.current); v.g.cam.dist = 520; v.follow = true; } catch (e) { return; } let raf, s = new RigSim("hand"), n = 0;
    const loop = () => { s.hand = L.att ? { ...L.att } : { roll: 0, pitch: 0, yaw: 0 }; s.step(0.016); v.show(s, L.motors || {});
      drawHud(hud.current, { roll: s.hand.roll, pitch: s.hand.pitch, yaw: s.hand.yaw }, L.motors || { M1: 0, M2: 0, M3: 0, M4: 0 }, { tag: L.on ? (L.src === "fc" ? `BETAFLIGHT ${L.fc} · ${L.hz} Hz` : L.src === "demo" ? "DEMO" : `ESP32 ATT · ${L.hz} Hz`) : "NOT CONNECTED", tagCol: L.on ? "#3ecf8e" : "#7f8aa3" });
      if (++n % 15 === 0) tick(); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop); return () => { cancelAnimationFrame(raf); try { v.destroy(); } catch (e) {} }; }, []);
  useEffect(() => { const k = e => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const dis = sup === "nobrowser"; L.inv ||= {};
  return <div className="db-modal" role="dialog" aria-modal="true" aria-label="Live drone" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="db-modalbox wide"><header><b>Live drone</b><button className="db-btn sm ghost" onClick={onClose} aria-label="Close"><X size={14} /></button></header>
      <div className="db-livegrid">
        <div className="db-liveview" ref={host}><canvas ref={hud} width="300" height="110" className="db-hudcv" /></div>
        <div className="db-liveside">
          <div className={"db-src" + (L.src === "fc" ? " on" : "")}><b>CrazyF411 flight controller</b><small>USB, Betaflight MSP: attitude and motor outputs. Close Betaflight Configurator first.</small>
            <div className="db-row"><button className={"db-btn" + (L.src === "fc" ? "" : " primary")} disabled={dis} onClick={() => L.connect("fc", false)}>{L.src === "fc" ? "Connected" : "Connect"}</button></div></div>
          <div className={"db-src" + (L.src === "imu" ? " on" : "")}><b>ESP32 + MPU-6050</b><small>Upload <code>03_attitude_stream.ino</code> (Software, lesson 3). Reads its “ATT,roll,pitch,yaw” lines at 115200 baud.</small>
            <div className="db-row"><button className={"db-btn" + (L.src === "imu" ? "" : " primary")} disabled={dis} onClick={() => L.connect("imu", false)}>{L.src === "imu" ? "Connected" : "Connect"}</button>
              <button className="db-btn sm" disabled={dis} onClick={() => L.connect("imu", true)}>Board not listed</button></div></div>
          <div className={"db-src" + (L.src === "demo" ? " on" : "")}><b>Demo</b><small>No hardware: a recorded-style wobble so you can see what the link does.</small>
            <div className="db-row"><button className="db-btn" onClick={() => { L.runDemo(); }}>{L.src === "demo" ? "Running" : "Run demo"}</button></div></div>
          {L.on && <><div className="db-row"><button className="db-btn" onClick={() => { L.zero(); }}>Zero the heading</button><button className="db-btn danger" onClick={() => L.stop()}>Disconnect</button></div>
            <div className="db-row"><label className="db-chk"><input type="checkbox" checked={!!L.inv.roll} onChange={e => { L.inv.roll = e.target.checked; tick(); }} /> invert roll</label>
              <label className="db-chk"><input type="checkbox" checked={!!L.inv.pitch} onChange={e => { L.inv.pitch = e.target.checked; tick(); }} /> invert pitch</label></div></>}
          <p className={"db-hint" + (msg || sup !== "ok" ? " err" : "")}>{msg || (sup !== "ok" ? MSG[sup] : L.on ? (L.src === "imu" && !L.att ? "Connected. Waiting for ATT lines: is 03_attitude_stream.ino running?" : "Tilt the real drone: the model follows. The Software simulator and the Betaflight setup panels can use this attitude too.") : "Plug the board in with a data USB cable, then Connect and choose its port.")}</p>
          {L.src === "imu" && L.log.length > 0 && <pre className="db-livelog">{L.log.join("\n")}</pre>}
        </div>
      </div></div></div>;
}
