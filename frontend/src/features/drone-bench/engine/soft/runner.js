/* The virtual flight computer (ported from dsoft.js, dsoftkit.js, dr_learn.js): runs a translated sketch against the
   rig quadcopter in real time, with Serial, the MPU-6050, motor outputs, Wi-Fi/camera stubs, the DIY builds' LEDC,
   ADC and receiver, serial input for the bench console, and I²C traffic for the bus monitor.
   new Runner(js, lessonId, { kit, tx, onEvent(ev), onBus(tx), live: { att, feed(a) }, hand: () => attitude|null }) */
/* eslint-disable */
import { RigSim, rigQP, txFromKeys, D2R, R2D } from "./rig.js";
import { LMAP, CTX, isDIY, nums, seqOK, kitCG } from "./lessons.js";
/* Arduino String methods on JS strings (toInt, toFloat, …) */
(function(){ const d=(n,f)=>{ if(!Object.prototype.hasOwnProperty.call(String.prototype,n)) Object.defineProperty(String.prototype,n,{value:f,configurable:true,writable:true}); };
  d("toInt",function(){ const v=parseInt(this,10); return isNaN(v)?0:v; }); d("toFloat",function(){ const v=parseFloat(this); return isNaN(v)?0:v; });
  d("equals",function(o){ return String(this)===String(o); }); d("equalsIgnoreCase",function(o){ return String(this).toLowerCase()===String(o).toLowerCase(); }); d("c_str",function(){ return String(this); }); })();
/* the same serial input on any runner: rx queue + Arduino Serial read calls */

function lcSerialIn(R,Serial){ R.rx ||= []; R.rxPolls ||= 0; R.stats ||= {}; R.rxLines ||= [];
  R.send = R.send || function(text){ this.rx.push(...String(text)); const ln=String(text).trim(); if(ln){ this.rxLines.push(ln); if(this.rxLines.length>80) this.rxLines.shift(); } };
  return Object.assign(Serial,{
    available(){ R.rxPolls++; return R.rx.length; }, read(){ R.rxPolls++; return R.rx.length?R.rx.shift().charCodeAt(0):-1; }, peek(){ return R.rx.length?R.rx[0].charCodeAt(0):-1; },
    readStringUntil(t){ R.rxPolls++; t=String(t); const all=R.rx.join(""); const i=all.indexOf(t); if(i<0){ R.rx=[]; return all; } R.rx=[...all.slice(i+t.length)]; return all.slice(0,i); },
    readString(){ R.rxPolls++; const all=R.rx.join(""); R.rx=[]; return all; },
    parseInt(){ R.rxPolls++; const all=R.rx.join(""); const m=all.match(/-?\d+/); if(!m){ R.rx=[]; return 0; } R.rx=[...all.slice(m.index+m[0].length)]; return parseInt(m[0],10); },
    parseFloat(){ R.rxPolls++; const all=R.rx.join(""); const m=all.match(/-?\d+(\.\d+)?/); if(!m){ R.rx=[]; return 0; } R.rx=[...all.slice(m.index+m[0].length)]; return parseFloat(m[0]); },
    setTimeout(){}, flush(){} }); }

export class DWDT extends Error{}
export class DRunner{
  constructor(js,lessonId,opt={}){ this.opt=opt; this.TX=opt.tx; this.js=js; this.lid=lessonId; this.L=LMAP[lessonId]; this.QP=rigQP(CTX.kit); this.t=0; this.q=[]; this.running=false; this.baud=null; this.ticks=0;
    this.sim=new RigSim(this.L.rig==="free"?"free":this.L.rig,this.QP); this.lines=[]; this.att=[]; this.cur=""; this.st={reads:0}; this.motors={M1:0,M2:0,M3:0,M4:0}; this.mix={}; this.hold={ok:false,calm:true,last:0}; this.hov={hold:0}; this.acc=0; this.scriptT=0; }
  out(s){ s=String(s); this.q.push({k:"s",v:s}); this.cur+=s; let i; while((i=this.cur.indexOf("\n"))>=0){ const line=this.cur.slice(0,i).replace(/\r$/,""); this.cur=this.cur.slice(i+1); this.onLine(line); } }
  onLine(s){ const e=this.sim.euler(); const truth={roll:e.roll*R2D,pitch:e.pitch*R2D,yaw:e.yaw*R2D}; this.lines.push({s,t:this.t}); if(this.lines.length>400) this.lines.shift();
    const n=nums(s.replace(/^ATT,/,"")); let a=null; if(/^ATT,/.test(s)&&n.length>=2) a={tag:"ATT",roll:n[0],pitch:n[1],yaw:n[2]||0}; else if(this.lid==="f02"&&n.length===2) a={roll:n[0],pitch:n[1]};
    if(a){ a.t=this.t; a.truth=truth; this.att.push(a); if(this.att.length>600) this.att.shift(); this.opt.onAtt&&this.opt.onAtt(a); } }
  advance(ms){ const target=this.t+ms; while(this.t<target){ const dt=Math.min(1,target-this.t); this.physics(dt/1000); this.t+=dt; } }
  physics(dt){ const S=this.sim, L=this.L;
    if(L.rig==="hand"){ const k=this.t/1000; const ext=this.opt.hand&&this.opt.hand(); const h= ext? {...ext} : {roll:25*Math.sin(k*1.1),pitch:18*Math.sin(k*0.7+1),yaw:(k*12)%360};
      S.hand=h; if(L.vib) S.thr={M1:0.45,M2:0.45,M3:0.45,M4:0.45}; }
    else S.cmd={...this.motors};
    if(L.script) this.script(dt);
    S.step(dt); }
  script(dt){ const TXS=this.TX; const S=this.sim, k=this.t/1000, L=this.L;
    if(L.script==="mixer"){ const ph=Math.floor(k/1.2)%5, f=k%1.2; TXS.thr=0.35; TXS.roll=TXS.pitch=TXS.yaw=0; const axes=[null,"roll","pitch","yaw",null];
      if(f<0.05){ S.q=[1,0,0,0]; S.w=[0,0,0]; } const ax=axes[ph]; if(ax) TXS[ax]=0.8; if(ph===0) TXS.thr=0.35;
      const r=S.rates(); if(ph===0&&f>0.6) this.mix.thr = this.mix.thr || Object.values(S.thr).every(v=>v>0.15);
      if(ax&&f>0.2&&f<0.5){ const rate=r[ax]; const others=["roll","pitch","yaw"].filter(o=>o!==ax).map(o=>Math.abs(r[o])); const clean=Math.max(...others)<Math.abs(rate)*0.35;
        const ok=rate>8&&clean?1:rate<-8?-1:rate>8?0:0; if(f<0.25) this.mix[ax]=undefined; if(this.mix[ax]!==-1&&this.mix[ax]!==0) this.mix[ax]= ok===1&&this.mix[ax]!==0?1:ok===-1?-1:(rate>8&&!clean?0:this.mix[ax]); } }
    if(L.script==="gusts"){ TXS.thr=0.35; TXS.roll=TXS.pitch=TXS.yaw=0; const H=this.hold; H.res ||= [];
      if(Math.floor(k/2.5)!==Math.floor((k-dt)/2.5)&&k>1){ if(H.pend) H.res.push(false); const ax=Math.floor(k/2.5)%2?0:2; S.kick[ax]=(Math.random()<0.5?-1:1)*0.02*this.QP.kscale; H.pend={t:k}; H.last=k; }
      const e=S.euler(), r=S.rates();
      if(H.pend&&k-H.pend.t>0.3&&Math.abs(e.roll*R2D)<5&&Math.abs(e.pitch*R2D)<5&&Math.abs(r.roll)<30&&Math.abs(r.pitch)<30){ H.res.push(true); H.pend=null; }
      else if(H.pend&&k-H.pend.t>2.4){ H.res.push(false); H.pend=null; }
      H.ok = H.res.length>=3 && H.res.slice(-3).every(Boolean);
      if(Math.abs(r.roll)>400||Math.abs(r.pitch)>400) H.calm=false; }
    if(L.script==="hover"){ if(!S.cg){ const c=kitCG(); S.cg=[c.x/1000,c.y/1000]; this.hov.cg=c.y; } if(Math.random()<dt*2) S.kick[Math.random()<0.5?0:2]+=(Math.random()-.5)*0.004*this.QP.kscale; TXS.arm=true; TXS.roll=TXS.pitch=TXS.yaw=0; const hr=CTX.hoverRc; TXS.thr = k<1?0: k<2.0?hr+0.05: k<9? Math.max(hr-0.12,Math.min(hr+0.12,hr+(0.7-S.p[1])*0.2-S.v[1]*0.2)) : Math.max(0,hr-0.06-(k-9)*0.08); if(k>11) TXS.arm=false;
      const e=S.euler(); if(S.p[1]>0.15) this.hov.air=true; const lvl=Math.abs(e.roll*R2D)<8&&Math.abs(e.pitch*R2D)<8; if(S.p[1]>0.15) this.hov.level=(this.hov.level??true)&&lvl;
      if(S.p[1]>0.3&&S.p[1]<2&&lvl) this.hov.hold+=dt; if(this.hov.air&&k>10.5&&S.ground) this.hov.landed=true; } }
  env(){ const R=this, TXS=this.TX; const HEXv=16, DECv=10, BINv=2;
    const fmt=(x,f)=>{ if(x===undefined||x===null) return ""; if(typeof x==="boolean") return x?"1":"0"; if(typeof x==="number"){ if(f===HEXv) return (Math.trunc(x)>>>0).toString(16).toUpperCase(); if(f===DECv) return String(Math.trunc(x)); if(typeof f==="number") return x.toFixed(f); if(!isFinite(x)) return isNaN(x)?"nan":"inf"; return Number.isInteger(x)?String(x):x.toFixed(2); } return String(x); };
    const fmtF=(x,f)=>typeof x==="number"?(isNaN(x)?"nan":x.toFixed(typeof f==="number"&&f<10?f:2)):fmt(x,f);
    const Serial={ begin(b){ R.baud=b; }, print(x,f){ R.out(fmt(x,f)); }, println(x,f){ R.out(fmt(x===undefined?"":x,f)+"\r\n"); }, printF(x,f){ R.out(fmtF(x,f)); }, printlnF(x,f){ R.out(fmtF(x,f)+"\r\n"); }, write(c){ R.out(typeof c==="number"?String.fromCharCode(c):String(c)); }, available(){ return 0; }, read(){ return -1; }, flush(){}, valueOf(){ return 1; } };
    class Adafruit_MPU6050{ begin(){ R.st.imuBegin=true; return true; } setAccelerometerRange(){} setGyroRange(){} setFilterBandwidth(){} getEvent(a,g,t){ R.st.reads++; const m=R.sim.imu(); a.acceleration.x=m.ax*9.81; a.acceleration.y=m.ay*9.81; a.acceleration.z=m.az*9.81; g.gyro.x=m.gx*D2R; g.gyro.y=m.gy*D2R; g.gyro.z=m.gz*D2R; if(t) t.temperature=m.temp; R.advance(0.4); return true; } };
    const __L={Adafruit_MPU6050, ev:()=>({acceleration:{x:0,y:0,z:0},gyro:{x:0,y:0,z:0},temperature:0}), camera_config_t:function(){ return {}; }};
    const motorWrite=(n,v)=>{ n=Math.trunc(n); if(n<1||n>4){ R.q.push({k:"w",v:`motorWrite(${n}, …): motors are numbered 1 to 4.`}); return; } R.motors["M"+n]=Math.max(0,Math.min(1,+v||0)); };
    const WiFi={ begin(){ R.wifiT=R.t; }, status(){ return R.wifiT!==undefined&&R.t-R.wifiT>1800?3:0; }, localIP(){ R.st.wifi=true; return "192.168.4.37"; } };
    return { Serial, __L, motorWrite, rcThrottle:()=>TXS.thr, rcRoll:()=>TXS.roll, rcPitch:()=>TXS.pitch, rcYaw:()=>TXS.yaw, armed:()=>!!TXS.arm,
      MPU6050_RANGE_2_G:0,MPU6050_RANGE_4_G:1,MPU6050_RANGE_8_G:2,MPU6050_RANGE_16_G:3,MPU6050_RANGE_250_DEG:0,MPU6050_RANGE_500_DEG:1,MPU6050_RANGE_1000_DEG:2,MPU6050_RANGE_2000_DEG:3,MPU6050_BAND_21_HZ:4,MPU6050_BAND_44_HZ:3,MPU6050_BAND_94_HZ:2,
      WiFi, WL_CONNECTED:3, ESP_OK:0, LEDC_CHANNEL_0:0, LEDC_TIMER_0:0, PIXFORMAT_JPEG:4, FRAMESIZE_QVGA:5, FRAMESIZE_VGA:8,
      esp_camera_init(c){ if(!c||c.pin_d0!==5||c.pin_xclk!==0||c.pin_pclk!==22){ R.q.push({k:"w",v:"esp_camera_init: the pins don't match the AI-Thinker ESP32-CAM, so the OV2640 does not answer."}); return -1; } R.st.camInit=true; return 0; },
      startCameraServer(){ R.st.server=true; }, Wire:{begin(){},setClock(){},beginTransmission(){},endTransmission(){ return 0; }},
      __t(){ if(++R.ticks>300000) throw new DWDT(); }, __int:v=>{ const x=Math.trunc(Number(v)); return isNaN(x)?0:x; }, __arr:n=>new Array(Math.max(0,n|0)).fill(0),
      delay(ms){ R.advance(Math.max(0,+ms||0)); }, delayMicroseconds(us){ R.advance((+us||0)/1000); }, millis(){ R.advance(0.002); return Math.floor(R.t); }, micros(){ R.advance(0.002); return Math.floor(R.t*1000); },
      map:(x,a,b,c,d)=>(x-a)*(d-c)/(b-a)+c, constrain:(x,a,b)=>Math.min(b,Math.max(a,x)), abs:Math.abs, fabs:Math.abs, min:Math.min, max:Math.max, sq:x=>x*x, sqrt:Math.sqrt, pow:Math.pow, sin:Math.sin, cos:Math.cos, tan:Math.tan, atan:Math.atan, asin:Math.asin, acos:Math.acos, atan2:Math.atan2, isnan:isNaN, round:Math.round, floor:Math.floor, ceil:Math.ceil,
      radians:x=>x*D2R, degrees:x=>x*R2D, random:(a,b)=>b===undefined?Math.floor(Math.random()*a):Math.floor(a+Math.random()*(b-a)), randomSeed(){},
      String:(v,d)=>typeof v==="number"&&d!==undefined?v.toFixed(d):fmt(v), int:v=>Math.trunc(v), float:v=>+v, byte:v=>v&255, long:v=>Math.trunc(v), bool:v=>!!v, boolean:v=>!!v, char:v=>v, word:v=>v&65535,
      HIGH:1, LOW:0, INPUT:0, OUTPUT:1, INPUT_PULLUP:2, HEX:HEXv, DEC:DECv, BIN:BINv, PI:Math.PI, LED_BUILTIN:2, pinMode(){}, digitalWrite(){}, digitalRead(){ return 0; }, analogRead(){ return 0; }, analogWrite(){}, yield(){},
      Math, parseInt, Number, isFinite, Infinity, NaN }; }
  start(){ const TXS=this.TX; const env=this.env(); try{ const fn=new Function("__env",`with(__env){\n${this.js}\n;return {setup:typeof setup==="function"?setup:null, loop:typeof loop==="function"?loop:null};}`); this.prog=fn(env); }catch(e){ this.fail(e); return; }
    this.running=true; this.t0=performance.now(); this.q.push({k:"s",v:"ets Jun  8 2016 00:22:57\r\nrst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n"}); this.t=0; TXS.thr=0; TXS.roll=TXS.pitch=TXS.yaw=0; if(this.L.script) TXS.arm=false;
    this.call(()=>this.prog.setup()); this.started=true;
    const tick=()=>{ if(!this.running) return; const now=performance.now()-this.t0; let n=0;
      while(this.running&&this.started&&this.t<now&&n<4000){ const t0=this.t; this.call(()=>this.prog.loop()); if(this.t===t0) this.advance(0.05); n++; }
      if(this.t<now-200) this.t0+=now-200-this.t;   // never fall far behind real time
      this.flush(); this.hook&&this.hook(this); this.raf=requestAnimationFrame(tick); };
    this.raf=requestAnimationFrame(tick); }
  call(f){ this.ticks=0; try{ f(); }catch(e){ this.fail(e); } }
  fail(e){ if(e instanceof DWDT){ this.q.push({k:"s",v:"\r\nE task_wdt: Task watchdog got triggered. loop() never waits.\r\n"}); this.q.push({k:"w",v:"loop() ran 300,000 steps without delay(): the watchdog reset the board."}); }
    else { this.q.push({k:"s",v:"\r\nGuru Meditation Error: Core 1 panic'ed (LoadProhibited).\r\n"}); this.q.push({k:"w",v:"Runtime error: "+e.message}); }
    this.started=false; this.q.push({k:"halt"}); this.flush(); }
  flush(){ while(this.q.length){ const ev=this.q.shift(); this.opt.onEvent&&this.opt.onEvent(ev,this); } }
  stop(){ this.running=false; cancelAnimationFrame(this.raf); this.motors={M1:0,M2:0,M3:0,M4:0}; }
}

{ const _env=DRunner.prototype.env; DRunner.prototype.env=function(){ const e=_env.call(this); if(!isDIY()) return e; const R=this, TXS=this.TX, kit=CTX.kit, pm=CTX.pinMap(); R.ledc={}; R.ledcCh={}; R.pm={M1:pm.M1,M2:pm.M2,M3:pm.M3,M4:pm.M4}; R.warned=new Set();
    const warn=m=>{ if(R.warned.has(m)) return; R.warned.add(m); R.q.push({k:"w",v:m}); };
    const motorOf=pin=>["M1","M2","M3","M4"].find(k=>pm[k]===pin);
    const out=(pin,duty)=>{ const a=R.ledc[pin]; if(!a){ warn(`ledcWrite(${pin}, …): GPIO${pin} was never attached with ledcAttach(), so no PWM comes out.`); return; } const max=Math.pow(2,a.res)-1; let thr;
      if(kit==="bl"){ const us=duty/Math.pow(2,a.res)*1e6/a.freq; if(us>2100) warn(`GPIO${pin}: ${us.toFixed(0)} µs pulse. ESCs expect 1000–2000 µs.`); thr=Math.max(0,Math.min(1,(us-1000)/1000)); if(us<900&&duty>0) warn(`GPIO${pin}: ${us.toFixed(0)} µs pulse is below the ESC range: it stays stopped.`); }
      else thr=Math.max(0,Math.min(1,duty/max));
      const m=motorOf(pin); if(!m){ warn(`GPIO${pin} is not wired to a ${kit==="bl"?"ESC":"motor driver"} on your bench.`); return; } R.motors[m]=thr; };
    e.ledcAttach=(pin,freq,res)=>{ pin=Math.trunc(pin); if(kit==="bl"&&freq>500) warn(`ledcAttach(${pin}, ${freq} Hz): standard ESC PWM is 50–490 Hz.`); if(kit==="br"&&freq<5000) warn(`ledcAttach(${pin}, ${freq} Hz): the motors will whine. 15–20 kHz is silent.`); R.ledc[pin]={freq:+freq,res:+res}; return true; };
    e.ledcSetup=(ch,f,r)=>{ R.legacy=true; R.ledcCh[ch]={freq:+f,res:+r,pins:[]}; return f; }; e.ledcAttachPin=(pin,ch)=>{ const c=R.ledcCh[ch]; if(!c){ warn(`ledcAttachPin: channel ${ch} not set up.`); return; } R.ledc[pin]={freq:c.freq,res:c.res}; c.pins.push(pin); };
    e.ledcWrite=(p,d)=>{ if(R.legacy&&R.ledcCh[p]){ for(const pin of R.ledcCh[p].pins) out(pin,d); } else out(Math.trunc(p),+d||0); };
    R.vbat=()=>{ const avg=(R.motors.M1+R.motors.M2+R.motors.M3+R.motors.M4)/4; return (kit==="bl"?12.1:4.02)-(kit==="bl"?0.9:0.45)*avg-R.t/1000*(kit==="bl"?0.004:0.003); };
    e.analogReadMilliVolts=pin=>Math.trunc(pin)===pm.vbat?Math.round(R.vbat()*CTX.divRatio*1000):Math.round(Math.random()*30); e.analogSetPinAttenuation=()=>{}; e.ADC_11db=3;
    e.batteryVolts=()=>R.vbat(); e.linkOk=()=>!R.linkCut; e.armed=()=>!!TXS.arm&&!R.linkCut;
    e.Serial2={begin(){},available:()=>0,read:()=>-1,print(){},println(){}};
    const mw=e.motorWrite; e.motorWrite=(n,v)=>mw(n,e.armed()?v:0);
    return e; };
  const _script=DRunner.prototype.script; DRunner.prototype.script=function(dt){ const TXS=this.TX; const L=this.L, S=this.sim, k=this.t/1000;
    if(isDIY()&&(L.script==="mixer"||L.script==="gusts"||L.script==="hover")) TXS.arm=true;
    if(L.script==="ledc"){ S.q=[1,0,0,0]; S.w=[0,0,0]; const on=Object.entries(this.motors).filter(([m,v])=>v>0.04).map(([m])=>m); this.seq ||= [];
      if(on.length===1&&this.seq[this.seq.length-1]!==on[0]) this.seq.push(on[0]); if(on.length>1&&!this.multi){ this.multi=true; this.seq.push("x"); }
      if(this.seq.length&&on.length===0&&this.seq[this.seq.length-1]!=="-") this.seq.push("-"); this.seq=this.seq.slice(-40); if(on.length===0&&seqOK(this)) this.offOK=true; return; }
    if(L.script==="fly"){ txFromKeys(TXS,dt); const F=this.fly ||= {airT:0}; if(!S.cg){ const c=kitCG(); S.cg=[c.x/1000,c.y/1000]; }
      if(S.p[1]>0.15&&TXS.arm){ F.air=true; F.airT+=dt; } if(F.air&&S.ground&&S.p[1]<=0.001&&!S.crashed) F.landed=true;
      if(this.linkCut){ const since=k-this.cutT; const m=Math.max(...Object.values(this.motors)); if(!F.fsDone&&since>0.6){ F.fsDone=true; if(this.cutArmed) F.fsOk=m<0.05; if(!F.fsOk&&this.cutArmed) this.q.push({k:"w",v:"Failsafe failed: the motors kept running 0.6 s after the link was lost."}); } if(since>3){ this.linkCut=false; } }
      return; }
    return _script.call(this,dt); }; }

{ const _env=DRunner.prototype.env; DRunner.prototype.env=function(){ const e=_env.call(this); const R=this; lcSerialIn(R,e.Serial);
    if(R.lid==="f09"){ e.motorWrite=(n,v)=>{ n=Math.trunc(n); if(n<1||n>4){ R.q.push({k:"w",v:`motorWrite(${n}, …): motors are numbered 1 to 4.`}); return; } v=Math.max(0,Math.min(1,+v||0)); R.motors["M"+n]=v; if(v>0.02) R.spun=true; }; }
    const P=e.__L&&e.__L.Adafruit_MPU6050&&e.__L.Adafruit_MPU6050.prototype;
    if(P&&this.opt.onBus){ const W16=v=>{ v=Math.round(v)&0xFFFF; return [(v>>8)&255, v&255]; }; let rng={a:16384,g:131}; const b0=P.begin, g0=P.getEvent, ar0=P.setAccelerometerRange, gr0=P.setGyroRange;
      P.begin=function(){ const r=b0.apply(this,arguments); R.opt.onBus({bus:"i2c",dev:"MPU-6050",addr:0x68,ok:!!r,w:[0x75],r:[0x68],say:"begin(): reads WHO_AM_I (register 0x75) = 0x68, so this is an MPU-6050, then wakes it up (PWR_MGMT_1 = 0)."}); return r; };
      P.setAccelerometerRange=function(x){ rng.a=[16384,8192,4096,2048][x]||16384; R.opt.onBus({bus:"i2c",dev:"MPU-6050",addr:0x68,ok:true,w:[0x1C,(x&3)<<3],r:[],say:`ACCEL_CONFIG (0x1C) = 0x${(((x&3)<<3)).toString(16).toUpperCase().padStart(2,"0")}: ±${[2,4,8,16][x]||2} g, so 1 g = ${rng.a} counts.`}); return ar0?ar0.apply(this,arguments):undefined; };
      P.setGyroRange=function(x){ rng.g=[131,65.5,32.8,16.4][x]||131; R.opt.onBus({bus:"i2c",dev:"MPU-6050",addr:0x68,ok:true,w:[0x1B,(x&3)<<3],r:[],say:`GYRO_CONFIG (0x1B) = 0x${(((x&3)<<3)).toString(16).toUpperCase().padStart(2,"0")}: ±${[250,500,1000,2000][x]||250} °/s, so 1 °/s = ${rng.g} counts.`}); return gr0?gr0.apply(this,arguments):undefined; };
      P.getEvent=function(a,g,t){ const r=g0.apply(this,arguments); const k=rng.a/9.80665, gk=rng.g*180/Math.PI; const A=a.acceleration, G=g.gyro;
        R.opt.onBus({bus:"i2c",dev:"MPU-6050",addr:0x68,ok:true,w:[0x3B],r:[...W16(A.x*k),...W16(A.y*k),...W16(A.z*k),...W16((((t&&t.temperature)||25)-36.53)*340),...W16(G.x*gk),...W16(G.y*gk),...W16(G.z*gk)],
          say:`Burst read from ACCEL_XOUT_H (0x3B): 14 bytes, accel X Y Z, temperature, gyro X Y Z. Z = ${A.z.toFixed(2)} m/s² is ${Math.round(A.z*k)} counts. At the loop rate this happens hundreds of times a second (×N on the row).`}); return r; }; }
    return e; }; }

/* the "Cut radio link" button of 08_fly_it */
DRunner.prototype.cutLink=function(){ if(this.L.script!=="fly") return false; this.linkCut=true; this.cutT=this.t/1000; this.cutArmed=!!this.TX.arm; this.fly && (this.fly.fsDone=false); return true; };
export const Runner = DRunner;
