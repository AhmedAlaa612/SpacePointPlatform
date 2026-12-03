/* The learning core's logic (ported from learncore/lc_atlas.js, lc_reader.js, lc_sheet.js): the ESP32 DevKit pin
   atlas data and the pin checks, the code reader's C++ parser and plain-language explanations, the guess-first
   tour, the story and the phrasebook, and the lesson sheet's standard commands. No DOM: the React views
   (components/LearnViews.jsx) draw them. The platform adapter LC (engine/learn/drone.js) supplies the content. */
/* eslint-disable */
let LC = null;
export const setLC = x => { LC = x; };
export const getLC = () => LC;
const LC_DOCS = {
  DS:  {t:"ESP32 Series Datasheet", by:"Espressif", url:"https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf"},
  TRM: {t:"ESP32 Technical Reference Manual", by:"Espressif", url:"https://www.espressif.com/sites/default/files/documentation/esp32_technical_reference_manual_en.pdf"},
  IDF: {t:"ESP-IDF Programming Guide · ESP32 ADC", by:"Espressif", url:"https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc_oneshot.html"},
  AE:  {t:"Arduino-ESP32 core · variants/esp32/pins_arduino.h", by:"Espressif", url:"https://github.com/espressif/arduino-esp32/blob/master/variants/esp32/pins_arduino.h"},
  KIT: {t:"ESP32 DevKit, 30-pin (DOIT layout) schematic", by:"board maker"},
};
const LC_LEFT  = [["EN","EN"],[36,"VP"],[39,"VN"],[34,"D34"],[35,"D35"],[32,"D32"],[33,"D33"],[25,"D25"],[26,"D26"],[27,"D27"],[14,"D14"],[12,"D12"],[13,"D13"],["GND","GND"],["VIN","VIN"]];
const LC_RIGHT = [[23,"D23"],[22,"D22"],[1,"TX0"],[3,"RX0"],[21,"D21"],[19,"D19"],[18,"D18"],[5,"D5"],[17,"TX2"],[16,"RX2"],[4,"D4"],[2,"D2"],[15,"D15"],["GND","GND"],["3V3","3V3"]];
const LC_ADC1 = {36:0,37:1,38:2,39:3,32:4,33:5,34:6,35:7};
const LC_ADC2 = {4:0,0:1,2:2,15:3,13:4,12:5,14:6,27:7,25:8,26:9};
const LC_TOUCH = {4:0,0:1,2:2,15:3,13:4,12:5,14:6,27:7,33:8,32:9};
const LC_RTC = {36:0,39:3,34:4,35:5,25:6,26:7,33:8,32:9,4:10,0:11,2:12,15:13,13:14,12:15,14:16,27:17};
const LC_INONLY = [34,35,36,39], LC_STRAP = [0,2,5,12,15];
const lcExists = n => Number.isInteger(n) && n>=0 && n<=39 && ![20,24,28,29,30,31].includes(n);
const LC_EXTRA = {
  1:["U0TXD · UART0 transmit → USB bridge (Serial)"], 3:["U0RXD · UART0 receive ← USB bridge (Serial)"],
  25:["DAC_1 (8-bit analog out)"], 26:["DAC_2 (8-bit analog out)"],
  32:["XTAL_32K_P (optional 32 kHz crystal)"], 33:["XTAL_32K_N (optional 32 kHz crystal)"],
  36:["SENSOR_VP"], 39:["SENSOR_VN"],
  12:["MTDI · JTAG TDI","HSPI MISO (IO_MUX)"], 13:["MTCK · JTAG TCK","HSPI MOSI (IO_MUX)"], 14:["MTMS · JTAG TMS","HSPI CLK (IO_MUX)"], 15:["MTDO · JTAG TDO","HSPI CS0 (IO_MUX)"],
  18:["VSPI CLK · Arduino SCK"], 19:["VSPI MISO · Arduino MISO"], 23:["VSPI MOSI · Arduino MOSI"], 5:["VSPI CS0 · Arduino SS"],
  21:["Arduino Wire SDA (default)"], 22:["Arduino Wire SCL (default)"],
  16:["U2RXD · Arduino Serial2 RX"], 17:["U2TXD · Arduino Serial2 TX"],
  2:["On-board blue LED on most DevKits"],
};
const LC_POWER = {
  EN:{name:"EN", what:"Chip enable / reset. Pulled up on the DevKit; the EN button pulls it low and restarts the sketch. Not a GPIO."},
  VIN:{name:"VIN", what:"Board supply input before the on-board 3.3 V regulator (about 5 V). USB also powers the board."},
  "3V3":{name:"3V3", what:"Output of the DevKit's 3.3 V regulator. Fine for a few sensors, never for motors."},
  GND:{name:"GND", what:"Ground. Every module shares it with the DevKit."},
};
/* the pitfalls every ESP32 DevKit platform shares; LC.notes adds a platform sentence, LC.gotchas adds more */
const LC_BASE_GOTCHAS = [
  {id:"g12", title:"GPIO12 high at reset picks 1.8 V flash", pins:[12], bites:"Boot loop: the boot ROM cannot read the flash and restarts.",
   text:"GPIO12 (MTDI) is sampled when the chip comes out of reset to set the flash supply voltage (VDD_SDIO). Low, the default, means 3.3 V, which the WROOM-32 flash needs. Anything that pulls GPIO12 high at power-up switches the flash to 1.8 V and the board will not boot. Use it only for signals that are low or floating at reset.",
   src:[["DS","Strapping Pins · MTDI (VDD_SDIO voltage)"]]},
  {id:"g0", title:"GPIO0 low at reset means download mode", pins:[0], bites:"The sketch never starts; the monitor shows “waiting for download”.",
   text:"GPIO0 has an internal pull-up. Held low at reset, the chip waits for a firmware upload instead of running your sketch. The DevKit's BOOT button and auto-reset circuit use it, which is why it is not on the 30-pin header. If an upload times out at “Connecting…”, hold BOOT until it starts writing.",
   src:[["DS","Strapping Pins · GPIO0 (boot mode)"],["KIT","BOOT button and auto-program circuit"]]},
  {id:"g2", title:"GPIO2 must be low to flash, and it drives the LED", pins:[2], bites:"Uploads fail while a module holds GPIO2 high; the LED blinks with whatever uses it.",
   text:"GPIO2 is a strapping pin with an internal pull-down: it must be low or floating for download mode. On most DevKits it also lights the blue LED.",
   src:[["DS","Strapping Pins · GPIO2"],["KIT","LED on GPIO2"]]},
  {id:"g15", title:"GPIO15 low at reset hides the boot log", pins:[15], bites:"The “rst:0x1 … boot:0x13” lines vanish from the Serial Monitor.",
   text:"GPIO15 (MTDO) has an internal pull-up. Held low at reset, it silences the boot ROM's messages on U0TXD. Your sketch still runs and prints; only the chip's own startup lines go missing.",
   src:[["DS","Strapping Pins · MTDO (U0TXD printing)"]]},
  {id:"g5", title:"GPIO5 is a strapping pin and the default SPI CS", pins:[5], bites:"Rarely: odd SDIO timing at boot if a module holds it low.",
   text:"GPIO5 sets the SDIO slave timing at reset and has an internal pull-up. It is also Arduino's default SS (chip select) for VSPI. A chip select idles high, so it is a safe match.",
   src:[["DS","Strapping Pins · GPIO5 (SDIO timing)"],["AE","SS = 5"]]},
  {id:"gin", title:"GPIO34–39 are input only, with no pull-ups", pins:[34,35,36,39], bites:"pinMode(OUTPUT) does nothing; INPUT_PULLUP does not pull.",
   text:"These four pins on the header (34, 35, 36/VP, 39/VN) have no output driver and no internal pull-up or pull-down resistors. They are ideal for analog inputs. Never give them a driver input or anything that needs an internal pull-up.",
   src:[["DS","Pin Definitions · GPIO34–39 input only"],["TRM","IO_MUX and GPIO Matrix · pad list"]]},
  {id:"gflash", title:"GPIO6–11 belong to the flash, and some numbers do not exist", pins:[], bites:"Crash, or “not declared”, or a pin that does nothing.",
   text:"GPIO6 to GPIO11 connect to the module's SPI flash and are not on the 30-pin header: never use them. The ESP32 has no GPIO20, 24 or 28–31 at all. On this DevKit the usable header GPIOs are 1–5, 12–19, 21–23, 25–27 and 32–39.",
   src:[["DS","Pin Definitions · SPI flash pins"]]},
  {id:"gadc2", title:"ADC2 stops working when Wi-Fi is on", pins:[0,2,4,12,13,14,15,25,26,27], bites:"analogRead on an ADC2 pin fails once Wi-Fi starts.",
   text:"The Wi-Fi driver uses ADC2. While Wi-Fi runs, the application cannot read ADC2 pins. Keep analog inputs on ADC1 (GPIO32–39). Three ADC2 pins are also strapping pins (0, 2, 15).",
   src:[["IDF","ADC limitations · ADC2 and Wi-Fi"]]},
  {id:"grange", title:"The ADC is not linear near 0 V and 3.3 V", pins:[32,33,34,35,36,39], bites:"Low and high readings flatten out; small changes disappear.",
   text:"At the Arduino default (11 dB attenuation) the ESP32 ADC is most accurate between about 150 mV and 2450 mV. Below and above that, readings bunch up. Size a divider so the signal sits mid-range.",
   src:[["IDF","ADC attenuation and input range"]]},
  {id:"g33", title:"3.3 V logic: no pin is 5 V tolerant", pins:[], bites:"A 5 V signal on a GPIO can damage the chip.",
   text:"Every GPIO works at 3.3 V. Keep inputs at or below VDD + 0.3 V (about 3.6 V). A module powered from 5 V needs a level shifter or a divider before its outputs reach the DevKit.",
   src:[["DS","Absolute Maximum Ratings / Recommended Operating Conditions"]]},
  {id:"gdrive", title:"A GPIO is a signal, not a motor driver", pins:[], bites:"Brownouts, a hot chip, or a dead pin.",
   text:"A GPIO can source about 40 mA and sink about 28 mA at most. A motor needs hundreds of mA or many amps. A driver, a MOSFET or an ESC carries that current: the GPIO only tells it what to do.",
   src:[["DS","DC Characteristics · IOH / IOL"]]},
  {id:"guart", title:"GPIO1 and GPIO3 carry upload and Serial", pins:[1,3], bites:"Uploads fail and the monitor fills with junk.",
   text:"TX0 and RX0 are UART0, wired to the DevKit's USB bridge. They carry every upload and every Serial.print. Leave them free.",
   src:[["DS","Pin Definitions · U0TXD / U0RXD"],["KIT","USB–UART bridge"]]},
  {id:"gi2c", title:"Wire.begin() alone means GPIO21 and GPIO22", pins:[21,22], bites:"Sensors vanish after you move SDA or SCL.",
   text:"With no arguments, Wire.begin() uses the board's default pins, 21 (SDA) and 22 (SCL). Pass the pins explicitly, Wire.begin(SDA_PIN, SCL_PIN), if you move them. Any output-capable GPIO works for I²C through the GPIO matrix.",
   src:[["AE","SDA = 21, SCL = 22"],["TRM","IO_MUX and GPIO Matrix"]]},
  {id:"gbrown", title:"Motor starts can brown the board out", pins:[], bites:"“Brownout detector was triggered” and a reset loop.",
   text:"When a motor spins up, the supply dips. If the ESP32's own supply drops below the brownout threshold, it resets. Power the motors from the battery side, give the logic its own regulator, and keep spin-up gentle.",
   src:[["IDF","Brownout detector (ESP_BROWNOUT_DET)"]]},
];
function lcGotchas(){ const N=(typeof LC!=="undefined"&&LC.notes)||{}; const extra=(typeof LC!=="undefined"&&LC.gotchas)||[];
  return LC_BASE_GOTCHAS.map(g=>N[g.id]?{...g,text:g.text+" "+N[g.id].text,src:g.src.concat(N[g.id].src||[]),pins:N[g.id].pins||g.pins}:g).concat(extra); }
function lcDoc(d){ return (LC.docs&&LC.docs[d])||LC_DOCS[d]||{t:d}; }
function lcUses(){ const pm=LC.pins(); const u={}; for(const k in pm){ const n=pm[k]; if(n===undefined||n===null||n<0||isNaN(n)) continue; (u[n] ||= []).push(k); } return u; }
function lcFacts(n){ const f=[]; if(LC_ADC1[n]!==undefined) f.push(`ADC1_CH${LC_ADC1[n]}`); if(LC_ADC2[n]!==undefined) f.push(`ADC2_CH${LC_ADC2[n]}`);
  if(LC_TOUCH[n]!==undefined) f.push(`TOUCH${LC_TOUCH[n]}`); if(LC_RTC[n]!==undefined) f.push(`RTC_GPIO${LC_RTC[n]}`); return f.concat(LC_EXTRA[n]||[]); }
function lcPinClass(n){ if(typeof n==="string") return n==="GND"?"gnd":n==="EN"?"en":"pwr"; if([1,3].includes(n)) return "uart"; if(LC_INONLY.includes(n)) return "in"; if(LC_STRAP.includes(n)) return "strap"; return "io"; }
/* checks the platform's pins against the pitfalls */
function lcCheck(){
  const out=[]; const uses=lcUses(); const name=k=>LC.label[k]||k; const need=k=>LC.need[k]||"";
  for(const [nS,keys] of Object.entries(uses)){ const n=+nS; const L=keys.map(name).join(", ");
    if(!lcExists(n)){ out.push({lv:"err",n,msg:`${L} on GPIO${n}: that pin does not exist on the ESP32.`}); continue; }
    if(n>=6&&n<=11) out.push({lv:"err",n,msg:`${L} on GPIO${n}: that pin belongs to the flash.`});
    if([1,3].includes(n)) out.push({lv:"err",n,msg:`${L} on GPIO${n}: it carries uploads and Serial.`});
    const outK=keys.filter(k=>["out","i2c","pwm"].includes(need(k)));
    if(LC_INONLY.includes(n)&&outK.length) out.push({lv:"err",n,msg:`${outK.map(name).join(", ")} on GPIO${n}: input only, it cannot drive anything.`});
    const puK=keys.filter(k=>need(k)==="inpu");
    if(LC_INONLY.includes(n)&&puK.length) out.push({lv:"warn",n,msg:`${puK.map(name).join(", ")} on GPIO${n}: no internal pull-up here, so add an external one.`});
    const adcK=keys.filter(k=>need(k)==="adc");
    if(adcK.length&&LC_ADC2[n]!==undefined) out.push({lv:"warn",n,msg:`${adcK.map(name).join(", ")} on GPIO${n} (ADC2): fails once Wi-Fi is on. Prefer GPIO32–39.`});
    if(adcK.length&&LC_ADC1[n]===undefined&&LC_ADC2[n]===undefined) out.push({lv:"err",n,msg:`${adcK.map(name).join(", ")} on GPIO${n}: that pin has no ADC.`});
    const sn=(LC.strapNote||{})[n];
    if(LC_STRAP.includes(n)) out.push({lv:sn?.lv||(n===12?"warn":"info"),n,msg:`${L} on GPIO${n}: ${sn?.msg||({12:"must be low at reset or the flash runs at 1.8 V.",2:"strapping pin and on-board LED; keep it low at reset.",15:"a low level at reset hides the boot log.",5:"strapping pin; fine for a signal that idles high.",0:"low at reset means download mode."})[n]}`});
    const solo=keys.filter(k=>need(k)!=="i2c"&&!(LC.shared||[]).includes(k));
    if(solo.length>1) out.push({lv:"err",n,msg:`GPIO${n} is given to ${solo.map(name).join(" and ")}. One pin, one job.`});
  }
  const ord={err:0,warn:1,info:2}; return out.sort((a,b)=>ord[a.lv]-ord[b.lv]||a.n-b.n);
}
/* the board drawing */
const RD_LIBS = {
  "Wire.h":"the I²C library. It lets the ESP32 talk to the sensors on the two-wire bus (SDA and SCL).",
  "SPI.h":"the SPI library: the four-wire bus (SCK, MISO, MOSI, CS) the MicroSD card uses.",
  "SD.h":"the SD-card library: open, write and read files on a FAT32 card.",
  "pins.h":"your pin map. It turns names like PIN_SDA into the GPIO numbers you chose in phase 1.",
  "SparkFunTMP102.h":"SparkFun's TMP102 library. It gives you the TMP102 type and readTempC().",
  "Adafruit_INA219.h":"Adafruit's INA219 library: bus voltage, shunt current and power.",
  "Adafruit_MPU6050.h":"Adafruit's MPU-6050 library: acceleration, rotation and chip temperature.",
  "Adafruit_Sensor.h":"Adafruit's common sensor types, such as sensors_event_t.",
  "MPU9250.h":"the MPU9250 library: acceleration, rotation and the magnetometer.",
  "TinyGPS++.h":"TinyGPS++: turns the GPS module's NMEA sentences into latitude, longitude and satellites.",
  "LoRa.h":"the LoRa radio library for the RFM95W.", "Adafruit_BME280.h":"Adafruit's BME280 library: temperature, pressure and humidity.",
  "ArduCAM.h":"ArduCAM's camera library.", "HardwareSerial.h":"the extra UART ports (Serial1, Serial2).",
};
const RD_CLASS = {TMP102:["TMP102 temperature sensor",0x48], Adafruit_INA219:["INA219 power monitor",0x40], Adafruit_MPU6050:["MPU-6050 motion sensor",0x68], MPU9250:["MPU-9250 motion sensor",0x68],
  Adafruit_BME280:["BME280 environment sensor",0x76], TinyGPSPlus:["GPS parser",null], ArduCAM:["camera",null], HardwareSerial:["extra UART port",null]};
function rdClass(c){ return (LC.rd&&LC.rd.classes&&LC.rd.classes[c])||RD_CLASS[c]; }
const RD_TYPES = {int:"a whole number", long:"a big whole number", "unsigned long":"a big whole number that is never negative", float:"a number with a decimal point", double:"a decimal number",
  byte:"a whole number from 0 to 255", bool:"true or false", boolean:"true or false", char:"one character", String:"a piece of text", File:"an open file on the card",
  uint8_t:"a whole number from 0 to 255", uint16_t:"a whole number from 0 to 65 535", uint32_t:"a big whole number", int16_t:"a whole number", sensors_event_t:"a bundle of sensor readings"};
const RD_KW = new Set("if else for while do switch case return sizeof".split(" "));

function rdStrip(line){ // remove comment; keep strings intact; returns [code, comment]
  let inS=false, q=""; for(let i=0;i<line.length;i++){ const c=line[i];
    if(inS){ if(c==="\\") i++; else if(c===q) inS=false; continue; }
    if(c==='"'||c==="'"){ inS=true; q=c; continue; }
    if(c==="/"&&line[i+1]==="/") return [line.slice(0,i), line.slice(i+2).trim()]; }
  return [line,""]; }
function rdSplit(code){ const out=[]; let d=0, cur="", inS=false, q="";
  for(let i=0;i<code.length;i++){ const c=code[i]; cur+=c;
    if(inS){ if(c==="\\"){ cur+=code[++i]||""; } else if(c===q) inS=false; continue; }
    if(c==='"'||c==="'"){ inS=true; q=c; continue; }
    if(c==="(") d++; else if(c===")") d--; else if(c===";"&&d===0){ out.push(cur.trim()); cur=""; } }
  if(cur.trim()) out.push(cur.trim()); return out.filter(Boolean); }
function rdArgs(s, open){ // s[open]==="(" → [args[], closeIndex]
  const args=[]; let d=0, cur="", inS=false, q="";
  for(let i=open;i<s.length;i++){ const c=s[i];
    if(inS){ cur+=c; if(c==="\\"){ cur+=s[++i]||""; } else if(c===q) inS=false; continue; }
    if(c==='"'||c==="'"){ inS=true; q=c; cur+=c; continue; }
    if(c==="("){ d++; if(d>1) cur+=c; continue; }
    if(c===")"){ d--; if(d===0){ if(cur.trim()) args.push(cur.trim()); return [args,i]; } cur+=c; continue; }
    if(c===","&&d===1){ args.push(cur.trim()); cur=""; continue; } cur+=c; }
  return [args, s.length-1]; }
function rdCalls(code){ const res=[]; const masked=code.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,m=>"\u0001".repeat(m.length));
  const re=/([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)\s*\(/g; let m;
  while((m=re.exec(masked))){ const name=m[1].replace(/\s+/g,""); const open=m.index+m[0].length-1; const [args]=rdArgs(code,open); if(RD_KW.has(name)) continue; res.push({name,args}); }
  return res; }

/* sketch model: functions, objects, constants, variables */
function rdParse(src){
  const lines=src.split("\n"); const M={lines, funcs:{}, objs:{}, consts:{}, vars:{}, owner:[]};
  const defs=LC.consts(); for(const k in defs) M.consts[k]=defs[k];
  let depth=0, cur=null;
  lines.forEach((raw,i)=>{ const [code]=rdStrip(raw);
    if(depth===0){ const f=code.match(/^\s*(?:static\s+)?(void|int|float|bool|boolean|byte|long|String|double|unsigned\s+long)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{?/);
      if(f){ cur={name:f[2], ret:f[1], params:f[3].trim(), start:i, end:i}; M.funcs[f[2]]=cur; }
      const o=code.match(/^\s*([A-Z]\w*)\s+([a-z_]\w*)\s*(?:\(([^)]*)\))?\s*;/); if(o&&!f&&rdClass(o[1])) M.objs[o[2]]=o[1];
      const c=code.match(/^\s*(?:const\s+)?(?:int|byte|float|uint8_t|long)\s+([A-Za-z_]\w*)\s*=\s*([^;]+);/); if(c&&!f){ const v=Number(c[2].trim()); if(!isNaN(v)) M.consts[c[1]]=v; }
      const dm=code.match(/^\s*#define\s+(\w+)\s+(\S+)/); if(dm&&!isNaN(Number(dm[2]))) M.consts[dm[1]]=Number(dm[2]); }
    const v=code.match(/^\s*(?:const\s+)?(unsigned\s+long|int|long|float|double|byte|bool|boolean|char|String|File|uint8_t|uint16_t|uint32_t|int16_t|sensors_event_t)\s+([^=;(]+?)\s*(=|;)/);
    if(v) v[2].split(",").forEach(n=>{ const nm=n.replace(/[&*\s]/g,"").replace(/\[.*$/,""); if(nm) M.vars[nm]=v[1].replace(/\s+/g," "); });
    M.owner[i]=cur?cur.name:null;
    for(const ch of code.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,"")){ if(ch==="{") depth++; else if(ch==="}"){ depth--; if(depth===0&&cur){ cur.end=i; cur=null; } } }
  });
  // parameters are variables too
  for(const f of Object.values(M.funcs)) f.params.split(",").forEach(p=>{ const m=p.trim().match(/^(?:const\s+)?(\w+(?:\s+\w+)?)\s+[&*]?(\w+)$/); if(m) M.vars[m[2]]=m[1]; });
  return M;
}
function rdVal(e,M){ e=String(e).trim(); if(M.consts[e]!==undefined){ const v=M.consts[e]; return /^PIN_|Pin$|pin|^motor|^ldr/i.test(e)&&v>=0?`GPIO${v} (${e})`:`${e} = ${v}`; }
  if(/^\d+$/.test(e)) return e; return e; }
function rdPin(e,M){ e=String(e).trim(); const v=M.consts[e]!==undefined?M.consts[e]:(/^\d+$/.test(e)?+e:null); return v===null?`the pin in ${e}`:v<0?`${e} (not connected)`:`GPIO${v}${M.consts[e]!==undefined?` (${e})`:""}`; }
function rdWhat(e,M){ e=String(e).trim(); if(/^".*"$/.test(e)) return `the text “${e.slice(1,-1)}”`; if(/^'.*'$/.test(e)) return `the character ${e}`;
  if(e==="") return "nothing"; if(/^-?\d+(\.\d+)?$/.test(e)) return `the number ${e}`;
  const t=rdTern(e); if(t) return `${rdWhat(t[1],M)} when ${rdCond(t[0],M)}, otherwise ${rdWhat(t[2],M)}`;
  const c=rdCalls(e); if(c.length===1&&e.startsWith(c[0].name)) return `the result of ${c[0].name}()`;
  if(M.vars[e]) return `the value of ${e}`; return `the value of ${e}`; }
function rdTern(e){ const mk=e.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,x=>"\u0001".repeat(x.length)); const q=mk.indexOf("?"); if(q<0) return null; const c=mk.indexOf(":",q); if(c<0) return null; return [e.slice(0,q).trim(), e.slice(q+1,c).trim(), e.slice(c+1).trim()]; }
function rdMs(e,M){ const v=M.consts[e]!==undefined?M.consts[e]:Number(e); if(isNaN(v)) return `${e} milliseconds`; return v>=1000?`${v} ms (${+(v/1000).toFixed(2)} s)`:`${v} ms`; }

function rdCall(c,M){ const n=c.name, a=c.args; const parts=n.split("."); const obj=parts.length>1?parts[0]:null, fn=parts[parts.length-1]; const cls=obj?M.objs[obj]:null;
  const ext=LC.rd&&LC.rd.calls&&(LC.rd.calls[n]||(cls&&LC.rd.calls[cls+"."+fn])); if(ext&&!M.funcs[n]){ const r=ext(a,M); if(r) return r; }
  if(M.funcs[n]){ const f=M.funcs[n]; return `Runs your own function ${n}()${a.length?` with ${a.join(", ")}`:""} (lines ${f.start+1}–${f.end+1}).`; }
  switch(n){
    case "Serial.begin": return `Opens the USB serial port at ${a[0]} baud. The Serial Monitor must use the same speed or you get garbage.`;
    case "Serial.println": return a.length?`Prints ${rdWhat(a[0],M)}${a[1]==="HEX"?" in hexadecimal":""} to the Serial Monitor, then starts a new line.`:"Prints an empty line.";
    case "Serial.print": return `Prints ${rdWhat(a[0],M)}${a[1]==="HEX"?" in hexadecimal":""} and stays on the same line.`;
    case "Serial.printf": return "Prints formatted text: each % in the pattern is replaced by the next value.";
    case "Serial.available": return "Counts the characters you typed in the Serial Monitor that are waiting to be read. 0 means nothing new.";
    case "Serial.readStringUntil": return `Reads the waiting text up to ${a[0]==="'\\n'"?"the end of the line (Enter)":a[0]}. If no end arrives it gives up after 1 s.`;
    case "Serial.read": return "Takes one waiting character, or −1 if there is none.";
    case "delay": return `Waits ${rdMs(a[0],M)}. The board does nothing else meanwhile.`;
    case "millis": return "Milliseconds since the board started. It keeps counting while the sketch runs.";
    case "Wire.begin": return a.length>=2?`Starts I²C with SDA on ${rdPin(a[0],M)} and SCL on ${rdPin(a[1],M)}.`:"Starts I²C on the default pins, GPIO21 (SDA) and GPIO22 (SCL).";
    case "Wire.beginTransmission": return `Starts a message to the I²C address in ${a[0]}. Nothing is sent yet.`;
    case "Wire.endTransmission": return "Sends the message. It returns 0 when a device answered with an acknowledge (ACK), or an error number when nobody did.";
    case "SD.begin": return `Starts the MicroSD card over SPI, with chip select on ${a.length?rdPin(a[0],M):"GPIO5 (the default SS)"}. Gives true if a FAT32 card answered.`;
    case "SD.open": return `Opens the file ${a[0]} ${/WRITE|APPEND/.test(a[1]||"")?(/APPEND/.test(a[1])?"to add lines at the end":"for writing (on the ESP32, FILE_WRITE starts it fresh)"):"for reading"}. It is false-y if that failed.`;
    case "pinMode": return `Makes ${rdPin(a[0],M)} ${a[1]==="OUTPUT"?"an output, so the sketch can set it HIGH or LOW":a[1]==="INPUT_PULLUP"?"an input with the internal pull-up on":"an input"}.`;
    case "digitalWrite": { const v=a[1]||""; const tn=v.match(/^(.+?)\s*\?\s*(HIGH|LOW)\s*:\s*(HIGH|LOW)$/); const lv=v==="HIGH"?"HIGH (3.3 V)":v==="LOW"?"LOW (0 V)":tn?`${tn[2]} when ${tn[1].trim()}, otherwise ${tn[3]}`:`HIGH or LOW, from ${v}`; return `Sets ${rdPin(a[0],M)} ${lv}.`; }
    case "digitalRead": return `Reads ${rdPin(a[0],M)}: HIGH or LOW.`;
    case "analogRead": return `Measures the voltage on ${rdPin(a[0],M)} as a number from 0 (0 V) to 4095 (about 3.3 V).`;
    case "analogWrite": return `Sends a PWM signal on ${rdPin(a[0],M)}: ${a[1]} out of 255 of the time high.`;
    case "map": return "Rescales a number from one range to another.";
    case "constrain": return "Keeps a number between a lowest and a highest value.";
  }
  if(cls&&fn==="begin"&&rdClass(cls)){ const [what,addr]=rdClass(cls); return `Looks for the ${what} on the bus${addr?` at address 0x${addr.toString(16)}`:""}. Gives true if it answered.`; }
  if(cls==="MPU9250"&&fn==="setup") return `Starts the MPU-9250 at address ${a[0]||"0x68"}. Gives true if it answered.`;
  const M_ = {readTempC:"Reads the temperature in °C.", readTempF:"Reads the temperature in °F.", getBusVoltage_V:"Reads the bus voltage in volts (the load side of the shunt).", getShuntVoltage_mV:"Reads the tiny voltage across the shunt, in mV.",
    getCurrent_mA:"Reads the current through the shunt, in mA. It reads 0 if the shunt is not in the power path.", getPower_mW:"Reads the power in mW.",
    getEvent:"Fills a, g and temp with acceleration (m/s²), rotation (rad/s) and temperature in one read.", update:"Fetches a fresh set of readings. Gives true when new data arrived.",
    getAccX:"Acceleration along X, in g.", getAccY:"Acceleration along Y, in g.", getAccZ:"Acceleration along Z, in g.",
    println:obj&&M.vars[obj]==="File"?"Writes a line of text into the file.":null, print:obj&&M.vars[obj]==="File"?"Writes text into the file.":null, close:"Closes the file. Only now is the data safely on the card.",
    trim:"Removes spaces and the invisible line-ending characters around the text.", startsWith:`Checks whether the text begins with ${a[0]}.`, substring:`Takes the part of the text from position ${a[0]}${a[1]?` to ${a[1]}`:" to the end"} (the first character is 0).`,
    length:"How many characters the text has.", toInt:"Turns text like \"42\" into the number 42.", equals:`Checks whether the text is exactly ${a[0]}.`, indexOf:`Finds where ${a[0]} appears in the text (−1 if it does not).`};
  if(M_[fn]) return M_[fn];
  return `Calls ${n}()${a.length?` with ${a.join(", ")}`:""}.`;
}
/* one line → {say, more[], kind} or null */
function rdExplain(i,M){
  const raw=M.lines[i]; const [code,comment]=rdStrip(raw); const t=code.trim();
  if(!t&&!comment) return null;
  if(!t) return {kind:"comment", say:`A comment. The compiler skips it; it is a note for people: “${comment}”.`};
  if(/^[{}]+;?$/.test(t)){ const own=M.owner[i]; const f=own&&M.funcs[own]; return f&&f.end===i?{kind:"end", say:`The end of ${own}(). ${own==="loop"?"After this line, loop() starts again from the top.":own==="setup"?"setup() is done; loop() starts next.":"The sketch goes back to where it was called."}`}:{kind:"end", say:"Closes the block opened above."}; }
  let m;
  if((m=t.match(/^#\s*include\s*[<"]([^>"]+)[>"]/))) return {kind:"include", say:`Brings in ${(LC.rd&&LC.rd.libs&&LC.rd.libs[m[1]])||RD_LIBS[m[1]]||`the ${m[1]} library.`}`};
  if((m=t.match(/^#\s*define\s+(\w+)\s+(.+)$/))) return {kind:"define", say:`Gives the name ${m[1]} to ${m[2]}. Before compiling, every ${m[1]} is replaced by ${m[2]}.`};
  const f=Object.values(M.funcs).find(x=>x.start===i);
  if(f){ if(f.name==="setup") return {kind:"func", say:"Starts setup(). It runs once, right after power-on or a reset."};
    if(f.name==="loop") return {kind:"func", say:"Starts loop(). It runs again and again, forever, after setup()."};
    return {kind:"func", say:`Defines your own function ${f.name}()${f.params?`. Each call passes in ${f.params}`:""}. It runs only when something calls it.`}; }
  const bits=[]; let rest=t;
  if((m=rest.match(/^\}?\s*else\s+if\s*\((.*)\)\s*\{?\s*(.*)$/))){ bits.push(`Otherwise, if ${rdCond(m[1],M)}:`); rest=m[2]; }
  else if((m=rest.match(/^\}?\s*else\s*\{?\s*(.*)$/))){ bits.push("Otherwise (none of the conditions above were true):"); rest=m[1]; }
  else if((m=rest.match(/^if\s*\((.*)\)\s*\{?\s*(.*)$/))){ const [args,close]=rdArgs(rest,rest.indexOf("(")); const cond=args.join(", "); bits.push(`If ${rdCond(cond,M)}, run what follows.`); rest=rest.slice(close+1).replace(/^\s*\{/,"").trim(); }
  else if((m=rest.match(/^for\s*\((.*)\)\s*\{?$/))){ const [a,b,c]=m[1].split(";").map(x=>x.trim()); const v=(a.match(/(\w+)\s*=/)||[])[1]||"i";
    const lo=(a.match(/=\s*(.+)$/)||[])[1], hi=(b.match(/<=?\s*(.+)$/)||[])[1];
    return {kind:"for", say:`A for loop: ${v} starts at ${lo}, the block repeats while ${b}${hi&&/^\d+$/.test(hi)&&/^\d+$/.test(lo||"")?` (that is ${(+hi)-(+lo)+(b.includes("<=")?1:0)} times)`:""}, and ${c==="v++"||/\+\+/.test(c)?`${v} goes up by one`:c} after each pass.`}; }
  else if((m=rest.match(/^while\s*\((.*)\)\s*\{?$/))) return {kind:"while", say:`Repeats the block while ${rdCond(m[1],M)}.`};
  if(!rest) return {kind:"ctl", say:bits.join(" ")};
  const stmts=rdSplit(rest);
  for(const s of stmts){ const e=rdStmt(s.replace(/;$/,"").replace(/\}\s*$/,"").trim(),M); if(e) bits.push(e); }
  if(comment) bits.push(`The comment says: “${comment}”.`);
  return {kind:"stmt", say:bits.join(" ")};
}
function rdCond(c,M){ c=c.trim(); let m;
  if((m=c.match(/^!\s*(\w+)$/))&&M.vars[m[1]]) return `${m[1]} is false (the ! means “not”)`;
  if((m=c.match(/^!\s*(.+)$/))) return `${rdCallShort(m[1],M)} did not work (the ! means “not”)`;
  if((m=c.match(/^(\w+)\s*==\s*(\w+)$/))) return `${m[1]} is ${m[2]}`;
  if((m=c.match(/^(.+?)\s*==\s*0$/))) return `${rdCallShort(m[1],M)} gave 0`;
  if((m=c.match(/^(\w+)\s*==\s*"(.*)"$/))) return `${m[1]} is exactly “${m[2]}”`;
  if((m=c.match(/^(\w+)\.startsWith\("(.*)"\)$/))) return `${m[1]} begins with “${m[2]}”`;
  if((m=c.match(/^(.+?)\s*>\s*0$/))) return `${rdCallShort(m[1],M)} is more than 0`;
  if(/^\w+$/.test(c)) return M.vars[c]==="File"?`${c} opened correctly`:`${c} is true`;
  return c.replace(/&&/g," and ").replace(/\|\|/g," or "); }
function rdCallShort(e,M){ const c=rdCalls(e); return c.length&&e.trim().startsWith(c[0].name)?`${c[0].name}()`:e.trim(); }
function rdStmt(s,M){ if(!s) return ""; let m;
  if(/^return\b/.test(s)) return s==="return"?"Leaves the function right here.":`Leaves the function and hands back ${s.slice(6).trim()}.`;
  if(/^(break|continue)$/.test(s)) return s==="break"?"Jumps out of the loop.":"Skips to the next pass of the loop.";
  if((m=s.match(/^([A-Z]\w*)\s+([a-z_]\w*)\s*(\(.*\))?$/))&&rdClass(m[1])) return `Creates ${m[2]}, the ${rdClass(m[1])[0]} object from the library. You use it with a dot: ${m[2]}.begin(), and so on.`;
  if((m=s.match(/^(?:const\s+)?(unsigned\s+long|int|long|float|double|byte|bool|boolean|char|String|File|uint8_t|uint16_t|uint32_t|int16_t|sensors_event_t)\s+(.+)$/))){
    const type=m[1].replace(/\s+/g," "); const kind=RD_TYPES[type]||type; const isConst=/^const\b/.test(s);
    const decl=m[2]; const eq=decl.indexOf("="); const names=(eq<0?decl:decl.slice(0,eq)).split(",").map(x=>x.replace(/[&*\s]/g,"")).filter(Boolean);
    if(eq<0) return `Makes ${names.length>1?"boxes":"a box"} called ${names.join(", ")} for ${kind}.${type==="sensors_event_t"?" The library fills them in later.":""}`;
    const rhs=decl.slice(eq+1).trim(); const call=rdCalls(rhs)[0];
    const whole=call&&rhs.startsWith(call.name)&&/\)$/.test(rhs)&&rdArgs(rhs,rhs.indexOf("("))[1]===rhs.length-1;
    if(whole&&!M.funcs[call.name]) return `${rdCall(call,M)} The answer is kept in ${names[0]}, ${kind}.`;
    return `${isConst?"A constant":"A variable"} ${names[0]}: ${kind}, set to ${rhs}.${call&&!M.funcs[call.name]?` ${call.name}(): ${rdCall(call,M)}`:""}`; }
  if((m=s.match(/^(\w+)\s*(\+\+|--)$/))) return `Adds ${m[2]==="++"?"one to":"minus one to"} ${m[1]}.`;
  if((m=s.match(/^(\w+)\s*([+\-*/]?=)\s*(.+)$/))&&!s.includes("==")){ const call=rdCalls(m[3])[0];
    if(m[2]==="=") return call&&m[3].startsWith(call.name)?`${rdCall(call,M).replace(/\.$/,"")}, and stores the answer in ${m[1]}.`:`Stores ${m[3]} in ${m[1]}.`;
    return `Changes ${m[1]} by ${m[2][0]} ${m[3]}.`; }
  const calls=rdCalls(s); if(!calls.length) return s;
  // explain the outermost call; mention the inner one if it matters
  const outer=calls[0]; let say=rdCall(outer,M); const inner=calls.slice(1).filter(c=>!outer.args.includes(c.name)).find(c=>!M.funcs[c.name]);
  if(inner&&outer.name.startsWith("Serial.print")) say=say.replace(/the result of [\w.]+\(\)/,`the result of ${inner.name}()`)+` ${inner.name}(): ${rdCall(inner,M)}`;
  return say.replace(/\.\.$/,"."); }

/* ---------- phrasebook: three new C++ words per sketch ---------- */
const RD_WORDS = [
  {w:"void setup()", re:/void\s+setup\s*\(/, d:"Runs once, right after power-on or reset. Start things here."},
  {w:"void loop()", re:/void\s+loop\s*\(/, d:"Runs again and again, forever, after setup() finishes."},
  {w:"Serial.println()", re:/Serial\.println\s*\(/, d:"Prints to the Serial Monitor and moves to a new line. Serial.print() stays on the same line."},
  {w:"Serial.begin()", re:/Serial\.begin\s*\(/, d:"Opens the USB serial port at a speed (baud). The monitor must match it."},
  {w:"delay()", re:/\bdelay\s*\(/, d:"Waits a number of milliseconds. 1000 ms is one second."},
  {w:"#include", re:/#\s*include/, d:"Brings a library into your sketch: code someone else wrote, with new words you can use."},
  {w:"Wire.begin()", re:/Wire\.begin\s*\(/, d:"Starts the I²C bus on two pins: SDA (data) and SCL (clock)."},
  {w:"for (start; while; step)", re:/\bfor\s*\(/, d:"Repeats a block. The three parts say where to start, when to keep going, and how to step."},
  {w:"if (…)", re:/\bif\s*\(/, d:"Runs the block only when the condition in brackets is true."},
  {w:"byte", re:/\bbyte\b/, d:"A whole number from 0 to 255: exactly one byte of memory. Big enough for an I²C address."},
  {w:"HEX", re:/\bHEX\b/, d:"Prints a number in base 16, the way chips write addresses: 72 becomes 48, shown as 0x48."},
  {w:"== (is equal?)", re:/==/, d:"Asks a question: are these two the same? One = stores a value; two == compare."},
  {w:"an object", re:/^\s*(TMP102|Adafruit_\w+|MPU9250|TinyGPSPlus|ArduCAM)\s+\w+\s*;/m, d:"A named copy of a library's device, like TMP102 sensor0; Then you call its functions with a dot: sensor0.readTempC()."},
  {w:"! (not)", re:/!\s*[\w(]/, d:"Flips true and false. if (!sensor0.begin()) reads “if the sensor did not start”."},
  {w:"float", re:/\bfloat\b/, d:"A number with a decimal point, like 24.56. Sensor readings are usually float."},
  {w:"// comment", re:/\/\//, d:"Everything after // on a line is a note for people. The compiler ignores it."},
  {w:"const", re:/\bconst\b/, d:"Marks a value that never changes after it is set, like a pin number."},
  {w:"int", re:/\bint\b/, d:"A whole number, positive or negative. analogRead() gives you one."},
  {w:"File", re:/\bFile\b/, d:"An open file on the SD card. Write to it, then close() it."},
  {w:"return", re:/\breturn\b/, d:"Leaves the function right now. In setup(), the rest of setup() is skipped."},
  {w:"PIN_ names", re:/PIN_\w+/, d:"Names for your pins from pins.h. The code stays the same when your wiring changes."},
  {w:"analogRead()", re:/analogRead\s*\(/, d:"Measures a voltage as 0–4095. On the ESP32, 4095 is about 3.3 V."},
  {w:"sensors_event_t", re:/sensors_event_t/, d:"A bundle that holds one set of readings: a.acceleration.x, .y, .z and more."},
  {w:"& (address of)", re:/&\s*[a-z]\w*\s*[,)]/, d:"&a hands a function the place where a lives, so it can fill a in for you."},
  {w:"pinMode()", re:/pinMode\s*\(/, d:"Decides if a pin listens (INPUT) or drives (OUTPUT). Do it once in setup()."},
  {w:"digitalWrite()", re:/digitalWrite\s*\(/, d:"Drives an output pin HIGH (3.3 V) or LOW (0 V)."},
  {w:"HIGH / LOW", re:/\b(HIGH|LOW)\b/, d:"The two levels of a digital pin: 3.3 V and 0 V on the ESP32."},
  {w:"function parameters", re:/void\s+(?!setup|loop)\w+\s*\(\s*\w+\s+\w+/, d:"Your own function can take values in brackets. Each call can pass different ones."},
  {w:"? : (pick one)", re:/\?[^:;]+:/, d:"cond ? a : b gives a when cond is true, b when it is false. A one-line if."},
  {w:"String", re:/\bString\b/, d:"A piece of text that can grow, with handy tools like trim() and startsWith()."},
  {w:"Serial.available()", re:/Serial\.available\s*\(/, d:"How many typed characters are waiting. Check it before reading."},
  {w:"readStringUntil()", re:/readStringUntil\s*\(/, d:"Reads typed text up to a stop character, usually '\\n' (Enter)."},
  {w:"else if", re:/else\s+if/, d:"Checks the next condition only if the ones before were false. Builds a menu of choices."},
  {w:"++", re:/\+\+/, d:"Adds one. found++ is short for found = found + 1."},
  {w:"millis()", re:/millis\s*\(/, d:"Milliseconds since the board started. Good for timing without stopping."},
  {w:"bool", re:/\bbool\b/, d:"true or false, nothing else."},
];
function rdWordList(){ return RD_WORDS.concat((LC.rd&&LC.rd.words)||[]); }
function rdWordsIn(src){ return rdWordList().filter(w=>w.re.test(src)); }
function rdPhrasebook(lid){ const L=LC.lessons(); const idx=Math.max(0,L.findIndex(l=>l.id===lid)); const seen=new Set();
  for(let i=0;i<idx;i++) rdWordsIn(LC.starter(L[i])).forEach(w=>seen.add(w.w));
  const here=rdWordsIn(LC.starter(L[idx]||LC.lesson())); const fresh=here.filter(w=>!seen.has(w.w));
  return {now:fresh.slice(0,3), later:fresh.slice(3), known:here.filter(w=>seen.has(w.w))}; }

/* ---------- tour: a few lines per stop, guess first ---------- */
function rdTour(M){
  const stops=[]; const L=M.lines; const n=L.length; let i=0;
  const sig=k=>{ const t=rdStrip(L[k])[0].trim(); return t&&!/^[{}]+;?$/.test(t); };
  while(i<n){ if(!sig(i)){ i++; continue; }
    const t=rdStrip(L[i])[0].trim();
    if(/^#/.test(t)){ const s=i; while(i<n&&(/^\s*#/.test(L[i])||!L[i].trim())) i++; let e=i-1; while(e>s&&!L[e].trim()) e--; stops.push({s,e,title:"Libraries and pins.h"}); continue; }
    const f=Object.values(M.funcs).find(x=>x.start===i);
    if(f){ const s=i; i++; let k=0; while(i<n&&M.owner[i]===f.name&&f.end!==i&&k<2){ if(sig(i)) k++; i++; } let e=i-1; while(e>s&&!sig(e)) e--; stops.push({s,e,title:`${f.name}()${f.name==="setup"?": once, at power-on":f.name==="loop"?": again and again":": your own function"}`}); if(f.end===i) i++; continue; }
    if(!M.owner[i]){ const s=i; while(i<n&&!M.owner[i]&&!Object.values(M.funcs).some(x=>x.start===i)&&!/^\s*#/.test(L[i])) i++; let e=i-1; while(e>s&&!sig(e)) e--; stops.push({s,e,title:"Before setup(): names the whole sketch can use"}); continue; }
    const own=M.owner[i]; const s=i; let k=0; while(i<n&&M.owner[i]===own&&M.funcs[own].end!==i&&k<3){ if(sig(i)) k++; i++; if(k>=3) break; }
    let e=i-1; while(e>s&&!sig(e)) e--; stops.push({s,e,title:`Inside ${own}()`});
    if(M.funcs[own]&&M.funcs[own].end===i) i++;
  }
  return stops; }
function rdQuiz(stop,M,stops){ // guess-first: the stop's key line vs two other explanations
  let key=stop.s; for(let k=stop.s;k<=stop.e;k++){ const x=rdExplain(k,M); if(x&&x.kind==="stmt"){ key=k; break; } }
  const right=rdExplain(key,M); if(!right||right.kind==="comment") return null;
  const pool=[]; for(const st of stops){ if(st===stop) continue; for(let k=st.s;k<=st.e;k++){ const x=rdExplain(k,M); if(x&&x.kind!=="comment"&&x.kind!=="end"&&x.say!==right.say&&!pool.includes(x.say)) pool.push(x.say); } }
  if(pool.length<2) return null; const pick=(a,seed)=>a[(seed*7+3)%a.length];
  const opts=[right.say, pick(pool,key), pick(pool.filter(p=>p!==pick(pool,key)),key+5)]; const order=[0,1,2].sort((a,b)=>((a*5+key)%3)-((b*5+key)%3));
  return {line:key, opts:order.map(o=>opts[o]), ans:order.indexOf(0)}; }

/* ---------- story: follow setup() and loop() in the order the chip runs them ---------- */
function rdStory(M){
  const out=[]; const loopMs=[];
  const body=(f,depth,stack)=>{ const items=[];
    for(let k=f.start+1;k<f.end;k++){ const x=rdExplain(k,M); if(!x||x.kind==="comment"||x.kind==="end") continue;
      const code=rdStrip(M.lines[k])[0].trim(); const ind=(M.lines[k].match(/^\s*/)[0].length-2)/2;
      const calls=rdCalls(code).filter(c=>M.funcs[c.name]&&!stack.includes(c.name));
      if(f.name==="loop"&&ind<=1){ const d=code.match(/^delay\s*\(\s*(\w+)\s*\)/); if(d){ const v=M.consts[d[1]]!==undefined?M.consts[d[1]]:+d[1]; if(!isNaN(v)) loopMs.push(v); } }
      items.push({k, code, say:x.say, ind:Math.max(0,ind), sub:depth<3?calls.map(c=>({name:c.name, items:body(M.funcs[c.name],depth+1,[...stack,c.name])})):[]}); }
    return items; };
  if(M.funcs.setup) out.push({title:"Power on → setup() runs once", items:body(M.funcs.setup,0,["setup"])});
  if(M.funcs.loop) out.push({title:"Then loop() runs forever", items:body(M.funcs.loop,0,["loop"])});
  const ms=loopMs.reduce((a,b)=>a+b,0); return {parts:out, loopMs:ms}; }

/* ---------- UI ---------- */
const LC_WCOL = {red:"#e5484d",black:"#30343c",blue:"#3b82f6",yellow:"#f5c518",green:"#22c55e",white:"#e3e6ec",orange:"#f08a4b",purple:"#a687d2"};
const LC_WWORD = {red:"Red",black:"Black",blue:"Blue",yellow:"Yellow",green:"Green",white:"White",orange:"Orange",purple:"Purple"};
const LC_WHERE = {bench:"Bench",terminal:"Terminal",serial:"Serial",hands:"Hands",sim:"Simulator"};
/* the standard compile → upload → monitor steps, with the platform's own wording for its bench */
function lcStdCommands(o){ const sk=o.sk, port=o.port||"COM4", fqbn=o.fqbn||"esp32:esp32:esp32"; const C=[];
  for(const lib of o.libs||[]) C.push({w:"terminal", cmd:`arduino-cli lib install "${lib}"`, does:`Installs the ${lib} library and what it depends on. In the Arduino IDE: Library Manager.`, see:`Installed ${lib}@…`, fix:"“not found”: check the spelling, it must match the Library Manager name."});
  for(const f of o.files||[]) C.push({w:"hands", cmd:`Save ${f.name} next to ${sk}.ino`, does:f.does, see:`The folder ${sk}/ holds ${sk}.ino and ${f.name}.`, fix:`“${f.name}: No such file”: the file is in the wrong folder.`, act:f.act, actLabel:f.actLabel});
  C.push({w:"bench", act:"verify", actLabel:"Verify", cmd:"Verify (Ctrl+R)", does:o.verifyDoes||"Compiles the sketch without touching the board.", see:"“Sketch uses … bytes” in the console.", fix:"A red error with a line number: that line is marked in the editor. Fix the first error first."},
   {w:"terminal", cmd:`arduino-cli compile --fqbn ${fqbn} ${sk}`, does:"The same compile on your own computer. The sketch folder must have the same name as the .ino.", see:"Sketch uses … bytes (…%) of program storage space.", fix:"“No such file or directory” after #include: install the library above."},
   {w:"bench", act:"upload", actLabel:"Upload", cmd:"Upload  →  (Ctrl+U)", does:o.uploadDoes||"Flashes the virtual board and starts the sketch.", see:o.uploadSee||"Output in the Serial Monitor.", fix:o.uploadFix||"An error before it runs: read the console, it says what is missing."},
   {w:"terminal", cmd:`arduino-cli upload -p ${port} --fqbn ${fqbn} ${sk}`, does:"Flashes the real board through its USB bridge. Use your port name (Linux: /dev/ttyUSB0, macOS: /dev/cu.usbserial-…).", see:"Writing at 0x00010000... (100 %) and Hard resetting via RTS pin.", fix:"“Failed to connect… waiting for packet header”: hold BOOT on the DevKit while it says Connecting…, then let go."},
   {w:"terminal", cmd:`arduino-cli monitor -p ${port} --config baudrate=115200`, does:"Opens a serial monitor at the sketch's speed. Ctrl+C closes it so the next upload can use the port.", see:o.see||"The sketch's output.", fix:"Garbled characters: the baud rate does not match Serial.begin()."});
  return C; }
/* wiring rows for pin-map keys, from LC.role: key → [from, signal, colour] */
function lcWireRows(keys){ const pm=LC.pins(); const chk=lcCheck(); const rows=[];
  for(const k of keys){ const r=LC.role[k]; if(!r) continue; const n=pm[k]; const ok=n!==undefined&&n!==null&&n>=0; const f=ok?chk.filter(c=>c.n===n&&c.lv!=="info"):[];
    rows.push({sig:r[1], from:r[0], to:ok?`GPIO${n}`:"not connected", col:r[2], note:f.length?f.map(x=>x.msg).join(" "):(ok&&LC_STRAP.includes(n)?"Strapping pin: see the Pin atlas":(r[3]||"")), lv:f.length?f[0].lv:""}); }
  return rows; }

export { LC_DOCS, LC_LEFT, LC_RIGHT, LC_ADC1, LC_ADC2, LC_TOUCH, LC_RTC, LC_INONLY, LC_STRAP, lcExists, LC_EXTRA, LC_POWER, LC_BASE_GOTCHAS, lcGotchas, lcDoc, lcUses, lcFacts, lcPinClass, lcCheck,
  rdParse, rdExplain, rdTour, rdQuiz, rdStory, rdPhrasebook, rdWordsIn, LC_WCOL, LC_WWORD, LC_WHERE, lcStdCommands, lcWireRows };
