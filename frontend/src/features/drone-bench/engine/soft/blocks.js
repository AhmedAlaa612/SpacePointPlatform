/* Blocks for the flight-code lessons: the palette, the program model and the C++ generator (ported from dsoft.js, dblocks_ui.js). */
/* eslint-disable */
let bid=1; const newId=()=>"b"+(Date.now().toString(36))+(bid++);
function mkBlock(type, over={}){ const d=BLOCKS[type]; const b={id:newId(), type, ...JSON.parse(JSON.stringify(d.f)), ...JSON.parse(JSON.stringify(over))}; (d.slots||[]).forEach(s=>b[s] ||= []); return b; }
function walk(list, fn){ for(const b of list){ fn(b); for(const s of BLOCKS[b.type].slots||[]) walk(b[s]||[], fn); } }
function findList(prog, path){ if(path==="setup"||path==="loop") return prog[path]; const [id,slot]=path.split("."); let res=null; walk([...prog.setup,...prog.loop], b=>{ if(b.id===id) res=b[slot]; }); return res; }
function findParent(prog, id){ let res=null; const look=(list,path)=>{ list.forEach((b,i)=>{ if(b.id===id) res={list,i,path}; for(const s of BLOCKS[b.type].slots||[]) look(b[s],b.id+"."+s); }); }; look(prog.setup,"setup"); look(prog.loop,"loop"); return res; }
function containsId(b, id){ let f=false; walk([b], x=>{ if(x.id===id) f=true; }); return f; }

const SENSORS=[["ax","IMU accel X (g · + right)","ax"],["ay","IMU accel Y (g · + forward)","ay"],["az","IMU accel Z (g · + up)","az"],
  ["gx","IMU gyro X (°/s · pitch rate)","gx"],["gy","IMU gyro Y (°/s · roll rate)","gy"],["gz","IMU gyro Z (°/s · −yaw rate)","gz"],
  ["thr","Stick: throttle (0…1)","rcThrottle()"],["rr","Stick: roll (−1…1)","rcRoll()"],["rp","Stick: pitch (−1…1)","rcPitch()"],["ry","Stick: yaw (−1…1)","rcYaw()"],["dt","Loop time dt (s)","dt"],["millis","Time since boot (ms)","millis()"]];
const SMAP=Object.fromEntries(SENSORS.map(s=>[s[0],s]));
const CATS={serial:{c:"#3b82f6",l:"Serial"},control:{c:"#d99a1e",l:"Control"},sensors:{c:"#1fa463",l:"IMU"},vars:{c:"#7c5cf0",l:"Maths"},act:{c:"#e05a5a",l:"Motors"}};
const BLOCKS={
  serialBegin:{cat:"serial",label:"start Serial at [baud] baud",f:{baud:115200}},
  print:{cat:"serial",label:"print [label] [val] [nl]",f:{label:"Value: ",val:{k:"none"},nl:true}},
  sendAtt:{cat:"serial",label:"send ATT line: roll [a] pitch [b] yaw [val]",f:{a:{k:"num",v:0},b:{k:"num",v:0},val:{k:"num",v:0}}},
  wait:{cat:"control",label:"wait [ms] ms",f:{ms:20}},
  repeat:{cat:"control",label:"repeat [n] times",f:{n:3},slots:["body"]},
  if:{cat:"control",label:"if [a] [op] [b]",f:{a:{k:"sensor",v:"thr"},op:"<",b:{k:"num",v:0.05},hasElse:false},slots:["body","else"]},
  comment:{cat:"control",label:"note: [text]",f:{text:"what this does"}},
  imuStart:{cat:"sensors",label:"start the MPU-6050 (±4 g, ±500 °/s)",f:{}},
  imuRead:{cat:"sensors",label:"read the IMU into ax ay az gx gy gz",f:{}},
  loopTime:{cat:"sensors",label:"measure the loop time into dt",f:{}},
  setVar:{cat:"vars",label:"set [name] = [f]",f:{name:"",f:"0"}},
  motor:{cat:"act",label:"motor [mn] = [f]",f:{mn:1,f:"0"}},
  motorsOff:{cat:"act",label:"all motors off",f:{}},
};
function exprCpp(e){ if(!e||e.k==="none") return ""; if(e.k==="num") return String(e.v===""?0:e.v); if(e.k==="var") return e.v||"value"; if(e.k==="sensor") return SMAP[e.v]?.[2]||"0"; return "0"; }
function genCpp(prog,title){ const use={}; const vars=new Set(prog.vars||[]);
  walk([...prog.setup,...prog.loop],b=>{ if(b.type==="imuStart"||b.type==="imuRead") use.imu=1; if(b.type==="motor"||b.type==="motorsOff") use.sim=1; if(b.type==="loopTime") use.dt=1;
    for(const k of ["val","a","b"]){ const e=b[k]; if(e?.k==="sensor"&&["thr","rr","rp","ry"].includes(e.v)) use.sim=1; if(e?.k==="sensor"&&e.v==="dt") use.dt=1; }
    if(b.f&&/rc(Throttle|Roll|Pitch|Yaw)|armed\(/.test(b.f)) use.sim=1; if(b.f&&/\bdt\b/.test(b.f)) use.dt=1; });
  const L=[], p=s=>L.push(s); p(`// Drone Bench · ${title}`); p("// Generated from blocks.");
  if(use.imu){ p("#include <Wire.h>"); p("#include <Adafruit_MPU6050.h>"); p("#include <Adafruit_Sensor.h>"); } if(use.sim) p(`#include "SimDrone.h"   // sticks and motor outputs (simulator; see README)`); p("");
  if(use.imu) p("Adafruit_MPU6050 mpu;"); if(use.imu) p("float ax, ay, az, gx, gy, gz;   // g and deg/s"); if(use.dt){ p("float dt = 0.004;"); p("unsigned long lastMicros = 0;"); } for(const v of vars) p(`float ${v} = 0;`); p("");
  if(use.imu){ p("void readIMU() {"); p("  sensors_event_t a, g, t;"); p("  mpu.getEvent(&a, &g, &t);"); p("  ax = a.acceleration.x / 9.81; ay = a.acceleration.y / 9.81; az = a.acceleration.z / 9.81;"); p("  gx = g.gyro.x * 57.2958; gy = g.gyro.y * 57.2958; gz = g.gyro.z * 57.2958;"); p("}"); p(""); }
  let depth=0; const pad=n=>"  ".repeat(n); const body=(l,n)=>l.forEach(b=>stmt(b,n));
  const stmt=(b,n)=>{ const P=s=>p(pad(n)+s); switch(b.type){
    case "serialBegin": P(`Serial.begin(${b.baud});`); break;
    case "print": { const v=exprCpp(b.val), fn=b.nl?"println":"print"; if(b.label&&v){ P(`Serial.print("${String(b.label).replace(/"/g,'\\"')}");`); P(`Serial.${fn}(${v});`); } else if(v) P(`Serial.${fn}(${v});`); else P(`Serial.${fn}("${String(b.label||"").replace(/"/g,'\\"')}");`); break; }
    case "sendAtt": P(`Serial.print("ATT,"); Serial.print(${exprCpp(b.a)||0}); Serial.print(","); Serial.print(${exprCpp(b.b)||0}); Serial.print(","); Serial.println(${exprCpp(b.val)||0});`); break;
    case "wait": P(`delay(${Math.max(0,+b.ms||0)});`); break;
    case "repeat": { const iv="ijk"[depth%3]; depth++; P(`for (int ${iv} = 0; ${iv} < ${Math.max(0,+b.n||0)}; ${iv}++) {`); body(b.body,n+1); P("}"); depth--; break; }
    case "if": P(`if (${exprCpp(b.a)||0} ${b.op} ${exprCpp(b.b)||0}) {`); body(b.body,n+1); if(b.hasElse){ P("} else {"); body(b.else,n+1); } P("}"); break;
    case "comment": P(`// ${b.text}`); break;
    case "imuStart": P("Wire.begin();"); P(`if (!mpu.begin()) { Serial.println("MPU-6050 not found"); while (1) delay(10); }`); P("mpu.setAccelerometerRange(MPU6050_RANGE_4_G);"); P("mpu.setGyroRange(MPU6050_RANGE_500_DEG);"); break;
    case "imuRead": P("readIMU();"); break;
    case "loopTime": P("dt = (micros() - lastMicros) / 1000000.0;"); P("lastMicros = micros();"); break;
    case "setVar": if(b.name) P(`${b.name} = ${b.f||0};`); break;
    case "motor": P(`motorWrite(${+b.mn||1}, ${b.f||0});`); break;
    case "motorsOff": P("for (int m = 1; m <= 4; m++) motorWrite(m, 0);"); break; } };
  p("void setup() {"); body(prog.setup,1); if(use.dt) p("  lastMicros = micros();"); p("}"); p(""); p("void loop() {"); body(prog.loop,1); p("}"); return L.join("\n")+"\n"; }

export { mkBlock, walk, findList, findParent, containsId, SENSORS, SMAP, CATS, BLOCKS, exprCpp, genCpp };
