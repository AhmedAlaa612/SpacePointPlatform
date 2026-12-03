/* The Software phase's quadcopter: the drone on the hand rig, the gimbal stand or flying free, with the MPU-6050 model
   (ported from dflight.js). The flight-lab physics live in ../quad.js; this one is the lessons' rig. */
/* eslint-disable */
import { Q, D2R, R2D, mixQuadX } from "../quad.js";
import { KITS } from "../kits.js";
const MOTOR_POS={M1:[1,1],M2:[1,-1],M3:[-1,1],M4:[-1,-1]}, MOTOR_SPIN={M1:-1,M2:1,M3:1,M4:-1};
/* the airframe numbers for a build, with the gain scale the lessons use (QP.kscale) */
export function rigQP(kit){ const k=KITS[kit]||KITS.aio; const P={g:9.81, ...k.phys}; P.kscale=P.I[0]/2.6e-4; return P; }
/* transmitter state (the RadioMaster stand-in): keyboard, on-screen sticks or a test script */
export const txFresh=()=>({thr:0, roll:0, pitch:0, yaw:0, arm:false, angle:true, on:true, keys:{}});
export class RigSim{
  constructor(mode="free", QP=rigQP("aio")){ this.mode=mode; this.QP=QP; this.reset(); }
  reset(){ this.p=[0,this.mode==="free"?0:0.6,0]; this.v=[0,0,0]; this.q=[1,0,0,0]; this.w=[0,0,0]; this.cmd={M1:0,M2:0,M3:0,M4:0}; this.thr={M1:0,M2:0,M3:0,M4:0}; this.t=0; this.ground=this.mode==="free";
    this.gb=[(Math.random()-.5)*3,(Math.random()-.5)*3,(Math.random()-.5)*3]; this.kick=[0,0,0]; this.crashed=false; this.hand=null; }
  euler(){ return Q.toEuler(this.q); }
  /* body rates in aviation terms: rollRate +, pitchRate +, yawRate + (deg/s) */
  rates(){ return {roll:-this.w[2]*R2D, pitch:this.w[0]*R2D, yaw:-this.w[1]*R2D}; }
  step(dt){ const QP=this.QP; this.t+=dt;
    if(this.mode==="hand"){ // attitude driven from outside (sliders, live link, wobble)
      const h=this.hand||{roll:0,pitch:0,yaw:0}; const qn=Q.fromEuler(h.roll*D2R,h.pitch*D2R,h.yaw*D2R);
      const dq=Q.mul(Q.conj(this.q),qn); const ang=2*Math.acos(Math.max(-1,Math.min(1,dq[0]))); const s=Math.sqrt(Math.max(1e-12,1-dq[0]*dq[0]));
      const wb= ang>1e-6? [dq[1]/s*ang/dt, dq[2]/s*ang/dt, dq[3]/s*ang/dt] : [0,0,0]; this.w=wb.map((v,i)=>this.w[i]*0.6+v*0.4); this.q=qn; this.acc=[0,0,0]; return; }
    for(const m in this.cmd){ const c=Math.max(0,Math.min(1,this.cmd[m]||0)); this.thr[m]+= (c-this.thr[m])*Math.min(1,dt/QP.tau); }
    let T=0, tq=[0,0,0];
    for(const m in this.thr){ const f=QP.tmax*this.thr[m]*this.thr[m]*0.6+QP.tmax*this.thr[m]*0.4; T+=f; const [sx,sz]=MOTOR_POS[m]; const x=sx*QP.arm, z=sz*QP.arm;
      tq[0]+= -z*f; tq[2]+= x*f; tq[1]+= -MOTOR_SPIN[m]*QP.km*f; }   // reaction torque opposes the propeller's spin
    tq=tq.map((v,i)=>v+this.kick[i]-QP.adrag*this.w[i]); this.kick=this.kick.map(v=>v*0.9);
    if(this.mode==="free"&&!this.ground&&this.cg){ tq[0]+= -QP.mass*QP.g*this.cg[1]; tq[2]+= -QP.mass*QP.g*this.cg[0]; }   // CG off the thrust centre
    const I=QP.I; const w=this.w; const Iw=[I[0]*w[0],I[1]*w[1],I[2]*w[2]]; const gyro=[w[1]*Iw[2]-w[2]*Iw[1], w[2]*Iw[0]-w[0]*Iw[2], w[0]*Iw[1]-w[1]*Iw[0]];
    const dw=[(tq[0]-gyro[0])/I[0],(tq[1]-gyro[1])/I[1],(tq[2]-gyro[2])/I[2]];
    this.w=this.w.map((v,i)=>v+dw[i]*dt);
    if(this.mode==="gimbal"){ this.w=this.w.map(v=>v*(1-0.6*dt)); }
    const wq=[0,...this.w]; const dq=Q.mul(this.q,wq); this.q=Q.norm(this.q.map((v,i)=>v+0.5*dq[i]*dt));
    const up=Q.rot(this.q,[0,1,0]); let a=[up[0]*T/QP.mass, up[1]*T/QP.mass-QP.g, up[2]*T/QP.mass]; a=a.map((v,i)=>v-QP.drag*this.v[i]/QP.mass);   // rotor and body drag
    if(this.mode==="free"){ if(this.ground&&a[1]<=0){ a=[0,0,0]; this.v=[0,0,0]; this.w=this.w.map(v=>v*0.8); const e=this.euler(); if(Math.abs(e.roll)>1.2||Math.abs(e.pitch)>1.2) this.crashed=true; }
      else { this.ground=false; this.v=this.v.map((v,i)=>v+a[i]*dt); this.p=this.p.map((v,i)=>v+this.v[i]*dt);
        if(this.p[1]<=0){ const hard=this.v[1]<-2.5; this.p[1]=0; this.v=[0,0,0]; this.ground=true; const e=this.euler(); if(hard||Math.abs(e.roll)>0.9||Math.abs(e.pitch)>0.9) this.crashed=true; this.q=Q.fromEuler(0,0,e.yaw); this.w=[0,0,0]; } } }
    this.acc= this.mode=="gimbal"? [0,0,0] : a; }   // on the stand the frame does not accelerate, so the IMU feels gravity
  /* MPU-6050 as mounted on the frame: X right, Y forward, Z up. Accel in g, gyro in deg/s, with noise, bias and motor vibration. */
  imu(){ const QP=this.QP; const g=[0,QP.g,0]; const a=this.acc||[0,0,0]; const fw=[a[0]+g[0],a[1]+g[1],a[2]+g[2]]; const fb=Q.rot(Q.conj(this.q),fw);
    const vib=0.02+0.5*Math.max(...Object.values(this.thr)); const n=()=> (Math.random()+Math.random()+Math.random()-1.5)*0.66;
    const ax=fb[0]/QP.g+n()*vib, ay=-fb[2]/QP.g+n()*vib, az=fb[1]/QP.g+n()*vib;
    const r=this.rates(); const gx=r.pitch+this.gb[0]+n()*0.6, gy=r.roll+this.gb[1]+n()*0.6, gz=-r.yaw+this.gb[2]+n()*0.6;
    return {ax,ay,az,gx,gy,gz,temp:31.5+n()*0.2}; }
}

export class RigController{
  constructor(){ this.i={roll:0,pitch:0,yaw:0}; this.prev={roll:0,pitch:0,yaw:0}; this.pid={roll:[0.0016,0.0012,0.00003],pitch:[0.0016,0.0012,0.00003],yaw:[0.003,0.002,0]}; }
  update(sim,dt,tx,cfg){ const e=sim.euler(); const r=sim.rates(); const mix={M1:0,M2:0,M3:0,M4:0};
    if(!tx.arm||!tx.on){ this.i={roll:0,pitch:0,yaw:0}; return mix; }
    const sp={ roll: tx.angle? (tx.roll*35 - e.roll*R2D)*(this.ang||5) : tx.roll*400, pitch: tx.angle? (tx.pitch*35 - e.pitch*R2D)*(this.ang||5) : tx.pitch*400, yaw: tx.yaw*200 };
    const out={}; for(const ax of ["roll","pitch","yaw"]){ const err=sp[ax]-r[ax]; this.i[ax]=Math.max(-150,Math.min(150,this.i[ax]+err*dt)); const d=(r[ax]-this.prev[ax])/dt; this.prev[ax]=r[ax]; const [P,I,D]=this.pid[ax]; out[ax]=(P*err+I*this.i[ax]-D*d)*(this.gk||1); }
    const t=0.06+tx.thr*0.7; return mixQuadX(t,out.roll,out.pitch,out.yaw); } }

export function txFromKeys(TXS,dt){ const k=TXS.keys; const ax=(p,n)=>(k[p]?1:0)-(k[n]?1:0);
  if(k.w||k.s) TXS.thr=Math.max(0,Math.min(1,TXS.thr+ax("w","s")*dt*0.6));
  const r=ax("arrowright","arrowleft"), p=ax("arrowdown","arrowup"), y=ax("d","a"); if(r||p||y||TXS.kbd){ TXS.kbd=!!(r||p||y); TXS.roll=r*0.6; TXS.pitch=p*0.6; TXS.yaw=y*0.6; } }

export { mixQuadX, Q, D2R, R2D };
