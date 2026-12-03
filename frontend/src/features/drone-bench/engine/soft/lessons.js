/* The flight-code lessons (ported from dsoft.js, dsoftkit.js and dr_learn.js): goals, checks against the running
   sketch (R = the Runner), starter code, and FlightIO.h for the DIY builds. CTX carries the build and its wiring. */
/* eslint-disable */
import { mkBlock } from "./blocks.js";
import { KITS } from "../kits.js";
export const CTX = { kit: "aio", pinMap: () => ({ M1: 25, M2: 26, M3: 27, M4: 14, vbat: 34, fromBench: false }), divRatio: 22 / 122, cg: () => ({ x: 0, y: 9.17 }), hoverRc: 0.33 };
export const isDIY = () => CTX.kit === "bl" || CTX.kit === "br";
const KIT = () => KITS[CTX.kit] || KITS.aio;
const B=(type,over={})=>mkBlock(type,over);
export const nums=s=>(String(s).match(/-?\d+(?:\.\d+)?/g)||[]).map(Number);
export function attErr(R,ax){ const A=R.att.filter(a=>a.t>1500).slice(-120); if(A.length<15) return 99; const span=Math.max(...A.map(a=>a.truth[ax]))-Math.min(...A.map(a=>a.truth[ax])); if(span<10) return 99;
  return A.reduce((s,a)=>s+Math.abs(a[ax]-a.truth[ax]),0)/A.length; }
const IMU_HEAD=`#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

Adafruit_MPU6050 mpu;
`;
const IMU_BEGIN=`  Wire.begin();
  if (!mpu.begin()) {
    Serial.println("MPU-6050 not found");
    while (1) delay(10);
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);`;
const LESSONS=[
 {id:"f01",sk:"01_imu_read",t:"Read the IMU",rig:"hand",wobble:true,real:true,ref:"MPU-6050",
  goal:"Print all six IMU values twenty times a second while the drone is tilted by hand.",
  why:"The gyro measures how fast the frame turns, the accelerometer measures which way is down. Every flight controller starts here.",
  checks:[["mpu.begin() answered",R=>R.st.imuBegin],["Readings taken (≥ 40)",R=>R.st.reads>=40],["Six numbers per line (≥ 20 lines)",R=>R.lines.filter(l=>nums(l.s).length>=6).length>=20]],
  code:IMU_HEAD+`
void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  // Accelerometer in m/s², gyro in rad/s. Board axes: X right, Y forward, Z up.
  Serial.print(a.acceleration.x); Serial.print(" ");
  Serial.print(a.acceleration.y); Serial.print(" ");
  Serial.print(a.acceleration.z); Serial.print(" ");
  // TODO: also print g.gyro.x, g.gyro.y and g.gyro.z on the same line
  Serial.println();
  delay(50);
}
`, blocks:()=>({setup:[B("serialBegin"),B("imuStart")],loop:[B("imuRead"),B("print",{label:"",val:{k:"sensor",v:"ax"},nl:false}),B("print",{label:" ",val:{k:"sensor",v:"ay"},nl:false}),B("print",{label:" ",val:{k:"sensor",v:"az"},nl:true}),B("wait",{ms:50})],vars:[]})},
 {id:"f02",sk:"02_tilt_angles",t:"Tilt from the accelerometer",rig:"hand",wobble:true,real:true,ref:"atan2",
  goal:"Turn the accelerometer into roll and pitch in degrees and print them as “roll,pitch”.",
  why:"At rest the accelerometer only feels gravity, so its direction tells the tilt: roll = atan2(−ax, az), pitch = atan2(ay, az).",
  checks:[["Lines with two angles (≥ 20)",R=>R.att.length>=20],["Roll within 3° of the real tilt",R=>attErr(R,"roll")<3],["Pitch within 3° of the real tilt",R=>attErr(R,"pitch")<3]],
  code:IMU_HEAD+`
void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float ax = a.acceleration.x, ay = a.acceleration.y, az = a.acceleration.z;
  // roll + = right side down, pitch + = nose up
  float roll  = atan2(-ax, az) * 57.2958;
  float pitch = 0;   // TODO: atan2(ay, az) in degrees
  Serial.print(roll); Serial.print(","); Serial.println(pitch);
  delay(50);
}
`, blocks:()=>({setup:[B("serialBegin"),B("imuStart")],loop:[B("imuRead"),B("setVar",{name:"roll",f:"atan2(-ax, az) * 57.2958"}),B("setVar",{name:"pitch",f:"0"}),B("print",{label:"",val:{k:"var",v:"roll"},nl:false}),B("print",{label:",",val:{k:"var",v:"pitch"},nl:true}),B("wait",{ms:50})],vars:["roll","pitch"]})},
 {id:"f03",sk:"03_attitude_stream",t:"Complementary filter · ATT stream",rig:"hand",wobble:true,vib:true,real:true,ref:"Live drone",
  goal:"Fuse gyro and accelerometer into a smooth attitude and stream “ATT,roll,pitch,yaw” lines. Upload this to a real ESP32 + MPU-6050 and the Live drone window follows it.",
  why:"The accelerometer is right on average but shakes with motor vibration; the gyro is smooth but drifts. 98 % gyro + 2 % accelerometer keeps the best of both.",
  checks:[["ATT lines streamed (≥ 50)",R=>R.att.filter(a=>a.tag==="ATT").length>=50],["Roll within 2.5° with the motors vibrating",R=>attErr(R,"roll")<2.5],["Pitch within 2.5° with the motors vibrating",R=>attErr(R,"pitch")<2.5]],
  code:IMU_HEAD+`
float roll = 0, pitch = 0, yaw = 0;
unsigned long last = 0;

void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
  last = micros();
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float dt = (micros() - last) / 1000000.0;
  last = micros();

  float accRoll  = atan2(-a.acceleration.x, a.acceleration.z) * 57.2958;
  float accPitch = atan2(a.acceleration.y, a.acceleration.z) * 57.2958;
  float rollRate  = g.gyro.y * 57.2958;    // deg/s, + = right side going down
  float pitchRate = g.gyro.x * 57.2958;    // deg/s, + = nose going up
  float yawRate   = -g.gyro.z * 57.2958;   // deg/s, + = nose going right

  // TODO: blend 98 % gyro with 2 % accelerometer
  roll  = accRoll;
  pitch = accPitch;
  yaw   = yaw + yawRate * dt;

  Serial.print("ATT,"); Serial.print(roll); Serial.print(",");
  Serial.print(pitch); Serial.print(","); Serial.println(yaw);
  delay(10);
}
`, blocks:()=>({setup:[B("serialBegin"),B("imuStart")],loop:[B("imuRead"),B("loopTime"),B("setVar",{name:"roll",f:"0.98 * (roll + gy * dt) + 0.02 * (atan2(-ax, az) * 57.2958)"}),B("setVar",{name:"pitch",f:"atan2(ay, az) * 57.2958"}),B("setVar",{name:"yaw",f:"yaw - gz * dt"}),B("sendAtt",{a:{k:"var",v:"roll"},b:{k:"var",v:"pitch"},val:{k:"var",v:"yaw"}}),B("wait",{ms:10})],vars:["roll","pitch","yaw"]})},
 {id:"f04",sk:"04_motor_mixer",t:"Quad X motor mixer",rig:"gimbal",script:"mixer",ref:"Betaflight Quad X",
  goal:"Turn the four stick commands into four motor outputs. On the gimbal stand, each stick must turn the drone the right way.",
  why:"M1 rear-right, M2 front-right, M3 rear-left, M4 front-left. Roll right: left motors up. Nose up: front motors up. Yaw right: speed up the counter-clockwise props (M2, M3).",
  checks:[["Throttle spins all four motors",R=>R.mix.thr],["Roll stick rolls the right way, and only rolls",R=>R.mix.roll===1],["Pitch stick pitches the right way, and only pitches",R=>R.mix.pitch===1],["Yaw stick yaws the right way, and only yaws",R=>R.mix.yaw===1]],
  code:`#include "SimDrone.h"   // sticks and motor outputs on the simulator

void setup() {
  Serial.begin(115200);
}

void loop() {
  float t = rcThrottle();          // 0 … 1
  float roll  = rcRoll()  * 0.15;  // + = roll right
  float pitch = rcPitch() * 0.15;  // + = nose up
  float yaw   = rcYaw()   * 0.15;  // + = nose right

  // Quad X, props in. M1 rear-right, M2 front-right, M3 rear-left, M4 front-left.
  float m1 = t - roll - pitch - yaw;
  float m2 = t - roll + pitch;       // TODO: yaw term
  float m3 = t + roll - pitch;       // TODO: yaw term
  float m4 = t;                      // TODO: roll, pitch and yaw terms

  motorWrite(1, m1);
  motorWrite(2, m2);
  motorWrite(3, m3);
  motorWrite(4, m4);
  delay(4);
}
`, blocks:()=>({setup:[B("serialBegin")],loop:[B("setVar",{name:"t",f:"rcThrottle()"}),B("setVar",{name:"r",f:"rcRoll() * 0.15"}),B("setVar",{name:"p",f:"rcPitch() * 0.15"}),B("setVar",{name:"y",f:"rcYaw() * 0.15"}),B("motor",{mn:1,f:"t - r - p - y"}),B("motor",{mn:2,f:"t - r + p"}),B("motor",{mn:3,f:"t + r - p"}),B("motor",{mn:4,f:"t"}),B("wait",{ms:4})],vars:["t","r","p","y"]})},
 {id:"f05",sk:"05_angle_hold",t:"Hold level on the stand",rig:"gimbal",script:"gusts",ref:"Angle mode",
  goal:"Use the IMU attitude and a P controller to hold the drone level on the gimbal stand while gusts hit it.",
  why:"Error = target − angle. A correction proportional to the error goes into the mixer. Too little gain and it sags; too much and it oscillates. The gyro rate term (D) calms it down.",
  checks:[["Running at least 8 s",R=>R.sim.t>8],["Recovers to within 5° after every gust",R=>R.hold.ok],["No oscillation (rates stay calm)",R=>R.hold.calm]],
  code:IMU_HEAD+`#include "SimDrone.h"

float roll = 0, pitch = 0;
unsigned long last = 0;
float Kp = 0.002;     // TODO: tune
float Kd = 0.0;       // TODO: add damping with the gyro rate (try 0.0002 to 0.0005)

void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
  last = micros();
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float dt = (micros() - last) / 1000000.0; last = micros();
  float rollRate = g.gyro.y * 57.2958, pitchRate = g.gyro.x * 57.2958;
  roll  = 0.98 * (roll  + rollRate  * dt) + 0.02 * atan2(-a.acceleration.x, a.acceleration.z) * 57.2958;
  pitch = 0.98 * (pitch + pitchRate * dt) + 0.02 * atan2(a.acceleration.y, a.acceleration.z) * 57.2958;

  float thr = 0.35;
  float rCmd = Kp * (0 - roll)  - Kd * rollRate;
  float pCmd = Kp * (0 - pitch) - Kd * pitchRate;

  motorWrite(1, thr - rCmd - pCmd);
  motorWrite(2, thr - rCmd + pCmd);
  motorWrite(3, thr + rCmd - pCmd);
  motorWrite(4, thr + rCmd + pCmd);
  delay(4);
}
`, blocks:null},
 {id:"f06",sk:"06_first_hover",t:"First hover (angle mode)",rig:"free",script:"hover",ref:"Hover test",
  goal:"Take off, hover between 0.3 m and 2 m and stay level for 5 s. Throttle comes from the stick (the test script flies it).",
  why:"Free flight adds altitude and your real centre of gravity from the Mechanical balance step (forward CG pushes the nose down). About 30 % throttle holds this 165 g drone up. Rate control (P on the gyro) inside angle control (P on the angle) is how Betaflight's angle mode works.",
  checks:[["Took off",R=>R.hov.air],["Level within 8° in the air (your CG pulls the nose down)",R=>R.hov.level],["Hovered 5 s between 0.3 and 2 m",R=>R.hov.hold>=5],["Landed without a crash",R=>R.hov.landed&&!R.sim.crashed]],
  code:IMU_HEAD+`#include "SimDrone.h"

float roll = 0, pitch = 0;
float iRoll = 0, iPitch = 0;
unsigned long last = 0;
float angleP = 4.0;       // deg/s of rate per degree of angle error
float angleI = 0.0;       // TODO: integral removes a steady lean from an off-centre CG (try 2 to 4)
float rateP  = 0.0;       // TODO: motor output per deg/s of rate error (try 0.001 to 0.002)
float yawP   = 0.003;

void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
  last = micros();
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float dt = (micros() - last) / 1000000.0; last = micros();
  float rr = g.gyro.y * 57.2958, pr = g.gyro.x * 57.2958, yr = -g.gyro.z * 57.2958;
  roll  = 0.98 * (roll  + rr * dt) + 0.02 * atan2(-a.acceleration.x, a.acceleration.z) * 57.2958;
  pitch = 0.98 * (pitch + pr * dt) + 0.02 * atan2(a.acceleration.y, a.acceleration.z) * 57.2958;

  if (!armed() || rcThrottle() < 0.05) {
    for (int m = 1; m <= 4; m++) motorWrite(m, 0);
    iRoll = 0; iPitch = 0;
    delay(4);
    return;
  }
  float thr = 0.06 + rcThrottle() * 0.7;

  // outer loop: angle error → wanted rate (P + I)
  float eRoll  = rcRoll()  * 30 - roll;
  float ePitch = rcPitch() * 30 - pitch;
  iRoll  = iRoll  + eRoll  * dt;
  iPitch = iPitch + ePitch * dt;
  float wantRoll  = angleP * eRoll  + angleI * iRoll;
  float wantPitch = angleP * ePitch + angleI * iPitch;
  // inner loop: rate error → motor command
  float rCmd = rateP * (wantRoll - rr);
  float pCmd = rateP * (wantPitch - pr);
  float yCmd = yawP * (rcYaw() * 200 - yr);

  motorWrite(1, thr - rCmd - pCmd - yCmd);
  motorWrite(2, thr - rCmd + pCmd + yCmd);
  motorWrite(3, thr + rCmd - pCmd + yCmd);
  motorWrite(4, thr + rCmd + pCmd - yCmd);
  delay(4);
}
`, blocks:null},
 {id:"f07",sk:"07_camera_server",t:"ESP32-CAM web stream",rig:"free",cam:true,real:true,ref:"ESP32-CAM",
  goal:"The camera sketch for the real ESP32-CAM (AI-Thinker pins): start the camera, join Wi-Fi and serve a stream. On the simulator, the camera view shows what the OV2640 sees from the front mount.",
  why:"The camera is a payload, not part of the flight loop: its own ESP32 does the imaging and Wi-Fi, powered from CAMERA 5V.",
  checks:[["esp_camera_init() succeeded",R=>R.st.camInit],["Joined Wi-Fi and printed the address",R=>R.st.wifi&&R.lines.some(l=>/\d+\.\d+\.\d+\.\d+/.test(l.s))]],
  code:`#include "esp_camera.h"
#include <WiFi.h>

const char* ssid = "SpacePoint-Lab";
const char* password = "change-me";

void startCameraServer();   // from the CameraWebServer example (app_httpd.cpp)

void setup() {
  Serial.begin(115200);
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = 5;  config.pin_d1 = 18; config.pin_d2 = 19; config.pin_d3 = 21;
  config.pin_d4 = 36; config.pin_d5 = 39; config.pin_d6 = 34; config.pin_d7 = 35;
  config.pin_xclk = 0; config.pin_pclk = 22; config.pin_vsync = 25; config.pin_href = 23;
  config.pin_sccb_sda = 26; config.pin_sccb_scl = 27; config.pin_pwdn = 32; config.pin_reset = -1;
  config.xclk_freq_hz = 20000000; config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA; config.jpeg_quality = 12; config.fb_count = 1;

  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("Camera init failed");
    return;
  }
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println();
  startCameraServer();
  Serial.print("Camera ready: http://");
  Serial.println(WiFi.localIP());
}

void loop() {
  delay(10000);
}
`, blocks:null},
];

export const kitCG = () => CTX.cg();
const F00_CODE=()=>{ const pm=CTX.pinMap(), bl=CTX.kit==="bl";
  return `// Spin each motor on its own at 10 %, one after the other: M1, M2, M3, M4.
// Motor pins from your bench wiring${pm.fromBench?"":" (bench not finished: the recommended pins)"}:
const int MOTOR_PIN[4] = {${pm.M1}, ${pm.M2}, ${pm.M3}, ${pm.M4}};   // M1 rear-right, M2 front-right, M3 rear-left, M4 front-left
${bl?`const int FREQ = 400;      // Hz: standard ESC PWM, one pulse every 2.5 ms
const int RES  = 12;       // bits: duty 0 … 4095

void writeMotor(int i, float throttle) {   // throttle 0 … 1
  float us = 1000 + throttle * 1000;        // ESC pulse: 1000 µs = stop, 2000 µs = full
  uint32_t duty = 0;                        // TODO: us as a share of the 2500 µs period, times 4095
  ledcWrite(MOTOR_PIN[i], duty);
}`:`const int FREQ = 20000;    // Hz: above hearing, so the motors do not whine
const int RES  = 8;        // bits: duty 0 … 255

void writeMotor(int i, float throttle) {   // throttle 0 … 1
  uint32_t duty = 0;                        // TODO: throttle times 255 (the MOSFET is on for that share of each period)
  ledcWrite(MOTOR_PIN[i], duty);
}`}

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) {
    // TODO: ledcAttach(MOTOR_PIN[i], FREQ, RES);
    writeMotor(i, 0);
  }
  delay(${bl?"2000);   // ESCs arm after they see 1000 µs for a moment":"500);"}
}

void loop() {
  for (int i = 0; i < 4; i++) {
    Serial.print("Spinning M"); Serial.println(i + 1);
    writeMotor(i, 0.1);
    delay(1000);
    writeMotor(i, 0);
    delay(500);
  }
}
`; };
const F08_CODE=()=>IMU_HEAD+`#include "FlightIO.h"   // generated from your wiring: pins, ELRS receiver, motors

float roll = 0, pitch = 0, iRoll = 0, iPitch = 0;
unsigned long last = 0, lastPrint = 0;
float angleP = 6.0, angleI = 3.0, rateP = 0.0015, yawP = 0.003;

void setup() {
  Serial.begin(115200);
${IMU_BEGIN}
  last = micros();
}

void loop() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  float dt = (micros() - last) / 1000000.0; last = micros();
  float rr = g.gyro.y * 57.2958, pr = g.gyro.x * 57.2958, yr = -g.gyro.z * 57.2958;
  roll  = 0.98 * (roll  + rr * dt) + 0.02 * atan2(-a.acceleration.x, a.acceleration.z) * 57.2958;
  pitch = 0.98 * (pitch + pr * dt) + 0.02 * atan2(a.acceleration.y, a.acceleration.z) * 57.2958;

  if (millis() - lastPrint > 1000) {
    lastPrint = millis();
    // TODO: print the battery voltage, e.g.  Serial.print(batteryVolts()); Serial.println(" V");
  }

  // armed() is false without a live radio link (failsafe) or with the arm switch off
  if (!armed() || rcThrottle() < 0.05) {
    for (int m = 1; m <= 4; m++) motorWrite(m, 0);
    iRoll = 0; iPitch = 0;
    delay(4);
    return;
  }
  float thr = 0.06 + rcThrottle() * 0.7;
  float eRoll = rcRoll() * 30 - roll, ePitch = rcPitch() * 30 - pitch;
  iRoll += eRoll * dt; iPitch += ePitch * dt;
  float rCmd = rateP * (angleP * eRoll  + angleI * iRoll  - rr);
  float pCmd = rateP * (angleP * ePitch + angleI * iPitch - pr);
  float yCmd = yawP * (rcYaw() * 200 - yr);
  motorWrite(1, thr - rCmd - pCmd - yCmd);
  motorWrite(2, thr - rCmd + pCmd + yCmd);
  motorWrite(3, thr + rCmd - pCmd + yCmd);
  motorWrite(4, thr + rCmd + pCmd - yCmd);
  delay(4);
}
`;
const seqOK=R=>{ const s=(R.seq||[]).filter(x=>x!=="-").join(","); return /M1,M2,M3,M4/.test(s); };
LESSONS.unshift({id:"f00",sk:"00_motor_outputs",t:"Motor outputs (LEDC PWM)",rig:"gimbal",script:"ledc",kits:["bl","br"],real:true,ref:"ledcAttach",
  get goal(){ return CTX.kit==="bl"?"Drive the four ESC signal pins with LEDC PWM: 400 Hz, a 1000–2000 µs pulse. Spin M1, M2, M3, M4 one at a time.":"Drive the four MOSFET gates with 20 kHz LEDC PWM. Spin M1, M2, M3, M4 one at a time."; },
  get why(){ return CTX.kit==="bl"?"An ESC reads the width of a pulse: 1000 µs is stop, 2000 µs is full power. The ESP32's LEDC peripheral makes the pulses in hardware, so the loop does not have to.":"The MOSFET switches the motor fully on and off thousands of times a second. The share of time it is on (the duty cycle) sets the average voltage, and so the speed."; },
  checks:[["Four motor pins attached with ledcAttach()",R=>Object.keys(R.ledc||{}).filter(p=>Object.values(R.pm||{}).includes(+p)).length>=4],["Each motor spins alone, in order M1 → M4",seqOK],[ "Every output back to stop at the end of its turn",R=>seqOK(R)&&R.offOK!==false]],
  code:F00_CODE, blocks:null});
LESSONS.push({id:"f08",sk:"08_fly_it",t:"Fly it yourself",rig:"free",script:"fly",kits:["bl","br"],real:true,ref:"FlightIO.h",
  goal:"Fly with the keyboard: arm with R, throttle W/S, arrows to roll and pitch, A/D to yaw. Stay up 15 s, land, and pass the failsafe test (Cut link).",
  why:"This is the full flight loop the exported firmware runs on your ESP32: IMU, filter, angle and rate control, mixer, motor outputs through FlightIO.h. armed() drops to false the moment the radio link is lost, so the motors stop.",
  checks:[["Battery voltage printed once a second",R=>R.lines.filter(l=>/\d+\.\d+\s*V/.test(l.s)).length>=3],["Armed and took off",R=>R.fly?.air],["15 s in the air",R=>(R.fly?.airT||0)>=15],["Failsafe: link cut while armed, motors stop within 0.6 s",R=>R.fly?.fsOk],["Landed without a crash",R=>R.fly?.landed&&!R.sim.crashed]],
  code:F08_CODE, blocks:null});
const F09_CODE=()=>{ const diy=isDIY();
  return `#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include "SimDrone.h"   // sticks and motor outputs on the simulator

// Bench console: type commands in the Serial Monitor. PROPS OFF on the bench.
Adafruit_MPU6050 mpu;
bool isArmed = false;
float roll = 0, pitch = 0;

void readAttitude() {
  sensors_event_t a, g, t;
  mpu.getEvent(&a, &g, &t);
  roll  = atan2(-a.acceleration.x, a.acceleration.z) * 57.2958;
  pitch = atan2(a.acceleration.y, a.acceleration.z) * 57.2958;
}

void allStop() {
  for (int m = 1; m <= 4; m++) {
    motorWrite(m, 0);
  }
}

void printHelp() {
  Serial.println("Commands:");
  Serial.println("  help          this list");
  Serial.println("  imu           the six raw IMU values");
  Serial.println("  att           roll and pitch from the accelerometer");
  Serial.println("  sticks        throttle, roll, pitch, yaw from the radio");
  Serial.println("  arm           arm, if the throttle is low and the drone is level");
  Serial.println("  disarm        stop everything and disarm");
  Serial.println("  motor N PCT   spin motor N (1-4) at PCT % (bench limit 30)");
  Serial.println("  stop          all motors off");${diy?`
  Serial.println("  bat           battery voltage");`:""}
  Serial.println("  status        armed state and uptime");
}

void tryArm() {
  readAttitude();
  if (rcThrottle() > 0.05) {
    Serial.println("Refused: throttle stick is not at zero");
    return;
  }
  if (fabs(roll) > 25 || fabs(pitch) > 25) {
    Serial.println("Refused: not level (more than 25 degrees)");
    return;
  }
  isArmed = true;
  Serial.println("ARMED. Props off on the bench!");
}

void motorTest(String args) {
  if (!isArmed) {
    Serial.println("Not armed: type arm first");
    return;
  }
  int space = args.indexOf(' ');
  int m = args.substring(0, space).toInt();
  int pct = args.substring(space + 1).toInt();
  if (m < 1 || m > 4) {
    Serial.println("Motors are numbered 1 to 4");
    return;
  }
  if (pct > 30) {
    pct = 30;
    Serial.println("Bench limit: 30 %");
  }
  motorWrite(m, pct / 100.0);
  Serial.print("M");
  Serial.print(m);
  Serial.print(" at ");
  Serial.print(pct);
  Serial.println(" %");
}

void handle(String cmd) {
  if (cmd == "help") {
    printHelp();
  } else if (cmd == "imu") {
    sensors_event_t a, g, t;
    mpu.getEvent(&a, &g, &t);
    Serial.print(a.acceleration.x); Serial.print(" ");
    Serial.print(a.acceleration.y); Serial.print(" ");
    Serial.print(a.acceleration.z); Serial.print("  ");
    Serial.print(g.gyro.x); Serial.print(" ");
    Serial.print(g.gyro.y); Serial.print(" ");
    Serial.println(g.gyro.z);
  } else if (cmd == "att") {
    readAttitude();
    Serial.print("roll ");
    Serial.print(roll);
    Serial.print("  pitch ");
    Serial.println(pitch);
  } else if (cmd == "sticks") {
    Serial.print("thr "); Serial.print(rcThrottle());
    Serial.print("  roll "); Serial.print(rcRoll());
    Serial.print("  pitch "); Serial.print(rcPitch());
    Serial.print("  yaw "); Serial.println(rcYaw());
  } else if (cmd == "arm") {
    tryArm();
  } else if (cmd == "disarm") {
    isArmed = false;
    allStop();
    Serial.println("Disarmed");
  } else if (cmd.startsWith("motor ")) {
    motorTest(cmd.substring(6));
  } else if (cmd == "stop") {
    allStop();
    Serial.println("All motors off");${diy?`
  } else if (cmd == "bat") {
    Serial.print("Battery V: ");
    Serial.println(batteryVolts());`:""}
  } else if (cmd == "status") {
    unsigned long seconds = millis() / 1000;
    Serial.println(isArmed ? "Armed" : "Disarmed");
    Serial.print("Uptime s: ");
    Serial.println(seconds);
  } else if (cmd.length() > 0) {
    Serial.print("Unknown command: ");
    Serial.println(cmd);
  }
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  if (!mpu.begin()) {
    Serial.println("MPU-6050 not found");
    while (1) delay(10);
  }
  mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  allStop();
  Serial.println("Drone bench console ready. Props off. Type help.");
  Serial.print("> ");
}

void loop() {
  if (Serial.available() > 0) {
    String cmd = Serial.readStringUntil('\\n');
    cmd.trim();
    Serial.println(cmd);
    handle(cmd);
    Serial.print("> ");
  }
  delay(10);
}
`; };
LESSONS.push({id:"f09",sk:"09_bench_console",t:"Bench console",rig:"gimbal",real:true,ref:"console",
  goal:"Talk to the flight computer: type commands in the Serial Monitor. Read the IMU and sticks, try to arm, and spin one motor at a time. Props off.",
  why:"Every flight controller has a command line (Betaflight's CLI, the ESP-Drone console). Arming checks refuse to start the motors unless the throttle is low and the frame is level.",
  checks:[["Console answered help",R=>R.lines.some(l=>/^Commands:/.test(l.s))],["Telemetry read on command",R=>(R.rxLines||[]).some(c=>/^(imu|att|sticks|bat)$/.test(c))],["Arming checks ran",R=>R.lines.some(l=>/^(ARMED|Refused)/.test(l.s))],["A motor spun on command",R=>!!R.spun]],
  code:F09_CODE});

export const LMAP=Object.fromEntries(LESSONS.map(l=>[l.id,l])); LMAP.f07.kits=["aio","bl"];
export function lessonsFor(kit){ return LESSONS.filter(l=>!l.kits||l.kits.includes(kit)); }
export function starterCode(l){ let c=typeof l.code==="function"?l.code():l.code; if(isDIY()) c=c.replace(/#include "SimDrone\.h"[^\n]*/g,'#include "FlightIO.h"   // generated from your wiring: pins, ELRS receiver, motors'); return c; }
export const codeKey=l=>isDIY()?CTX.kit+":"+l.id:l.id;
function fioHeader(){ const pm=CTX.pinMap(), bl=CTX.kit==="bl"; const r=CTX.divRatio;
  return `// FlightIO.h · generated by Drone Bench from your bench wiring
// ${KIT().long}${pm.fromBench?"":"\n// NOTE: the bench was not finished, so the recommended pins are used."}
// Motor outputs (LEDC PWM), ELRS receiver (CRSF on Serial2) with failsafe, and battery voltage.
// Arduino-ESP32 core 3.x (ledcAttach / ledcWrite). Board: ESP32 Dev Module.
#pragma once
#include <Arduino.h>

static const int MOTOR_PIN[4] = {${pm.M1}, ${pm.M2}, ${pm.M3}, ${pm.M4}};   // M1 rear-right, M2 front-right, M3 rear-left, M4 front-left
static const int RX_PIN = 16;    // receiver TX -> ESP32 RX2
static const int TX_PIN = 17;    // receiver RX <- ESP32 TX2
static const int VBAT_PIN = ${pm.vbat};  // divider output (ADC1)
static const float VBAT_SCALE = ${(1/r).toFixed(4)}f;   // (R1 + R2) / R2
#define FIO_BRUSHED ${bl?0:1}
#if FIO_BRUSHED
static const int MOTOR_FREQ = 20000, MOTOR_RES = 8;     // MOSFET PWM, duty 0..255
#else
static const int MOTOR_FREQ = 400, MOTOR_RES = 12;      // ESC PWM: 1000-2000 us pulse every 2.5 ms
#endif
static const uint32_t FAILSAFE_MS = 500;

static uint16_t fioCh[16];
static uint32_t fioLast = 0;
static bool fioUp = false;
static inline void motorWrite(int n, float v);

static inline void fioBegin() {
  if (fioUp) return;
  fioUp = true;
  for (int i = 0; i < 16; i++) fioCh[i] = 992;
  fioCh[2] = 172;                      // throttle low until the first frame
  fioCh[4] = 172;                      // arm switch low
  for (int i = 0; i < 4; i++) ledcAttach(MOTOR_PIN[i], MOTOR_FREQ, MOTOR_RES);
  for (int i = 1; i <= 4; i++) motorWrite(i, 0);
  Serial2.begin(420000, SERIAL_8N1, RX_PIN, TX_PIN);
  analogSetPinAttenuation(VBAT_PIN, ADC_11db);
}
static inline uint8_t fioCrc8(const uint8_t* p, int n) {
  uint8_t c = 0;
  while (n--) { c ^= *p++; for (int i = 0; i < 8; i++) c = (c & 0x80) ? (uint8_t)((c << 1) ^ 0xD5) : (uint8_t)(c << 1); }
  return c;
}
// CRSF: [0xC8][len][type][payload][crc]; type 0x16 = 16 channels x 11 bit
static inline void fioPoll() {
  fioBegin();
  static uint8_t buf[64]; static int n = 0;
  while (Serial2.available()) {
    uint8_t b = Serial2.read();
    if (n == 0 && b != 0xC8 && b != 0xEE && b != 0xEA) continue;
    buf[n++] = b;
    if (n == 2 && (buf[1] < 2 || buf[1] > 62)) { n = 0; continue; }
    if (n >= 2 && n == buf[1] + 2) {
      if (buf[2] == 0x16 && buf[1] == 24 && fioCrc8(buf + 2, 23) == buf[25]) {
        const uint8_t* p = buf + 3; uint32_t acc = 0; int bits = 0, ch = 0;
        for (int i = 0; i < 22 && ch < 16; i++) {
          acc |= (uint32_t)p[i] << bits; bits += 8;
          while (bits >= 11 && ch < 16) { fioCh[ch++] = acc & 0x7FF; acc >>= 11; bits -= 11; }
        }
        fioLast = millis();
      }
      n = 0;
    }
  }
}
// Sticks: CRSF 172..1811, centre 992. ELRS channel order AETR: 1 roll, 2 pitch, 3 throttle, 4 yaw, 5 arm switch (AUX1)
static inline float fioStick(int c) { fioPoll(); return constrain((fioCh[c] - 992) / 820.0f, -1.0f, 1.0f); }
static inline bool linkOk() { fioPoll(); return fioLast != 0 && millis() - fioLast < FAILSAFE_MS; }
static inline float rcThrottle() { fioPoll(); return constrain((fioCh[2] - 172) / 1639.0f, 0.0f, 1.0f); }
static inline float rcRoll()  { return fioStick(0); }
static inline float rcPitch() { return fioStick(1); }
static inline float rcYaw()   { return fioStick(3); }
static inline bool armed() { return linkOk() && fioCh[4] > 1500; }   // switch high AND a live link (failsafe)

static inline void motorWrite(int n, float v) {
  fioBegin();
  if (n < 1 || n > 4) return;
  if (!armed()) v = 0;                 // never spin without the arm switch and a live link
  v = constrain(v, 0.0f, 1.0f);
#if FIO_BRUSHED
  ledcWrite(MOTOR_PIN[n - 1], (uint32_t)(v * 255));
#else
  float us = 1000 + v * 1000;
  ledcWrite(MOTOR_PIN[n - 1], (uint32_t)(us / 2500.0f * 4095));
#endif
}
static inline float batteryVolts() { fioBegin(); return analogReadMilliVolts(VBAT_PIN) / 1000.0f * VBAT_SCALE; }
`; }
const SIMDRONE_H=`// SimDrone.h · Drone Bench helper for the flight-code lessons.
// On the simulator these functions are the transmitter sticks and the four ESC outputs.
// On a real ESP32 there is no ESC wiring in the SpacePoint build (the CrazyF411 runs Betaflight),
// so this version only prints what it would do: safe to upload to a bench ESP32.
#pragma once
inline float rcThrottle() { return 0; }
inline float rcRoll() { return 0; }
inline float rcPitch() { return 0; }
inline float rcYaw() { return 0; }
inline bool armed() { return false; }
inline void motorWrite(int n, float v) { static unsigned long t = 0; if (millis() - t > 500) { t = millis(); Serial.print("M"); Serial.print(n); Serial.print("="); Serial.println(v, 3); } }
`;

export { IMU_HEAD, IMU_BEGIN, LESSONS, F00_CODE, F08_CODE, F09_CODE, seqOK, fioHeader, SIMDRONE_H };
