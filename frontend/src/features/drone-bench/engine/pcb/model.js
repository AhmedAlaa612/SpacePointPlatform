/* PCB design for the ESP32 builds, as a model and a canvas renderer (ported from dpcb.js, dpcbgeo.js, dpcbroute.js,
   dpcbui.js, dpcbfab.js): the parts each bench module becomes, the nets from the bench wiring, footprints, the board
   outlines, copper geometry, pours, connectivity, IPC-2221 widths, DRC, the A* autorouter, ERC, the six steps, the
   schematic (SVG text), the board view (pcbDraw onto PV.cv), routing clicks, Gerber X2 + Excellon + BOM + CPL, and
   the 3D board that the micro build also uses as its frame.
   The working state p (pcbFresh()) is mutable, like an editor document: pcbUse(kit, p, diyBench) points the model at
   it, and the React screen saves a copy after each change. */
/* eslint-disable */
import { DM, dLinks, diyReference, dInspect, dMissions, diyUse, GP_IN_ONLY, GP_STRAP, GP_ADC1 } from "../diy/bench.js";
import { EXP_DIR, D2R } from "../quad.js";
import { G3D, GEO, TX, MAT, norm, grp, gAdd } from "../render3d.js";
const KLONG = { aio: "SpacePoint build · CrazyF411 AIO (Betaflight)", bl: "DIY · ESP32 flight controller, brushless", br: "DIY · ESP32 micro, brushed (ESP-Drone style)" };
const KIT = () => ({ long: KLONG[st.kit] });
const st = { kit: "bl" }; const CUR = { p: null, d: null };
const D = () => CUR.d || { wires: [], completed: {} };
/* hooks the screen provides: messages and the event log */
export const H = { toast() {}, log() {}, changed() {}, ui() {} };
/* editor hooks the old screen code calls: undo snapshot, "the board changed", "redraw the toolbar/hint/status" */
function pcbPush(){ const p=PC(); PV.undo.push(JSON.stringify({parts:p.parts,tracks:p.tracks,vias:p.vias})); if(PV.undo.length>60) PV.undo.shift(); }
function pcbChanged(full){ pcbInvalidate(full); PRATS=null; H.changed(); }
function pcbHint(){ H.ui(); } function pcbRenderTools(){ H.ui(); } function pcbStatus(){ H.ui("status"); }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function pcbUse(kit, p, d) { if (kit !== "aio") diyUse(kit, d || null); const changed = st.kit !== kit || CUR.p !== p || CUR.d !== d; st.kit = kit; CUR.p = p; CUR.d = d; if (changed) { pcbInvalidate(true); PRATS = null; } return p; }
/* ================= Phase 2 · PCB design: from the bench wiring to Gerber files =================
   A small EDA in the browser. The schematic is generated from the student's bench wiring (each bench module
   expands into the real parts it is made of), footprints are placed on a board outline that fits the airframe,
   traces are routed on two layers with widths sized by IPC-2221 for the current they carry, a ground pour is
   added, DRC runs against JLCPCB 2-layer rules, and RS-274X Gerbers + Excellon drill + BOM + CPL are exported.
   Units: millimetres, board origin at the centre, y down on screen (front of the drone = −y). */
const JLC={minW:0.127, minClr:0.127, viaDrill:0.3, viaDia:0.6, ring:0.13, edge:0.2, holeHole:0.5, silkW:0.153, silkH:1.0, mask:0.05};
/* ---------- footprint library (pad: [name, x, y, w, h, shape, drill]) ---------- */
const FPL={
  WROOM:{n:"ESP32-WROOM-32 (castellated, hand-solder pads)",body:[-9,-12.75,9,12.75],court:[-10.2,-13,10.2,14],h:3.1,kind:"module",keep:[-9,-12.75,9,-6.75],
    pads:(()=>{ const P=[]; for(let i=0;i<14;i++) P.push([String(i+1),-9,-5.26+i*1.27,2,0.9,"rect"]); for(let i=0;i<10;i++) P.push([String(15+i),-5.715+i*1.27,12.75,0.9,2,"rect"]);
      for(let i=0;i<14;i++) P.push([String(25+i),9,11.25-i*1.27,2,0.9,"rect"]); P.push(["39",0,1.5,4,4,"rect"]); return P; })()},
  QFN24:{n:"QFN-24 4×4 mm, 0.5 mm pitch",body:[-2,-2,2,2],court:[-2.6,-2.6,2.6,2.6],h:0.9,kind:"ic",
    pads:(()=>{ const P=[], o=[-1.25,-0.75,-0.25,0.25,0.75,1.25]; o.forEach((v,i)=>P.push([String(1+i),-1.95,v,0.8,0.3,"rect"])); o.forEach((v,i)=>P.push([String(7+i),v,1.95,0.3,0.8,"rect"]));
      o.forEach((v,i)=>P.push([String(13+i),1.95,-v,0.8,0.3,"rect"])); o.forEach((v,i)=>P.push([String(19+i),-v,-1.95,0.3,0.8,"rect"])); return P; })()},
  SOT223:{n:"SOT-223",body:[-3.25,-1.75,3.25,1.75],court:[-3.6,-4.4,3.6,4.4],h:1.6,kind:"ic",pads:[["1",-2.3,3.15,0.95,2,"rect"],["2",0,3.15,0.95,2,"rect"],["3",2.3,3.15,0.95,2,"rect"],["4",0,-3.15,3.25,2,"rect"]]},
  SOT23:{n:"SOT-23",body:[-1.45,-0.65,1.45,0.65],court:[-1.7,-1.75,1.7,1.75],h:1.0,kind:"ic",pads:[["1",-0.95,1.0,0.6,1.0,"rect"],["2",0.95,1.0,0.6,1.0,"rect"],["3",0,-1.0,0.6,1.0,"rect"]]},
  SOT235:{n:"SOT-23-5",body:[-1.45,-0.8,1.45,0.8],court:[-1.7,-1.9,1.7,1.9],h:1.0,kind:"ic",pads:[["1",-0.95,1.1,0.6,1.0,"rect"],["2",0,1.1,0.6,1.0,"rect"],["3",0.95,1.1,0.6,1.0,"rect"],["4",0.95,-1.1,0.6,1.0,"rect"],["5",-0.95,-1.1,0.6,1.0,"rect"]]},
  SOD123:{n:"SOD-123",body:[-1.35,-0.8,1.35,0.8],court:[-2.35,-0.95,2.35,0.95],h:1.1,kind:"diode",pads:[["1",-1.65,0,0.9,1.2,"rect"],["2",1.65,0,0.9,1.2,"rect"]]},
  R0805:{n:"0805 resistor",body:[-1,-0.62,1,0.62],court:[-1.7,-0.9,1.7,0.9],h:0.5,kind:"res",pads:[["1",-0.95,0,1.0,1.3,"rect"],["2",0.95,0,1.0,1.3,"rect"]]},
  C0805:{n:"0805 capacitor",body:[-1,-0.62,1,0.62],court:[-1.7,-0.9,1.7,0.9],h:1.0,kind:"cap",pads:[["1",-0.95,0,1.0,1.3,"rect"],["2",0.95,0,1.0,1.3,"rect"]]},
  PADS3:{n:"3 solder pads, 3 mm pitch",body:[-4.2,-1.4,4.2,1.4],court:[-4.3,-1.5,4.3,1.5],h:0,kind:"pads",pads:[["1",-3,0,2,2.4,"rect"],["2",0,0,2,2.4,"rect"],["3",3,0,2,2.4,"rect"]]},
  PADS4:{n:"4 solder pads, 2.2 mm pitch",body:[-4.1,-1.1,4.1,1.1],court:[-4.2,-1.2,4.2,1.2],h:0,kind:"pads",pads:[0,1,2,3].map(i=>[String(i+1),-3.3+i*2.2,0,1.4,2,"rect"])},
  PADS5:{n:"5 solder pads, 2.2 mm pitch",body:[-5.2,-1.1,5.2,1.1],court:[-5.3,-1.2,5.3,1.2],h:0,kind:"pads",pads:[0,1,2,3,4].map(i=>[String(i+1),-4.4+i*2.2,0,1.4,2,"rect"])},
  PADS6:{n:"6 solder pads, 2.0 mm pitch",body:[-5.6,-1.1,5.6,1.1],court:[-5.7,-1.2,5.7,1.2],h:0,kind:"pads",pads:[0,1,2,3,4,5].map(i=>[String(i+1),-5+i*2,0,1.2,2,"rect"])},
  JSTPH2:{n:"JST-PH 2-pin, top entry (B2B-PH-K-S)",body:[-3,-2.4,3,2.1],court:[-3.2,-2.6,3.2,2.4],h:4.5,kind:"conn",pads:[["1",-1,0,1.2,1.7,"rect",0.75],["2",1,0,1.2,1.7,"oval",0.75]]},
  MOT2:{n:"Motor lead pads (through-hole)",body:[-2.6,-1.1,2.6,1.1],court:[-2.7,-1.2,2.7,1.2],h:0,kind:"pads",pads:[["1",-1.5,0,1.8,1.8,"circle",0.9],["2",1.5,0,1.8,1.8,"circle",0.9]]},
};
/* ESP32-WROOM-32 pad → DevKit pin name (datasheet pin table) */
const WROOM_PIN={1:"GND",2:"3V3",3:"EN",4:"VP",5:"VN",6:"D34",7:"D35",8:"D32",9:"D33",10:"D25",11:"D26",12:"D27",13:"D14",14:"D12",15:"GND",16:"D13",23:"D15",24:"D2",25:"IO0",26:"D4",27:"RX2",28:"TX2",29:"D5",30:"D18",31:"D19",33:"D21",34:"RX0",35:"TX0",36:"D22",37:"D23",38:"GND",39:"GND"};
const WROOM_NAME={1:"GND",2:"3V3",3:"EN",4:"IO36/VP",5:"IO39/VN",6:"IO34",7:"IO35",8:"IO32",9:"IO33",10:"IO25",11:"IO26",12:"IO27",13:"IO14",14:"IO12",15:"GND",16:"IO13",17:"SD2",18:"SD3",19:"CMD",20:"CLK",21:"SD0",22:"SD1",23:"IO15",24:"IO2",25:"IO0",26:"IO4",27:"IO16",28:"IO17",29:"IO5",30:"IO18",31:"IO19",32:"NC",33:"IO21",34:"RXD0",35:"TXD0",36:"IO22",37:"IO23",38:"GND",39:"GND (pad)"};
const MPU_NAME={1:"CLKIN",2:"NC",3:"NC",4:"NC",5:"NC",6:"AUX_DA",7:"AUX_CL",8:"VLOGIC",9:"AD0",10:"REGOUT",11:"FSYNC",12:"INT",13:"VDD",14:"NC",15:"NC",16:"NC",17:"NC",18:"GND",19:"RESV",20:"CPOUT",21:"RESV",22:"CLKOUT",23:"SCL",24:"SDA"};
/* ---------- the parts each bench module becomes ---------- */
function pcbPartDefs(kit){ const P=[]; const add=(ref,fp,val,mpn,pads,x,y,rot,grp,ex={})=>P.push({ref,fp,val,mpn,pads,x,y,rot,grp,...ex});
  const u1={}; for(let i=1;i<=39;i++){ const p=WROOM_PIN[i]; u1[i]= !p? null : p==="GND"?"b:esp.GND": p==="3V3"?"b:esp.3V3": p==="EN"?"i:EN": p==="IO0"?"i:IO0": p==="RX0"?"i:RXD0": p==="TX0"?"i:TXD0": "b:esp."+p; }
  const bl=kit==="bl"; const g3="b:esp.GND";
  add("U1","WROOM","ESP32-WROOM-32E","ESP32-WROOM-32E-N4",u1,0,bl?-6:-7.5,0,"mcu",{from:"esp",note:"The DevKit's module, without its USB-serial chip and regulator."});
  add("U2","QFN24","MPU-6050","MPU-6050 (TDK InvenSense)",{1:"b:imu.GND",8:"b:imu.VCC",9:"b:imu.GND",10:"i:REGOUT",11:"b:imu.GND",12:"b:imu.INT",13:"b:imu.VCC",18:"b:imu.GND",20:"i:CPOUT",23:"b:imu.SCL",24:"b:imu.SDA"},0,bl?12:11,0,"imu",{from:"imu",note:"The bare IMU chip from the GY-521. AD0 to GND gives I²C address 0x68."});
  const ip=bl?[[3.8,11.6],[5.8,11.6],[7.8,11.6],[9.8,11.6],[11.8,11.6]]:[[4,9],[4,12.5],[6.5,9],[6.5,12.5],[9,9]];
  add("C5","C0805","100nF","0805 100nF 50V X7R",{1:"b:imu.VCC",2:"b:imu.GND"},...ip[0],1,"imu",{from:"imu",note:"VDD decoupling, as close to pin 13 as possible."});
  add("C6","C0805","100nF","0805 100nF 50V X7R",{1:"i:REGOUT",2:"b:imu.GND"},...ip[1],1,"imu",{from:"imu",note:"Regulator filter capacitor (REGOUT)."});
  add("C7","C0805","2.2nF","0805 2.2nF 50V X7R",{1:"i:CPOUT",2:"b:imu.GND"},...ip[2],1,"imu",{from:"imu",note:"Charge-pump capacitor (CPOUT)."});
  add("R5","R0805","4.7k","0805 4.7kΩ 1%",{1:"b:imu.SDA",2:"b:imu.VCC"},...ip[3],1,"imu",{from:"imu",note:"I²C pull-up on SDA (the GY-521 had these)."});
  add("R6","R0805","4.7k","0805 4.7kΩ 1%",{1:"b:imu.SCL",2:"b:imu.VCC"},...ip[4],1,"imu",{from:"imu",note:"I²C pull-up on SCL."});
  const mp=bl?[[-12.3,-13],[-12.3,-9.4],[-12.3,-5.8],[-12.3,-2.2]]:[[-12.5,-11.5],[-12.5,-8],[-12.5,-4.5],[-12.5,-1]];
  add("C1","C0805","10µF","0805 10µF 10V X5R",{1:"b:esp.3V3",2:g3},...mp[0],1,"mcu",{from:"esp",note:"Bulk capacitor on 3V3: Wi-Fi transmit bursts pull 300+ mA."});
  add("C2","C0805","100nF","0805 100nF 50V X7R",{1:"b:esp.3V3",2:g3},...mp[1],1,"mcu",{from:"esp",note:"Decoupling at the module's 3V3 pin."});
  add("R1","R0805","10k","0805 10kΩ 1%",{1:"b:esp.3V3",2:"i:EN"},...mp[2],1,"mcu",{from:"esp",note:"EN pull-up: the chip runs when EN is high."});
  add("C3","C0805","1µF","0805 1µF 25V X5R",{1:"i:EN",2:g3},...mp[3],1,"mcu",{from:"esp",note:"EN delay: holds reset until the supply is stable."});
  add("R2","R0805","10k","0805 10kΩ 1%",{1:"b:esp.3V3",2:"i:IO0"},12.5*(bl?0.984:1),4,1,"mcu",{from:"esp",note:"IO0 pull-up: boots from flash. Pull IO0 to GND on the programming pads to flash it."});
  add("J4","PADS6","PROG","solder pads (USB-serial adapter)",{1:g3,2:"b:esp.3V3",3:"i:TXD0",4:"i:RXD0",5:"i:EN",6:"i:IO0"},bl?16.2:17,bl?7.5:-10,1,"mcu",{from:"esp",note:"Programming pads for a 3.3 V USB-serial adapter: GND, 3V3, TX0, RX0, EN, IO0 (replaces the DevKit's CP2102)."});
  add("J3","PADS4","RX","solder pads",{1:"b:rx.5V",2:"b:rx.GND",3:"b:rx.TX",4:"b:rx.RX"},bl?-16.2:-17,bl?-8:-10,1,"radio",{from:"rx",note:"ELRS receiver pads: power, ground, receiver TX (to IO16), receiver RX (from IO17)."});
  if(bl){
    add("U3","SOT223","AMS1117-3.3","AMS1117-3.3",{1:g3,2:"b:esp.3V3",3:"b:esp.VIN",4:"b:esp.3V3"},-13.8,6.5,0,"power",{from:"esp",note:"The DevKit's 3.3 V regulator, fed from the PDB's 5 V BEC."});
    add("C4","C0805","10µF","0805 10µF 10V X5R",{1:"b:esp.VIN",2:g3},-12.3,13,1,"power",{from:"esp",note:"Input capacitor of the regulator."});
    add("J1","PADS3","PWR","solder pads",{1:"b:pdb.5V",2:"b:pdb.G",3:"b:pdb.VBAT"},-4,16.4,0,"power",{from:"pdb",note:"From the PDB: 5 V BEC, ground and VBAT for the sense divider."});
    add("J2","PADS5","ESC","solder pads",{1:"b:esc1.SIG",2:"b:esc2.SIG",3:"b:esc3.SIG",4:"b:esc4.SIG",5:"b:esc1.SG"},16.2,-5,1,"motors",{from:"esc",note:"ESC signal pads M1–M4 and signal ground."});
    add("R3","R0805","10k","0805 10kΩ 1%",{1:"b:div.IN",2:"b:div.OUT"},7,15.8,0,"sense",{from:"div",note:"Divider top: 12.6 V → 2.68 V at the ADC."});
    add("R4","R0805","2.7k","0805 2.7kΩ 1%",{1:"b:div.OUT",2:"b:div.GND"},10.8,15.8,0,"sense",{from:"div",note:"Divider bottom."});
  } else {
    add("U3","SOT235","ME6211-3.3","ME6211C33M5G-N",{1:"b:ldo.VIN",2:"b:ldo.GND",3:"b:ldo.VIN",5:"b:ldo.3V3"},-8,12,0,"power",{from:"ldo",note:"Low-dropout 3.3 V regulator. EN tied to VIN."});
    add("C4","C0805","1µF","0805 1µF 25V X5R",{1:"b:ldo.VIN",2:"b:ldo.GND"},-11,12,1,"power",{from:"ldo",note:"LDO input capacitor."});
    add("C8","C0805","1µF","0805 1µF 25V X5R",{1:"b:ldo.3V3",2:"b:ldo.GND"},-5,12,1,"power",{from:"ldo",note:"LDO output capacitor (stability)."});
    add("J1","JSTPH2","BATT","B2B-PH-K-S (JST)",{1:"b:bat.+",2:"b:bat.-"},0,17,0,"power",{from:"bat",note:"1S battery connector. Pin 1 is +."});
    add("C9","C0805","10µF","0805 10µF 10V X5R",{1:"b:bat.+",2:"b:bat.-"},5,17,0,"power",{from:"bat",note:"Bulk capacitor at the battery: soaks up motor current spikes."});
    add("R3","R0805","100k","0805 100kΩ 1%",{1:"b:div.IN",2:"b:div.OUT"},12.5,8,1,"sense",{from:"div",note:"Divider top: 4.2 V → 2.1 V."});
    add("R4","R0805","100k","0805 100kΩ 1%",{1:"b:div.OUT",2:"b:div.GND"},12.5,11.5,1,"sense",{from:"div",note:"Divider bottom."});
    for(const [k,sx,sy] of [["1",1,1],["2",1,-1],["3",-1,1],["4",-1,-1]]){ const d="drv"+k;
      add("RG"+k,"R0805","100Ω","0805 100Ω 1%",{1:`b:${d}.IN`,2:`i:G${k}`},19*sx,22.5*sy,0,"motors",{from:d,note:`Gate resistor M${k}: limits the GPIO current while the gate charges.`});
      add("RP"+k,"R0805","10k","0805 10kΩ 1%",{1:`i:G${k}`,2:`b:${d}.GND`},22.2*sx,19*sy,1,"motors",{from:d,note:`Gate pull-down M${k}: motor off while the ESP32 boots.`});
      add("Q"+k,"SOT23","AO3400A","AO3400A (or SI2302)",{1:`i:G${k}`,2:`b:${d}.GND`,3:`b:${d}.M-`},23.5*sx,23.2*sy,sy<0?2:0,"motors",{from:d,note:`Low-side N-MOSFET for M${k}. Logic-level gate: fully on at 3.3 V.`});
      add("D"+k,"SOD123","B5819W","B5819W (Schottky 1 A 40 V)",{1:`b:${d}.V+`,2:`b:${d}.M-`},26.5*sx,26.7*sy,0,"motors",{from:d,note:`Flyback diode across M${k}: the motor's inductance kicks back when the MOSFET turns off.`});
      add("MOT"+k,"MOT2","MOTOR","716 coreless motor leads",{1:`b:mot${k}.+`,2:`b:mot${k}.-`},29.5*sx,29.5*sy,0,"motors",{from:"mot"+k,note:`Motor M${k} lead pads (${EXP_DIR["M"+k]}).`});
    }
  }
  return P; }
/* current (A) each pad sinks, and which pad sources each power net */
function pcbPadCurrent(kit,ref,pad){ const bl=kit==="bl";
  const T=bl? {"U3.3":0.5,"J3.1":0.12,"U1.2":0.45,"U1.1":0.45,"U3.1":0.5,"J3.2":0.12,"J2.5":0.02} : {"U3.1":0.35,"U3.2":0.35,"U1.2":0.3,"U1.1":0.3,"J3.1":0.1,"J3.2":0.1};
  if(!bl&&/^MOT\d$/.test(ref)) return pad==="1"||pad==="2"?1.5:0; if(!bl&&/^Q\d$/.test(ref)) return pad==="2"||pad==="3"?1.5:0;
  return T[ref+"."+pad]||0; }
function pcbSources(kit){ return kit==="bl"? {"+5V":"J1.1","GND":"J1.2","+3V3":"U3.2"} : {"VBAT":"J1.1","GND":"J1.2","+3V3":"U3.5",...Object.fromEntries([1,2,3,4].map(k=>[`M${k}_D`,`MOT${k}.2`]))}; }
/* ---------- board outlines ---------- */
function pcbOutline(kit){ if(kit==="bl"){ const s=18, r=3, P=[]; for(const [cx,cy,a0] of [[s-r,-s+r,-90],[s-r,s-r,0],[-s+r,s-r,90],[-s+r,-s+r,180]]) for(let i=0;i<=6;i++){ const a=(a0+i*15)*D2R; P.push([cx+r*Math.cos(a),cy+r*Math.sin(a)]); } return P; }
  const s=20, w=5, c=30, P=[]; const R=([x,y])=>[-y,x]; const q=[]; q.push([s-w*Math.SQRT2,-s]); const phi=-Math.PI/4;
  for(let i=0;i<=10;i++){ const a=phi-Math.PI/2+i*Math.PI/10; q.push([c+w*Math.cos(a),-c+w*Math.sin(a)]); } q.push([s,-s+w*Math.SQRT2]);
  let cur=q; for(let k=0;k<4;k++){ P.push(...cur); cur=cur.map(R); } return P; }
function pcbHoles(kit){ return kit==="bl"? [[-15.25,-15.25],[15.25,-15.25],[-15.25,15.25],[15.25,15.25]].map(([x,y])=>({x,y,d:3.2})) : []; }
const PCB_BOARD={bl:{w:36,h:36,t:"36 × 36 mm, 4 × M3 on 30.5 mm (fits the V2 frame standoffs directly)"},br:{w:70,h:70,t:"40 × 40 mm centre, four 10 mm arms, motors on a 90 mm diagonal (46 mm props)"}};
/* ---------- state ---------- */
function pcbFresh(){ return {src:"bench", parts:{}, tracks:[], vias:[], pour:st.kit==="br"?{F:"VBAT",B:"GND"}:{F:null,B:"GND"}, rules:{oz:1,dT:20,clr:0.2,minW:0.15,edge:0.3,sigW:0.2}, rulesOk:false, schSeen:false, exported:false, view:"sch", step:"sch", tool:"move", layer:"F", show:{F:true,B:true,silk:true,pour:true,rats:true}}; }
const PC=()=>CUR.p;
let PCBD=null;   // derived design: parts with pads, nets
function pcbDesign(){ const kit=st.kit, p=PC(); const key=kit+"|"+p.src+"|"+JSON.stringify(D().wires)+"|"+JSON.stringify(p.parts); if(PCBD&&PCBD.key===key) return PCBD; PCBG=null; PCB_REV++;
  // bench nets: the student's wiring or the reference wiring
  const wires=p.src==="ref"?diyReference():D().wires; const par={}; const f=x=>{ par[x] ??= x; while(par[x]!==x){ par[x]=par[par[x]]; x=par[x]; } return x; };
  for(const w of wires) par[f(w.a)]=f(w.b); for(const m of Object.values(DM())) for(const [a,b] of dLinks(m)) par[f(a)]=f(b);
  const defs=pcbPartDefs(kit); const groups={};
  for(const d of defs) for(const [pad,k] of Object.entries(d.pads)){ if(!k) continue; const key2=k.startsWith("b:")?"b:"+f(k.slice(2)):k; (groups[key2] ||= []).push(d.ref+"."+pad); }
  // bench pins that each group came from (for naming)
  const benchOf={}; for(const d of defs) for(const [pad,k] of Object.entries(d.pads)) if(k&&k.startsWith("b:")) (benchOf["b:"+f(k.slice(2))] ||= new Set()).add(k.slice(2));
  const nets={}, padNet={}; let auto=1; const used=new Set();
  const nameOf=(key)=>{ const B=[...(benchOf[key]||[])]; const has=re=>B.some(b=>re.test(b)); const nm=[];
    if(has(/^(bat\.-|pdb\.(G|BAT-)|esp\.GND|rail\.N|ldo\.GND)/)) nm.push("GND"); if(has(/^(bat\.\+|pdb\.(VBAT|BAT\+)|rail\.P|drv\d\.V\+)/)) nm.push("VBAT"); if(has(/^pdb\.5V/)) nm.push("+5V"); if(has(/^(esp\.3V3|ldo\.3V3)$/)) nm.push("+3V3");
    if(has(/^esp\.VIN$/)&&!nm.includes("+5V")&&kit==="bl") nm.push("+5V");
    if(!nm.length){ if(has(/imu\.SDA/)) nm.push("SDA"); else if(has(/imu\.SCL/)) nm.push("SCL"); else if(has(/imu\.INT/)) nm.push("IMU_INT"); else if(has(/rx\.TX/)) nm.push("CRSF_RX"); else if(has(/rx\.RX/)) nm.push("CRSF_TX"); else if(has(/div\.OUT/)) nm.push("VBAT_SENSE");
      else { const m=B.map(b=>b.match(/^(?:esc|drv)(\d)\.(SIG|IN)$/)).find(Boolean); const d=B.map(b=>b.match(/^drv(\d)\.M-$/)).find(Boolean); if(m) nm.push("M"+m[1]); else if(d) nm.push(`M${d[1]}_D`); } }
    if(key.startsWith("i:")){ const n=key.slice(2); nm.push({EN:"EN",IO0:"IO0",RXD0:"RXD0",TXD0:"TXD0",REGOUT:"REGOUT",CPOUT:"CPOUT"}[n]||(n.match(/^G(\d)$/)?`M${n[1]}_G`:n)); }
    return nm; };
  const singles=[];
  for(const [key,pads] of Object.entries(groups)){ if(pads.length<2){ singles.push(pads[0]); padNet[pads[0]]=null; continue; } const nm=nameOf(key); let name=nm[0]||("N$"+(auto++)); if(used.has(name)){ let i=2; while(used.has(name+"_"+i)) i++; name=name+"_"+i; } used.add(name);
    nets[name]={name, key, pads, conflict:nm.length>1?nm:null}; for(const pd of pads) padNet[pd]=name; }
  const parts=defs.map(d=>{ const s=p.parts[d.ref]; return {...d, fpd:FPL[d.fp], x:s?.x??null, y:s?.y??null, rot:s?.rot??d.rot, placed:!!s}; });
  PCBD={key, singles, parts, pmap:Object.fromEntries(parts.map(q=>[q.ref,q])), nets, padNet, defs, outline:pcbOutline(kit), holes:pcbHoles(kit)}; return PCBD; }
let PCB_REV=1; function pcbInvalidate(full){ if(full&&PCBD) PCBD.key=null; PCBG=null; PCB_REV++; }
/* place / reference placement */
function pcbAutoPlace(){ const p=PC(); for(const d of pcbPartDefs(st.kit)) p.parts[d.ref]={x:d.x,y:d.y,rot:d.rot}; pcbInvalidate(); }
function pcbUnplaced(){ const D_=pcbDesign(); return D_.parts.filter(q=>!q.placed); }

/* ---------- PCB geometry: copper items, distances, connectivity, pour, currents, DRC ---------- */
const rotPt=(x,y,r)=>{ for(let i=0;i<(r&3);i++){ const t=x; x=-y; y=t; } return [x,y]; };
function rotRect(b,r,ox,oy){ const c=[[b[0],b[1]],[b[2],b[3]]].map(([x,y])=>rotPt(x,y,r)); return [ox+Math.min(c[0][0],c[1][0]),oy+Math.min(c[0][1],c[1][1]),ox+Math.max(c[0][0],c[1][0]),oy+Math.max(c[0][1],c[1][1])]; }
let PCBG=null, PCB_ID=1;
function pcbGeom(){ if(PCBG) return PCBG; const Dd=pcbDesign(), p=PC(); const items=[];
  for(const q of Dd.parts){ if(!q.placed) continue; for(const [n,px,py,w,h,shape,drill] of q.fpd.pads){ const [rx,ry]=rotPt(px,py,q.rot), odd=q.rot&1;
      items.push({k:"pad",ref:q.ref,pad:n,net:Dd.padNet[q.ref+"."+n]||null,x:q.x+rx,y:q.y+ry,w:odd?h:w,h:odd?w:h,shape,drill:drill||0,L:drill?"FB":"F"}); }
    if(q.fpd.keep){ const r=rotRect(q.fpd.keep,q.rot,q.x,q.y); items.push({k:"keep",ref:q.ref,net:"#keep",x:(r[0]+r[2])/2,y:(r[1]+r[3])/2,w:r[2]-r[0],h:r[3]-r[1],shape:"rect",L:"FB"}); } }
  for(const t of p.tracks) items.push({k:"seg",id:t.id,net:t.net,L:t.L,w:t.w,x1:t.a[0],y1:t.a[1],x2:t.b[0],y2:t.b[1]});
  for(const v of p.vias) items.push({k:"via",id:v.id,net:v.net,x:v.x,y:v.y,d:JLC.viaDia,drill:JLC.viaDrill,L:"FB"});
  for(const h of Dd.holes) items.push({k:"hole",net:"#hole",x:h.x,y:h.y,d:h.d,drill:h.d,L:"FB"});
  items.forEach((it,i)=>{ it.i=i; it.P=prim(it); });
  const H=new Map(), B=2; const bb=P=>P.t==="r"?[P.cx-P.hw,P.cy-P.hh,P.cx+P.hw,P.cy+P.hh]:[Math.min(P.x1,P.x2)-P.r,Math.min(P.y1,P.y2)-P.r,Math.max(P.x1,P.x2)+P.r,Math.max(P.y1,P.y2)+P.r];
  for(const it of items){ const b=bb(it.P); it.bb=b; for(let i=Math.floor(b[0]/B);i<=Math.floor(b[2]/B);i++) for(let j=Math.floor(b[1]/B);j<=Math.floor(b[3]/B);j++){ const k=i+","+j; if(!H.has(k)) H.set(k,[]); H.get(k).push(it); } }
  let stamp=1; PCBG={items, H, B, near(b,pad=0){ const out=[]; const sm=++stamp; for(let i=Math.floor((b[0]-pad)/B);i<=Math.floor((b[2]+pad)/B);i++) for(let j=Math.floor((b[1]-pad)/B);j<=Math.floor((b[3]+pad)/B);j++){ const L=H.get(i+","+j); if(L) for(const it of L){ if(it._s!==sm){ it._s=sm; out.push(it); } } } return out; }};
  return PCBG; }
function prim(it){ if(it.k==="seg") return {t:"c",x1:it.x1,y1:it.y1,x2:it.x2,y2:it.y2,r:it.w/2};
  if(it.k==="via"||it.k==="hole") return {t:"c",x1:it.x,y1:it.y,x2:it.x,y2:it.y,r:it.d/2};
  if(it.shape==="circle") return {t:"c",x1:it.x,y1:it.y,x2:it.x,y2:it.y,r:Math.min(it.w,it.h)/2};
  if(it.shape==="oval"){ const r=Math.min(it.w,it.h)/2, dx=it.w/2-r, dy=it.h/2-r; return {t:"c",x1:it.x-dx,y1:it.y-dy,x2:it.x+dx,y2:it.y+dy,r}; }
  return {t:"r",cx:it.x,cy:it.y,hw:it.w/2,hh:it.h/2}; }
function ptSeg(px,py,x1,y1,x2,y2){ const dx=x2-x1, dy=y2-y1, L=dx*dx+dy*dy; let t=L?((px-x1)*dx+(py-y1)*dy)/L:0; t=t<0?0:t>1?1:t; return Math.hypot(px-x1-t*dx,py-y1-t*dy); }
function segX(a1,a2,b1,b2,c1,c2,d1,d2){ const o=(px,py,qx,qy,rx,ry)=>Math.sign((qx-px)*(ry-py)-(qy-py)*(rx-px)); return o(a1,a2,b1,b2,c1,c2)!==o(a1,a2,b1,b2,d1,d2)&&o(c1,c2,d1,d2,a1,a2)!==o(c1,c2,d1,d2,b1,b2); }
function segSeg(x1,y1,x2,y2,x3,y3,x4,y4){ if(segX(x1,y1,x2,y2,x3,y3,x4,y4)) return 0; return Math.min(ptSeg(x1,y1,x3,y3,x4,y4),ptSeg(x2,y2,x3,y3,x4,y4),ptSeg(x3,y3,x1,y1,x2,y2),ptSeg(x4,y4,x1,y1,x2,y2)); }
function ptRect(px,py,R){ const dx=Math.max(0,Math.abs(px-R.cx)-R.hw), dy=Math.max(0,Math.abs(py-R.cy)-R.hh); return Math.hypot(dx,dy); }
function segRect(x1,y1,x2,y2,R){ const l=R.cx-R.hw, r=R.cx+R.hw, t=R.cy-R.hh, b=R.cy+R.hh;
  // Liang–Barsky: does the segment touch the rectangle?
  let u0=0,u1=1; const dx=x2-x1, dy=y2-y1; const cl=(p,q)=>{ if(p===0) return q>=0; const u=q/p; if(p<0){ if(u>u1) return false; if(u>u0) u0=u; } else { if(u<u0) return false; if(u<u1) u1=u; } return true; };
  if(cl(-dx,x1-l)&&cl(dx,r-x1)&&cl(-dy,y1-t)&&cl(dy,b-y1)) return 0;
  return Math.min(ptRect(x1,y1,R),ptRect(x2,y2,R),ptSeg(l,t,x1,y1,x2,y2),ptSeg(r,t,x1,y1,x2,y2),ptSeg(l,b,x1,y1,x2,y2),ptSeg(r,b,x1,y1,x2,y2)); }
function primDist(A,B){ if(A.t==="c"&&B.t==="c") return segSeg(A.x1,A.y1,A.x2,A.y2,B.x1,B.y1,B.x2,B.y2)-A.r-B.r;
  if(A.t==="c") return segRect(A.x1,A.y1,A.x2,A.y2,B)-A.r; if(B.t==="c") return segRect(B.x1,B.y1,B.x2,B.y2,A)-B.r;
  const dx=Math.max(0,Math.abs(A.cx-B.cx)-A.hw-B.hw), dy=Math.max(0,Math.abs(A.cy-B.cy)-A.hh-B.hh); return Math.hypot(dx,dy); }
function primPt(A,x,y){ return A.t==="c"? ptSeg(x,y,A.x1,A.y1,A.x2,A.y2)-A.r : ptRect(x,y,A)-(0); }
const onL=(it,L)=>it.L.includes(L);
const shareL=(a,b)=>(a.L.includes("F")&&b.L.includes("F"))||(a.L.includes("B")&&b.L.includes("B"));
function inPoly(P,x,y){ let c=false; for(let i=0,j=P.length-1;i<P.length;j=i++){ const [xi,yi]=P[i],[xj,yj]=P[j]; if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) c=!c; } return c; }
function polyDistPrim(P,A){ let m=1e9; for(let i=0,j=P.length-1;i<P.length;j=i++){ const [x1,y1]=P[j],[x2,y2]=P[i]; const d=A.t==="c"? segSeg(A.x1,A.y1,A.x2,A.y2,x1,y1,x2,y2)-A.r : segRect(x1,y1,x2,y2,A); if(d<m) m=d; } return m; }
/* ---------- pour (raster, 10 px/mm) ---------- */
const POUR_RES=10;
function pcbPourLayer(L){ const p=PC(), net=p.pour[L]; if(!net) return null; const G=pcbGeom(), Dd=pcbDesign(); const O=Dd.outline;
  const xs=O.map(q=>q[0]), ys=O.map(q=>q[1]); const x0=Math.min(...xs)-1, y0=Math.min(...ys)-1, W=Math.ceil((Math.max(...xs)-x0+1)*POUR_RES), Hh=Math.ceil((Math.max(...ys)-y0+1)*POUR_RES);
  const cv=document.createElement("canvas"); cv.width=W; cv.height=Hh; const x=cv.getContext("2d"); const T=(v,o)=>(v-o)*POUR_RES; const clr=p.rules.clr;
  x.fillStyle="#000"; x.fillRect(0,0,W,Hh); x.beginPath(); O.forEach(([a,b],i)=>i?x.lineTo(T(a,x0),T(b,y0)):x.moveTo(T(a,x0),T(b,y0))); x.closePath(); x.fillStyle="#fff"; x.fill();
  x.strokeStyle="#000"; x.lineWidth=2*p.rules.edge*POUR_RES; x.lineJoin="round"; x.stroke(); x.fillStyle="#000"; x.strokeStyle="#000"; x.lineCap="round";
  for(const it of G.items){ if(!onL(it,L)||it.net===net) continue; const P=it.P; const e=it.k==="hole"?Math.max(clr,0.5):clr;
    if(P.t==="r"){ x.fillRect(T(P.cx-P.hw-e,x0),T(P.cy-P.hh-e,y0),(2*P.hw+2*e)*POUR_RES,(2*P.hh+2*e)*POUR_RES); }
    else { x.lineWidth=(2*P.r+2*e)*POUR_RES; x.beginPath(); x.moveTo(T(P.x1,x0),T(P.y1,y0)); x.lineTo(T(P.x2,x0)+0.01,T(P.y2,y0)); x.stroke(); } }
  const img=x.getImageData(0,0,W,Hh).data; const lab=new Int32Array(W*Hh); for(let i=0;i<W*Hh;i++) lab[i]=img[i*4]>127?-1:0;
  let nid=0; const stack=new Int32Array(W*Hh); const size=[0];
  for(let i=0;i<W*Hh;i++){ if(lab[i]!==-1) continue; nid++; let sp=0; stack[sp++]=i; lab[i]=nid; let n=0;
    while(sp){ const c=stack[--sp]; n++; const cx=c%W, cy=(c-cx)/W; if(cx>0&&lab[c-1]===-1){ lab[c-1]=nid; stack[sp++]=c-1; } if(cx<W-1&&lab[c+1]===-1){ lab[c+1]=nid; stack[sp++]=c+1; } if(cy>0&&lab[c-W]===-1){ lab[c-W]=nid; stack[sp++]=c-W; } if(cy<Hh-1&&lab[c+W]===-1){ lab[c+W]=nid; stack[sp++]=c+W; } }
    size[nid]=n; }
  const at=(px,py)=>{ const i=Math.round(T(px,x0)), j=Math.round(T(py,y0)); if(i<0||j<0||i>=W||j>=Hh) return 0; return lab[j*W+i]; };
  const hitIsl=(it)=>{ const S=new Set(); if(it.k==="seg"){ for(let t=0;t<=1.001;t+=0.25){ const v=at(it.x1+(it.x2-it.x1)*t,it.y1+(it.y2-it.y1)*t); if(v>0) S.add(v); } }
    else { const P=it.P; const pts=P.t==="r"?[[P.cx,P.cy],[P.cx-P.hw,P.cy],[P.cx+P.hw,P.cy],[P.cx,P.cy-P.hh],[P.cx,P.cy+P.hh]]:[[P.x1,P.y1],[P.x2,P.y2],[P.x1+P.r,P.y1],[P.x1-P.r,P.y1],[P.x1,P.y1+P.r],[P.x1,P.y1-P.r]]; for(const [a,b] of pts){ const v=at(a,b); if(v>0) S.add(v); } }
    return [...S]; };
  const live=new Set(), touch=new Map(); for(const it of G.items){ if(it.net!==net||!onL(it,L)) continue; const I=hitIsl(it); if(I.length){ touch.set(it.i,I); I.forEach(v=>live.add(v)); } }
  return {L,net,W,H:Hh,x0,y0,lab,live,touch,size}; }
let PCBP={key:null,F:null,B:null};
function pcbPours(){ const p=PC(); pcbGeom(); const k=PCB_REV+"|"+JSON.stringify([p.pour,p.rules]); if(PCBP.key===k) return PCBP;
  PCBP={key:k,F:pcbPourLayer("F"),B:pcbPourLayer("B")}; return PCBP; }
/* ---------- connectivity ---------- */
function pcbConn(opt={}){ const G=pcbGeom(), Po=opt.noPour?{F:null,B:null}:pcbPours(); const N=G.items.length; const par=new Int32Array(N+4000).map((_,i)=>i); const f=x=>{ while(par[x]!==x){ par[x]=par[par[x]]; x=par[x]; } return x; }; const u=(a,b)=>{ a=f(a); b=f(b); if(a!==b) par[a]=b; };
  const adj=G.items.map(()=>[]);
  for(const a of G.items){ if(!a.net||a.net[0]==="#") continue; for(const b of G.near(a.bb,0.01)){ if(b.i<=a.i||b.net!==a.net||!shareL(a,b)) continue; if(primDist(a.P,b.P)<=0.002){ u(a.i,b.i); adj[a.i].push(b.i); adj[b.i].push(a.i); } } }
  // pour islands become extra nodes
  let nx=N; const islNode={}; for(const L of ["F","B"]){ const P=Po[L]; if(!P) continue; for(const [i,isl] of P.touch){ for(const v of isl){ const key=L+v; if(islNode[key]===undefined){ islNode[key]=nx++; adj.push([]); } u(i,islNode[key]); adj[i].push(islNode[key]); adj[islNode[key]].push(i); } } }
  const comps={}; for(const it of G.items){ if(!it.net||it.net[0]==="#") continue; const r=f(it.i); ((comps[it.net] ||= {})[r] ||= []).push(it); }
  return {f,adj,comps,islNode,nx}; }
function pcbRats(){ const C=pcbConn(); const lines=[]; let unrouted=0; const per={};
  for(const [net,cm] of Object.entries(C.comps)){ const groups=Object.values(cm).map(g=>g.filter(it=>it.k==="pad"||it.k==="via").map(it=>[it.x,it.y])).filter(g=>g.length); if(groups.length<2) continue;
    // Prim over components (nearest points)
    const inT=[0], rest=groups.map((_,i)=>i).slice(1); while(rest.length){ let best=null; for(const a of inT) for(const b of rest){ for(const pa of groups[a]) for(const pb of groups[b]){ const d=Math.hypot(pa[0]-pb[0],pa[1]-pb[1]); if(!best||d<best.d) best={d,a,b,pa,pb}; } }
      lines.push({net,a:best.pa,b:best.pb}); inT.push(best.b); rest.splice(rest.indexOf(best.b),1); unrouted++; per[net]=(per[net]||0)+1; } }
  return {lines,unrouted,per,C}; }
/* ---------- IPC-2221 trace width ---------- */
function ipcW(I,dT,oz){ if(I<=0) return 0; const A=Math.pow(I/(0.048*Math.pow(dT,0.44)),1/0.725); return A/(1.378*oz)*0.0254; }
function pcbNeedW(I){ const r=PC().rules; return Math.max(r.minW,ipcW(I,r.dT,r.oz)); }
function pcbNetMaxI(net){ const Dd=pcbDesign(); const n=Dd.nets[net]; if(!n) return 0.02; let s=0, m=0; for(const pd of n.pads){ const [ref,pad]=pd.split("."); const c=pcbPadCurrent(st.kit,ref,pad); s+=c; m=Math.max(m,c); } return Math.max(0.02,pcbSources(st.kit)[net]?s:m); }
function pcbSegCurrents(rats){ const G=pcbGeom(), C=(rats||pcbRats()).C; const out={}; const src=pcbSources(st.kit); const p=PC();
  for(const [net,sp] of Object.entries(src)){ const [ref,pad]=sp.split("."); const s0=G.items.find(it=>it.k==="pad"&&it.ref===ref&&it.pad===pad); if(!s0) continue;
    const parent=new Map([[s0.i,-1]]), order=[s0.i]; for(let q=0;q<order.length;q++){ for(const nb of C.adj[order[q]]||[]){ if(!parent.has(nb)){ parent.set(nb,order[q]); order.push(nb); } } }
    const sum=new Map(); for(let q=order.length-1;q>=0;q--){ const n=order[q]; const it=G.items[n]; let s=(sum.get(n)||0)+(it&&it.k==="pad"&&it.i!==s0.i?pcbPadCurrent(st.kit,it.ref,it.pad):0); sum.set(n,s); const pa=parent.get(n); if(pa>=0) sum.set(pa,(sum.get(pa)||0)+s); }
    for(const [n,s] of sum){ const it=G.items[n]; if(it&&it.k==="seg"&&!(p.pour[it.L]===net)) out[it.id]=s; } }
  return out; }
/* ---------- DRC ---------- */
function pcbDRC(){ const Dd=pcbDesign(), G=pcbGeom(), p=PC(), r=p.rules; const E=[]; const add=(sev,t,x,y,cat)=>E.push({sev,t,x,y,cat});
  const un=pcbUnplaced(); if(un.length) add("e",`${un.length} part${un.length>1?"s":""} not placed yet: ${un.slice(0,6).map(q=>q.ref).join(", ")}${un.length>6?"…":""}`,0,0,"place");
  const O=Dd.outline; const court=q=>rotRect(q.fpd.court,q.rot,q.x,q.y);
  for(const q of Dd.parts){ if(!q.placed) continue; let c=court(q); if(q.fp==="WROOM"){ const k=rotRect([q.fpd.court[0],-6.75,q.fpd.court[2],q.fpd.court[3]],q.rot,q.x,q.y); c=k; }
    const out=[[c[0],c[1]],[c[2],c[1]],[c[0],c[3]],[c[2],c[3]]].some(([x,y])=>!inPoly(O,x,y)); if(out) add("e",`${q.ref} sticks out of the board outline`,q.x,q.y,"place"); }
  const PL=Dd.parts.filter(q=>q.placed); for(let i=0;i<PL.length;i++) for(let j=i+1;j<PL.length;j++){ const a=court(PL[i]), b=court(PL[j]); if(a[0]<b[2]-0.01&&b[0]<a[2]-0.01&&a[1]<b[3]-0.01&&b[1]<a[3]-0.01) add("e",`${PL[i].ref} and ${PL[j].ref} overlap`,(a[0]+a[2]+b[0]+b[2])/4,(a[1]+a[3]+b[1]+b[3])/4,"place"); }
  for(const h of Dd.holes) for(const q of PL){ const c=court(q); const dx=Math.max(0,c[0]-h.x,h.x-c[2]), dy=Math.max(0,c[1]-h.y,h.y-c[3]); if(Math.hypot(dx,dy)<h.d/2+0.3) add("e",`${q.ref} is on a mounting hole`,h.x,h.y,"place"); }
  // clearances
  const seen=new Set();
  for(const a of G.items){ if(a.k==="keep") continue; for(const b of G.near(a.bb,r.clr+0.6)){ if(b.i<=a.i||b.k==="keep") continue; if(!shareL(a,b)) continue;
      if(a.k==="pad"&&b.k==="pad"&&a.ref===b.ref) continue; const hole=a.k==="hole"||b.k==="hole"; if(!hole&&a.net&&a.net===b.net) continue; if(a.k==="hole"&&b.k==="hole") continue;
      const need=hole?0.5:r.clr; const d=primDist(a.P,b.P); if(d<need-1e-4){ const key=[a.net,b.net,Math.round((a.x??a.x1)*2),Math.round((a.y??a.y1)*2)].join(); if(seen.has(key)) continue; seen.add(key);
        const lbl=it=>it.k==="pad"?`${it.ref}.${it.pad}`:it.k==="via"?"via":it.k==="hole"?"mounting hole":"track"; const mx=((a.x??(a.x1+a.x2)/2)+(b.x??(b.x1+b.x2)/2))/2, my=((a.y??(a.y1+a.y2)/2)+(b.y??(b.y1+b.y2)/2))/2;
        add("e", d<=0&&!hole? `Short: ${a.net||lbl(a)} touches ${b.net||lbl(b)} (${lbl(a)} / ${lbl(b)})` : `Clearance ${Math.max(0,d).toFixed(2)} mm < ${need} mm: ${lbl(a)} (${a.net||"–"}) to ${lbl(b)} (${b.net||"–"})`,mx,my,"clr"); } } }
  // drill-to-drill
  const drills=G.items.filter(it=>it.drill); for(let i=0;i<drills.length;i++) for(let j=i+1;j<drills.length;j++){ const a=drills[i], b=drills[j]; const d=Math.hypot(a.x-b.x,a.y-b.y)-a.drill/2-b.drill/2; if(d<JLC.holeHole&&!(a.k==="pad"&&b.k==="pad"&&a.ref===b.ref)) add("e",`Holes ${d.toFixed(2)} mm apart (JLCPCB minimum ${JLC.holeHole} mm)`,(a.x+b.x)/2,(a.y+b.y)/2,"drill"); }
  // edge, keepout, widths
  const keeps=G.items.filter(it=>it.k==="keep");
  for(const it of G.items){ if(it.k==="keep"||it.k==="hole") continue; const cx=it.x??(it.x1+it.x2)/2, cy=it.y??(it.y1+it.y2)/2;
    if(!inPoly(O,cx,cy)) add("e",`Copper outside the board (${it.k==="pad"?it.ref+"."+it.pad:it.k})`,cx,cy,"edge");
    else if(polyDistPrim(O,it.P)<r.edge-1e-4&&!(it.k==="pad"&&it.ref==="U1")) add("e",`Copper ${polyDistPrim(O,it.P).toFixed(2)} mm from the board edge (min ${r.edge})`,cx,cy,"edge");
    for(const k of keeps){ if(it.k==="pad"&&it.ref===k.ref) continue; if(primDist(it.P,k.P)<0) add("e","Copper under the ESP32 antenna: Wi-Fi range drops. Keep both layers clear there.",cx,cy,"keep"); }
    if(it.k==="seg"){ if(it.w<JLC.minW-1e-4) add("e",`Track ${it.w} mm is below the JLCPCB minimum ${JLC.minW} mm`,cx,cy,"width"); else if(it.w<r.minW-1e-4) add("w",`Track ${it.w} mm is below your rule ${r.minW} mm`,cx,cy,"width"); } }
  const rats=pcbRats(); const I=pcbSegCurrents(rats);
  for(const it of G.items){ if(it.k!=="seg") continue; const c=I[it.id]; if(c===undefined||c<0.05) continue; const need=ipcW(c,r.dT,r.oz); if(it.w<need-0.005) add("e",`${it.net} track ${it.w.toFixed(2)} mm carries ${c.toFixed(2)} A: IPC-2221 needs ≥ ${need.toFixed(2)} mm (${r.oz} oz, ΔT ${r.dT} °C)`,(it.x1+it.x2)/2,(it.y1+it.y2)/2,"ipc"); }
  for(const [net,n] of Object.entries(rats.per)) add("e",`${n} unrouted connection${n>1?"s":""} on ${net}`,null,null,"rats");
  for(const l of rats.lines.slice(0,40)) E.push({sev:"i",t:`${l.net}: ${l.a[0].toFixed(1)},${l.a[1].toFixed(1)} → ${l.b[0].toFixed(1)},${l.b[1].toFixed(1)}`,x:(l.a[0]+l.b[0])/2,y:(l.a[1]+l.b[1])/2,cat:"ratsline",hidden:true});
  // dangling ends
  for(const it of G.items){ if(it.k!=="seg") continue; for(const [x,y] of [[it.x1,it.y1],[it.x2,it.y2]]){ let ok=false; for(const b of G.near([x-0.5,y-0.5,x+0.5,y+0.5])){ if(b===it||b.net!==it.net||!shareL(it,b)) continue; if(primPt(b.P,x,y)<=it.w/2+0.002){ ok=true; break; } }
      if(!ok&&!(p.pour[it.L]===it.net)) add("w",`Dangling ${it.net} track end`,x,y,"dangle"); } }
  if(!p.pour.B&&!p.pour.F) add("w","No copper pour: a ground pour lowers noise and helps heat spread.",null,null,"pour");
  const errs=E.filter(e=>e.sev==="e").length, warns=E.filter(e=>e.sev==="w").length; return {E,errs,warns,rats,I,t:Date.now()}; }

/* ---------- autorouter: grid A* on two layers with exact clearance checks ---------- */
const RG=0.25;   // routing grid, mm
function pcbRouterGrid(){ const Dd=pcbDesign(); const O=Dd.outline; const xs=O.map(q=>q[0]), ys=O.map(q=>q[1]);
  const x0=Math.floor(Math.min(...xs)/RG)*RG, y0=Math.floor(Math.min(...ys)/RG)*RG; const nx=Math.ceil((Math.max(...xs)-x0)/RG)+1, ny=Math.ceil((Math.max(...ys)-y0)/RG)+1;
  const key=st.kit+nx+"x"+ny; if(pcbRouterGrid.c?.key===key) return pcbRouterGrid.c;
  const ed=new Float32Array(nx*ny); for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){ const x=x0+i*RG, y=y0+j*RG; ed[j*nx+i]=inPoly(O,x,y)?polyDistPrim(O,{t:"c",x1:x,y1:y,x2:x,y2:y,r:0}):-1; }
  return pcbRouterGrid.c={key,x0,y0,nx,ny,ed}; }
class Heap{ constructor(){ this.f=[]; this.s=[]; } push(f,s){ const F=this.f,S=this.s; let i=F.length; F.push(f); S.push(s); while(i>0){ const p=(i-1)>>1; if(F[p]<=f) break; F[i]=F[p]; S[i]=S[p]; i=p; } F[i]=f; S[i]=s; }
  pop(){ const F=this.f,S=this.s; const top=S[0]; const f=F.pop(), s=S.pop(); if(F.length){ let i=0; const n=F.length; while(true){ let l=2*i+1, r=l+1, m=i; let fm=f; if(l<n&&F[l]<fm){ m=l; fm=F[l]; } if(r<n&&F[r]<fm){ m=r; } if(m===i) break; F[i]=F[m]; S[i]=S[m]; i=m; } F[i]=f; S[i]=s; } return top; } get size(){ return this.f.length; } }
function pcbRouter(net){ const G=pcbGeom(), RGd=pcbRouterGrid(), p=PC(), r=p.rules; const {x0,y0,nx,ny,ed}=RGd; const N=nx*ny;
  const Dc=new Float32Array(2*N).fill(NaN);
  const others=(x,y,L,rad)=>{ const out=[]; for(const it of G.near([x-rad,y-rad,x+rad,y+rad])){ if(!onL(it,L)) continue; if(it.net===net&&it.k!=="hole"&&it.k!=="keep") continue; out.push(it); } return out; };
  const need=it=>it.k==="hole"?0.5:it.k==="keep"?0:r.clr;
  const D=(c,L)=>{ const s=c*2+L; let v=Dc[s]; if(v===v) return v; const x=x0+(c%nx)*RG, y=y0+Math.floor(c/nx)*RG; v=9; for(const it of others(x,y,L?"B":"F",2.2)){ const d=primPt(it.P,x,y)-need(it)+r.clr; if(d<v) v=d; } Dc[s]=v; return v; };
  const segOK=(c1,c2,L,w)=>{ const xa=x0+(c1%nx)*RG, ya=y0+Math.floor(c1/nx)*RG, xb=x0+(c2%nx)*RG, yb=y0+Math.floor(c2/nx)*RG; const cap={t:"c",x1:xa,y1:ya,x2:xb,y2:yb,r:w/2};
    for(const it of others((xa+xb)/2,(ya+yb)/2,L?"B":"F",1.6)){ if(primDist(cap,it.P)<need(it)-1e-4) return false; } return true; };
  return {G,RGd,D,segOK,x0,y0,nx,ny,N,ed,
    cellOK(c,L,w){ return ed[c]>=r.edge+w/2-1e-4 && this.D(c,L)>=w/2+r.clr-1e-4; },
    viaOK(c){ const rv=JLC.viaDia/2; if(ed[c]<r.edge+rv) return false; if(this.D(c,0)<rv+r.clr||this.D(c,1)<rv+r.clr) return false; const x=x0+(c%nx)*RG, y=y0+Math.floor(c/nx)*RG;
      for(const it of G.near([x-1.5,y-1.5,x+1.5,y+1.5])){ if(it.drill&&Math.hypot(it.x-x,it.y-y)-it.drill/2-JLC.viaDrill/2<JLC.holeHole) return false; if(it.k==="pad"&&it.net===net&&primPt(it.P,x,y)<0.05) return false; } return true; },
    cellsIn(it,w){ const L=[]; const b=it.bb; const i0=Math.max(0,Math.ceil((b[0]-x0)/RG)), i1=Math.min(nx-1,Math.floor((b[2]-x0)/RG)), j0=Math.max(0,Math.ceil((b[1]-y0)/RG)), j1=Math.min(ny-1,Math.floor((b[3]-y0)/RG));
      for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){ const x=x0+i*RG, y=y0+j*RG; if(primPt(it.P,x,y)<=-Math.min(0.05,w/4)||(it.k==="pad"&&it.P.t==="r"&&ptRect(x,y,it.P)<=0)) L.push(j*nx+i); } return L; } }; }
/* route from the copper of one component to another. Returns {ok, tracks, vias} */
function pcbAstar(R,net,from,to,w,{goalFn=null,maxExp=90000,viaCost=9}={}){ const {nx,ny,N}=R; const g=new Float32Array(2*N).fill(Infinity), came=new Int32Array(2*N).fill(-1); const H=new Heap(); const goal=new Uint8Array(2*N), closed=new Uint8Array(2*N);
  let tx=0, ty=0, tn=0; for(const [c,L] of to){ goal[c*2+L]=1; tx+=c%nx; ty+=Math.floor(c/nx); tn++; } if(tn){ tx/=tn; ty/=tn; }
  const h=s=>{ if(goalFn&&!tn) return 0; const c=s>>1, i=c%nx, j=(c-i)/nx; const dx=Math.abs(i-tx), dy=Math.abs(j-ty); return (Math.max(dx,dy)+0.414*Math.min(dx,dy))*1.02; };
  for(const [c,L] of from){ const s=c*2+L; if(g[s]===0) continue; g[s]=0; H.push(h(s),s); }
  const dirs=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[1,-1,1.414],[-1,1,1.414],[-1,-1,1.414]]; let exp=0, end=-1;
  while(H.size){ const s=H.pop(); if(closed[s]) continue; closed[s]=1; const c=s>>1, L=s&1; if(goal[s]||(goalFn&&goalFn(c,L))){ end=s; break; } if(++exp>maxExp) break; const gs=g[s]; const i=c%nx, j=(c-i)/nx;
    for(const [di,dj,cost] of dirs){ const ii=i+di, jj=j+dj; if(ii<0||jj<0||ii>=nx||jj>=ny) continue; const c2=jj*nx+ii, s2=c2*2+L; const ng=gs+cost*(L?1.05:1); if(closed[s2]||ng>=g[s2]) continue;
      if(!goal[s2]&&!R.cellOK(c2,L,w)) continue; if(R.D(c2,L)<w/2+PC().rules.clr+0.07&&!R.segOK(c,c2,L,w)) continue; if(goal[s2]&&!R.segOK(c,c2,L,w)) continue;
      // light bend penalty
      const pc=came[s]; let bend=0; if(pc>=0){ const pcc=pc>>1; const pi=pcc%nx, pj=(pcc-pi)/nx; if((i-pi)!==di||(j-pj)!==dj) bend=0.3; }
      g[s2]=ng+bend; came[s2]=s; H.push(ng+bend+h(s2),s2); }
    const s3=c*2+(1-L); const ng=gs+viaCost; if(ng<g[s3]&&R.viaOK(c)&&(goal[s3]||R.cellOK(c,1-L,w))){ g[s3]=ng; came[s3]=s; H.push(ng+h(s3),s3); } }
  if(end<0) return {ok:false,exp};
  const path=[]; for(let s=end;s>=0;s=came[s]) path.push(s); path.reverse();
  const tracks=[], vias=[]; const XY=c=>[+(R.x0+(c%nx)*RG).toFixed(3),+(R.y0+Math.floor(c/nx)*RG).toFixed(3)];
  let runStart=path[0];
  for(let k=1;k<path.length;k++){ const a=path[k-1], b=path[k]; if((a&1)!==(b&1)){ // layer change → via
      if((runStart>>1)!==(a>>1)) pcbRunToTracks(R,runStart,a,path,tracks,net,w); vias.push({net,x:XY(a>>1)[0],y:XY(a>>1)[1]}); runStart=b; } }
  const last=path[path.length-1]; if((runStart>>1)!==(last>>1)) pcbRunToTracks(R,runStart,last,path,tracks,net,w);
  return {ok:true,tracks,vias,exp}; }
function pcbRunToTracks(R,s0,s1,path,out,net,w){ const i0=path.indexOf(s0), i1=path.indexOf(s1); const pts=path.slice(i0,i1+1).map(s=>s>>1); const L=(s0&1)?"B":"F"; const nx=R.nx;
  const XY=c=>[+(R.x0+(c%nx)*RG).toFixed(3),+(R.y0+Math.floor(c/nx)*RG).toFixed(3)]; let a=pts[0], dir=null;
  for(let k=1;k<pts.length;k++){ const p=pts[k-1], q=pts[k]; const d=[(q%nx)-(p%nx),Math.floor(q/nx)-Math.floor(p/nx)].join(); if(dir!==null&&d!==dir){ out.push({net,L,w,a:XY(a),b:XY(p)}); a=p; } dir=d; }
  out.push({net,L,w,a:XY(a),b:XY(pts[pts.length-1])}); }
/* the whole board */
function pcbAutoroute({keep=true}={}){ const p=PC(); const t0=performance.now(); if(!keep){ p.tracks=[]; p.vias=[]; } pcbInvalidate(); const Dd=pcbDesign(); const r=p.rules;
  const nid=()=>PCB_ID++ + Math.floor(Math.random()*1e6)*1000; let fails=[], routed=0; const failedSets=new Set(), failPads=new Set();
  const commit=res=>{ for(const t of res.tracks) p.tracks.push({...t,id:nid()}); for(const v of res.vias) p.vias.push({...v,id:nid()}); pcbInvalidate(); routed++; };
  const poured=net=>Object.entries(p.pour).filter(([L,n])=>n===net).map(([L])=>L);
  const prio=n=>/^(GND|VBAT|\+5V|\+3V3)$/.test(n)?0:/_D$/.test(n)?1:/_G$/.test(n)?2:3;
  const netList=Object.keys(Dd.nets).sort((a,b)=>prio(a)-prio(b));
  const prefW=net=>{ const I=pcbNetMaxI(net); const need=pcbNeedW(I*1.3); const base=prio(net)<=1?Math.max(0.4,need):Math.max(r.sigW,need); return Math.ceil(base/0.05-1e-6)*0.05; };
  // 1. stitching vias for pads that are not on their pour's layer
  for(const net of netList){ const Ls=poured(net); if(!Ls.length) continue; if(Ls.includes("F")) continue; // F pour reaches F SMD pads directly
    let R=pcbRouter(net); const G=pcbGeom(); const pads=G.items.filter(it=>it.k==="pad"&&it.net===net&&it.L==="F");
    for(const pd of pads){ const w=Math.max(0.3,Math.ceil(pcbNeedW(pcbPadCurrent(st.kit,pd.ref,pd.pad))/0.05)*0.05); const from=R.cellsIn(pd,w).map(c=>[c,0]); if(!from.length) continue;
      const res=pcbAstar(R,net,from,[],w,{goalFn:(c,L)=>L===0&&R.viaOK(c)&&R.D(c,0)>=0.3+r.clr&&!R.cellsIn(pd,0).includes(c)&&Math.hypot((R.x0+(c%R.nx)*RG)-pd.x,(R.y0+Math.floor(c/R.nx)*RG)-pd.y)>Math.max(pd.w,pd.h)/2+0.35,maxExp:4000});
      if(res.ok){ const endT=res.tracks[res.tracks.length-1]; const e=endT?endT.b:null; if(e) res.vias.push({net,x:e[0],y:e[1]}); commit(res); R=pcbRouter(net); } else fails.push(`${pd.ref}.${pd.pad} stitching via`); } }
  // 2. trees for the other nets
  const routeNet=(net)=>{ let R=null; for(let guard=0;guard<40;guard++){ const C=pcbConn({noPour:!poured(net).length}); const comps=Object.values(C.comps[net]||{}); if(comps.length<2) return true;
      if(!R) R=pcbRouter(net); const src=pcbSources(st.kit)[net]; let A=comps[0];
      if(src){ const [rf,pd]=src.split("."); A=comps.find(cm=>cm.some(it=>it.k==="pad"&&it.ref===rf&&it.pad===pd))||A; }
      // nearest other component; skip ones that already failed
      let best=null; for(const B of comps){ if(B===A||B.some(it=>it.k==="pad"&&failPads.has(it.ref+"."+it.pad))) continue; for(const a of A) for(const b of B){ if(a.k!=="pad"&&a.k!=="via") continue; if(b.k!=="pad"&&b.k!=="via") continue; const d=Math.hypot(a.x-b.x,a.y-b.y); if(!best||d<best.d) best={d,B}; } }
      if(!best) return false; const B=best.B; const I=src? B.filter(it=>it.k==="pad").reduce((s,it)=>s+pcbPadCurrent(st.kit,it.ref,it.pad),0) : 0.02;
      const tot=src?pcbNetMaxI(net):0.02; const wMin=Math.max(r.minW,Math.ceil(pcbNeedW(I)/0.05-1e-6)*0.05); const wPref=src?Math.max(wMin,Math.min(1.0,Math.ceil(pcbNeedW(tot*1.2)/0.05-1e-6)*0.05),0.3):Math.max(r.sigW,wMin);
      const cells=(cm,w)=>{ const out=[]; for(const it of cm){ if(it.k==="hole"||it.k==="keep") continue; for(const c of R.cellsIn(it,w)) for(const L of [0,1]) if(onL(it,L?"B":"F")) out.push([c,L]); } return out; };
      let res=null; for(const w of [...new Set([wPref,wMin])]){ res=pcbAstar(R,net,cells(A,w),cells(B,w),w); if(res.ok) break; }
      if(!res.ok){ fails.push(net);
        // remember failed targets across iterations by pad identity
        for(const it of B) if(it.k==="pad") failPads.add(it.ref+"."+it.pad); continue; }
      commit(res); } return false; };
  for(const net of netList){ if(poured(net).length) continue; routeNet(net); }
  // 3. pour islands: connect anything the pour did not reach
  for(let pass=0;pass<2;pass++) for(const net of netList){ if(!poured(net).length) continue; const C=pcbConn(); const comps=Object.values(C.comps[net]||{}); if(comps.length<2) continue; routeNet(net); }
  pcbInvalidate(); const ms=Math.round(performance.now()-t0); return {routed,fails:[...new Set(fails)],ms}; }

const PIN_NAMES={WROOM:WROOM_NAME,QFN24:MPU_NAME,SOT223:{1:"GND",2:"VOUT",3:"VIN",4:"TAB"},SOT235:{1:"VIN",2:"GND",3:"EN",4:"NC",5:"VOUT"},SOT23:{1:"G",2:"S",3:"D"},SOD123:{1:"K",2:"A"},MOT2:{1:"+",2:"−"},R0805:{1:"1",2:"2"},C0805:{1:"1",2:"2"},
  JSTPH2:{1:"+",2:"−"},PADS6:{1:"GND",2:"3V3",3:"TX0",4:"RX0",5:"EN",6:"IO0"}};
function pinName(q,pad){ if(q.ref==="J1"&&q.fp==="PADS3") return {1:"5V",2:"GND",3:"VBAT"}[pad]; if(q.ref==="J2") return {1:"M1",2:"M2",3:"M3",4:"M4",5:"GND"}[pad]; if(q.ref==="J3") return {1:st.kit==="bl"?"5V":"VCC",2:"GND",3:"TX",4:"RX"}[pad]; return (PIN_NAMES[q.fp]||{})[pad]||pad; }
const NETCOL=n=>n==="GND"?"#9aa3b5":n==="VBAT"?"#e5484d":n==="+5V"?"#f59e0b":n==="+3V3"?"#f2c94c":/^M\d/.test(n||"")?"#3ecf8e":"#b49cff";
/* ---------- ERC (checks on the schematic) ---------- */
function pcbERC(){ const Dd=pcbDesign(), p=PC(), kit=st.kit, E=[]; const add=(sev,t)=>E.push({sev,t}); const pn=x=>Dd.padNet[x]||null;
  for(const n of Object.values(Dd.nets)) if(n.conflict) add("e",`${n.conflict.join(" and ")} are joined in one net (${n.name}): a short between supplies.`);
  const need=[["U1.2","ESP32 3V3"],["U1.1","ESP32 GND"],["U2.13","MPU-6050 VDD"],["U2.18","MPU-6050 GND"],["U2.23","MPU-6050 SCL"],["U2.24","MPU-6050 SDA"],["J3.3","receiver TX"],["J3.4","receiver RX"],["R3.2","battery sense"],["U3.2",kit==="bl"?"AMS1117 VOUT":"ME6211 GND"]];
  if(kit==="bl") need.push(["J1.1","PDB 5 V"],["J1.2","PDB GND"],["J1.3","PDB VBAT"],["J2.1","ESC M1 signal"],["J2.2","ESC M2 signal"],["J2.3","ESC M3 signal"],["J2.4","ESC M4 signal"]);
  else { need.push(["J1.1","battery +"],["J1.2","battery −"]); for(const k of [1,2,3,4]) need.push([`RG${k}.1`,`M${k} gate drive`],[`MOT${k}.1`,`motor M${k} +`],[`MOT${k}.2`,`motor M${k} −`]); }
  for(const [pd,l] of need) if(!pn(pd)) add("e",`${pd} (${l}) is not connected to anything: finish that wire on the bench, or use the reference wiring.`);
  const vdd=pn("U2.13"); if(vdd&&vdd!=="+3V3") add("e",`MPU-6050 VDD is on ${vdd}. The GY-521 breakout had its own 3.3 V regulator; the bare chip is rated 2.375–3.46 V. Wire the IMU to 3V3 on the bench.`);
  const u1Gpio=net=>{ const n=Dd.nets[net]; if(!n) return []; return n.pads.filter(x=>x.startsWith("U1.")).map(x=>WROOM_NAME[x.slice(3)]); };
  const mNets=kit==="bl"?[1,2,3,4].map(k=>pn("J2."+k)):[1,2,3,4].map(k=>pn(`RG${k}.1`));
  mNets.forEach((n,i)=>{ if(!n) return; const g=u1Gpio(n); if(!g.length) add("e",`Motor M${i+1} signal reaches no ESP32 pin.`); else { const num=+String(g[0]).replace(/\D+/g,""); if(GP_IN_ONLY.includes(num)) add("e",`M${i+1} on ${g[0]}: input-only pin.`); else if(GP_STRAP.includes(num)) add("w",`M${i+1} on ${g[0]}: strapping pin, the motor may twitch at boot.`); } });
  const vs=pn("R3.2"); if(vs){ const g=u1Gpio(vs); const num=g.length?+String(g[0]).replace(/\D+/g,""):null; if(num===null) add("e","Battery sense divider reaches no ESP32 pin."); else if(!GP_ADC1.includes(num)) add("e",`Battery sense on ${g[0]}: not an ADC1 pin (ADC2 is blocked while Wi-Fi runs).`); }
  if(pn("U2.24")&&!u1Gpio(pn("U2.24")).includes("IO21")) add("w","SDA is not on IO21: Wire.begin() needs the pins then (Wire.begin(SDA, SCL)).");
  if(pn("U2.23")&&!u1Gpio(pn("U2.23")).includes("IO22")) add("w","SCL is not on IO22.");
  if(pn("J3.3")&&!u1Gpio(pn("J3.3")).includes("IO16")) add("w","Receiver TX should reach IO16 (Serial2 RX).");
  if(p.src==="bench"&&(st.kit!=="aio")){ for(const i of dInspect()) if(i.s==="e") add("e","Bench: "+i.t); }
  return E; }
/* ---------- steps ---------- */
function pcbPlaceRules(){ const Dd=pcbDesign(); const P=Dd.pmap; const R=[]; const ok=(c,t,d)=>R.push({ok:!!c,t,d});
  const padXY=(ref,pad)=>{ const q=P[ref]; if(!q?.placed) return null; const f=q.fpd.pads.find(x=>x[0]===pad); const [x,y]=rotPt(f[1],f[2],q.rot); return [q.x+x,q.y+y]; };
  const near=(a,b,mm)=>{ const A=padXY(...a), B=padXY(...b); return A&&B&&Math.hypot(A[0]-B[0],A[1]-B[1])<=mm; };
  ok(pcbUnplaced().length===0,"Every part is on the board","Drag them from the parts bin on the right, or use Auto-place.");
  const u2=P.U2; ok(u2?.placed&&u2.rot===0,"IMU axes line up with the drone (U2 not rotated: Y forward)","The flight code assumes X right, Y forward. A rotated IMU needs a board-alignment fix in software.");
  ok(u2?.placed&&Math.hypot(u2.x,u2.y)<=15,"IMU within 15 mm of the board centre","Close to the centre of rotation it feels less centripetal acceleration and less arm vibration.");
  const u1=P.U1; let ant=false; if(u1?.placed&&u1.rot===0){ const top=u1.y-12.75; ant=top<=(st.kit==="bl"?-17.2:-19.2); } ok(ant,"ESP32 antenna at the front edge, nothing under it","Module not rotated, its antenna end within 1 mm of the board edge or overhanging it.");
  ok(near(["C2","1"],["U1","2"],5)||near(["C2","2"],["U1","2"],5),"C2 (100 nF) within 5 mm of the ESP32 3V3 pin","Decoupling only works close to the pin.");
  ok(near(["C5","1"],["U2","13"],3.5)||near(["C5","2"],["U2","13"],3.5),"C5 (100 nF) within 3.5 mm of the MPU-6050 VDD pin","Noise on VDD shows up as gyro noise.");
  if(st.kit==="br") ok([1,2,3,4].every(k=>near([`Q${k}`,"3"],[`MOT${k}`,"2"],8)),"Each MOSFET within 8 mm of its motor pads","Short high-current loops: less noise, less voltage drop.");
  return R; }
let PDRC=null;
const PSTEPS=[
 {id:"sch",n:1,t:"Schematic from your bench",s:"ERC · electrical rules",d:"Every bench module becomes the parts it is made of: the DevKit becomes the bare ESP32-WROOM module with its regulator, reset and boot circuit; the GY-521 becomes the MPU-6050 chip with its capacitors and pull-ups. Check the net labels, then fix any ERC error.",
  done:()=>PC().schSeen&&!pcbERC().some(e=>e.sev==="e")},
 {id:"rules",n:2,t:"Board outline and fab rules",s:"JLCPCB 2-layer · IPC-2221",d:"The outline is set by the airframe. Choose copper weight and the temperature rise you accept: IPC-2221 turns current into a minimum trace width.",done:()=>PC().rulesOk},
 {id:"place",n:3,t:"Place the footprints",s:"Drag, R to rotate",d:"Placement decides everything after it: short power loops, decoupling capacitors at their pins, IMU aligned and near the centre, nothing under the antenna.",done:()=>pcbPlaceRules().every(r=>r.ok)&&!pcbDRCq().E.some(e=>e.cat==="place")},
 {id:"route",n:4,t:"Route the traces",s:"Two layers, vias, widths by current",d:"Click a pad with the Route tool, click to add corners (45° steps), V for a via to the other layer, finish on a pad of the same net. Autoroute does the rest if you get stuck, then you check its work.",
  done:()=>{ if(pcbUnplaced().length||!PC().tracks.length) return false; const r=pcbDRCq(); return r.rats.unrouted===0&&!r.E.some(e=>e.sev==="e"&&(e.cat==="clr"||e.cat==="ipc")); }},
 {id:"pour",n:5,t:"Ground pour and DRC",s:"0 errors",d:"Flood the bottom layer with GND: one big return path, shielding, and fewer traces to route. Then run the design-rule check until it shows 0 errors.",done:()=>!!PC().pour.B&&PDRC&&PDRC.rev===PCB_REV&&PDRC.errs===0},
 {id:"fab",n:6,t:"Fabrication files",s:"Gerber · drill · BOM · CPL",d:"Export the files a board house needs: copper, solder mask, silkscreen, paste and outline as RS-274X Gerbers, Excellon drill files, a BOM and a pick-and-place file. Upload the zip to JLCPCB.",done:()=>PC().exported&&PDRC?.errs===0},
];
function pcbDRCq(){ if(!PDRC||PDRC.rev!==PCB_REV){ PDRC=pcbDRC(); PDRC.rev=PCB_REV; } return PDRC; }
function pcbCur(){ return PSTEPS.find(s=>!pcbStepDone(s))||PSTEPS[PSTEPS.length-1]; }
function pcbStepDone(s){ if(!(st.kit!=="aio")) return false; const p=PC(); p.doneS ||= {}; if(p.doneS[s.id]) return true; try{ const v=!!s.done(); if(v){ p.doneS[s.id]=true; } return v; }catch(e){ return false; } }
/* ---------- schematic (SVG, net-label style) ---------- */
function pcbSchematic(){ const Dd=pcbDesign(); const kit=st.kit; const groups=[["power","Power"],["mcu","ESP32-WROOM-32E"],["imu","IMU · MPU-6050"],["motors",kit==="bl"?"ESC outputs":"Motor drivers"],["radio","Receiver"],["sense","Battery sense"]];
  const cols=[[],[],[]]; const colOf={power:0,sense:0,radio:0,mcu:1,imu:2,motors:2}; const blocks=[];
  for(const [gid,gt] of groups){ const parts=Dd.parts.filter(q=>q.grp===gid); if(!parts.length) continue; let y=26; const items=[];
    for(const q of parts){ const pads=q.fpd.pads.map(x=>x[0]).filter(pd=>q.pads[pd]!==undefined&&q.pads[pd]!==null); const show=q.fp==="WROOM"?pads.filter(pd=>Dd.padNet[q.ref+"."+pd]||["3","25","34","35"].includes(pd)):pads;
      const two=show.length===2&&/^(R|C|D|RG|RP)/.test(q.ref); const L=two?[show[0]]:show.slice(0,Math.ceil(show.length/2)), R_=two?[show[1]]:show.slice(Math.ceil(show.length/2)); const rows=Math.max(L.length,R_.length);
      const h=two?26:rows*15+30; items.push({q,L,R:R_,y,h,two}); y+=h+16; }
    blocks.push({gid,gt,items,h:y,col:colOf[gid]}); }
  const colY=[0,0,0]; const W=[360,360,360]; const X=[10,390,770]; let out="";
  const lbl=(x,y,net,right)=>{ if(!net) return `<text x="${x+(right?6:-6)}" y="${y+3.5}" class="sNc" text-anchor="${right?"start":"end"}">×</text>`; const c=NETCOL(net); const w=Math.max(28,net.length*6.3+12); const x1=right?x+6:x-6-w;
    return `<path d="M${x1} ${y-6}h${w-6}l6 6l-6 6h${-(w-6)}z" transform="${right?"":`translate(${2*x1+w} 0) scale(-1 1)`}" fill="none" stroke="${c}" stroke-width="1"/><text x="${x1+w/2-(right?2:-2)}" y="${y+3.5}" fill="${c}" class="sNet" text-anchor="middle">${esc(net)}</text>`; };
  for(const b of blocks){ const x0=X[b.col], y0=colY[b.col]; colY[b.col]+=b.h+14; out+=`<g transform="translate(${x0},${y0})"><rect x="0" y="0" width="${W[b.col]}" height="${b.h}" rx="10" class="sBlk"/><text x="12" y="17" class="sBlkT">${esc(b.gt)}</text>`;
    for(const it of b.items){ const q=it.q; const bx=120, bw=W[b.col]-240; const yy=it.y;
      if(it.two){ out+=`<rect x="${bx}" y="${yy}" width="${bw}" height="${it.h}" rx="5" class="sBox"/><text x="${bx+bw/2}" y="${yy+11}" class="sRef" text-anchor="middle">${q.ref} · ${esc(q.val)}</text><text x="${bx+bw/2}" y="${yy+22}" class="sVal" text-anchor="middle">${esc(q.fpd.n.split(" ")[0])}</text>`;
        const pd0=it.L[0], pd1=it.R[0]; out+=`<line x1="${bx-14}" y1="${yy+13}" x2="${bx}" y2="${yy+13}" class="sPin"/><line x1="${bx+bw}" y1="${yy+13}" x2="${bx+bw+14}" y2="${yy+13}" class="sPin"/>`+lbl(bx-14,yy+13,Dd.padNet[q.ref+"."+pd0],false)+lbl(bx+bw+14,yy+13,Dd.padNet[q.ref+"."+pd1],true); continue; }
      out+=`<rect x="${bx}" y="${yy}" width="${bw}" height="${it.h}" rx="6" class="sBox"/><text x="${bx+bw/2}" y="${yy+13}" class="sRef" text-anchor="middle">${q.ref} · ${esc(q.val)}</text>`;
      it.L.forEach((pd,i)=>{ const py=yy+28+i*15; out+=`<line x1="${bx-14}" y1="${py}" x2="${bx}" y2="${py}" class="sPin"/><text x="${bx+4}" y="${py+3.5}" class="sPn">${esc(pinName(q,pd))}</text>`+lbl(bx-14,py,Dd.padNet[q.ref+"."+pd],false); });
      it.R.forEach((pd,i)=>{ const py=yy+28+i*15; out+=`<line x1="${bx+bw}" y1="${py}" x2="${bx+bw+14}" y2="${py}" class="sPin"/><text x="${bx+bw-4}" y="${py+3.5}" class="sPn" text-anchor="end">${esc(pinName(q,pd))}</text>`+lbl(bx+bw+14,py,Dd.padNet[q.ref+"."+pd],true); }); }
    out+=`</g>`; }
  const H=Math.max(...colY)+10; return `<svg viewBox="0 0 1140 ${H}" width="1140" height="${H}" class="schsvg" xmlns="http://www.w3.org/2000/svg">${out}</svg>`; }

const PV={cx:0,cy:0,z:12,W:800,H:600,mx:0,my:0,hover:null,drag:null,rt:null,undo:[],pourImg:{}};
function pcbBin(){ const Dd=pcbDesign(); const un=Dd.parts.filter(q=>!q.placed); const B=PCB_BOARD[st.kit]; const pos={}; let x=B.w/2+8, y=-B.h/2+2, col=0;
  for(const q of un){ const c=rotRect(q.fpd.court,q.rot,0,0); const w=c[2]-c[0], h=c[3]-c[1]; if(y+h>B.h/2+8){ y=-B.h/2+2; x+=col+2; col=0; } pos[q.ref]=[+(Math.round((x-c[0])/RG)*RG).toFixed(3),+(Math.round((y-c[1])/RG)*RG).toFixed(3)]; y+=h+1.5; col=Math.max(col,w); }
  return pos; }
function pcbFit(){ const cv=PV.cv; if(!cv) return; const r=cv.getBoundingClientRect(); PV.W=r.width; PV.H=r.height; const B=PCB_BOARD[st.kit]; const span=pcbUnplaced().length?B.w*1.9:B.w*1.15; PV.z=Math.min(r.width/span, r.height/(B.h*1.15)); PV.cx=pcbUnplaced().length?B.w*0.42:0; PV.cy=0; pcbDraw(); }
const S2B=(sx,sy)=>[(sx-PV.W/2)/PV.z+PV.cx,(sy-PV.H/2)/PV.z+PV.cy], B2S=(x,y)=>[(x-PV.cx)*PV.z+PV.W/2,(y-PV.cy)*PV.z+PV.H/2];
function pcbPourImage(P){ if(!P) return null; const k=P.L+P.net+PCBP.key; if(PV.pourImg[P.L]?.k===k) return PV.pourImg[P.L].cv; const cv=document.createElement("canvas"); cv.width=P.W; cv.height=P.H; const x=cv.getContext("2d"); const im=x.createImageData(P.W,P.H);
  const col=P.L==="F"?[140,48,44]:[36,74,128]; for(let i=0;i<P.W*P.H;i++){ const l=P.lab[i]; if(l>0&&P.live.has(l)){ im.data[i*4]=col[0]; im.data[i*4+1]=col[1]; im.data[i*4+2]=col[2]; im.data[i*4+3]=150; } } x.putImageData(im,0,0); PV.pourImg[P.L]={k,cv}; return cv; }
function pcbDraw(){ const cv=PV.cv; if(!cv||cv.hidden) return; const r=cv.getBoundingClientRect(); const dpr=window.devicePixelRatio||1; if(cv.width!==Math.round(r.width*dpr)||cv.height!==Math.round(r.height*dpr)){ cv.width=Math.round(r.width*dpr); cv.height=Math.round(r.height*dpr); }
  PV.W=r.width; PV.H=r.height; const x=cv.getContext("2d"); x.setTransform(dpr,0,0,dpr,0,0); x.fillStyle="#0b0f15"; x.fillRect(0,0,PV.W,PV.H);
  if(!(st.kit!=="aio")){ x.fillStyle="#7f8aa3"; x.font="14px 'IBM Plex Sans', system-ui"; x.textAlign="center"; x.fillText("Choose an ESP32 build to design its PCB.",PV.W/2,PV.H/2); return; }
  const p=PC(), Dd=pcbDesign(), G=pcbGeom(); const z=PV.z; const T=(a,b)=>B2S(a,b);
  x.save(); x.translate(PV.W/2,PV.H/2); x.scale(z,z); x.translate(-PV.cx,-PV.cy);
  // grid
  x.strokeStyle="rgba(120,140,170,0.07)"; x.lineWidth=1/z; const g=z>18?1:z>7?2.5:5; const [ax,ay]=S2B(0,0), [bx,by]=S2B(PV.W,PV.H); x.beginPath(); for(let gx=Math.floor(ax/g)*g;gx<bx;gx+=g){ x.moveTo(gx,ay); x.lineTo(gx,by); } for(let gy=Math.floor(ay/g)*g;gy<by;gy+=g){ x.moveTo(ax,gy); x.lineTo(bx,gy); } x.stroke();
  // board
  const O=Dd.outline; x.beginPath(); O.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b)); x.closePath(); x.fillStyle="#123222"; x.fill(); x.strokeStyle="#e2d36b"; x.lineWidth=Math.max(0.12,1.4/z); x.stroke();
  const vis=L=>p.show[L]; const curL=PV.rt?PV.rt.L:p.layer; const order=curL==="F"?["B","F"]:["F","B"]; const Po=pcbPours();
  const hlNet=PV.rt?.net||(PV.hover?.net)||null;
  for(const L of order){ if(!vis(L)) continue; const dim=L!==curL?0.5:1; x.globalAlpha=L!==curL?0.28:0.85;
    if(p.show.pour&&Po[L]){ const im=pcbPourImage(Po[L]); if(im){ x.imageSmoothingEnabled=false; x.drawImage(im,Po[L].x0,Po[L].y0,Po[L].W/POUR_RES,Po[L].H/POUR_RES); } } x.globalAlpha=dim;
    x.lineCap="round"; x.lineJoin="round"; for(const it of G.items){ if(it.k!=="seg"||it.L!==L) continue; x.strokeStyle=L==="F"?"#e8574f":"#5aa0ff"; if(hlNet&&it.net===hlNet) x.strokeStyle=L==="F"?"#ffb0a6":"#bcdcff"; x.lineWidth=it.w; x.beginPath(); x.moveTo(it.x1,it.y1); x.lineTo(it.x2,it.y2); x.stroke(); }
    x.globalAlpha=1; }
  // keepouts and holes
  for(const it of G.items){ if(it.k==="keep"){ x.save(); x.strokeStyle="rgba(255,94,94,0.7)"; x.lineWidth=0.08; x.strokeRect(it.x-it.w/2,it.y-it.h/2,it.w,it.h); x.beginPath(); x.rect(it.x-it.w/2,it.y-it.h/2,it.w,it.h); x.clip(); for(let k=-it.w-it.h;k<it.w+it.h;k+=0.8){ x.moveTo(it.x-it.w/2+k,it.y-it.h/2); x.lineTo(it.x-it.w/2+k+it.h,it.y+it.h/2); } x.stroke(); x.restore(); }
    if(it.k==="hole"){ x.fillStyle="#05070a"; x.beginPath(); x.arc(it.x,it.y,it.d/2,0,7); x.fill(); x.strokeStyle="#5d6678"; x.lineWidth=0.1; x.beginPath(); x.arc(it.x,it.y,it.d/2+0.5,0,7); x.stroke(); } }
  // parts: placed + bin
  const bin=pcbBin(); const drawPart=(q,px,py,ghost)=>{ const f=q.fpd; const c=rotRect(f.court,q.rot,px,py); const b=rotRect(f.body,q.rot,px,py);
    if(p.show.silk){ x.strokeStyle=ghost?"rgba(232,232,232,0.35)":"rgba(232,232,232,0.85)"; x.lineWidth=0.12; x.strokeRect(b[0],b[1],b[2]-b[0],b[3]-b[1]); }
    x.strokeStyle=PV.hover?.ref===q.ref||PV.drag?.ref===q.ref?"#c9b6ff":"rgba(157,123,255,0.25)"; x.lineWidth=0.06; x.strokeRect(c[0],c[1],c[2]-c[0],c[3]-c[1]);
    for(const [n,ox,oy,w,h,shape,drill] of f.pads){ const [rx,ry]=rotPt(ox,oy,q.rot), odd=q.rot&1; const W_=odd?h:w, H_=odd?w:h; const X=px+rx, Y=py+ry; const net=Dd.padNet[q.ref+"."+n];
      x.fillStyle= ghost?"rgba(212,166,60,0.5)": hlNet&&net===hlNet?"#ffe08a": drill?"#d4a63c":"#c9973a";
      if(shape==="circle"){ x.beginPath(); x.arc(X,Y,W_/2,0,7); x.fill(); } else if(shape==="oval"){ const rr=Math.min(W_,H_)/2; x.beginPath(); x.roundRect?x.roundRect(X-W_/2,Y-H_/2,W_,H_,rr):x.rect(X-W_/2,Y-H_/2,W_,H_); x.fill(); } else x.fillRect(X-W_/2,Y-H_/2,W_,H_);
      if(drill){ x.fillStyle="#05070a"; x.beginPath(); x.arc(X,Y,drill/2,0,7); x.fill(); } }
    if(p.show.silk){ x.fillStyle=ghost?"rgba(232,232,232,0.5)":"#e8e8e8"; const fs=Math.max(0.8,Math.min(1.6,(c[2]-c[0])*0.3)); x.font=`600 ${fs}px "IBM Plex Mono", monospace`; x.textAlign="center"; x.textBaseline="middle"; x.fillText(q.ref,(b[0]+b[2])/2,f.kind==="module"?(b[1]+b[3])/2+3:(b[1]+b[3])/2);
      if(q.ref==="U2"){ x.strokeStyle="#e8e8e8"; x.lineWidth=0.12; const ox=b[2]+0.9, oy=b[3]+0.4; x.beginPath(); x.moveTo(ox,oy); x.lineTo(ox,oy-3); x.moveTo(ox-0.5,oy-2.4); x.lineTo(ox,oy-3); x.lineTo(ox+0.5,oy-2.4); x.moveTo(ox,oy); x.lineTo(ox+3,oy); x.stroke(); x.font=`600 0.8px "IBM Plex Mono"`; x.fillText("Y",ox,oy-3.6); x.fillText("X",ox+3.6,oy); } } };
  for(const q of Dd.parts){ if(q.placed) drawPart(q,q.x,q.y,false); }
  if(Object.keys(bin).length){ x.fillStyle="rgba(127,138,163,0.75)"; x.font=`600 1.4px "IBM Plex Sans", system-ui`; x.textAlign="left"; x.fillText("Parts bin · drag onto the board",PCB_BOARD[st.kit].w/2+8,-PCB_BOARD[st.kit].h/2-1.2); for(const q of Dd.parts){ if(!q.placed&&bin[q.ref]) drawPart(q,bin[q.ref][0],bin[q.ref][1],true); } }
  if(PV.drag&&PV.drag.ref){ const q=Dd.pmap[PV.drag.ref]; drawPart({...q,rot:PV.drag.rot},PV.drag.x,PV.drag.y,false); }
  // vias
  for(const it of G.items){ if(it.k!=="via") continue; x.fillStyle=hlNet&&it.net===hlNet?"#ffe08a":"#c6ccd6"; x.beginPath(); x.arc(it.x,it.y,it.d/2,0,7); x.fill(); x.fillStyle="#05070a"; x.beginPath(); x.arc(it.x,it.y,it.drill/2,0,7); x.fill(); }
  // ratsnest
  if(p.show.rats){ const R=pcbRatsQ(); x.strokeStyle="rgba(255,255,255,0.55)"; x.lineWidth=Math.max(0.05,0.8/z); x.setLineDash([0.4,0.3]); x.beginPath(); for(const l of R.lines){ x.moveTo(l.a[0],l.a[1]); x.lineTo(l.b[0],l.b[1]); } x.stroke(); x.setLineDash([]); }
  // DRC markers
  if(PDRC&&PDRC.rev===PCB_REV&&PV.showDrcEl?.checked!==false){ for(const e of PDRC.E){ if(e.sev!=="e"||e.x===null||e.hidden) continue; x.strokeStyle="#ff4fd8"; x.lineWidth=0.14; const s=0.6; x.beginPath(); x.moveTo(e.x-s,e.y-s); x.lineTo(e.x+s,e.y+s); x.moveTo(e.x+s,e.y-s); x.lineTo(e.x-s,e.y+s); x.stroke(); x.beginPath(); x.arc(e.x,e.y,s*1.4,0,7); x.stroke(); } }
  if(PV.selErr){ x.strokeStyle="#ffffff"; x.lineWidth=0.16; x.beginPath(); x.arc(PV.selErr.x,PV.selErr.y,1.6,0,7); x.stroke(); }
  // routing preview
  if(PV.rt){ const rt=PV.rt; const [ex,ey]=pcbSnap45(rt.x,rt.y,PV.mx,PV.my); x.strokeStyle=rt.L==="F"?"#ff7a70":"#7fb2ff"; x.globalAlpha=0.8; x.lineWidth=rt.w; x.lineCap="round"; x.beginPath(); x.moveTo(rt.x,rt.y); x.lineTo(ex,ey); x.stroke(); x.globalAlpha=1;
    x.strokeStyle="rgba(255,255,255,0.5)"; x.lineWidth=0.04; x.beginPath(); x.arc(ex,ey,rt.w/2+p.rules.clr,0,7); x.stroke(); }
  x.restore();
  pcbStatus(); }
let PRATS=null; function pcbRatsQ(){ if(!PRATS||PRATS.rev!==PCB_REV){ PRATS=pcbRats(); PRATS.rev=PCB_REV; } return PRATS; }
function pcbSnap45(x0,y0,x1,y1){ const sn=v=>Math.round(v/RG)*RG; let dx=x1-x0, dy=y1-y0; const ax=Math.abs(dx), ay=Math.abs(dy);
  if(ax>2.414*ay) return [sn(x1),y0]; if(ay>2.414*ax) return [x0,sn(y1)]; const d=sn((ax+ay)/2); return [x0+Math.sign(dx)*d,y0+Math.sign(dy)*d]; }
function pcbHit(bx,by){ const G=pcbGeom(), Dd=pcbDesign(), p=PC(); const tol=Math.max(0.15,4/PV.z); let best=null;
  for(const it of G.near([bx-tol,by-tol,bx+tol,by+tol])){ if(it.k==="keep"||it.k==="hole") continue; const d=primPt(it.P,bx,by); if(d<=tol){ const pri=it.k==="pad"?0:it.k==="via"?1:2; if(!best||pri<best.pri||(pri===best.pri&&d<best.d)) best={it,d,pri}; } }
  if(best) return {...best.it, item:best.it, net:best.it.net};
  for(const q of Dd.parts){ const bin=q.placed?null:pcbBin()[q.ref]; const px=q.placed?q.x:bin?.[0], py=q.placed?q.y:bin?.[1]; if(px===undefined) continue; const c=rotRect(q.fpd.court,q.rot,px,py); if(bx>=c[0]&&bx<=c[2]&&by>=c[1]&&by<=c[3]) return {k:"part",ref:q.ref,net:null}; }
  return null; }

function pcbRouteClick(bx,by,h){ const p=PC();
  if(!PV.rt){ if(!h||!h.net||(h.k!=="pad"&&h.k!=="via"&&h.k!=="seg")){ H.toast("Start a track on a pad (or the end of a track) that belongs to a net.","info",2400); return; }
    let L=p.layer; if(h.k==="pad"&&h.L==="F") L="F"; if(h.k==="seg") L=h.L; const sx=h.k==="seg"? (Math.hypot(bx-h.x1,by-h.y1)<Math.hypot(bx-h.x2,by-h.y2)?h.x1:h.x2) : h.x, sy=h.k==="seg"? (Math.hypot(bx-h.x1,by-h.y1)<Math.hypot(bx-h.x2,by-h.y2)?h.y1:h.y2) : h.y;
    const I=pcbNetMaxI(h.net); const w=Math.ceil(Math.max(/^(GND|VBAT|\+5V|\+3V3)$/.test(h.net)?0.3:p.rules.sigW,pcbNeedW(I))/0.05-1e-6)*0.05; p.layer=L;
    PV.rt={net:h.net,L,x:sx,y:sy,w,start:h}; pcbPush(); pcbHint(); pcbRenderTools(); pcbDraw(); return; }
  const rt=PV.rt; const [ex,ey]=pcbSnap45(rt.x,rt.y,bx,by); const nid=()=>PCB_ID++ + Math.floor(Math.random()*1e6)*1000;
  const end=h&&h.net===rt.net&&(h.k==="pad"||h.k==="via"||h.k==="seg")&&h.item!==rt.start?.item; if(h&&h.net&&h.net!==rt.net&&(h.k==="pad")){ H.toast(`That pad is on ${esc(h.net)}, this track is ${esc(rt.net)}.`,"warn",2400); return; }
  if(Math.hypot(ex-rt.x,ey-rt.y)>0.01) p.tracks.push({id:nid(),net:rt.net,L:rt.L,w:rt.w,a:[+rt.x.toFixed(3),+rt.y.toFixed(3)],b:[+ex.toFixed(3),+ey.toFixed(3)]});
  if(end){ const tx=h.k==="seg"?ex:h.x, ty=h.k==="seg"?ey:h.y; const onIt=primPt(h.item.P,ex,ey)<=0; if(!onIt&&(h.k!=="pad"||h.L.includes(rt.L))) p.tracks.push({id:nid(),net:rt.net,L:rt.L,w:rt.w,a:[+ex.toFixed(3),+ey.toFixed(3)],b:[+tx.toFixed(3),+ty.toFixed(3)]}); PV.rt=null; pcbChanged(); pcbHint(); return; }
  rt.x=ex; rt.y=ey; pcbChanged(); }
function pcbViaHere(){ const p=PC(), rt=PV.rt; if(!rt) return; p.vias.push({id:PCB_ID++ + Math.floor(Math.random()*1e6)*1000,net:rt.net,x:+rt.x.toFixed(3),y:+rt.y.toFixed(3)}); rt.L=rt.L==="F"?"B":"F"; p.layer=rt.L; pcbRenderTools(); pcbChanged(); pcbHint(); }

const STROKE={"0":"0,0 4,0 4,6 0,6 0,0","1":"1,1 2,0 2,6|1,6 3,6","2":"0,1 1,0 3,0 4,1 4,2 0,6 4,6","3":"0,0 4,0 2,2.5 3,2.5 4,3.5 4,5 3,6 1,6 0,5","4":"3,6 3,0 0,4 4,4","5":"4,0 0,0 0,2.5 3,2.5 4,3.5 4,5 3,6 0,6",
 "6":"4,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3.5 3,2.5 0,2.5","7":"0,0 4,0 1.5,6","8":"1,0 3,0 4,1 4,2 3,3 1,3 0,2 0,1 1,0|1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3","9":"0,6 3,6 4,5 4,1 3,0 1,0 0,1 0,2.5 1,3.5 4,3.5",
 A:"0,6 0,2 2,0 4,2 4,6|0,3.5 4,3.5",B:"0,0 0,6 3,6 4,5 4,4 3,3 0,3|0,0 3,0 4,1 4,2 3,3",C:"4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5",D:"0,0 0,6 2.5,6 4,4.5 4,1.5 2.5,0 0,0",E:"4,0 0,0 0,6 4,6|0,3 3,3",F:"4,0 0,0 0,6|0,3 3,3",
 G:"4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3.5 2.5,3.5",H:"0,0 0,6|4,0 4,6|0,3 4,3",I:"1,0 3,0|2,0 2,6|1,6 3,6",J:"1,0 4,0|3,0 3,5 2,6 1,6 0,5",K:"0,0 0,6|4,0 0,3.5|1.3,2.7 4,6",L:"0,0 0,6 4,6",M:"0,6 0,0 2,3 4,0 4,6",N:"0,6 0,0 4,6 4,0",
 O:"1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0",P:"0,6 0,0 3,0 4,1 4,2 3,3 0,3",Q:"1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0|2.5,4.5 4,6",R:"0,6 0,0 3,0 4,1 4,2 3,3 0,3|2,3 4,6",S:"4,1 3,0 1,0 0,1 0,2 1,3 3,3 4,4 4,5 3,6 1,6 0,5",T:"0,0 4,0|2,0 2,6",
 U:"0,0 0,5 1,6 3,6 4,5 4,0",V:"0,0 2,6 4,0",W:"0,0 1,6 2,3 3,6 4,0",X:"0,0 4,6|4,0 0,6",Y:"0,0 2,3 4,0|2,3 2,6",Z:"0,0 4,0 0,6 4,6","+":"2,1.5 2,4.5|0.5,3 3.5,3","-":"0.5,3 3.5,3",".":"1.8,5.6 2.2,5.6 2.2,6 1.8,6 1.8,5.6","/":"0,6 4,0","^":"2,6 2,0|0.5,1.5 2,0 3.5,1.5",">":"0,1 4,3 0,5"};
function strokeText(t,x,y,h,{align="center"}={}){ const s=h/6, adv=5.6*s; const W=t.length*adv-1.6*s; let ox=align==="center"?x-W/2:align==="end"?x-W:x; const out=[];
  for(const ch of String(t).toUpperCase()){ const g=STROKE[ch]; if(g) for(const pl of g.split("|")){ out.push(pl.split(" ").map(pt=>{ const [a,b]=pt.split(",").map(Number); return [ox+a*s,y-3*s+b*s]; })); } ox+=adv; } return out; }
class GerberW{ constructor(func,pol="Positive"){ this.ap=new Map(); this.body=[]; this.func=func; this.cur=null; this.pol=pol; }
  aper(sh,w,h){ const k=sh+(+w).toFixed(4)+"x"+(+h||0).toFixed(4); if(!this.ap.has(k)) this.ap.set(k,{d:10+this.ap.size,sh,w,h}); const a=this.ap.get(k); if(this.cur!==a.d){ this.body.push(`D${a.d}*`); this.cur=a.d; } }
  c(v){ return Math.round(v*1e6); } xy(x,y){ return `X${this.c(GX(x))}Y${this.c(GY(y))}`; }
  flash(sh,w,h,x,y){ this.aper(sh,w,h); this.body.push(this.xy(x,y)+"D03*"); }
  line(w,pts,close){ this.aper("C",w); this.body.push(this.xy(...pts[0])+"D02*"); for(let i=1;i<pts.length;i++) this.body.push(this.xy(...pts[i])+"D01*"); if(close) this.body.push(this.xy(...pts[0])+"D01*"); }
  region(pts){ this.body.push("G36*"); this.body.push(this.xy(...pts[0])+"D02*"); for(let i=1;i<pts.length;i++) this.body.push(this.xy(...pts[i])+"D01*"); this.body.push(this.xy(...pts[0])+"D01*"); this.body.push("G37*"); }
  polarity(p){ this.body.push(`%LP${p}*%`); }
  text(name){ const ad=[...this.ap.values()].map(a=>a.sh==="C"?`%ADD${a.d}C,${(+a.w).toFixed(6)}*%`:`%ADD${a.d}${a.sh},${(+a.w).toFixed(6)}X${(+a.h).toFixed(6)}*%`);
    return [`%TF.GenerationSoftware,SpacePoint,Drone Bench,1.0*%`,`%TF.CreationDate,${new Date().toISOString().slice(0,19)}*%`,`%TF.ProjectId,${name},0,1.0*%`,`%TF.SameCoordinates,Original*%`,`%TF.FileFunction,${this.func}*%`,`%TF.FilePolarity,${this.pol}*%`,
      "%FSLAX46Y46*%","G04 Drone Bench PCB export*","%MOMM*%","%LPD*%",...ad,"G01*",...this.body,"M02*"].join("\n")+"\n"; } }
let GOX=0, GOY=0; const GX=x=>x+GOX, GY=y=>GOY-y;
function padAp(it,grow=0){ const w=it.w+2*grow, h=it.h+2*grow; return it.shape==="circle"?["C",w,0]:it.shape==="oval"?["O",w,h]:["R",w,h]; }
function pcbGerbers(){ const Dd=pcbDesign(), G=pcbGeom(), p=PC(), r=p.rules; const O=Dd.outline; const xs=O.map(q=>q[0]), ys=O.map(q=>q[1]); GOX=-Math.min(...xs)+5; GOY=Math.max(...ys)+5;
  const name=st.kit==="bl"?"spacepoint-esp32-fc":"spacepoint-esp32-micro"; const files=[];
  const cu=(L)=>{ const g=new GerberW(L==="F"?"Copper,L1,Top":"Copper,L2,Bot"); const pn=p.pour[L];
    if(pn){ g.region(O); g.polarity("C"); g.line(2*r.edge,O,true);
      for(const it of G.items){ if(!onL(it,L)||it.net===pn) continue; const e=it.k==="hole"?Math.max(r.clr,0.5):r.clr;
        if(it.k==="pad"){ const [sh,w,h]=padAp(it,e); g.flash(sh,w,h,it.x,it.y); } else if(it.k==="seg") g.line(it.w+2*e,[[it.x1,it.y1],[it.x2,it.y2]]); else if(it.k==="via"||it.k==="hole") g.flash("C",it.d+2*e,0,it.x,it.y);
        else if(it.k==="keep") g.region([[it.x-it.w/2,it.y-it.h/2],[it.x+it.w/2,it.y-it.h/2],[it.x+it.w/2,it.y+it.h/2],[it.x-it.w/2,it.y+it.h/2]]); }
      g.polarity("D"); }
    for(const it of G.items){ if(!onL(it,L)) continue; if(it.k==="pad"){ const [sh,w,h]=padAp(it); g.flash(sh,w,h,it.x,it.y); } else if(it.k==="seg") g.line(it.w,[[it.x1,it.y1],[it.x2,it.y2]]); else if(it.k==="via") g.flash("C",it.d,0,it.x,it.y); }
    return g.text(name); };
  const mask=(L)=>{ const g=new GerberW(L==="F"?"Soldermask,Top":"Soldermask,Bot","Negative"); for(const it of G.items){ if(it.k!=="pad"||!onL(it,L)) continue; const [sh,w,h]=padAp(it,JLC.mask); g.flash(sh,w,h,it.x,it.y); } for(const h of Dd.holes) g.flash("C",h.d+0.2,0,h.x,h.y); return g.text(name); };
  const paste=()=>{ const g=new GerberW("Paste,Top"); for(const it of G.items){ if(it.k!=="pad"||it.drill||!onL(it,"F")) continue; const [sh,w,h]=padAp(it); g.flash(sh,w,h,it.x,it.y); } return g.text(name); };
  const silk=()=>{ const g=new GerberW("Legend,Top"); const W=0.15;
    for(const q of Dd.parts){ if(!q.placed) continue; const b=rotRect(q.fpd.body,q.rot,q.x,q.y); if(q.fpd.kind!=="pads") g.line(W,[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]],true);
      const c=rotRect(q.fpd.court,q.rot,q.x,q.y); const ty=q.fpd.kind==="module"?(b[1]+b[3])/2+3:c[1]-0.8; for(const pl of strokeText(q.ref,(c[0]+c[2])/2,ty,1.0)) g.line(W,pl);
      if(q.ref==="U2"){ const ox=b[2]+0.9, oy=b[3]+0.4; g.line(W,[[ox,oy],[ox,oy-3]]); g.line(W,[[ox-0.5,oy-2.4],[ox,oy-3],[ox+0.5,oy-2.4]]); g.line(W,[[ox,oy],[ox+3,oy]]); for(const pl of strokeText("Y",ox,oy-3.8,0.9)) g.line(W,pl); for(const pl of strokeText("X",ox+3.8,oy,0.9)) g.line(W,pl); } }
    for(const pl of strokeText(st.kit==="bl"?"SPACEPOINT ESP32 FC V1":"SPACEPOINT MICRO V1",0,st.kit==="bl"?8.9:7.0,st.kit==="bl"?1.0:0.8)) g.line(W,pl);
    return g.text(name); };
  const edge=()=>{ const g=new GerberW("Profile,NP"); g.line(0.1,O,true); return g.text(name); };
  files.push([`${name}-F_Cu.gtl`,cu("F")],[`${name}-B_Cu.gbl`,cu("B")],[`${name}-F_Mask.gts`,mask("F")],[`${name}-B_Mask.gbs`,mask("B")],[`${name}-F_Paste.gtp`,paste()],[`${name}-F_Silkscreen.gto`,silk()],[`${name}-Edge_Cuts.gm1`,edge()]);
  // Excellon
  const exc=(list,plated)=>{ const tools=[...new Set(list.map(h=>h.d.toFixed(3)))].sort(); const L=["M48",`; DRILL file {Drone Bench} ${new Date().toISOString().slice(0,10)}`,`; ${plated?"PTH":"NPTH"} holes`,"; FORMAT={-:-/ absolute / metric / decimal}",`; #@! TF.FileFunction,${plated?"Plated,1,2,PTH":"NonPlated,1,2,NPTH"}`,"FMAT,2","METRIC"];
    tools.forEach((t,i)=>L.push(`T${i+1}C${t}`)); L.push("%","G90","G05"); tools.forEach((t,i)=>{ L.push(`T${i+1}`); for(const h of list) if(h.d.toFixed(3)===t) L.push(`X${GX(h.x).toFixed(3)}Y${GY(h.y).toFixed(3)}`); }); L.push("T0","M30"); return L.join("\n")+"\n"; };
  const pth=G.items.filter(it=>(it.k==="via"||it.k==="pad")&&it.drill).map(it=>({x:it.x,y:it.y,d:it.drill})); files.push([`${name}-PTH.drl`,exc(pth,true)]); if(Dd.holes.length) files.push([`${name}-NPTH.drl`,exc(Dd.holes,false)]);
  // BOM + CPL (JLCPCB column names)
  const JLCFP={WROOM:"ESP32-WROOM-32",QFN24:"QFN-24_4x4mm_P0.5mm",SOT223:"SOT-223",SOT23:"SOT-23",SOT235:"SOT-23-5",SOD123:"SOD-123",R0805:"0805",C0805:"0805",JSTPH2:"JST-PH-2P-TH"};
  const grp={}; for(const q of Dd.parts){ if(q.fpd.kind==="pads") continue; const k=q.val+"|"+q.fp; (grp[k] ||= {c:q.val,fp:JLCFP[q.fp]||q.fp,mpn:q.mpn,refs:[]}).refs.push(q.ref); }
  const asc=v=>String(v).replace(/µ/g,"u").replace(/Ω/g,"").replace(/×/g,"x").replace(/–/g,"-"); const csv=a=>a.map(v=>`"${asc(v).replace(/"/g,'""')}"`).join(",");
  files.push([`${name}-BOM.csv`,[csv(["Comment","Designator","Footprint","LCSC Part #","Manufacturer Part","Quantity"]),...Object.values(grp).map(g=>csv([g.c,g.refs.join(","),g.fp,"",g.mpn,g.refs.length]))].join("\n")+"\n"]);
  files.push([`${name}-CPL.csv`,[csv(["Designator","Mid X","Mid Y","Layer","Rotation"]),...Dd.parts.filter(q=>q.placed&&q.fpd.kind!=="pads").map(q=>csv([q.ref,GX(q.x).toFixed(3)+"mm",GY(q.y).toFixed(3)+"mm","Top",((360-q.rot*90)%360)]))].join("\n")+"\n"]);
  const nl=Object.values(Dd.nets).map(n=>`${n.name}: ${n.pads.join(" ")}`).join("\n");
  files.push([`${name}-netlist.txt`,`Drone Bench netlist · ${KIT().long} · from ${p.src==="ref"?"the reference wiring":"your bench wiring"}\n\n${nl}\n`]);
  const Bd=PCB_BOARD[st.kit]; const minW=Math.min(...p.tracks.map(t=>t.w),9);
  files.push(["README.txt",`${name} · Drone Bench PCB\n${KIT().long}\n\nBoard: ${Bd.t}\nLayers: 2 · FR-4 1.6 mm · ${r.oz} oz copper · HASL lead-free · green mask, white silkscreen\nSmallest track: ${minW<9?minW.toFixed(2):"–"} mm · clearance ${r.clr} mm · vias ${JLC.viaDrill}/${JLC.viaDia} mm · edge clearance ${r.edge} mm\nPours: top ${p.pour.F||"none"}, bottom ${p.pour.B||"none"}\nTrace widths sized by IPC-2221 (external layers, ΔT ${r.dT} °C).\n\nOrdering on JLCPCB\n 1. Upload this zip (all Gerbers and drill files are in it).\n 2. Base material FR-4, 2 layers, thickness 1.6 mm (1.0 mm also works for the micro), copper ${r.oz} oz.\n 3. For assembly (PCBA, top side): upload ${name}-BOM.csv and ${name}-CPL.csv. Look up an LCSC part number for each line\n    (the Manufacturer Part column) and check every rotation in the placement preview: rotation conventions differ.\n 4. The QFN-24 MPU-6050 is hard to hand-solder: have it assembled, or use hot air and flux.\n\nFiles\n F_Cu / B_Cu      copper, top and bottom (RS-274X with X2 attributes)\n F_Mask / B_Mask  solder mask openings\n F_Paste          stencil (SMD pads)\n F_Silkscreen     reference designators and the IMU axes\n Edge_Cuts        board outline\n PTH.drl${Dd.holes.length?" / NPTH.drl":""}  Excellon drill files (metric, decimal)\n\nBefore powering the bare board: continuity-check VBAT and GND (OL), then power it through a current-limited supply at 3.7 V.\n`]);
  return {files,name}; }

/* ---------- 3D preview of the board ---------- */
function earClip(P){ const n=P.length, I=[]; const idx=[...Array(n).keys()]; let area=0; for(let i=0;i<n;i++){ const [x1,y1]=P[i],[x2,y2]=P[(i+1)%n]; area+=x1*y2-x2*y1; } const ccw=area>0;
  const cross=(a,b,c)=>(P[b][0]-P[a][0])*(P[c][1]-P[a][1])-(P[b][1]-P[a][1])*(P[c][0]-P[a][0]); const inside=(a,b,c,p)=>{ const s=v=>ccw?v>=0:v<=0; return s(cross(a,b,p))&&s(cross(b,c,p))&&s(cross(c,a,p)); };
  let guard=0; while(idx.length>3&&guard++<5000){ let cut=false; for(let i=0;i<idx.length;i++){ const a=idx[(i+idx.length-1)%idx.length], b=idx[i], c=idx[(i+1)%idx.length]; const cr=cross(a,b,c); if(ccw?cr<=0:cr>=0) continue;
      if(idx.some(q=>q!==a&&q!==b&&q!==c&&inside(a,b,c,q))) continue; I.push(a,b,c); idx.splice(i,1); cut=true; break; } if(!cut) break; } if(idx.length===3) I.push(...idx); return {I,ccw}; }
function pcbBoardGeo(O,th){ const xs=O.map(q=>q[0]), ys=O.map(q=>q[1]); const x0=Math.min(...xs), y0=Math.min(...ys), W=Math.max(...xs)-x0, H=Math.max(...ys)-y0; const {I,ccw}=earClip(O);
  const p=[],n=[],uv=[],ii=[]; const v=(x,y,z,nx,ny,nz,u,w)=>{ p.push(x,y,z); n.push(nx,ny,nz); uv.push(u,w); return p.length/3-1; };
  const top=O.map(([x,z])=>v(x,th,z,0,1,0,(x-x0)/W,(z-y0)/H)); const bot=O.map(([x,z])=>v(x,0,z,0,-1,0,(x-x0)/W,(z-y0)/H));
  for(let k=0;k<I.length;k+=3){ const [a,b,c]=[I[k],I[k+1],I[k+2]]; if(ccw){ ii.push(top[a],top[c],top[b]); ii.push(bot[a],bot[b],bot[c]); } else { ii.push(top[a],top[b],top[c]); ii.push(bot[a],bot[c],bot[b]); } }
  for(let i=0;i<O.length;i++){ const [x1,z1]=O[i],[x2,z2]=O[(i+1)%O.length]; let nx=z2-z1, nz=-(x2-x1); const l=Math.hypot(nx,nz)||1; nx/=l; nz/=l; if(!ccw){ nx=-nx; nz=-nz; } nx=-nx; nz=-nz;
    const a=v(x1,0,z1,nx,0,nz,0,0), b=v(x2,0,z2,nx,0,nz,1,0), c=v(x2,th,z2,nx,0,nz,1,1), d=v(x1,th,z1,nx,0,nz,0,1); ii.push(a,c,b,a,d,c); }
  return {p,n,uv,i:ii,x0,y0,W,H}; }
function pcbTopTexture(){ const Dd=pcbDesign(), G=pcbGeom(), p=PC(); const O=Dd.outline; const xs=O.map(q=>q[0]), ys=O.map(q=>q[1]); const x0=Math.min(...xs), y0=Math.min(...ys), W=Math.max(...xs)-x0, H=Math.max(...ys)-y0; const S=18;
  const [cv,x]=TX.canvas(W*S,H*S); x.scale(S,S); x.translate(-x0,-y0); x.fillStyle="#123d26"; x.fillRect(x0,y0,W,H);
  const Po=pcbPours(); if(Po.F){ const im=pcbPourImage(Po.F); if(im){ x.save(); x.globalAlpha=0.5; x.filter="hue-rotate(110deg) saturate(0.6) brightness(0.9)"; x.drawImage(im,Po.F.x0,Po.F.y0,Po.F.W/POUR_RES,Po.F.H/POUR_RES); x.restore(); } }
  x.lineCap="round"; for(const it of G.items){ if(it.k==="seg"&&it.L==="F"){ x.strokeStyle="#1d5a36"; x.lineWidth=it.w; x.beginPath(); x.moveTo(it.x1,it.y1); x.lineTo(it.x2,it.y2); x.stroke(); } }
  for(const it of G.items){ if(it.k==="pad"&&onL(it,"F")){ x.fillStyle="#d8c58a"; if(it.P.t==="r") x.fillRect(it.x-it.w/2,it.y-it.h/2,it.w,it.h); else { x.lineWidth=it.P.r*2; x.strokeStyle="#d8c58a"; x.beginPath(); x.moveTo(it.P.x1,it.P.y1); x.lineTo(it.P.x2+0.001,it.P.y2); x.stroke(); } if(it.drill){ x.fillStyle="#111"; x.beginPath(); x.arc(it.x,it.y,it.drill/2,0,7); x.fill(); } }
    if(it.k==="via"){ x.fillStyle="#1f6a40"; x.beginPath(); x.arc(it.x,it.y,0.3,0,7); x.fill(); x.fillStyle="#0a0a0a"; x.beginPath(); x.arc(it.x,it.y,0.15,0,7); x.fill(); } if(it.k==="hole"){ x.fillStyle="#0a0a0a"; x.beginPath(); x.arc(it.x,it.y,it.d/2,0,7); x.fill(); } }
  x.strokeStyle="#f2f2ee"; x.lineWidth=0.15; for(const q of Dd.parts){ if(!q.placed) continue; const c=rotRect(q.fpd.court,q.rot,q.x,q.y); const b=rotRect(q.fpd.body,q.rot,q.x,q.y); if(q.fpd.kind!=="pads"&&q.fpd.kind!=="module") x.strokeRect(b[0],b[1],b[2]-b[0],b[3]-b[1]);
    for(const pl of strokeText(q.ref,(c[0]+c[2])/2,q.fpd.kind==="module"?(b[1]+b[3])/2+3:c[1]-0.8,1.0)){ x.beginPath(); pl.forEach(([a,b2],i)=>i?x.lineTo(a,b2):x.moveTo(a,b2)); x.stroke(); } }
  return cv; }
function pcbBuild3D(g,G,{parts=true,useRef=false}={}){ const p0=PC(); let saved=null; if(useRef&&!Object.keys(p0.parts).length&&(st.kit!=="aio")){ saved=p0.parts; for(const d of pcbPartDefs(st.kit)) p0.parts[d.ref]={x:d.x,y:d.y,rot:d.rot}; pcbInvalidate(); }
  try{ pcbBuild3Dinner(g,G,{parts}); } finally { if(saved){ p0.parts={}; pcbInvalidate(); } } }
function pcbBuild3Dinner(g,G,{parts=true}={}){ const Dd=pcbDesign(); const geo=pcbBoardGeo(Dd.outline,1.6); const tex=g.texture(pcbTopTexture());
  gAdd(g,G,{geo,pos:[0,0,0],color:"#ffffff",tex,texTop:true,rough:0.45,clear:0.4,pick:{part:"pcb"}});
  if(!parts) return; const box=(w,h,d,x,y,z,mat)=>gAdd(g,G,{geo:GEO.rbox(w,h,d,Math.min(w,d)*0.1,Math.min(h*0.3,0.3)),pos:[x,y,z],...mat});
  for(const q of Dd.parts){ if(!q.placed) continue; const b=rotRect(q.fpd.body,q.rot,q.x,q.y); const w=b[2]-b[0], d=b[3]-b[1], cx=(b[0]+b[2])/2, cz=(b[1]+b[3])/2; const T=1.6;
    if(q.fp==="WROOM"){ box(w,0.8,d,cx,T,cz,{color:"#1d3b6b",rough:0.5}); const s=rotRect([-8,-6.5,8,11.5],q.rot,q.x,q.y); const m=box(s[2]-s[0],2.3,s[3]-s[1],(s[0]+s[2])/2,T+0.8,(s[1]+s[3])/2,MAT.steel); m.tex=g.texture(TX.shield(Math.round(s[2]-s[0])*4,Math.round(s[3]-s[1])*4,["ESP32-WROOM-32E"])); m.texTop=true; }
    else if(q.fpd.kind==="ic"||q.fpd.kind==="diode"){ box(w,q.fpd.h,d,cx,T,cz,MAT.epoxy); if(q.fp==="SOT223"){ const [tx,ty]=rotPt(0,-3.15,q.rot); box(q.rot&1?2:3.25,0.25,q.rot&1?3.25:2,q.x+tx,T,q.y+ty,MAT.tin); } }
    else if(q.fpd.kind==="res"||q.fpd.kind==="cap"){ box(w,q.fpd.h,d,cx,T,cz,q.fpd.kind==="res"?{color:"#1b1c1f",rough:0.5}:{color:"#b59b6d",rough:0.5}); }
    else if(q.fpd.kind==="conn"){ box(w,q.fpd.h,d,cx,T,cz,{color:"#ecebe4",rough:0.6}); } } }

export const pcbFreshFor = kit => { st.kit = kit; return pcbFresh(); };
export const pcbRev = () => PCB_REV; export const pcbDrcNow = () => PDRC; export const pcbResetDrc = () => { PDRC = null; };
export { pcbPush, pcbChanged, JLC, FPL, WROOM_PIN, WROOM_NAME, MPU_NAME, pcbPartDefs, pcbPadCurrent, pcbSources, pcbOutline, pcbHoles, PCB_BOARD, pcbFresh, PC, pcbDesign, pcbInvalidate, pcbAutoPlace, pcbUnplaced,
  rotPt, rotRect, pcbGeom, primPt, pcbPours, pcbConn, pcbRats, ipcW, pcbNeedW, pcbNetMaxI, pcbSegCurrents, pcbDRC, RG, pcbAutoroute,
  PIN_NAMES, pinName, NETCOL, pcbERC, pcbPlaceRules, PSTEPS, pcbDRCq, pcbCur, pcbStepDone, pcbSchematic,
  PV, pcbBin, pcbFit, S2B, B2S, pcbDraw, pcbRatsQ, pcbSnap45, pcbHit, pcbRouteClick, pcbViaHere,
  pcbGerbers, pcbBoardGeo, pcbTopTexture, pcbBuild3D };
