/* The Arduino C++ subset → JavaScript translator (ported from cpp.js, unchanged logic). transpile(src) → { js, size }. */
/* eslint-disable */
/* ================= Phase 3 · Arduino C++ subset → JS =================
   Supports what the MPKit bring-up sketches need: globals, functions, for/while/do/if/switch,
   arrays, #define, casts, & args, Serial/Wire/SD/SPI, SparkFun TMP102, Adafruit INA219 & MPU6050. */
const CPP_TYPES = new Set("void int long float double byte bool boolean char short unsigned signed const static volatile uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t size_t String word File auto IRAM_ATTR".split(" "));
const CPP_INTS = new Set("int long byte short unsigned signed uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t size_t word".split(" "));
const CPP_CLASSES = {TMP102:"TMP102", Adafruit_INA219:"Adafruit_INA219", Adafruit_MPU6050:"Adafruit_MPU6050", sensors_event_t:"ev", HardwareSerial:"HardwareSerial", TinyGPSPlus:"TinyGPSPlus", Adafruit_BME280:"Adafruit_BME280", ArduCAM:"ArduCAM", MPU9250:"MPU9250"};
const JS_KEYWORDS = new Set("if else for while do return break continue switch case default true false new function let const typeof null undefined this".split(" "));
const FLOAT_METHODS = new Set("readTempC readTempF getBusVoltage_V getCurrent_mA getShuntVoltage_mV getPower_mW acceleration gyro temperature lat lng readTemperature readPressure readHumidity readAltitude meters getAccX getAccY getAccZ getGyroX getGyroY getGyroZ getMagX getMagY getMagZ getTemperature getRoll getPitch getYaw".split(" "));

function cppTokenize(src){
  const T=[]; let i=0, line=1; const n=src.length;
  const push=(t,v)=>{ T.push({t,v,line}); };
  while(i<n){ const c=src[i];
    if(c==="\n"){ push("nl","\n"); line++; i++; continue; }
    if(/\s/.test(c)){ let j=i; while(j<n&&/[ \t\r]/.test(src[j])) j++; push("ws",src.slice(i,j)); i=j; continue; }
    if(c==="/"&&src[i+1]==="/"){ while(i<n&&src[i]!=="\n") i++; continue; }
    if(c==="/"&&src[i+1]==="*"){ i+=2; while(i<n&&!(src[i]==="*"&&src[i+1]==="/")){ if(src[i]==="\n"){ push("nl","\n"); line++; } i++; } i+=2; continue; }
    if(c==='"'){ let j=i+1; while(j<n&&src[j]!=='"'){ if(src[j]==="\\") j++; if(src[j]==="\n") break; j++; } push("str",src.slice(i,j+1)); i=j+1; continue; }
    if(c==="'"){ let j=i+1; while(j<n&&src[j]!=="'"){ if(src[j]==="\\") j++; j++; } push("chr",src.slice(i,j+1)); i=j+1; continue; }
    if(/[0-9]/.test(c)||(c==="."&&/[0-9]/.test(src[i+1]))){ let m=src.slice(i).match(/^(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]*\.?[0-9]+([eE][-+]?[0-9]+)?)[uUlLfF]*/); push("num",m[0]); i+=m[0].length; continue; }
    if(/[A-Za-z_]/.test(c)){ let m=src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/); push("id",m[0]); i+=m[0].length; continue; }
    const three=src.substr(i,3), two=src.substr(i,2);
    if(["<<=",">>="].includes(three)){ push("p",three); i+=3; continue; }
    if(["==","!=","<=",">=","&&","||","++","--","+=","-=","*=","/=","%=","->","<<",">>","::","&=","|="].includes(two)){ push("p",two); i+=2; continue; }
    push("p",c); i++;
  }
  return T;
}

class CompileError extends Error{ constructor(msg,line){ super(msg); this.line=line; } }

function transpile(src, defines){
  const includes=[]; const lines=src.split("\n");
  const pre = lines.map((ln,idx)=>{
    const m=ln.match(/^\s*#\s*(\w+)\s*(.*)$/); if(!m) return ln;
    if(m[1]==="include"){ const f=(m[2].match(/[<"]([^>"]+)[>"]/)||[])[1]; if(!f) throw new CompileError("#include expects \"FILENAME\" or <FILENAME>",idx+1); includes.push(f); return ""; }
    if(m[1]==="define"){ const d=m[2].match(/^(\w+)\s*(.*)$/); if(!d) throw new CompileError("macro names must be identifiers",idx+1); return `const ${d[1]} = ${d[2].replace(/\/\/.*$/,"").trim()||"1"};`; }
    return "";
  });
  let code = pre.join("\n");
  if(includes.includes("pins.h")) code = Object.entries(defines).map(([k,v])=>`const ${k} = ${v};`).join(" ") + " " + code;
  const T = cppTokenize(code);
  const sig=[]; T.forEach((t,i)=>{ if(t.t!=="ws"&&t.t!=="nl") sig.push(i); });
  const S=k=>T[sig[k]]; // k-th significant token
  const out={}; const cur=k=>out[sig[k]]!==undefined?out[sig[k]]:S(k).v; const set=(k,v)=>{ out[sig[k]]=v; }; const app=(k,x)=>{ out[sig[k]]=cur(k)+x; }; const prep=(k,x)=>{ out[sig[k]]=x+cur(k); };
  const declared=new Set(), intVars=new Set(), floatVars=new Set(), floatFuncs=new Set(), funcs=new Set();
  let depth=0;
  const matchClose=(k)=>{ const open=S(k).v, close={"(":")","[":"]","{":"}"}[open]; let d=0; for(let j=k;j<sig.length;j++){ const v=S(j).v; if(S(j).t!=="p") continue; if(v===open) d++; else if(v===close){ d--; if(d===0) return j; } } throw new CompileError(`expected '${close}'`, S(k).line); };
  const stmtEnd=(k)=>{ let d=0; for(let j=k;j<sig.length;j++){ const t=S(j); if(t.t!=="p") continue; if("([{".includes(t.v)) d++; else if(")]}".includes(t.v)){ if(d===0) return j; d--; } else if((t.v===";"||t.v===",")&&d===0) return j; } throw new CompileError("expected ';' at end of declaration", S(k).line); };
  const prevV=k=>k>0?S(k-1).v:null;
  for(let k=0;k<sig.length;k++){
    const t=S(k);
    if(t.t==="p"){ if(t.v==="{") depth++; else if(t.v==="}") depth--; if(t.v==="->"||t.v==="::") set(k,".");
      if(t.v==="&" && (prevV(k)==="("||prevV(k)===",") && S(k+1)?.t==="id") set(k,"");
      // casts
      if(t.v==="(" && S(k+1)?.t==="id" && CPP_TYPES.has(S(k+1).v)){ let j=k+1; const ws=[]; while(S(j)?.t==="id"&&CPP_TYPES.has(S(j).v)){ ws.push(S(j).v); j++; }
        if(S(j)?.v===")" && !["for","while","if","switch"].includes(prevV(k)) && !(prevV(k)&&S(k-1).t==="id"&&!JS_KEYWORDS.has(prevV(k)))){ const isInt=ws.some(w=>CPP_INTS.has(w)); set(k,isInt?"~~":"+"); for(let q=k+1;q<=j;q++) set(q,""); k=j; continue; } }
      continue; }
    if(t.t==="num"){ let nv=t.v.replace(/[uUlLfF]+$/,""); if(/^0[bB]/.test(nv)) nv=String(parseInt(nv.slice(2),2)); if(nv!==t.v) set(k,cur(k).replace(t.v,nv)); continue; }
    if(t.t==="chr"){ continue; }
    if(t.t!=="id") continue;
    const pv=prevV(k);
    const stmtStart = k===0 || [";","{","}"].includes(pv) || (pv==="(" && k>=2 && S(k-2).v==="for") || (pv===")"&&false);
    // class instance declarations
    if(stmtStart && CPP_CLASSES[t.v] && S(k+1)?.t==="id"){
      const cls=t.v; set(k,"let"); let j=k+1;
      while(true){ const nm=S(j).v; declared.add(nm); let args="", end=j;
        if(S(j+1)?.v==="("){ const c=matchClose(j+1); args=T.slice(sig[j+1]+1,sig[c]).map(x=>x.v).join(""); for(let q=j+1;q<=c;q++) set(q,""); end=c; }
        set(j, `${nm} = ${cls==="sensors_event_t"?"__L.ev()":`new __L.${cls}(${args})`}`);
        if(S(end+1)?.v===","){ j=end+2; continue; } k=end; break; }
      continue;
    }
    if(stmtStart && CPP_TYPES.has(t.v)){
      let j=k; const words=[]; while(S(j)?.t==="id"&&CPP_TYPES.has(S(j).v)){ words.push(S(j).v); j++; }
      while(S(j)?.v==="*"||S(j)?.v==="&"){ set(j,""); j++; }
      if(S(j)?.t!=="id"){ if(words.includes("void")&&S(j)?.v===")") continue; throw new CompileError(`expected unqualified-id before '${S(j)?.v??"end of file"}'`, t.line); }
      const isInt=words.some(w=>CPP_INTS.has(w)) && !words.includes("float") && !words.includes("double");
      const isFloat=words.includes("float")||words.includes("double");
      const isStr=words.includes("String")||words.includes("char"); const isFile=words.includes("File");
      const name=S(j).v;
      // function definition / prototype
      if(S(j+1)?.v==="(" && depth===0){
        const c=matchClose(j+1);
        const params=[]; let cur=[]; for(let q=j+2;q<c;q++){ const v=S(q); if(v.v===","&&v.t==="p"){ params.push(cur); cur=[]; } else cur.push(v); } if(cur.length) params.push(cur);
        const names=params.map(p=>{ const ids=p.filter(x=>x.t==="id"&&!CPP_TYPES.has(x.v)); return ids.length?ids[ids.length-1].v:null; }).filter(Boolean);
        names.forEach(n=>declared.add(n));
        for(let q=k;q<=c;q++) set(q,"");
        if(S(c+1)?.v===";"){ set(c+1,""); k=c+1; continue; }
        set(k,`function ${name}(${names.join(", ")})`); funcs.add(name); declared.add(name); if(isFloat) floatFuncs.add(name);
        k=c; continue;
      }
      // variable declaration(s)
      for(let q=k;q<j;q++) set(q,""); set(k,"let");
      while(true){
        const nm=S(j).v; declared.add(nm); if(isInt) intVars.add(nm); if(isFloat) floatVars.add(nm);
        let isArr=false, size=null, jj=j+1;
        while(S(jj)?.v==="["){ isArr=true; const c=matchClose(jj); const inner=T.slice(sig[jj+1],sig[c]).map(x=>x.v).join(""); size=size??inner; for(let q=jj;q<=c;q++) set(q,""); jj=c+1; }
        if(S(jj)?.v==="="){
          const e=stmtEnd(jj+1);
          if(isArr && S(jj+1)?.v==="{"){ const c=matchClose(jj+1); set(jj+1,"["); set(c,"]"); }
          else if(isInt && !isArr){ prep(jj+1,"__int("); app(e-1,")"); }
          jj=e;
        } else {
          const init = isArr ? ` = __arr(${size||0})` : isStr ? ` = ""` : isFile ? ` = null` : ` = 0`;
          app(jj-1, init);
        }
        if(S(jj)?.v===","){ j=jj+1; continue; }
        k=jj; break;
      }
      continue;
    }
    // int assignment truncation
    if(intVars.has(t.v) && pv!=="." ){ const nx=S(k+1);
      if(nx?.v==="=" ){ const e=stmtEnd(k+2); prep(k+2,"__int("); app(e-1,")"); }
      else if(nx?.v==="/="){ const e=stmtEnd(k+2); set(k+1,"="); prep(k+2,`__int(${t.v} / (`); app(e-1,"))"); } }
    // loop guards
    if(t.v==="while"||t.v==="for"){ if(S(k+1)?.v!=="(") continue; const c=matchClose(k+1); const nx=S(c+1);
      if(t.v==="while" && k>0 && S(k-1).v==="}" && isDoTail(k)) continue;
      if(nx?.v==="{") set(c+1,"{ __t();"); else if(nx?.v===";") set(c+1,"{ __t(); }"); else if(nx){ const e=stmtEnd(c+1); prep(c+1,"{ __t(); "); app(e," }"); } }
    if(t.v==="do" && S(k+1)?.v==="{") set(k+1,"{ __t();");
    if(t.v==="F" && S(k+1)?.v==="(") set(k,"");
    // Serial.print(float) → printF
    if(t.v==="Serial" && S(k+1)?.v==="." && ["print","println"].includes(S(k+2)?.v) && S(k+3)?.v==="("){
      const c=matchClose(k+3); const arg=[]; for(let q=k+4;q<c;q++){ if(S(q).v===","&&S(q).t==="p") break; arg.push(S(q)); }
      if(arg.some(x=>(x.t==="id"&&(floatVars.has(x.v)||floatFuncs.has(x.v)||FLOAT_METHODS.has(x.v)))||(x.t==="num"&&/\./.test(x.v)))) app(k+2,"F"); }
  }
  function isDoTail(k){ // '} while' closing a do-block
    let d=0; for(let j=k-1;j>=0;j--){ const v=S(j).v; if(v==="}") d++; else if(v==="{"||v==="{ __t();"){ d--; if(d===0) return j>0&&S(j-1).v==="do"; } } return false; }
  let js = T.map((x,i)=>out[i]!==undefined?out[i]:x.v).join("");
  // Arduino String: s.length() is a method, and trim()/toLowerCase()/toUpperCase() change the string in place
  js = js.replace(/\.length\(\)/g,".length").replace(/(^|[;{}]|\n)(\s*)([A-Za-z_]\w*)\.(trim|toLowerCase|toUpperCase)\(\)\s*;/g,"$1$2$3=$3.$4();");
  // undeclared identifier check (C++ compile error)
  const known=new Set([...declared, ...JS_KEYWORDS, ...ENV_NAMES, ...Object.keys(defines)]);
  const consts=[...js.matchAll(/const (\w+) =/g)].map(m=>m[1]); consts.forEach(c=>known.add(c));
  const JT=cppTokenize(js); for(let q=0;q<JT.length;q++){ const x=JT[q]; if(x.t!=="id") continue; let p=q-1; while(p>=0&&(JT[p].t==="ws"||JT[p].t==="nl")) p--; if(p>=0&&JT[p].v===".") continue;
    if(!known.has(x.v)) throw new CompileError(`'${x.v}' was not declared in this scope`, x.line - (includes.includes("pins.h")?0:0)); }
  if(!funcs.has("setup")) throw new CompileError("undefined reference to `setup()'",0);
  if(!funcs.has("loop")) throw new CompileError("undefined reference to `loop()'",0);
  return {js, includes, size: 262144 + code.length*37};
}
const ENV_NAMES = ["Serial","Wire","SD","SPI","__L","__t","__int","__arr","pinMode","digitalWrite","digitalRead","analogRead","analogWrite","delay","delayMicroseconds","millis","micros","map","constrain","abs","min","max","random","randomSeed","sq","sqrt","pow","sin","cos","tan","atan2","isnan","round","floor","ceil","String","HIGH","LOW","INPUT","OUTPUT","INPUT_PULLUP","HEX","DEC","BIN","FILE_WRITE","FILE_READ","FILE_APPEND","LED_BUILTIN","PI","yield","Math","parseInt","Number","isFinite","Infinity","NaN","int","float","byte","bool","long","boolean","char","word","Serial1","Serial2","LoRa","attachInterrupt","detachInterrupt","digitalPinToInterrupt","interrupts","noInterrupts","FALLING","RISING","CHANGE","SERIAL_8N1","JPEG","BMP","OV2640","OV2640_160x120","OV2640_320x240","OV2640_640x480","OV2640_800x600","OV2640_1600x1200","ARDUCHIP_TEST1","ARDUCHIP_TRIG","CAP_DONE_MASK"];

/* names the drone simulators provide (from dsoft.js, dsoftkit.js) */
["motorWrite","rcThrottle","rcRoll","rcPitch","rcYaw","armed","MPU6050_RANGE_2_G","MPU6050_RANGE_4_G","MPU6050_RANGE_8_G","MPU6050_RANGE_16_G","MPU6050_RANGE_250_DEG","MPU6050_RANGE_500_DEG","MPU6050_RANGE_1000_DEG","MPU6050_RANGE_2000_DEG","MPU6050_BAND_21_HZ","MPU6050_BAND_44_HZ","MPU6050_BAND_94_HZ",
 "WiFi","WL_CONNECTED","esp_camera_init","ESP_OK","LEDC_CHANNEL_0","LEDC_TIMER_0","PIXFORMAT_JPEG","FRAMESIZE_QVGA","FRAMESIZE_VGA","startCameraServer","camera_config_t","atan","asin","acos","fabs","radians","degrees",
 "ledcAttach","ledcWrite","ledcSetup","ledcAttachPin","analogReadMilliVolts","analogSetPinAttenuation","ADC_11db","batteryVolts","linkOk","Serial2","SERIAL_8N1"].forEach(n=>{ if(!ENV_NAMES.includes(n)) ENV_NAMES.push(n); });
["rcThrottle","rcRoll","rcPitch","rcYaw","atan2","sqrt","sin","cos","acceleration","gyro","batteryVolts"].forEach(n=>FLOAT_METHODS.add(n));
CPP_CLASSES.camera_config_t="camera_config_t";
export { CPP_TYPES, CPP_INTS, CPP_CLASSES, JS_KEYWORDS, FLOAT_METHODS, cppTokenize, CompileError, transpile, ENV_NAMES };
