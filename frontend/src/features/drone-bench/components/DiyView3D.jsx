/* The ESP32 builds' electrical bench in 3D (ported from the scene half of ddiy.js): the DevKit, the IMU, the receiver,
   the divider, the PDB and ESCs or the bus, LDO and MOSFET drivers, motors and battery, every pin, the student's
   wires, the probes and the spinning motors. The scene follows the React state; clicks go up as { pin } / { wire } / { mod } hits. */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { G3D, GEO, TX, MAT, norm, scl, hex3, grp, gAdd, buildLipo, buildMotor } from "../engine/render3d.js";
import { DM, dAllPins, dPinPos, dTop, dPinInfo, DIY_HEX, MPOS, wireCand } from "../engine/diy/bench.js";
import { POSN } from "../engine/elec.js";

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function dBoardTex(g,m){ const s=3; const pads=[], labels=[]; const silk=m.kind==="esc"?"#f3f5f8":"#f3f5f8";
  for(const p of m.pins){ if(m.pads) pads.push({x:p[2],y:p[3],w:16,h:16,round:true,c:"#d9d4bf"}); else pads.push({x:p[2],y:p[3],w:13,h:13,round:true,c:"#d9b45a",hole:3});
    const lab=p[1]; const above=p[3]<m.d/2; labels.push({t:lab,x:p[2],y:p[3]+(m.pads?(above?17:-17):(above?16:-16)),size:m.kind==="devkit"?7.4:8.5,w:700}); }
  const title={devkit:"",gy521:"GY-521",elrs:"ELRS RX",div:"VBAT ÷",pdb:"PDB · 5V BEC",esc:m.short,ldo:"ME6211 3V3",rail:"",drv:m.short}[m.kind];
  return g.texture(TX.pcb({w:m.w,h:m.d,s,color:m.color,seed:m.x+m.z,pads,labels,title,titleXY:[m.w/2,m.d/2+(m.kind==="pdb"?0:0)],titleSize:m.kind==="pdb"?15:12,traces:m.kind==="rail"?0:14,tw:2})); }
function dBuildMod(S,g,m,kit){ const P=o=>{ o.pick ||= {mod:m.id}; o.role ||= "mod"; o.mod=m.id; return g.add(o); }; const T=dTop(m), cx=m.x+m.w/2, cz=m.z+m.d/2;
  const box=(w,h,d,x,y,z,mat,ex={})=>P({geo:GEO.rbox(w,h,d,ex.r??Math.min(w,d)*0.12,ex.bev),pos:[x,y,z],...mat,...ex});
  const chip=(w,d,x,z,lines,h=4)=>{ const c=box(w,h,d,x,T,z,MAT.epoxy,{r:1,bev:0.6}); c.tex=g.texture(TX.chip(w,d,lines)); c.texTop=true; return c; };
  if(m.w&&!m.lead){ for(const [dx,dz] of [[8,8],[m.w-8,8],[8,m.d-8],[m.w-8,m.d-8]]) if(m.kind!=="esc"&&m.kind!=="drv") P({geo:GEO.cyl(3.4,3.4,6,6),pos:[m.x+dx,0,m.z+dz],...MAT.brass});
    const b=P({geo:GEO.rbox(m.w,m.kind==="esc"?6:4,m.d,6,1),pos:[cx,m.kind==="esc"||m.kind==="drv"?6:12,cz],color:m.color,rough:0.38,clear:0.35,texTop:true,role:"board"}); b.tex=dBoardTex(g,m); S.mods[m.id]={...(S.mods[m.id]||{}),board:b}; }
  const k=m.kind;
  if(k==="devkit"){ const sh=box(120,8,84,m.x+250,T,cz,MAT.steel,{r:2,bev:1.2}); sh.tex=g.texture(TX.shield(120,84,["ESP32-WROOM-32","Espressif"])); sh.texTop=true;
    box(30,2,84,m.x+330,T,cz,{color:"#101114",rough:0.5},{r:1,bev:0.3}); box(26,12,30,m.x+6,T,cz,MAT.steel,{r:3,bev:1.5}); chip(24,24,m.x+120,cz-6,["CP2102"]); chip(20,13,m.x+170,cz+18,["AMS1117"],6);
    for(const [xx,zz] of [[m.x+46,m.z+40],[m.x+46,m.z+110]]){ box(14,4,12,xx,T,zz,MAT.steel,{r:1.4,bev:0.5}); P({geo:GEO.cyl(3.6,3.6,3,14),pos:[xx,T+4,zz],color:"#16171a",rough:0.5}); }
    S.mods[m.id]={...(S.mods[m.id]||{}),led:P({geo:GEO.rbox(6,3,4,1,1),pos:[m.x+80,T,m.z+60],color:"#f4efe6",rough:0.2,clear:0.6,ledCol:[1,0.2,0.15]})}; }
  else if(k==="gy521"){ chip(16,16,cx,cz-8,["MPU","6050"],2.4); chip(10,7,m.x+40,cz-12,["662K"],2.6); S.mods[m.id]={...(S.mods[m.id]||{}),led:P({geo:GEO.rbox(6,3,4,1,1),pos:[m.x+140,T,m.z+22],color:"#f4efe6",rough:0.2,clear:0.6,ledCol:[0.2,1,0.3]})};
    const ar=(x,z,yaw,c)=>{ P({geo:GEO.box(24,0.6,2.4),pos:[x,T+0.2,z],rotY:yaw,color:c,noShadow:true}); }; ar(m.x+30,m.z+60,0,"#f3f5f8"); P({geo:GEO.box(2.4,0.6,24),pos:[m.x+20,T+0.2,m.z+50],color:"#f3f5f8",noShadow:true}); }
  else if(k==="elrs"){ chip(18,14,cx,cz-10,["SX1280"],2.4); P({geo:GEO.tube([[m.x+m.w-8,T+2,m.z+12],[m.x+m.w+30,T+4,m.z-20],[m.x+m.w+60,T+3,m.z-40]],1.6,6),pos:[0,0,0],color:"#141518",rough:0.5});
    S.mods[m.id]={...(S.mods[m.id]||{}),led:P({geo:GEO.rbox(6,3,4,1,1),pos:[m.x+22,T,m.z+18],color:"#f4efe6",rough:0.2,clear:0.6,ledCol:[0.2,0.5,1]})}; }
  else if(k==="div"){ for(const [x,c] of [[m.x+40,"#c7a77b"],[m.x+80,"#c7a77b"]]){ P({geo:GEO.cyl(5,5,22,16),pos:[x-11,T+6,cz-8],rotZ:-Math.PI/2,color:c,rough:0.5}); } }
  else if(k==="pdb"){ chip(30,22,cx,cz,["MP1584","5V 2A"]); const ind=box(26,12,26,cx+50,T,cz+30,{color:"#2a2c31",rough:0.55},{r:3,bev:1.5}); ind.tex=g.texture(TX.chip(26,26,["4R7"])); ind.texTop=true;
    P({geo:GEO.cyl(10,10,20,20),pos:[cx-50,T,cz+30],color:"#1b1c22",rough:0.35,clear:0.6}); S.mods[m.id]={...(S.mods[m.id]||{}),led:P({geo:GEO.rbox(6,3,4,1,1),pos:[cx,T,cz-40],color:"#f4efe6",rough:0.2,clear:0.6,ledCol:[1,0.2,0.15]})}; }
  else if(k==="esc"){ chip(14,14,cx,cz,["EFM8","BB21"],2.2); for(let i=0;i<3;i++) box(9,3,9,cx-26+i*26,T-4,cz-18,MAT.epoxy,{r:0.8});
    // three phase wires to the motor (already soldered)
    const mot=DM(kit)["mot"+m.motor[1]]; const ends=[0,1,2].map(i=>[cx-14+i*14,T,m.z+4]); ends.forEach((e,i)=>{ const to=[mot.x+(i-1)*12,10,mot.z]; const mid=[(e[0]+to[0])/2,60,(e[2]+to[2])/2]; const pts=[]; for(let t=0;t<=16;t++){ const u=t/16; pts.push([0,1,2].map(q=>(1-u)*(1-u)*e[q]+2*(1-u)*u*mid[q]+u*u*to[q])); }
      P({geo:GEO.tube(pts,2.2,7),pos:[0,0,0],color:["#2a2b30","#3a3b40","#2a2b30"][i],rough:0.45,pick:{mod:m.id}}); }); }
  else if(k==="ldo"){ chip(14,10,cx,cz-10,["662K"],2.4); for(const x of [m.x+30,m.x+110]) box(8,4,5,x,T,cz-10,{color:"#cdb48a",rough:0.5},{r:0.6,bev:0.4}); }
  else if(k==="rail"){ for(const z of [m.z+22,m.z+66]) box(m.w-30,1.2,10,cx,T,z,MAT.copper,{r:1,bev:0.2}); }
  else if(k==="drv"){ chip(12,10,cx,cz,["2302"],2.2); box(10,4,6,cx-24,T,cz+18,{color:"#cdb48a",rough:0.5},{r:0.6,bev:0.4}); box(14,4,7,cx+24,T,cz+18,{color:"#1d1e22",rough:0.5},{r:0.6,bev:0.4}); }
  else if(k==="lipo3"||k==="lipo1"){ const big=k==="lipo3"; const G=grp([cx,0,cz],0,big?2.4:2.2); buildLipo(g,G); G.parts.forEach(q=>{ q.pick={mod:m.id}; q.mod=m.id; q.role="mod"; });
    for(const p of m.pins){ const end=[m.x+p[2],8,m.z+p[3]]; const from=[cx+(p[0]==="+"?-10:10),20,cz-40]; const mid=[(from[0]+end[0])/2,34,(from[2]+end[2])/2]; const pts=[]; for(let t=0;t<=14;t++){ const u=t/14; pts.push([0,1,2].map(q=>(1-u)*(1-u)*from[q]+2*(1-u)*u*mid[q]+u*u*end[q])); }
      P({geo:GEO.tube(pts,big?3.2:1.8,8),pos:[0,0,0],color:p[0]==="+"?"#d0262f":"#1c1d21",rough:0.4}); P({geo:GEO.cyl(1.5,1.5,7,10),pos:[end[0],5,end[2]],...MAT.tin}); } }
  else if(k==="bldc"){ const G=grp([m.x,0,m.z],0,4); const Mo=buildMotor(g,G); G.parts.forEach(q=>{ q.pick={mod:m.id}; q.mod=m.id; q.role="mod"; }); S.spin[m.motor]={bell:Mo.bell,ang:0}; }
  else if(k==="coreless"){ const G=grp([m.x,0,m.z],0,1); const can=gAdd(g,G,{geo:GEO.cyl(18,18,64,28),pos:[0,0,0],...MAT.steel,pick:{mod:m.id},mod:m.id,role:"mod"}); gAdd(g,G,{geo:GEO.cyl(19,19,10,28),pos:[0,0,0],color:m.cw?"#c23b3b":"#2f3036",rough:0.5,pick:{mod:m.id},mod:m.id,role:"mod"});
    const bell=[gAdd(g,G,{geo:GEO.cyl(3,3,20,10),pos:[0,64,0],...MAT.steel,mod:m.id,role:"mod"}),gAdd(g,G,{geo:GEO.box(30,3,5),pos:[0,80,0],color:m.cw?"#e8e8e2":"#3a3f4c",rough:0.5,mod:m.id,role:"mod"})]; S.spin[m.motor]={bell,ang:0};
    const cols=m.cw?["#d0262f","#2f6fe0"]:["#eceef2","#1c1d21"];
    m.pins.forEach((p,i)=>{ const end=[m.x+p[2],8,m.z+p[3]]; const from=[m.x+(i?6:-6),6,m.z+(m.z<500?16:-16)]; const mid=[(from[0]+end[0])/2,26,(from[2]+end[2])/2]; const pts=[]; for(let t=0;t<=12;t++){ const u=t/12; pts.push([0,1,2].map(q=>(1-u)*(1-u)*from[q]+2*(1-u)*u*mid[q]+u*u*end[q])); }
      P({geo:GEO.tube(pts,1.6,7),pos:[0,0,0],color:cols[i],rough:0.4}); P({geo:GEO.cyl(1.2,1.2,6,10),pos:[end[0],5,end[2]],...MAT.tin}); }); }
  // header pins / pads
  if(!m.lead) for(const p of m.pins){ const x=m.x+p[2], z=m.z+p[3];
    if(m.pads) P({geo:GEO.cyl(7,7,1.6,18),pos:[x,T,z],...MAT.tin,role:"mod"});
    else { P({geo:GEO.rbox(14,10,14,1.5,0.8),pos:[x,T,z],color:"#121316",rough:0.6,role:"mod"}); P({geo:GEO.box(3,22,3),pos:[x,T+8,z],...MAT.gold,role:"mod"}); } }
  if(m.w&&!m.lead){ const f=14; P({geo:GEO.plane(m.w+f*4,m.d+f*4),pos:[cx+6,0.4,cz+6],color:[0,0,0],tex:g.texture(TX.blob(m.w,m.d)),texTop:true,alpha:0.5,noShadow:true,role:"shadow",pick:null}); } }

function buildStatic(S, kit) { const g = S.g; g.remove(() => true); S.pins = {}; S.spin = {}; S.mods = {}; S.wireSig = ""; S.kit = kit;
  g.add({ geo: GEO.plane(6000, 6000), pos: [700, -14, 500], color: "#2b2621", rough: 0.75, noShadow: true });
  g.add({ geo: GEO.rbox(1460, 12, 1060, 18, 3), pos: [700, -12, 500], color: "#24404a", tex: g.texture(TX.mat(4, "#2c4a55")), texTop: true, rough: 0.82, noShadow: true, occlude: true });
  for (const m of Object.values(DM(kit))) dBuildMod(S, g, m, kit);
  for (const gid of dAllPins()) { const pos = dPinPos(gid); if (!pos) continue; g.add({ geo: GEO.cyl(8, 8, 18, 10), pos: [pos[0], pos[1] - 8, pos[2]], pickOnly: true, pick: { pin: gid } });
    const hl = g.add({ geo: GEO.cyl(6.5, 6.5, 1.2, 16), pos: [pos[0], pos[1] + 0.6, pos[2]], color: "#ffffff", alpha: 0, noShadow: true, role: "pinhl" }); S.pins[gid] = { pos, hl }; } }
function drawWires(S, d, kit) { const sig = JSON.stringify(d.wires) + "|" + kit; if (sig === S.wireSig) return; S.wireSig = sig; const g = S.g; g.remove(m => m.role === "wire");
  for (const w of d.wires) { const A = S.pins[w.a]?.pos, B = S.pins[w.b]?.pos; if (!A || !B) continue; const dd = Math.hypot(B[0] - A[0], B[2] - A[2]), lift = Math.min(90, 14 + dd * 0.14);
    const pts = []; for (let i = 0; i <= 22; i++) { const t = i / 22; pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t + Math.sin(Math.PI * t) * lift, A[2] + (B[2] - A[2]) * t]); }
    g.add({ geo: GEO.tube(pts, 2.4, 8), pos: [0, 0, 0], color: w.color === "black" ? [0.13, 0.14, 0.16] : hex3(DIY_HEX[w.color] || "#888"), rough: 0.4, clear: 0.15, role: "wire", pick: { wire: w.id } });
    for (const P of [A, B]) g.add({ geo: GEO.cyl(4, 2.6, 4, 14), pos: [P[0], P[1] - 1.5, P[2]], ...MAT.tin, role: "wire", pick: { wire: w.id } }); } }

const DiyView3D = forwardRef(function DiyView3D({ kit, d, sim, ui, onHit, onHover }, ref) {
  const host = useRef(null), ov = useRef(null), tip = useRef(null), S = useRef({ pins: {}, spin: {}, mods: {} }); const live = useRef({}); live.current = { kit, d, sim, ui, onHit, onHover };
  const camera = kind => { const g = S.current.g; if (!g) return; g.cam.target = [700, 0, 500]; g.cam.theta = 0; g.cam.phi = kind === "top" ? 0.06 : 0.62; const r = g.cv.getBoundingClientRect(), ar = r.width / Math.max(1, r.height);
    const need = Math.max(1380 / ar, 1060); g.cam.dist = need / 2 / Math.tan(g.cam.fov / 2) * (kind === "top" ? 1.0 : 1.16); g.dirty = true; };
  const overlay = g => { const el = ov.current; if (!el) return; const { kit, d, sim, ui } = live.current, items = [];
    const lab = (p, t, cls = "c3zone") => { const q = g.project(p); if (q) items.push(`<span class="${cls}" style="left:${q.x}px;top:${q.y}px">${t}</span>`); };
    for (const m of Object.values(DM(kit))) { if (m.kind === "bldc" || m.kind === "coreless") { lab([m.x, 110, m.z], `${m.motor} · ${POSN[MPOS[m.motor]]}` + (m.kind === "coreless" ? ` · ${m.cw ? "CW" : "CCW"}` : "")); continue; }
      if (m.kind === "devkit") lab([m.x + m.w / 2, 60, m.z - 14], "ESP32 DevKit · USB ←"); else lab([m.x + m.w / 2, 46, m.z - 12], esc(m.short), "c3tag lbl");
      if (d.burnt[m.id]) lab([m.x + m.w / 2, 70, m.z + m.d / 2], "DAMAGED", "c3tag err"); }
    if (sim?.lamp >= 1) lab([700, 120, 830], "SMOKE STOPPER LIT · DISCONNECT", "c3tag err");
    if (sim?.esp === "brownout") lab([700, 90, 120], "ESP32 BROWNOUT · resets", "c3tag warn");
    for (const [k, r] of Object.entries(ui.running || {})) { const m = DM(kit)["mot" + k[1]]; lab([m.x, 140, m.z], r === "CW" ? "↻ CW" : "↺ CCW", "c3tag ok"); }
    el.innerHTML = items.join(""); };
  const sync = () => { const s = S.current, g = s.g; if (!g) return; const { kit, d, sim, ui } = live.current; if (s.kit !== kit) { buildStatic(s, kit); requestAnimationFrame(() => camera("iso")); }
    drawWires(s, d, kit); const M = s.mods;
    const led = (id, on) => { const L = M[id]?.led; if (L) L.emis = on ? scl(L.ledCol, 2.2) : [0, 0, 0]; };
    led("esp", sim.esp === "ok"); led("imu", sim.imu === "ok"); led("rx", sim.rx === "ok"); led("pdb", sim.powered && !d.burnt.pdb);
    for (const k of ["esp", "imu", "rx", "ldo", "pdb"]) if (M[k]?.board) M[k].board.emis = d.burnt[k] ? [-0.25, -0.25, -0.25] : [0, 0, 0];
    for (const [id, P] of Object.entries(s.pins)) { const hl = ui.pending === id ? [0.6, 0.4, 1] : ui.hover === id ? [1, 1, 1] : d.probe?.r === id ? [1, 0.3, 0.3] : d.probe?.b === id ? [0.85, 0.85, 0.9] : null;
      const cand = !hl && wireCand(id, ui.pending, d.wires); P.hl.alpha = hl ? 0.75 : cand ? 0.4 : 0; if (hl) P.hl.color = hl; else if (cand) P.hl.color = [0.2, 0.85, 0.95]; }
    g.remove(m => m.role === "probe");
    for (const [k, col] of [["r", "#ff4d4d"], ["b", "#cfd3dc"]]) { const id = d.probe?.[k]; if (!id || !s.pins[id]) continue; const p = s.pins[id].pos;
      g.add({ geo: GEO.cyl(0.8, 0.8, 12, 8), pos: [p[0], p[1], p[2]], ...MAT.steel, role: "probe" }); g.add({ geo: GEO.cyl(6, 7.5, 50, 20), pos: [p[0], p[1] + 12, p[2]], color: col, rough: 0.35, clear: 0.4, role: "probe" }); }
    const run = ui.running || {}; g.anim = Object.keys(run).length ? () => { for (const [k, sp] of Object.entries(s.spin)) { const r = run[k]; if (!r) continue; sp.ang += (r === "CW" ? -1 : 1) * 0.35; for (const m of sp.bell) m.rotY = sp.ang; } return true; } : null;
    g.dirty = true; g.shDirty = true; };
  useEffect(() => { const cv = document.createElement("canvas"); host.current.prepend(cv); let g; const s = S.current;
    try { g = new G3D(cv, { bg: "#0b0f15", onClick: ev => { const hit = g.pickAt(ev.clientX, ev.clientY); live.current.onHit(hit || null); },
      onHover: ev => { const hit = g.pickAt(ev.clientX, ev.clientY), id = hit?.pin || null; live.current.onHover(id);
        const t = tip.current; if (t) { if (id) { const r = host.current.getBoundingClientRect(), pi = dPinInfo(id); t.hidden = false; t.style.left = (ev.clientX - r.left + 14) + "px"; t.style.top = (ev.clientY - r.top + 10) + "px"; t.textContent = pi.label + (pi.desc ? " · " + pi.desc : ""); } else t.hidden = true; }
        cv.style.cursor = hit ? "pointer" : "grab"; }, onFrame: overlay }); }
    catch (err) { cv.remove(); host.current.dataset.error = "3D is not available in this browser."; return; }
    Object.assign(g.env, { sky: [0.42, 0.45, 0.52], gnd: [0.10, 0.09, 0.085], sun: 3.8, light: norm([-0.5, 0.66, 0.56]), fog: "#0b0f15", fogD: 1 / 4200, bgTop: "#1b2431", bgBot: "#06080b" }); g.shadow = { c: [700, 0, 500], r: 780 };
    s.g = g; buildStatic(s, live.current.kit); sync(); requestAnimationFrame(() => { g.resize(); camera("iso"); });
    if (/[?&]dbtest\b/.test(location.search)) window.__dbDiyPin = id => { const P = s.pins[id]; if (!P) return null; const q = g.project(P.pos), r = cv.getBoundingClientRect(); return q ? { x: r.left + q.x, y: r.top + q.y } : null; };
    return () => { g.destroy(); cv.remove(); s.g = null; s.pins = {}; s.wireSig = ""; s.kit = null; }; }, []);   // eslint-disable-line
  useEffect(() => { sync(); });
  useImperativeHandle(ref, () => ({ zoom(f) { const g = S.current.g; if (g) { g.cam.dist *= f; g.dirty = true; } }, camera }), []);
  return <div className="db-3d db-bench" ref={host}><div className="db-ov" ref={ov} /><div className="db-tip" ref={tip} hidden /></div>;
});
export default DiyView3D;
