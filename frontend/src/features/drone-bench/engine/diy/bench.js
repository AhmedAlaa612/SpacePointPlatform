/* The ESP32 builds' electrical bench, as a model (ported from ddiy.js): the modules and their pins, the nets made by
   the student's wires, the circuit (battery, smoke stopper, regulators, divider, damage, brownout, I²C, UART, motor
   outputs), the meter, the six missions, the reference wiring, the inspection and the bench actions.
   Everything works on one bench state d (diyFresh()) for one build (kit "bl" or "br"):
     diyUse(kit, d) → circuit       diyAct(kit, d, action) → { d, msgs, penalties, beeps, spin }   (d is a new object) */
/* eslint-disable */
import { POSN } from "../elec.js";
import { EXP_DIR } from "../quad.js";
import { setBenchPinMap } from "./pins.js";
const st = { kit: "bl" }; let cur = null, dsim = null;
const KIT_VB = { aio: 11.1, bl: 11.1, br: 3.7 };
const DIY_COLORS=[["red","#e5484d","Red · +"],["black","#30343c","Black · −"],["blue","#3b82f6","Blue · I²C"],["yellow","#f5c518","Yellow · signal"],["green","#22c55e","Green · sense"],["white","#e3e6ec","White · UART"]];
const DIY_HEX=Object.fromEntries(DIY_COLORS.map(c=>[c[0],c[1]]));
/* ESP32 GPIO rules (ESP32-WROOM-32) */
const GP_IN_ONLY=[34,35,36,39], GP_STRAP=[0,2,5,12,15], GP_UART0=[1,3], GP_ADC1=[32,33,34,35,36,39];
const GP_OUT_OK=[4,13,14,16,17,18,19,21,22,23,25,26,27,32,33];
const MPOS={M1:"RR",M2:"FR",M3:"RL",M4:"FL"};
/* DevKit (DOIT 30-pin) drawn with USB on the left: top row is the EN…VIN side, bottom row the 3V3…D23 side */
const DK_TOP=["VIN","GND","D13","D12","D14","D27","D26","D25","D33","D32","D35","D34","VN","VP","EN"];
const DK_BOT=["3V3","GND2","D15","D2","D4","RX2","TX2","D5","D18","D19","D21","RX0","TX0","D22","D23"];
const DK_GPIO={D13:13,D12:12,D14:14,D27:27,D26:26,D25:25,D33:33,D32:32,D35:35,D34:34,VN:39,VP:36,D15:15,D2:2,D4:4,RX2:16,TX2:17,D5:5,D18:18,D19:19,D21:21,RX0:3,TX0:1,D22:22,D23:23};
function gpioDesc(n){ const t=[]; if(GP_IN_ONLY.includes(n)) t.push("input only"); if(GP_ADC1.includes(n)) t.push("ADC1"); if(GP_STRAP.includes(n)) t.push("strapping pin: avoid for motors"); if(GP_UART0.includes(n)) t.push("UART0 · USB serial");
  if(n===21) t.push("Wire SDA default"); if(n===22) t.push("Wire SCL default"); if(n===16) t.push("Serial2 RX"); if(n===17) t.push("Serial2 TX"); return `GPIO${n}`+(t.length?" · "+t.join(", "):""); }
const DK_PINS=()=>[...DK_TOP.map((p,i)=>[p,p==="GND"?"GND":p,70+i*18,16,p==="VIN"?"pwr":p==="GND"?"gnd":"sig"]),...DK_BOT.map((p,i)=>[p,p==="GND2"?"GND":p,70+i*18,134,p==="3V3"?"pwr":p==="GND2"?"gnd":"sig"])];
function diyMods(kit){ const M=[];
  const add=(o)=>{ M.push(o); return o; };
  add({id:"esp",kind:"devkit",x:520,z:40,w:360,d:150,name:"ESP32 DevKit (30-pin)",short:"ESP32",color:"#15171d",pins:DK_PINS(),
    info:"ESP32-WROOM-32 module on a DevKit: dual-core 240 MHz, Wi-Fi + Bluetooth. Its pins are 3.3 V only. VIN feeds the onboard AMS1117 regulator (needs about 4.5 V or more), 3V3 is the regulated rail."});
  add({id:"imu",kind:"gy521",x:150,z:330,w:170,d:110,name:"GY-521 · MPU-6050",short:"IMU",color:"#1d4fa8",pins:["VCC","GND","SCL","SDA","XDA","XCL","AD0","INT"].map((p,i)=>[p,p,22+i*18,96,p==="VCC"?"pwr":p==="GND"?"gnd":"sig"]),
    info:"3-axis gyro + 3-axis accelerometer on I²C (address 0x68). The breakout has its own regulator and pull-ups, so 3.3 V or 5 V on VCC both work. Mount it flat with Y pointing forward."});
  add({id:"rx",kind:"elrs",x:1110,z:320,w:120,d:90,name:"ELRS 2.4 GHz receiver",short:"Receiver",color:"#222a35",pins:["5V","GND","TX","RX"].map((p,i)=>[p,p==="5V"&&kit==="br"?"VCC":p,24+i*24,76,p==="5V"?"pwr":p==="GND"?"gnd":"sig"]),
    info:"ExpressLRS receiver (EP2 class). Sends the stick positions as CRSF frames at 420 000 baud on its TX pin. TX goes to the flight controller's RX and RX to TX: the lines cross."});
  add({id:"div",kind:"div",x:1110,z:500,w:120,d:80,name:kit==="bl"?"Battery sense divider 10k / 2.7k":"Battery sense divider 100k / 100k",short:"VBAT divider",color:"#2f5f35",pins:["IN","GND","OUT"].map((p,i)=>[p,p,30+i*30,66,p==="IN"?"pwr":p==="GND"?"gnd":"sig"]),
    ratio:kit==="bl"?2.7/12.7:0.5, info:kit==="bl"?"Two resistors scale the 12.6 V of a full 3S pack down to 2.68 V for an ADC1 pin. Never put battery voltage straight on a GPIO.":"Two equal resistors halve the 4.2 V of a full 1S cell to 2.1 V for an ADC1 pin."});
  if(kit==="bl"){
    add({id:"pdb",kind:"pdb",x:590,z:380,w:220,d:220,name:"PDB with 5 V BEC (30.5 mm)",short:"PDB",color:"#1b1c20",
      pins:[["5V","5V",50,20,"pwr"],["G","G",110,20,"gnd"],["VBAT","VBAT",170,20,"pwr"],["M4+","M4+",16,70,"pwr"],["M4-","M4−",16,100,"gnd"],["M3+","M3+",16,140,"pwr"],["M3-","M3−",16,170,"gnd"],
        ["M2+","M2+",204,70,"pwr"],["M2-","M2−",204,100,"gnd"],["M1+","M1+",204,140,"pwr"],["M1-","M1−",204,170,"gnd"],["BAT+","BAT+",80,205,"pwr"],["BAT-","BAT−",140,205,"gnd"]],pads:true,
      info:"Power distribution board: battery in on BAT+/BAT−, a pair of pads for each ESC, and a 5 V 2 A BEC (switching regulator) for the flight controller and receiver. VBAT is battery voltage for the sense divider."});
    const esc=(m,x,z,flip)=>add({id:"esc"+m[1],kind:"esc",motor:m,x,z,w:150,d:70,name:`ESC ${m} · BLHeli_S 12 A`,short:"ESC "+m,color:"#2954a3",pads:true,
      pins: flip? [["V+","V+",10,15,"pwr"],["GND","GND",10,55,"gnd"],["SIG","SIG",140,15,"sig"],["SG","SG",140,55,"gnd"]] : [["V+","V+",140,15,"pwr"],["GND","GND",140,55,"gnd"],["SIG","SIG",10,15,"sig"],["SG","SG",10,55,"gnd"]],
      info:"Electronic speed controller: turns the battery DC into three-phase drive for one brushless motor. Its signal input reads a 1000–2000 µs pulse (PWM/OneShot) or DShot. SG is the signal ground, joined to GND on the ESC."});
    esc("M4",330,230,false); esc("M2",920,230,true); esc("M3",330,700,false); esc("M1",920,700,true);
    add({id:"bat",kind:"lipo3",x:640,z:840,w:120,d:110,name:"3S 450 mAh LiPo · XT30",short:"3S LiPo",pins:[["+","+",30,-50,"pwr"],["-","−",90,-50,"gnd"]],lead:true,
      info:"11.1 V nominal, 12.6 V full. Connected last, through the smoke stopper the first time."});
    for(const [m,x,z] of [["M4",110,110],["M2",1290,110],["M3",110,890],["M1",1290,890]]) add({id:"mot"+m[1],kind:"bldc",motor:m,x,z,w:0,d:0,name:`1404 motor ${m}`,short:m,pins:[],info:"EMAX 1404 3700KV brushless motor. Its three phase wires are already soldered to the ESC: swapping two of them, or the ESC's reverse setting, changes the spin direction."});
  } else {
    add({id:"ldo",kind:"ldo",x:560,z:300,w:140,d:80,name:"3.3 V LDO · ME6211 (500 mA)",short:"LDO",color:"#5b3f9a",pins:["VIN","GND","3V3"].map((p,i)=>[p,p,28+i*42,66,p==="VIN"?"pwr":p==="GND"?"gnd":"pwr"]),
      info:"Low-dropout regulator: makes 3.3 V from a 1S cell with only about 0.1 V of headroom. The DevKit's own AMS1117 needs about 1.1 V of headroom, so from a 3.7 V cell it cannot hold 3.3 V and the ESP32 browns out."});
    add({id:"rail",kind:"rail",x:470,z:560,w:460,d:90,name:"Battery bus (perfboard rails)",short:"Bus",color:"#3b6b3a",pads:true,
      pins:[...Array.from({length:8},(_,i)=>["P"+i,"+",30+i*57,22,"pwr"]),...Array.from({length:8},(_,i)=>["N"+i,"−",30+i*57,66,"gnd"])],
      info:"Two copper strips: every + pad is joined, every − pad is joined. One battery lead in, many modules out."});
    const drv=(m,x,z,flip)=>add({id:"drv"+m[1],kind:"drv",motor:m,x,z,w:130,d:80,name:`MOSFET driver ${m} · SI2302`,short:"Driver "+m,color:"#a33a3a",pads:true,
      pins: flip? [["IN","IN",118,18,"sig"],["GND","GND",118,58,"gnd"],["V+","V+",12,14,"pwr"],["M+","M+",12,40,"mot"],["M-","M−",12,66,"mot"]] : [["IN","IN",12,18,"sig"],["GND","GND",12,58,"gnd"],["V+","V+",118,14,"pwr"],["M+","M+",118,40,"mot"],["M-","M−",118,66,"mot"]],
      info:"Low-side switch for one coreless motor: an N-MOSFET (SI2302) with a 100 Ω gate resistor, a 10 k pull-down so the motor stays off while the ESP32 boots, and a flyback diode across the motor. M+ is joined to V+ on the board; M− is the drain."});
    drv("M4",330,200,false); drv("M2",940,200,true); drv("M3",330,720,false); drv("M1",940,720,true);
    add({id:"bat",kind:"lipo1",x:650,z:850,w:100,d:80,name:"1S 300 mAh LiPo · JST-PH",short:"1S LiPo",pins:[["+","+",30,-50,"pwr"],["-","−",70,-50,"gnd"]],lead:true,
      info:"3.7 V nominal, 4.2 V full, 3.0 V empty. About 8 g. Coreless motors pull more than 1 A each at full throttle."});
    for(const [m,x,z,s] of [["M4",120,110,1],["M2",1280,110,-1],["M3",120,890,1],["M1",1280,890,-1]]){ const cw=EXP_DIR[m]==="CW";
      add({id:"mot"+m[1],kind:"coreless",motor:m,cw,x,z,w:0,d:0,name:`716 coreless motor ${m} · ${cw?"CW (red/blue leads)":"CCW (white/black leads)"}`,short:m,
        pins:[["+",cw?"red +":"white +",s*70,z<500?40:-40,"mot"],["-",cw?"blue −":"black −",s*70,z<500?75:-75,"mot"]],lead:true,
        info:`7 × 16 mm brushed motor. Polarity sets the spin direction: ${cw?"red to + and blue to − turns it clockwise":"white to + and black to − turns it counter-clockwise"}. Swap the two leads to reverse it.`}); }
  }
  return M; }
const DIYM={}; function DM(kit=st.kit){ return DIYM[kit] ||= Object.fromEntries(diyMods(kit).map(m=>[m.id,m])); }
function diyFresh(){ return {wires:[], color:"red", tool:"wire", mission:"power", completed:{}, burnt:{}, meas:[], probe:{}, meter:"v", bat:"off", approved:false, propsOff:false, rev:{}, obs:{}}; }
const D=()=>cur;
/* pin world positions */
function dPinPos(gid){ const [mid,pid]=gid.split("."); const m=DM()[mid]; if(!m) return null; const p=m.pins.find(q=>q[0]===pid); if(!p) return null;
  const top=dTop(m); return [m.x+p[2], m.lead? 12 : top+(m.pads?2:30), m.z+p[3]]; }
function dTop(m){ return m.kind==="lipo3"||m.kind==="lipo1"?30:16; }
function dAllPins(){ const L=[]; for(const m of Object.values(DM())) for(const p of m.pins) L.push(m.id+"."+p[0]); return L; }
function dPinInfo(gid){ const [mid,pid]=gid.split("."); const m=DM()[mid]; const p=m?.pins.find(q=>q[0]===pid); if(!p) return {label:gid,type:"sig"};
  let d=""; if(m.kind==="devkit"&&DK_GPIO[pid]!==undefined) d=gpioDesc(DK_GPIO[pid]); else if(pid==="VIN"&&m.kind==="devkit") d="5 V input to the onboard regulator"; else if(pid==="3V3"&&m.kind==="devkit") d="3.3 V rail (in or out)";
  return {label:`${m.short} ${p[1]}`, type:p[4], mod:m, pid, desc:d}; }
/* ---------- electrical model ---------- */
function dLinks(m){ const L=[]; const id=m.id;
  if(m.kind==="devkit") L.push([id+".GND",id+".GND2"]);
  if(m.kind==="pdb"){ for(const k of ["M1","M2","M3","M4"]){ L.push([id+".BAT+",id+"."+k+"+"],[id+".BAT-",id+"."+k+"-"]); } L.push([id+".BAT+",id+".VBAT"],[id+".BAT-",id+".G"]); }
  if(m.kind==="esc") L.push([id+".GND",id+".SG"]);
  if(m.kind==="rail") for(let i=1;i<8;i++){ L.push([id+".P0",id+".P"+i],[id+".N0",id+".N"+i]); }
  if(m.kind==="drv") L.push([id+".V+",id+".M+"]);
  return L; }
function dNets(){ const par={}; const f=x=>{ par[x] ??= x; while(par[x]!==x){ par[x]=par[par[x]]; x=par[x]; } return x; }; const u=(a,b)=>{ par[f(a)]=f(b); };
  for(const w of D().wires) u(w.a,w.b); for(const m of Object.values(DM())) for(const [a,b] of dLinks(m)) u(a,b); return f; }
function dSim(){ const N=dNets(), d=D(), M=DM(), kit=st.kit; const s={N, v:{}, lamp:0, powered:false, short:false, reversed:false, burntNow:[], notes:[], esp:"off", imu:"off", rx:"off", motors:{}};
  if(d.bat==="off"){ dMotorInfo(s); return s; } const viaSS=d.bat==="ss"; const P=N("bat.+"), G=N("bat.-"); const VB=KIT_VB[kit]+(kit==="bl"?0.9:0.35);
  if(P===G){ s.short=true; if(viaSS) s.lamp=1; else s.burntNow.push("bat"); dMotorInfo(s); return s; }
  s.v[G]=0; s.v[P]=viaSS?VB-0.15:VB;
  const V=n=>s.v[n]; const set=(n,val,why)=>{ if(s.v[n]===undefined) s.v[n]=val; else if(Math.abs(s.v[n]-val)>0.3&&!s.notes.includes(why)) s.notes.push(why); };
  // reversed battery at the power input
  const inP=kit==="bl"?N("pdb.BAT+"):N("rail.P0"), inG=kit==="bl"?N("pdb.BAT-"):N("rail.N0");
  if(inP===G&&inG===P){ s.reversed=true; if(viaSS) s.lamp=1; else s.burntNow.push(kit==="bl"?"pdb":"drv"); dMotorInfo(s); return s; }
  if(kit==="br"&&inP===G&&V(inG)===undefined){ }
  // regulators and dividers (two passes so chains settle)
  for(let pass=0;pass<3;pass++){
    if(kit==="bl"&&!d.burnt.pdb&&V(N("pdb.BAT+"))>6&&V(N("pdb.BAT-"))===0) set(N("pdb.5V"),5.03,"5V net driven twice");
    if(kit==="br"&&!d.burnt.ldo){ const vi=V(N("ldo.VIN")); if(vi!==undefined&&V(N("ldo.GND"))===0&&vi>2.5){ if(vi>6.5){ if(!s.burntNow.includes("ldo")) s.burntNow.push("ldo"); } else set(N("ldo.3V3"),Math.min(3.3,vi-0.1),"two regulators on 3V3"); } }
    if(!d.burnt.esp){ const vin=V(N("esp.VIN")), g=V(N("esp.GND")); if(vin!==undefined&&g===0&&vin>1){ if(vin>6.5){ if(!s.burntNow.includes("esp")) s.burntNow.push("esp"); s.notes.push("vin_hot"); } else set(N("esp.3V3"),Math.max(0,Math.min(3.3,vin-1.15)),"3V3 driven by the DevKit regulator and another source"); } }
    { const vi=V(N("div.IN")); if(vi!==undefined&&V(N("div.GND"))===0) set(N("div.OUT"),vi*M.div.ratio,"divider output driven"); }
  }
  // damage checks
  const v3=V(N("esp.3V3")); if(!d.burnt.esp&&v3!==undefined&&v3>3.7&&!s.burntNow.includes("esp")) s.burntNow.push("esp");
  if(!d.burnt.esp) for(const p of Object.keys(DK_GPIO)){ const vv=V(N("esp."+p)); if(vv!==undefined&&vv>3.7&&!s.burntNow.includes("esp")){ s.burntNow.push("esp"); s.notes.push("gpio_hv:"+p); } }
  { const vv=V(N("imu.VCC")); if(!d.burnt.imu&&vv>6) s.burntNow.push("imu"); }
  { const vv=V(N("rx.5V")); if(!d.burnt.rx&&vv>5.6) s.burntNow.push("rx"); }
  if(s.burntNow.length&&viaSS){ s.lamp=0.6; }
  // what runs
  const espG=V(N("esp.GND"))===0; const espV=V(N("esp.3V3"));
  if(!d.burnt.esp&&espG&&espV!==undefined){ s.esp= espV>=3.0? "ok" : espV>1.5? "brownout" : "off"; }
  if(!d.burnt.imu){ const vv=V(N("imu.VCC")), gg=V(N("imu.GND")); if(vv>2.9&&gg===0) s.imu="ok"; }
  if(!d.burnt.rx){ const vv=V(N("rx.5V")), gg=V(N("rx.GND")); if(vv>(kit==="bl"?4.3:3.0)&&gg===0) s.rx="ok"; }
  s.powered = s.v[P]!==undefined && !s.short; if(viaSS&&!s.lamp) s.lamp=0.1;
  s.i2c = s.esp==="ok"&&s.imu==="ok"&&N("imu.SDA")===N("esp.D21")&&N("imu.SCL")===N("esp.D22");
  s.i2cSwap = N("imu.SDA")===N("esp.D22")&&N("imu.SCL")===N("esp.D21");
  s.uart = s.esp==="ok"&&s.rx==="ok"&&N("rx.TX")===N("esp.RX2")&&N("rx.RX")===N("esp.TX2");
  s.uartSame = N("rx.TX")===N("esp.TX2")&&N("rx.RX")===N("esp.RX2");
  dMotorInfo(s);
  return s; }
function dMotorInfo(s){ const N=s.N, d=D(), M=DM(), kit=st.kit; const V=n=>s.v[n];
  for(const k of ["M1","M2","M3","M4"]){ const i=k[1]; const mod=kit==="bl"?"esc"+i:"drv"+i; const sig=N(`${mod}.${kit==="bl"?"SIG":"IN"}`); const pins=Object.keys(DK_GPIO).filter(p=>N("esp."+p)===sig); const gp=pins.map(p=>DK_GPIO[p]);
    const c={pins:gp, pin:gp.length===1?gp[0]:null, ok:false, why:""};
    if(!gp.length) c.why="signal not wired to a GPIO"; else if(gp.length>1) c.why="signal joined to two GPIOs"; else if(GP_IN_ONLY.includes(gp[0])) c.why=`GPIO${gp[0]} is input-only`; else if(GP_UART0.includes(gp[0])) c.why=`GPIO${gp[0]} is the USB serial line`; else if(GP_STRAP.includes(gp[0])) c.why=`GPIO${gp[0]} is a strapping pin`;
    let pw=false; if(kit==="bl"){ pw=V(N(`esc${i}.V+`))>6&&V(N(`esc${i}.GND`))===0; c.motorOk=true; c.dir=d.rev[k]?"CCW":"CW"; }
    else { pw=V(N(`drv${i}.V+`))>2.8&&V(N(`drv${i}.GND`))===0; const mp=N(`mot${i}.+`), mn=N(`mot${i}.-`), dp=N(`drv${i}.M+`), dn=N(`drv${i}.M-`); const cw=M["mot"+i].cw;
      if(mp===dp&&mn===dn){ c.motorOk=true; c.dir=cw?"CW":"CCW"; } else if(mp===dn&&mn===dp){ c.motorOk=true; c.dir=cw?"CCW":"CW"; } else { c.motorOk=false; c.why ||= "motor leads not on M+ / M−"; } }
    c.powered=pw; if(!pw) c.why ||= kit==="bl"?"ESC has no battery power":"driver has no battery power";
    const used=[21,22,16,17]; if(c.pin!==null&&used.includes(c.pin)&&!c.why) c.why=`GPIO${c.pin} is already the ${({21:"I²C SDA",22:"I²C SCL",16:"receiver RX",17:"receiver TX"})[c.pin]} line`;
    c.ok=!c.why&&c.motorOk&&pw; c.sigOk=gp.length===1&&!GP_IN_ONLY.includes(gp[0])&&!GP_UART0.includes(gp[0])&&!GP_STRAP.includes(gp[0])&&![21,22,16,17].includes(gp[0]); s.motors[k]=c; }
  const dupPins=Object.values(s.motors).map(c=>c.pin).filter(p=>p!==null); s.dupMotorPin=new Set(dupPins).size<dupPins.length;
}

/* pin map that the firmware and the PCB use (from the student's wiring, or the recommended one) */
const DIY_DEFAULT={M1:4,M2:33,M3:32,M4:25,vbat:35};
function diyPinMap(){ const s=dsim||dSim(); const m={...DIY_DEFAULT, fromBench:false};
  try{ const N=s.N; let all=true; for(const k of ["M1","M2","M3","M4"]){ const c=s.motors[k]; if(c&&c.sigOk) m[k]=c.pin; else all=false; }
    const vb=Object.keys(DK_GPIO).filter(p=>N("esp."+p)===N("div.OUT")).map(p=>DK_GPIO[p]).find(g=>GP_ADC1.includes(g)); if(vb!==undefined) m.vbat=vb; else all=false;
    m.fromBench=all&&!s.dupMotorPin; }catch(e){}
  return m; }
function dMeasure(){ const d=D(), p=d.probe||{}; if(!p.r||!p.b) return null; const s=dsim||dSim(); const a=s.N(p.r), b=s.N(p.b);
  if(d.meter==="c"){ if(s.powered) return {txt:"LIVE",unit:"Ω",v:NaN,warn:"Ohms mode on a powered circuit: disconnect the battery first."};
    if(a===b) return {txt:"0.1",unit:"Ω",beep:true,v:0.1}; return {txt:"OL",unit:"MΩ",v:Infinity}; }
  const va=s.v[a], vb=s.v[b]; if(va===undefined||vb===undefined) return {txt:"0.00",unit:"V⎓",v:0}; const v=va-vb; return {txt:v.toFixed(2),unit:"V⎓",v}; }
/* ---------- missions ---------- */
const dsame=(s,a,b)=>s.N(a)===s.N(b);
function dMeasured(t){ return D().meas.some(t); }
function diyMissions(){ const kit=st.kit, bl=kit==="bl"; const gnd=s=>s.N("bat.-");
  const motorSteps=["M1","M2","M3","M4"].map(k=>({id:"sig_"+k,t:`${k} (${POSN[MPOS[k]]}): ${bl?"ESC signal":"driver IN"} on a free output GPIO`+(bl?"":` · motor leads on M+ / M−`),ref:bl?"ESC signal":"Low-side switch",
    d:bl?`Wire the ESC ${k} <b>SIG</b> pad to an output GPIO. Recommended: <b>GPIO${DIY_DEFAULT[k]}</b> (ESP-Drone uses 4, 33, 32, 25). Not 34–39 (input only), not 0/2/5/12/15 (strapping: the motor would twitch at boot), not 1/3 (USB serial). SG is joined to GND inside the ESC.`
      :`Wire driver ${k} <b>IN</b> to an output GPIO (recommended <b>GPIO${DIY_DEFAULT[k]}</b>), then the motor's ${EXP_DIR[k]==="CW"?"red lead to M+ and blue to M−":"white lead to M+ and black to M−"}.`,
    done:s=>{ const c=s.motors[k]; return c&&c.sigOk&&(bl||c.motorOk); }}));
  return [
   {id:"power",n:1,title:"Power path",short:bl?"Battery → PDB → ESCs, BEC → ESP32":"Battery → bus → drivers, LDO → ESP32",brief:bl?"The battery feeds the PDB. Each ESC takes its power from a PDB pad pair. The 5 V BEC feeds the ESP32 on <b>VIN</b> and shares its ground. Red for +, black for −.":"The 1S cell feeds the two bus strips. Every driver and the LDO take power from the bus. The ESP32 runs from the LDO on its <b>3V3</b> pin: its own regulator cannot work from one cell.",
    steps: bl? [
     {id:"p_bat",t:"Battery lead: + to BAT+, − to BAT−",ref:"PDB input",d:"Solder the XT30 lead's red wire to BAT+ and black to BAT− on the PDB.",done:s=>dsame(s,"bat.+","pdb.BAT+")&&dsame(s,"bat.-","pdb.BAT-")},
     {id:"p_esc",t:"Four ESCs powered from their PDB pads",ref:"PDB · M1–M4",d:"Each ESC's V+ to the matching M+ pad and GND to M−. Short, fat wires: each ESC can pull 12 A.",done:s=>[1,2,3,4].every(i=>dsame(s,`esc${i}.V+`,"pdb.BAT+")&&dsame(s,`esc${i}.GND`,"pdb.BAT-"))},
     {id:"p_esp",t:"BEC 5V → ESP32 VIN, G → ESP32 GND",ref:"BEC",d:"The DevKit's AMS1117 makes 3.3 V from the 5 V on VIN. Never put battery voltage on VIN.",done:s=>dsame(s,"esp.VIN","pdb.5V")&&dsame(s,"esp.GND","pdb.G")}]
    : [
     {id:"p_bat",t:"Battery lead: + to the + bus, − to the − bus",ref:"Bus",d:"Red to any + pad, black to any − pad.",done:s=>dsame(s,"bat.+","rail.P0")&&dsame(s,"bat.-","rail.N0")},
     {id:"p_drv",t:"Four drivers on the bus (V+ and GND)",ref:"Bus",d:"Each driver's V+ to a + pad and GND to a − pad.",done:s=>[1,2,3,4].every(i=>dsame(s,`drv${i}.V+`,"rail.P0")&&dsame(s,`drv${i}.GND`,"rail.N0"))},
     {id:"p_ldo",t:"LDO VIN and GND on the bus",ref:"ME6211",d:"VIN to +, GND to −.",done:s=>dsame(s,"ldo.VIN","rail.P0")&&dsame(s,"ldo.GND","rail.N0")},
     {id:"p_esp",t:"LDO 3V3 → ESP32 3V3, ESP32 GND → −",ref:"3.3 V rail",d:"Feed the ESP32 on its <b>3V3</b> pin, not VIN: the DevKit's AMS1117 drops about 1.1 V, so from 3.7 V you would get 2.6 V and a brownout reset.",done:s=>dsame(s,"esp.3V3","ldo.3V3")&&dsame(s,"esp.GND","rail.N0")}]},
   {id:"imu",n:2,title:"IMU on I²C",short:"MPU-6050 · SDA 21, SCL 22",brief:"The MPU-6050 talks I²C: two lines shared by every I²C chip, with pull-ups on the breakout. The Arduino <code>Wire.begin()</code> default on the ESP32 is SDA = GPIO21, SCL = GPIO22.",
    steps:[{id:"i_pw",t:"VCC to 3V3, GND to GND",ref:"GY-521",d:"3.3 V from the ESP32's 3V3 pin keeps the I²C lines at 3.3 V logic.",done:s=>dsame(s,"imu.VCC","esp.3V3")&&dsame(s,"imu.GND",bl?"pdb.G":"rail.N0")},
     {id:"i_sda",t:"SDA → GPIO21 (D21)",ref:"I²C",d:"Blue wires for I²C.",done:s=>dsame(s,"imu.SDA","esp.D21")},{id:"i_scl",t:"SCL → GPIO22 (D22)",ref:"I²C",d:"",done:s=>dsame(s,"imu.SCL","esp.D22")}]},
   {id:"motors",n:3,title:bl?"ESC signals":"Motors and drivers",short:"Four outputs, one GPIO each",brief:bl?"Each ESC reads a pulse from one GPIO. The firmware's pin map is made from these wires, and so is the PCB.":"Each MOSFET switches one motor's negative side. A GPIO drives the gate through the driver's 100 Ω resistor.",steps:motorSteps},
   {id:"radio",n:4,title:"Receiver and battery sense",short:"UART2 and an ADC1 pin",brief:"The receiver talks CRSF on UART2: its TX to the ESP32 RX2 (GPIO16), its RX to TX2 (GPIO17). The divider brings battery voltage into range for an ADC1 pin (ADC2 stops working when Wi-Fi is on).",
    steps:[{id:"r_pw",t:bl?"Receiver 5V and GND from the BEC":"Receiver VCC (3.3 V or battery) and GND",ref:"ELRS",d:bl?"5 V from the BEC, ground with it.":"The receiver's own regulator takes 3.3–5 V: the LDO's 3V3 or the + bus.",done:s=>(bl?dsame(s,"rx.5V","pdb.5V"):(dsame(s,"rx.5V","ldo.3V3")||dsame(s,"rx.5V","rail.P0")))&&dsame(s,"rx.GND","bat.-")},
     {id:"r_tx",t:"Receiver TX → RX2 (GPIO16)",ref:"UART2",d:"White wires for UART. TX always goes to RX.",done:s=>dsame(s,"rx.TX","esp.RX2")},{id:"r_rx",t:"Receiver RX → TX2 (GPIO17)",ref:"UART2",d:"",done:s=>dsame(s,"rx.RX","esp.TX2")},
     {id:"r_vb",t:`Divider: IN to ${bl?"VBAT":"+"}, GND to −, OUT to an ADC1 pin (GPIO32–39)`,ref:"ADC1",d:"Recommended OUT → D35 (GPIO35, input only: perfect for a measurement). Green for sense wires.",done:s=>(bl?dsame(s,"div.IN","pdb.VBAT"):dsame(s,"div.IN","rail.P0"))&&dsame(s,"div.GND","bat.-")&&Object.keys(DK_GPIO).some(p=>GP_ADC1.includes(DK_GPIO[p])&&dsame(s,"esp."+p,"div.OUT"))}]},
   {id:"check",n:5,title:"Check, then first power",short:"Meter, smoke stopper, rails",brief:"Battery disconnected: Ω check the battery + to − first. Then power up <b>through the smoke stopper</b> and measure every rail before anything else.",
    steps:[{id:"c_ol",t:"Ω: battery + to − reads OL (no short)",ref:"Safety",d:"Meter in Ω · ))) mode, probes on the battery lead + and −.",done:()=>dMeasured(m=>m.mode==="c"&&(m.v===Infinity||m.v>=1e9)&&[m.r,m.b].sort().join()==="bat.+,bat.-")},
     {id:"c_ss",t:"Battery on through the smoke stopper, bulb dark",ref:"Safety 5",d:"Use the Battery switch in the left column: <b>Smoke stopper</b>.",done:s=>D().approved||(D().bat==="ss"&&s.powered&&s.lamp<1&&!s.burntNow.length)},
     {id:"c_5v",t:bl?"Measure 5 V at ESP32 VIN":"Measure 3.3 V at ESP32 3V3",ref:"Rails",d:"Volts mode, red probe on the rail, black on GND.",done:()=>dMeasured(m=>m.mode==="v"&&(bl?Math.abs(m.v-5)<0.3&&[m.r,m.b].some(x=>dsim.N(x)===dsim.N("esp.VIN")):Math.abs(m.v-3.3)<0.15&&[m.r,m.b].some(x=>dsim.N(x)===dsim.N("esp.3V3"))))},
     {id:"c_div",t:"Measure the divider OUT: below 3.3 V",ref:"ADC1",d:`Expect about ${bl?"2.6":"2.0"} V. Above 3.3 V the ADC pin would be damaged.`,done:()=>dMeasured(m=>m.mode==="v"&&m.v>0.5&&m.v<3.3&&[m.r,m.b].some(x=>dsim.N(x)===dsim.N("div.OUT")))},
     {id:"c_ok",t:"Approve and switch to direct battery",ref:"Safety 5",d:"When every rail is right: Battery switch → <b>Direct</b>.",done:s=>D().approved&&D().bat==="on"&&s.powered}]},
   {id:"test",n:6,title:"Motor test",short:"Each output, the right way",brief:"Propellers off. The bench test firmware spins one output at a time at 10 %. Each motor must turn the way Betaflight Quad X expects (props in): M1 and M4 clockwise, M2 and M3 counter-clockwise."+(bl?" Fix a wrong direction in the ESC settings (BLHeli_S reverse).":" A brushed motor reverses when its leads are swapped: desolder and swap."),
    steps:[{id:"t_props",t:"Propellers removed",ref:"Safety 1",d:"Tick the box in the Motor test tab.",done:()=>D().propsOff},
     ...["M1","M2","M3","M4"].map(k=>({id:"t_"+k,t:`${k} turns the ${POSN[MPOS[k]]} motor ${EXP_DIR[k]}`,ref:"Quad X",d:"Spin it from the Motor test tab.",done:s=>{ const o=D().obs[k]; const c=s.motors[k]; return !!o&&c&&c.ok&&c.dir===EXP_DIR[k]&&o===c.dir&&s.esp==="ok"; }}))]},
  ]; }
let DMIS=null; function dMissions(){ return DMIS?.kit===st.kit?DMIS.list:(DMIS={kit:st.kit,list:diyMissions()}).list; }
function dMission(){ return dMissions().find(m=>m.id===D().mission)||dMissions()[0]; }
function dStepDone(step){ try{ return !!step.done(dsim||dSim()); }catch(e){ return false; } }
/* reference wiring: what the instructor's finished bench looks like */
function diyReference(){ const kit=st.kit, W=[]; let id=1; const w=(a,b,color)=>W.push({a,b,color,id:id++});
  if(kit==="bl"){ w("bat.+","pdb.BAT+","red"); w("bat.-","pdb.BAT-","black"); for(const i of [1,2,3,4]){ w(`esc${i}.V+`,`pdb.M${i}+`,"red"); w(`esc${i}.GND`,`pdb.M${i}-`,"black"); }
    w("pdb.5V","esp.VIN","red"); w("pdb.G","esp.GND","black"); w("rx.5V","pdb.5V","red"); w("rx.GND","pdb.G","black"); w("div.IN","pdb.VBAT","red"); w("div.GND","pdb.G","black"); }
  else { w("bat.+","rail.P0","red"); w("bat.-","rail.N0","black"); for(const i of [1,2,3,4]){ w(`drv${i}.V+`,`rail.P${i}`,"red"); w(`drv${i}.GND`,`rail.N${i}`,"black"); }
    w("ldo.VIN","rail.P5","red"); w("ldo.GND","rail.N5","black"); w("ldo.3V3","esp.3V3","red"); w("esp.GND","rail.N6","black"); w("rx.5V","ldo.3V3","red"); w("rx.GND","rail.N7","black"); w("div.IN","rail.P6","red"); w("div.GND","rail.N7","black");
    for(const i of [1,2,3,4]){ w(`mot${i}.+`,`drv${i}.M+`,EXP_DIR["M"+i]==="CW"?"red":"white"); w(`mot${i}.-`,`drv${i}.M-`,EXP_DIR["M"+i]==="CW"?"blue":"black"); } }
  w("imu.VCC","esp.3V3","red"); w("imu.GND","esp.GND2","black"); w("imu.SDA","esp.D21","blue"); w("imu.SCL","esp.D22","blue"); w("rx.TX","esp.RX2","white"); w("rx.RX","esp.TX2","white"); w("div.OUT","esp.D35","green");
  const gpn={4:"D4",33:"D33",32:"D32",25:"D25"}; for(const k of ["M1","M2","M3","M4"]) w(`${kit==="bl"?"esc":"drv"}${k[1]}.${kit==="bl"?"SIG":"IN"}`,"esp."+gpn[DIY_DEFAULT[k]],"yellow");
  return W; }
function dInspect(){ const s=dsim||dSim(), d=D(), L=[], add=(sv,t,dd)=>L.push({s:sv,t,d:dd}); const N=s.N; const kit=st.kit;
  const isP=x=>{ const i=dPinInfo(x); return i.type==="pwr"; }, isG=x=>dPinInfo(x).type==="gnd";
  for(const w of d.wires){ if((isP(w.a)||isP(w.b))&&!(isG(w.a)||isG(w.b))&&w.color!=="red"&&!/\.M[+-]$|^mot/.test(w.a+w.b)) add("w",`${dPinInfo(w.a).label} ↔ ${dPinInfo(w.b).label} is not red`,"Supply wires are red.");
    if((isG(w.a)||isG(w.b))&&!(isP(w.a)||isP(w.b))&&w.color!=="black") add("w",`${dPinInfo(w.a).label} ↔ ${dPinInfo(w.b).label} is not black`,"Ground wires are black."); }
  if(N("bat.+")===N("bat.-")) add("e","Battery + joined to −","A dead short across the cell. Remove the wire before power.");
  if(kit==="bl"&&N("esp.VIN")===N("pdb.VBAT")) add("e","ESP32 VIN on battery voltage","12.6 V on VIN overheats the DevKit's AMS1117. VIN takes the BEC's 5 V.");
  if(kit==="br"&&N("esp.VIN")===N("rail.P0")) add("w","ESP32 VIN on the 1S cell","The DevKit regulator drops 1.1 V: the ESP32 sees about 2.6 V and browns out. Use the LDO on 3V3.");
  if(N("esp.3V3")===N(kit==="bl"?"pdb.5V":"rail.P0")) add("e",`${kit==="bl"?"5 V":"Battery"} on the ESP32 3V3 pin`,"The 3V3 pin is the 3.3 V rail. Anything above 3.6 V destroys the ESP32.");
  for(const p of Object.keys(DK_GPIO)){ if(N("esp."+p)===N(kit==="bl"?"pdb.VBAT":"rail.P0")||N("esp."+p)===N("bat.+")) add("e",`Battery voltage on ${p}`,"GPIOs are 3.3 V only: use the divider."); if(kit==="bl"&&N("esp."+p)===N("pdb.5V")) add("e",`5 V on ${p}`,"GPIOs are 3.3 V only."); }
  if(s.i2cSwap) add("w","SDA and SCL swapped","The I²C scan will find nothing: SDA goes to GPIO21, SCL to GPIO22.");
  if(s.uartSame) add("w","Receiver TX to TX2 and RX to RX2","Serial lines cross: the receiver's TX goes to the ESP32's RX.");
  for(const [k,c] of Object.entries(s.motors)) if(c.pins.length&&!c.sigOk) add("w",`${k} signal: ${c.why||"check the pin"}`,"Pick a free output GPIO: 4, 13, 14, 18, 19, 23, 25, 26, 27, 32 or 33.");
  if(s.dupMotorPin) add("e","Two motors share a GPIO","Each output needs its own pin.");
  if(s.notes.some(n=>/twice|two regulators|another source/.test(n))) add("w","Two supplies on one rail","Two regulators drive the same net. Only one source per rail.");
  if(d.bat==="on"&&!d.approved) add("w","Battery connected without the smoke stopper check","The first power-up goes through the smoke stopper.");
  for(const k in d.burnt) if(d.burnt[k]) add("e",`${DM()[k]?.short||k} is damaged`,"Replace it from the Part tab after fixing the cause.");
  return L; }

/* the circuit for this build and bench state (also sets the module's current bench) */
export function diyUse(kit, d) { st.kit = kit; cur = d || diyFresh(); dsim = dSim(); return dsim; }
function lcProbe(p,id){ p={r:(p&&p.r)||null,b:(p&&p.b)||null};
  if(p.b===id){ p.b=null; return [p,"Black probe lifted. Tap another pin for it."]; }
  if(p.r===id){ p.r=null; return [p,"Red probe lifted. Tap a pin to place it again."]; }
  if(!p.r) p.r=id; else if(!p.b) p.b=id; else p={r:id,b:null};
  return [p,null]; }
export function wireCand(id,pend,wires){ if(!pend||id===pend) return false; if(id.split(".")[0]===pend.split(".")[0]) return false; return !(wires||[]).some(w=>(w.a===pend&&w.b===id)||(w.a===id&&w.b===pend)); }
const DAMAGE = {bat:"Battery short circuit. Without the smoke stopper the cell dumps its full current into the short.",esp:"ESP32 damaged: more than 3.6 V reached its 3V3 rail or a GPIO.",espVin:"ESP32 DevKit damaged: battery voltage on VIN cooked its regulator.",imu:"IMU damaged by over-voltage.",rx:"Receiver damaged by over-voltage.",ldo:"LDO damaged (over 6 V on VIN).",pdb:"PDB damaged: reversed battery.",drv:"Drivers damaged: reversed battery."};
/* one bench action → a new bench state and what to tell the student */
export function diyAct(kit, d0, a) { const d = JSON.parse(JSON.stringify(d0 || diyFresh())); const prev = diyUse(kit, d0 || diyFresh()); diyUse(kit, d);
  const out = { d, msgs: [], penalties: [], beeps: [], spin: null, awards: [] }; const msg = (t, k = "info", ms) => out.msgs.push({ t, k, ms }); const pen = (p, why) => out.penalties.push({ p, why });
  switch (a.type) {
    case "tool": d.tool = a.tool; break;
    case "color": d.color = a.color; break;
    case "mission": d.mission = a.id; break;
    case "probe": { const [np, m] = lcProbe(d.probe, a.pin); d.probe = np; if (m) msg(m); if (d.probe.r && d.probe.b) { diyUse(kit, d); const r = dMeasure(); if (r) { d.meas.push({ mode: d.meter || "v", r: d.probe.r, b: d.probe.b, v: isFinite(r.v) ? r.v : 1e9 }); if (d.meas.length > 60) d.meas.shift(); if (r.beep) out.beeps.push("buzz"); } } break; }
    case "clearProbe": d.probe = {}; break;
    case "meter": d.meter = a.mode; if (d.probe.r && d.probe.b) { diyUse(kit, d); const r = dMeasure(); if (r) { d.meas.push({ mode: d.meter, r: d.probe.r, b: d.probe.b, v: isFinite(r.v) ? r.v : 1e9 }); if (d.meas.length > 60) d.meas.shift(); } } break;
    case "wire": { const { a: p, b: q } = a; if (d.wires.some(w => (w.a === p && w.b === q) || (w.a === q && w.b === p))) break;
      if (prev.powered) { msg("Never solder with the battery connected. Switch the battery off first.", "err", 4000); pen(20, "Soldered with power on"); break; }
      if (p.split(".")[0] === q.split(".")[0] && p.split(".")[0] !== "rail") msg("Both ends on the same module: that only bridges two of its own pins.", "warn", 3000);
      d.wires.push({ a: p, b: q, color: d.color, id: Date.now() % 1e9 + Math.floor(Math.random() * 1000) }); out.beeps.push("solder"); break; }
    case "cut": if (prev.powered) { msg("Switch the battery off before desoldering.", "err", 3500); break; } d.wires = d.wires.filter(w => w.id !== a.id); break;
    case "wires": d.wires = a.wires; break;
    case "reference": if (prev.powered) { msg("Switch the battery off first.", "warn"); break; } d.wires = diyReference(); msg("Reference wiring loaded: every module wired the recommended way. Battery off.", "info", 4200); break;
    case "bat": { const v = a.v; if (v === "on" && !d.approved) { const s = diyUse(kit, d); if (d.bat === "ss" && s.powered && s.lamp < 1 && !s.burntNow.length) { d.approved = true; out.log = "Smoke stopper check passed"; } else { msg("Direct battery only after a clean power-up through the smoke stopper (Safety 5).", "warn", 4200); pen(10, "Battery direct before the smoke stopper check"); } }
      d.bat = v; break; }
    case "propsOff": d.propsOff = a.v; break;
    case "rev": d.rev[a.out] = a.v; delete d.obs[a.out]; break;
    case "spin": { const k = a.out, s = prev; if (!d.propsOff) { msg("Propellers off first (Safety 1).", "err", 3000); pen(10, "Motor test with propellers on"); break; }
      const c = s.motors[k]; if (s.esp !== "ok") { msg(s.esp === "brownout" ? "The ESP32 keeps resetting (brownout): its 3V3 rail is too low." : "The ESP32 is not running.", "warn", 4000); break; }
      if (!c.ok) { msg(`${k}: ${c.why || "no response"}.`, "warn", 4200); d.obs[k] = null; break; }
      out.spin = { [k]: c.dir }; out.beeps.push("spin"); d.obs[k] = c.dir; out.log = `${k} spun ${c.dir}`; break; }
    case "replace": delete d.burnt[a.id]; pen(30, `Replaced ${DM(kit)[a.id]?.short || a.id}`); break;
    case "part": d.part = a.id; break;
    case "reset": Object.assign(d, diyFresh()); break;
  }
  /* settle the circuit: new damage, the smoke stopper lamp, brownout */
  const s = diyUse(kit, d);
  for (const k of s.burntNow) { if (d.burnt[k]) continue; d.burnt[k] = true; pen(120, `${k} damaged on the DIY bench`); msg((k === "esp" && s.notes.includes("vin_hot") ? DAMAGE.espVin : DAMAGE[k]) + " −120", "err", 6500); out.beeps.push("bad"); }
  if (s.lamp >= 1 && !(prev && prev.lamp >= 1)) { msg("The smoke stopper bulb is bright. Short or reversed lead: switch the battery off and inspect.", "warn", 6000); out.beeps.push("bad"); }
  if (s.esp === "brownout" && prev?.esp !== "brownout") msg("ESP32 brownout: “Brownout detector was triggered”. Its 3V3 rail is only " + (s.v[s.N("esp.3V3")] || 0).toFixed(2) + " V.", "warn", 5000);
  /* missions and steps */
  for (const m of dMissions()) { for (const x of m.steps) if (dStepDone(x)) out.awards.push([`d_${kit}_${x.id}`, 20, x.t]); if (m.steps.every(dStepDone) && !d.completed[m.id]) { d.completed[m.id] = true; out.awards.push([`dm_${kit}_${m.id}`, 100, `DIY bench: ${m.title} done`]); msg(`${m.title} complete. +100`, "ok", 3000); } }
  return out; }
/* the pin map for the Software lessons and FlightIO.h, from the student's bench (state.diy[kit]) */
setBenchPinMap(state => { const kit = state && state.kit; if (kit !== "bl" && kit !== "br") return null; diyUse(kit, state.diy && state.diy[kit]); return diyPinMap(); });
export { DIY_COLORS, DIY_HEX, GP_IN_ONLY, GP_OUT_OK, GP_STRAP, GP_UART0, GP_ADC1, MPOS, DK_TOP, DK_BOT, DK_GPIO, gpioDesc, diyMods, DM, diyFresh, dPinPos, dTop, dAllPins, dPinInfo, dLinks, dNets, dSim, DIY_DEFAULT, diyPinMap, dMeasure, diyMissions, dMissions, dMission, dStepDone, diyReference, dInspect };
