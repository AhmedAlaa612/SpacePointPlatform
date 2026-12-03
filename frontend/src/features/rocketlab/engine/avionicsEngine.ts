import type {
  AvionicsDeviceDef,
  AvionicsDeviceEntry,
  AvionicsDeviceStatus,
  AvionicsInterfaceCheck,
  AvionicsStatusSummary,
  PinSpec,
  RocketDesign,
} from "./types";

export interface AvPartOption {
  id: string;
  name: string;
  m?: number;
  mA?: number;
  maxHz?: number;
  w?: number;
  h?: number;
  color?: number;
  gmax?: number;
  noise?: number;
  ceil?: number;
  mAh?: number;
  vbat?: number;
  MB?: number;
  range?: number;
  hz?: number;
}

export interface AvCatEntry {
  label: string;
  req?: boolean;
  opts: AvPartOption[];
}

export const AVCAT: Record<string, AvCatEntry> = {
  mcu: {
    label: "Flight computer",
    req: true,
    opts: [
      { id: "stm32", name: "STM32F405 board (3.3 V logic, CAN)", m: 0.007, mA: 60, maxHz: 1000, w: 0.05, h: 0.023, color: 0x7c3aed },
      { id: "esp32", name: "ESP32-S3 DevKit (3.3 V logic, TWAI CAN)", m: 0.008, mA: 110, maxHz: 500, w: 0.055, h: 0.026, color: 0x6d28d9 },
      { id: "avr", name: "Arduino Nano ATmega328P (5 V logic, no CAN)", m: 0.007, mA: 20, maxHz: 100, w: 0.043, h: 0.018, color: 0x4c1d95 },
    ],
  },
  imu: {
    label: "Inertial measurement unit",
    opts: [
      { id: "mpu6050", name: "MPU-6050 (±16 g, ±2000 deg/s, I2C)", m: 0.002, mA: 4, gmax: 16, w: 0.021, h: 0.016, color: 0x7c3aed },
      { id: "icm", name: "ICM-42688 + ADXL375 (±16 g & ±200 g, SPI)", m: 0.003, mA: 6, gmax: 200, w: 0.022, h: 0.018, color: 0x6d28d9 },
      { id: "none", name: "None" },
    ],
  },
  baro: {
    label: "Barometric altimeter",
    opts: [
      { id: "bmp280", name: "BMP280 (±1 m, <= 9 km, I2C)", m: 0.001, mA: 1, noise: 0.7, ceil: 9000, w: 0.015, h: 0.012, color: 0x16a34a },
      { id: "ms5611", name: "MS5611 (±0.15 m, <= 25 km, SPI)", m: 0.0015, mA: 1.4, noise: 0.15, ceil: 25000, w: 0.016, h: 0.013, color: 0x15803d },
      { id: "none", name: "None" },
    ],
  },
  temp: {
    label: "Temperature sensor",
    opts: [
      { id: "tmp102", name: "TMP102 (±0.5 C, 12-bit, I2C)", m: 0.0008, mA: 0.01, w: 0.013, h: 0.013, color: 0xe11d48 },
      { id: "none", name: "None" },
    ],
  },
  pmon: {
    label: "Power monitor",
    opts: [
      { id: "ina219", name: "INA219 (bus voltage & current, I2C)", m: 0.0015, mA: 1, w: 0.023, h: 0.02, color: 0x7c3aed },
      { id: "none", name: "None" },
    ],
  },
  gps: {
    label: "GNSS receiver",
    opts: [
      { id: "neom8n", name: "u-blox NEO-M8N (UART 9600 baud)", m: 0.012, mA: 30, w: 0.026, h: 0.026, color: 0x52525b },
      { id: "none", name: "None" },
    ],
  },
  bat: {
    label: "Power supply",
    req: true,
    opts: [
      { id: "s300", name: "1S LiPo 300 mAh + 5V / 3.3V regulator board", m: 0.012, mAh: 300, vbat: 4.2, w: 0.035, h: 0.02, color: 0xe11d48 },
      { id: "s850", name: "1S LiPo 850 mAh + regulator board", m: 0.024, mAh: 850, vbat: 4.2, w: 0.05, h: 0.03, color: 0xbe123c },
      { id: "s2000", name: "2S LiPo 1000 mAh + buck regulator board", m: 0.06, mAh: 2000, vbat: 8.4, w: 0.07, h: 0.035, color: 0x9f1239 },
    ],
  },
  mem: {
    label: "Data storage",
    opts: [
      { id: "w25q128", name: "W25Q128 SPI flash (16 MB)", m: 0.001, mA: 5, MB: 16, w: 0.012, h: 0.01, color: 0x6d28d9 },
      { id: "sd", name: "microSD breakout (8 GB, SPI)", m: 0.003, mA: 25, MB: 8000, w: 0.02, h: 0.016, color: 0x4c1d95 },
      { id: "none", name: "None" },
    ],
  },
  tlm: {
    label: "Telemetry radio",
    opts: [
      { id: "rfm95", name: "RFM95W LoRa 433 MHz (~10 km, SPI)", m: 0.005, mA: 120, range: 10000, hz: 10, w: 0.018, h: 0.018, color: 0x7c3aed },
      { id: "xbee", name: "XBee 900 MHz (~1.5 km, UART)", m: 0.004, mA: 60, range: 1500, hz: 20, w: 0.025, h: 0.024, color: 0x6d28d9 },
      { id: "none", name: "None" },
    ],
  },
  pyro: {
    label: "Deployment driver",
    opts: [
      { id: "pyro2", name: "Dual MOSFET pyro channels (GPIO)", m: 0.003, mA: 2, w: 0.02, h: 0.015, color: 0xe11d48 },
      { id: "none", name: "None" },
    ],
  },
  can: {
    label: "CAN bus link",
    opts: [
      { id: "sn65", name: "SN65HVD230 transceiver + recovery CAN node", m: 0.004, mA: 10, w: 0.016, h: 0.012, color: 0x7c3aed },
      { id: "none", name: "None" },
    ],
  },
};

export const AV_KEYS = Object.keys(AVCAT);
export const AV_SHORT: Record<string, string> = {
  mcu: "MCU",
  imu: "IMU",
  baro: "BARO",
  temp: "TEMP",
  pmon: "PWR MON",
  gps: "GNSS",
  bat: "POWER",
  mem: "MEM",
  tlm: "RADIO",
  pyro: "PYRO",
  can: "CAN XCVR",
  cannode: "CAN NODE",
};

export function avPart(D: RocketDesign, k: string): AvPartOption | null {
  const id = D.av?.sel?.[k];
  const o = (AVCAT[k]?.opts || []).find((opt) => opt.id === id);
  return o && o.id !== "none" ? o : null;
}

const pin = (n: string, f: string, x: Partial<PinSpec> = {}): PinSpec => ({ n, f, ...x });

export const MCU_PINS: Record<
  string,
  { logic: number; vin: [number, number]; left: PinSpec[]; right: PinSpec[] }
> = {
  stm32: {
    logic: 3.3,
    vin: [3.6, 6.0],
    left: [
      pin("VIN", "vin"),
      pin("3V3", "o33"),
      pin("GND", "gnd"),
      pin("SDA", "sda"),
      pin("SCL", "scl"),
      pin("TX1", "tx", { port: 1 }),
      pin("RX1", "rx", { port: 1 }),
      pin("TX2", "tx", { port: 2 }),
      pin("RX2", "rx", { port: 2 }),
    ],
    right: [
      pin("SCK", "sck"),
      pin("MISO", "miso"),
      pin("MOSI", "mosi"),
      pin("CS1", "cs"),
      pin("CS2", "cs"),
      pin("CS3", "cs"),
      pin("CS4", "cs"),
      pin("CS5", "cs"),
      pin("CS6", "cs"),
      pin("CAN_TX", "ctx"),
      pin("CAN_RX", "crx"),
      pin("IO1", "gpio"),
      pin("IO2", "gpio"),
      pin("INT1", "gpio"),
    ],
  },
  esp32: {
    logic: 3.3,
    vin: [4.5, 5.5],
    left: [
      pin("5V", "vin"),
      pin("3V3", "o33"),
      pin("GND", "gnd"),
      pin("SDA", "sda"),
      pin("SCL", "scl"),
      pin("TX1", "tx", { port: 1 }),
      pin("RX1", "rx", { port: 1 }),
      pin("TX2", "tx", { port: 2 }),
      pin("RX2", "rx", { port: 2 }),
    ],
    right: [
      pin("SCK", "sck"),
      pin("MISO", "miso"),
      pin("MOSI", "mosi"),
      pin("CS1", "cs"),
      pin("CS2", "cs"),
      pin("CS3", "cs"),
      pin("CS4", "cs"),
      pin("CS5", "cs"),
      pin("CS6", "cs"),
      pin("TWAI_TX", "ctx"),
      pin("TWAI_RX", "crx"),
      pin("IO1", "gpio"),
      pin("IO2", "gpio"),
      pin("INT1", "gpio"),
    ],
  },
  avr: {
    logic: 5,
    vin: [4.5, 5.5],
    left: [
      pin("5V", "vin"),
      pin("3V3", "o33", { weak: true }),
      pin("GND", "gnd"),
      pin("A4/SDA", "sda"),
      pin("A5/SCL", "scl"),
      pin("D1/TX", "tx", { port: 1 }),
      pin("D0/RX", "rx", { port: 1 }),
    ],
    right: [
      pin("D13/SCK", "sck"),
      pin("D12/MISO", "miso"),
      pin("D11/MOSI", "mosi"),
      pin("D10/CS1", "cs"),
      pin("D9/CS2", "cs"),
      pin("D8/CS3", "cs"),
      pin("D7/CS4", "cs"),
      pin("D5/IO1", "gpio"),
      pin("D6/IO2", "gpio"),
      pin("D2/INT", "gpio"),
    ],
  },
};

export const DEVS: Record<string, AvionicsDeviceDef> = {
  bat: {
    bus: "power",
    pins: [
      pin("BAT+", "obat"),
      pin("REG_IN", "regin"),
      pin("5V", "o5"),
      pin("3V3", "o33"),
      pin("GND", "gnd"),
      pin("GND ", "gnd"),
    ],
  },
  mpu6050: {
    bus: "i2c",
    vr: [3.0, 5.0],
    io: 5,
    pullups: true,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("SCL", "scl"),
      pin("SDA", "sda"),
      pin("XDA", "nc"),
      pin("XCL", "nc"),
      pin("AD0", "addr", { d: 0 }),
      pin("INT", "int"),
    ],
    addr: (v) => (v.AD0 === 0 ? 0x68 : v.AD0 === 1 ? 0x69 : null),
    who: ["WHO_AM_I (0x75)", "0x68"],
  },
  icm: {
    bus: "spi",
    vr: [3.0, 3.6],
    io: 3.6,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("SCK", "sck"),
      pin("SDI", "mosi"),
      pin("SDO", "miso"),
      pin("CS_IMU", "cs"),
      pin("CS_HG", "cs"),
      pin("INT", "int"),
    ],
    who: ["WHO_AM_I 0x75 / DEVID 0x00", "0x47 / 0xE5"],
  },
  bmp280: {
    bus: "i2c",
    vr: [1.7, 3.6],
    io: 3.6,
    pullups: true,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("SCL", "scl"),
      pin("SDA", "sda"),
      pin("SDO", "addr", { d: 1 }),
    ],
    addr: (v) => (v.SDO === 0 ? 0x76 : v.SDO === 1 ? 0x77 : null),
    who: ["chip_id (0xD0)", "0x58"],
  },
  ms5611: {
    bus: "spi",
    vr: [1.8, 3.6],
    io: 3.6,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("SCLK", "sck"),
      pin("SDI", "mosi"),
      pin("SDO", "miso"),
      pin("CSB", "cs"),
      pin("PS", "mode", {
        need: "gnd",
        why: "PS selects the bus: GND = SPI, VDD = I2C. Left floating the breakout pulls it high.",
      }),
    ],
    who: ["PROM read + CRC-4", "CRC OK"],
  },
  tmp102: {
    bus: "i2c",
    vr: [1.4, 3.6],
    io: 3.6,
    pullups: true,
    pins: [
      pin("V+", "vin"),
      pin("GND", "gnd"),
      pin("SCL", "scl"),
      pin("SDA", "sda"),
      pin("ADD0", "addr", { d: null }),
      pin("ALERT", "int"),
    ],
    addr: (v) => ({ "0": 0x48, "1": 0x49, sda: 0x4a, scl: 0x4b })[String(v.ADD0)] ?? null,
    who: ["Temperature (0x00)", "0x1810 -> 24.06 C"],
  },
  ina219: {
    bus: "i2c",
    vr: [3.0, 5.5],
    io: 5.5,
    pullups: true,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("SCL", "scl"),
      pin("SDA", "sda"),
      pin("A0", "addr", { d: 0 }),
      pin("A1", "addr", { d: 0 }),
      pin("VIN+", "shp"),
      pin("VIN-", "shn"),
    ],
    addr: (v) => {
      const map: Record<string, number> = { "0": 0, "1": 1, sda: 2, scl: 3 };
      const c0 = map[String(v.A0)];
      const c1 = map[String(v.A1)];
      return c0 == null || c1 == null ? null : 0x40 + 4 * c1 + c0;
    },
    who: ["Bus voltage (0x02)", "4.12 V"],
  },
  neom8n: {
    bus: "uart",
    vr: [3.0, 5.0],
    io: 5,
    baud: 9600,
    pins: [pin("VCC", "vin"), pin("GND", "gnd"), pin("TX", "tx"), pin("RX", "rx"), pin("PPS", "int")],
    who: ["NMEA stream", "$GNGGA ..."],
  },
  rfm95: {
    bus: "spi",
    vr: [1.8, 3.7],
    io: 3.7,
    pins: [
      pin("3.3V", "vin"),
      pin("GND", "gnd"),
      pin("SCK", "sck"),
      pin("MISO", "miso"),
      pin("MOSI", "mosi"),
      pin("NSS", "cs"),
      pin("RESET", "rst"),
      pin("DIO0", "int"),
    ],
    who: ["RegVersion (0x42)", "0x12"],
  },
  xbee: {
    bus: "uart",
    vr: [2.8, 3.4],
    io: 3.4,
    baud: 9600,
    pins: [pin("VCC", "vin"), pin("GND", "gnd"), pin("DOUT", "tx"), pin("DIN", "rx")],
    who: ["AT command", "OK"],
  },
  w25q128: {
    bus: "spi",
    vr: [2.7, 3.6],
    io: 3.6,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("CLK", "sck"),
      pin("DI", "mosi"),
      pin("DO", "miso"),
      pin("CS", "cs"),
      pin("WP", "hold", { why: "Write-protect: tie to 3.3 V or the status register stays locked." }),
      pin("HOLD", "hold", { why: "HOLD low pauses the chip mid-transfer: tie to 3.3 V." }),
    ],
    who: ["JEDEC ID (0x9F)", "EF 40 18"],
  },
  sd: {
    bus: "spi",
    vr: [3.3, 5.5],
    io: 5.5,
    pins: [
      pin("VCC", "vin"),
      pin("GND", "gnd"),
      pin("CLK", "sck"),
      pin("DI", "mosi"),
      pin("DO", "miso"),
      pin("CS", "cs"),
    ],
    who: ["CMD0 / CMD8", "R1 = 0x01, SDHC"],
  },
  pyro2: {
    bus: "gpio",
    vr: [3.5, 9.0],
    pins: [pin("VBAT", "vin"), pin("GND", "gnd"), pin("FIRE1", "fire"), pin("FIRE2", "fire")],
    who: ["Continuity", "2.1 ohm / 2.1 ohm"],
  },
  sn65: {
    bus: "can",
    vr: [3.0, 3.6],
    io: 3.6,
    pins: [
      pin("3V3", "vin"),
      pin("GND", "gnd"),
      pin("TXD", "txd"),
      pin("RXD", "rxd"),
      pin("CANH", "canh"),
      pin("CANL", "canl"),
    ],
    who: ["Heartbeat frame 0x100", "ACK from node"],
  },
  cannode: {
    bus: "can",
    vr: [4.5, 9.0],
    pins: [pin("VIN", "vin"), pin("GND", "gnd"), pin("CANH", "canh"), pin("CANL", "canl")],
    who: ["Node status 0x101", "ARMED"],
  },
};

export const SIG_CLASS = (f: string): string =>
  (
    {
      vin: "pwr",
      o33: "pwr",
      o5: "pwr",
      obat: "pwr",
      regin: "pwr",
      shp: "pwr",
      shn: "pwr",
      gnd: "gnd",
      sda: "i2c",
      scl: "i2c",
      addr: "cfg",
      mode: "cfg",
      hold: "cfg",
      sck: "spi",
      mosi: "spi",
      miso: "spi",
      cs: "spi",
      tx: "uart",
      rx: "uart",
      ctx: "can",
      crx: "can",
      txd: "can",
      rxd: "can",
      canh: "can",
      canl: "can",
      gpio: "gpio",
      int: "gpio",
      fire: "gpio",
      rst: "gpio",
      nc: "nc",
    } as Record<string, string>
  )[f] || "gpio";

export const SIG_COLOR: Record<string, string> = {
  pwr: "#E11D48",
  gnd: "#52525B",
  i2c: "#7C3AED",
  spi: "#6D28D9",
  uart: "#16A34A",
  can: "#4C1D95",
  gpio: "#09090B",
  cfg: "#71717A",
  nc: "#A1A1AA",
};

export const SIG_LABEL: Record<string, string> = {
  pwr: "Power",
  gnd: "Ground",
  i2c: "I2C",
  spi: "SPI",
  uart: "UART",
  can: "CAN",
  gpio: "GPIO / IRQ",
  cfg: "Strap / config",
  nc: "Not used",
};

export function avDevices(D: RocketDesign): AvionicsDeviceEntry[] {
  const out: AvionicsDeviceEntry[] = [];
  const mcu = avPart(D, "mcu");
  if (mcu) {
    const M = MCU_PINS[mcu.id];
    out.push({
      id: "mcu",
      part: mcu as AvPartOption & Record<string, unknown>,
      def: { bus: "mcu", ...M },
      pins: M.left.concat(M.right),
    });
  }
  AV_KEYS.forEach((k) => {
    if (k === "mcu") return;
    const p = avPart(D, k);
    if (!p) return;
    const def = k === "bat" ? DEVS.bat : DEVS[p.id];
    if (!def) return;
    out.push({
      id: k,
      part: p as AvPartOption & Record<string, unknown>,
      def,
      pins: def.pins || [],
    });
  });
  if (avPart(D, "can")) {
    out.push({
      id: "cannode",
      part: { id: "cannode", name: "Recovery-bay CAN node (MCU + transceiver + pyro)" },
      def: DEVS.cannode,
      pins: DEVS.cannode.pins || [],
      remote: true,
    });
  }
  return out;
}

export const pkey = (dev: string, n: string) => `${dev}.${n}`;

export function ifCheck(D: RocketDesign): AvionicsInterfaceCheck {
  const av = D.av;
  const devs = avDevices(D).filter(
    (d) => d.id === "mcu" || d.id === "bat" || d.remote || av.mounted[d.id] != null,
  );
  const P: Record<string, { dev: string; p: PinSpec; d: AvionicsDeviceEntry }> = {};
  devs.forEach((d) =>
    d.pins.forEach((p) => {
      P[pkey(d.id, p.n)] = { dev: d.id, p, d };
    }),
  );
  const par: Record<string, string> = {};
  const find = (k: string): string => {
    let cur = k;
    while (par[cur] && par[cur] !== cur) {
      par[cur] = par[par[cur]] || par[cur];
      cur = par[cur];
    }
    return cur;
  };
  const uni = (a: string, b: string) => {
    par[a] = par[a] || a;
    par[b] = par[b] || b;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) par[ra] = rb;
  };
  Object.keys(P).forEach((k) => {
    par[k] = k;
  });
  if (P["bat.GND"] && P["bat.GND "]) uni("bat.GND", "bat.GND ");
  const wires = (av.wires || []).filter(([a, b]) => P[a] && P[b]);
  wires.forEach(([a, b]) => uni(a, b));
  const nets: Record<string, string[]> = {};
  Object.keys(P).forEach((k) => {
    const r = find(k);
    (nets[r] = nets[r] || []).push(k);
  });
  const netOf = (k: string) => (P[k] ? nets[find(k)] || [] : []);
  const R: Record<string, AvionicsDeviceStatus> = {};
  devs.forEach((d) => {
    R[d.id] = { msgs: [], level: "ok", powered: false, damaged: false };
  });
  const msg = (id: string, lvl: "ok" | "caution" | "error", text: string) => {
    const r = R[id];
    if (!r) return;
    r.msgs.push({ lvl, text });
    if (lvl === "error") r.level = "error";
    else if (lvl === "caution" && r.level === "ok") r.level = "caution";
  };
  const errors: { lvl: string; text: string }[] = [];

  const bat = avPart(D, "bat");
  const vbat = bat?.vbat || 0;
  const same = (a: string, b: string) => Boolean(P[a] && P[b] && find(a) === find(b));
  let live = false;
  let path = "none";
  if (P["bat.BAT+"]) {
    if (same("bat.BAT+", "bat.REG_IN")) {
      live = true;
      path = "direct";
    } else if (P["pmon.VIN+"] && same("pmon.VIN+", "bat.BAT+") && same("pmon.VIN-", "bat.REG_IN")) {
      live = true;
      path = "ina219";
    } else if (P["pmon.VIN+"] && same("pmon.VIN-", "bat.BAT+") && same("pmon.VIN+", "bat.REG_IN")) {
      live = true;
      path = "ina219-reversed";
    }
  }
  const src: Record<string, { v: number; who: string }[]> = {};
  const addSrc = (k: string, v: number, who: string) => {
    if (!P[k]) return;
    const r = find(k);
    (src[r] = src[r] || []).push({ v, who });
  };
  addSrc("bat.BAT+", vbat, "battery");
  if (live) {
    addSrc("bat.5V", 5, "5 V rail");
    addSrc("bat.3V3", 3.3, "3.3 V rail");
  }
  const gndRoot = P["bat.GND"] ? find("bat.GND") : null;
  const mcuDev = devs.find((d) => d.id === "mcu");
  const volt = (r: string) => {
    const s = src[r];
    if (!s || s.length === 0) return 0;
    return Math.max(...s.map((x) => x.v));
  };

  let mcuOn = false;
  if (mcuDev) {
    const vinPin = mcuDev.pins.find((p) => p.f === "vin");
    const vinK = pkey("mcu", vinPin ? vinPin.n : "VIN");
    const o3K = pkey("mcu", "3V3");
    const vv = volt(find(vinK));
    const v3 = volt(find(o3K));
    const gOK = Boolean(gndRoot && same("mcu.GND", "bat.GND"));
    const vinRange = mcuDev.def.vin || [3.3, 5.5];
    if (vv > 0) {
      if (vv > vinRange[1] + 0.05) {
        msg("mcu", "error", `${vv.toFixed(1)} V on ${vinPin?.n ?? "VIN"} exceeds the ${vinRange[1]} V max.`);
        R.mcu.damaged = true;
      } else if (vv < vinRange[0]) {
        msg("mcu", "error", `${vv.toFixed(1)} V on ${vinPin?.n ?? "VIN"} is below the ${vinRange[0]} V minimum.`);
      } else {
        mcuOn = true;
      }
    } else if (v3 >= 3.2 && v3 <= 3.4) {
      mcuOn = true;
      msg("mcu", "caution", "Powered through 3V3 pin (bypasses on-board regulator).");
    }
    if (!gOK) {
      mcuOn = false;
      msg("mcu", "error", "MCU ground not connected to power board ground.");
    }
    if (!live) {
      msg(
        "mcu",
        "error",
        path === "none" && P["pmon.VIN+"]
          ? "Regulator has no input: wire BAT+ to REG_IN directly or via INA219 VIN+/VIN-."
          : "Regulator has no input: wire BAT+ to REG_IN.",
      );
    }
    if (mcuOn && !R.mcu.damaged) {
      R.mcu.powered = true;
      if (!src[find(o3K)] || !src[find(o3K)].some((s) => s.v === 3.3)) {
        addSrc(o3K, 3.3, "MCU 3V3 out");
      }
    }
    if (mcuDev.part.id === "avr") R.mcu.weak3v3 = true;
  }

  Object.entries(src).forEach(([r, s]) => {
    const vs = [...new Set(s.map((x) => x.v))];
    if (vs.length > 1) {
      errors.push({
        lvl: "error",
        text: `Short circuit: ${s.map((x) => x.who).join(" and ")} wired together (${vs.join(" V / ")} V).`,
      });
    }
    if (gndRoot && r === gndRoot) {
      errors.push({ lvl: "error", text: `Short circuit: ${s[0].who} is wired to ground.` });
    }
  });

  Object.values(nets).forEach((net) => {
    if (net.length < 2) return;
    const r = find(net[0]);
    const isP = Boolean(src[r]) || r === gndRoot;
    if (!isP) return;
    net.forEach((k) => {
      const c = SIG_CLASS(P[k].p.f);
      if (["i2c", "spi", "uart", "can", "gpio"].includes(c) && P[k].p.f !== "int") {
        errors.push({
          lvl: "error",
          text: `${AV_SHORT[P[k].dev] || P[k].dev} ${P[k].p.n} is tied to ${r === gndRoot ? "ground" : "a supply rail"}.`,
        });
      }
    });
  });

  devs.forEach((d) => {
    if (d.id === "mcu" || d.id === "bat") return;
    const vin = d.pins.find((p) => p.f === "vin");
    const gnd = d.pins.find((p) => p.f === "gnd");
    if (!vin || !gnd) return;
    const v = volt(find(pkey(d.id, vin.n)));
    const g = Boolean(gndRoot && same(pkey(d.id, gnd.n), "bat.GND"));
    const vr = d.def.vr || [1.8, 5.5];
    if (!v) {
      msg(d.id, "error", `${vin.n} not connected to a live supply.`);
      return;
    }
    if (v > vr[1] + 0.05) {
      R[d.id].damaged = true;
      msg(d.id, "error", `${v.toFixed(1)} V on ${vin.n} exceeds ${vr[1]} V max.`);
      return;
    }
    if (v < vr[0]) {
      msg(d.id, "error", `${v.toFixed(1)} V on ${vin.n} is below ${vr[0]} V minimum.`);
      return;
    }
    if (!g) {
      msg(d.id, "error", "GND not connected to common ground.");
      return;
    }
    if (R.mcu?.weak3v3 && same(pkey(d.id, vin.n), "mcu.3V3")) {
      msg(d.id, "caution", "Powered from Nano 3V3 pin (~50 mA cap).");
    }
    R[d.id].powered = true;
    R[d.id].v = v;
  });

  const mcuPins = (k: string) => netOf(k).filter((x) => P[x].dev === "mcu").map((x) => P[x].p);
  const logic = mcuDev?.def.logic || 3.3;
  const addrVal = (dev: string, n: string): number | string | null => {
    const k = pkey(dev, n);
    const net = netOf(k);
    const p = P[k].p;
    if (net.length < 2) return p.d === undefined ? null : p.d;
    const r = find(k);
    if (r === gndRoot) return 0;
    if (src[r]) return 1;
    if (net.some((x) => P[x].p.f === "sda")) return "sda";
    if (net.some((x) => P[x].p.f === "scl")) return "scl";
    return null;
  };

  const buses: AvionicsInterfaceCheck["buses"] = {
    i2c: [],
    spi: [],
    uart: [],
    can: null,
    power: { live, path, vbat },
  };
  const comm: Record<string, boolean> = {};

  devs.forEach((d) => {
    const id = d.id;
    const def = d.def;
    const r = R[id];
    if (id === "mcu" || id === "bat" || !r.powered) {
      comm[id] = false;
      return;
    }
    if (!R.mcu || !R.mcu.powered) {
      msg(id, "error", "Flight computer is not powered.");
      comm[id] = false;
      return;
    }
    let ok = true;
    const K = (n: string) => pkey(id, n);
    const need = (n: string, f: string, label: string) => {
      const m = mcuPins(K(n));
      if (m.some((p) => p.f === f)) return m.find((p) => p.f === f) || null;
      ok = false;
      const wrong = m[0];
      msg(id, "error", wrong ? `${n} wired to MCU ${wrong.n} (needs ${label}).` : `${n} not connected to MCU.`);
      return null;
    };

    if (def.bus === "i2c") {
      need("SDA", "sda", "SDA");
      need("SCL", "scl", "SCL");
      const vals: Record<string, number | string | null> = {};
      d.pins.filter((p) => p.f === "addr").forEach((p) => {
        vals[p.n] = addrVal(id, p.n);
      });
      const a = def.addr ? def.addr(vals) : null;
      if (a == null) {
        ok = false;
        msg(id, "error", "I2C address pin floating or invalid.");
      }
      if (ok && !netOf(K("SDA")).some((x) => P[x].d.def.pullups)) {
        ok = false;
        msg(id, "error", "No pull-up resistors on SDA/SCL.");
      }
      if (logic > 4 && (def.io ?? 5) < 4) {
        msg(id, "caution", "5 V MCU on a 3.6 V-max part (add a level shifter).");
      }
      r.addr = a;
      buses.i2c.push({ id, addr: a, ok });
    } else if (def.bus === "spi") {
      const sck = d.pins.find((p) => p.f === "sck");
      const mo = d.pins.find((p) => p.f === "mosi");
      const mi = d.pins.find((p) => p.f === "miso");
      if (sck) need(sck.n, "sck", "SCK");
      if (mo) {
        const mm = mcuPins(K(mo.n));
        if (mm.some((p) => p.f === "miso")) {
          ok = false;
          msg(id, "error", `${mo.n} wired to MCU MISO (MOSI/MISO swapped).`);
        } else {
          need(mo.n, "mosi", "MOSI");
        }
      }
      if (mi) {
        const mx = mcuPins(K(mi.n));
        if (mx.some((p) => p.f === "mosi")) {
          ok = false;
          msg(id, "error", `${mi.n} wired to MCU MOSI (MOSI/MISO swapped).`);
        } else {
          need(mi.n, "miso", "MISO");
        }
      }
      const css: string[] = [];
      d.pins
        .filter((p) => p.f === "cs")
        .forEach((p) => {
          const m = mcuPins(K(p.n)).filter((q) => q.f === "cs" || q.f === "gpio");
          if (!m.length) {
            ok = false;
            msg(id, "error", `${p.n} (chip select) not connected to MCU CS pin.`);
            return;
          }
          const others = netOf(K(p.n)).filter((x) => P[x].p.f === "cs" && P[x].dev !== "mcu" && x !== K(p.n));
          if (others.length) {
            ok = false;
            msg(id, "error", `${p.n} shares its CS line with another device.`);
          }
          css.push(m[0].n);
        });
      d.pins
        .filter((p) => p.f === "mode")
        .forEach((p) => {
          const v = addrVal(id, p.n);
          if (p.need === "gnd" && v !== 0) {
            ok = false;
            msg(id, "error", `${p.n} must be tied to GND for SPI. ${p.why || ""}`);
          }
        });
      d.pins
        .filter((p) => p.f === "hold")
        .forEach((p) => {
          if (addrVal(id, p.n) !== 1) msg(id, "caution", `${p.n} not tied high. ${p.why || ""}`);
        });
      d.pins
        .filter((p) => p.f === "rst")
        .forEach((p) => {
          if (!mcuPins(K(p.n)).some((q) => q.f === "gpio")) {
            msg(id, "caution", `${p.n} not connected to an MCU GPIO.`);
          }
        });
      if (logic > 4 && (def.io ?? 5) < 4) {
        ok = false;
        R[id].damaged = true;
        msg(id, "error", "5 V SPI signals drive a 3.6 V-max part.");
      }
      buses.spi.push({ id, cs: css, ok });
    } else if (def.bus === "uart") {
      const tx = d.pins.find((p) => p.f === "tx");
      const rx = d.pins.find((p) => p.f === "rx");
      let port: number | null = null;
      if (tx) {
        const mt = mcuPins(K(tx.n));
        if (mt.some((p) => p.f === "tx")) {
          ok = false;
          msg(id, "error", `${tx.n} wired TX to TX (cross over TX -> MCU RX).`);
        } else if (!mt.some((p) => p.f === "rx")) {
          ok = false;
          msg(id, "error", `${tx.n} not connected to MCU RX.`);
        } else {
          port = mt.find((p) => p.f === "rx")?.port ?? null;
        }
      }
      if (rx) {
        const mr = mcuPins(K(rx.n));
        if (mr.some((p) => p.f === "rx")) {
          ok = false;
          msg(id, "error", `${rx.n} wired RX to RX (cross over MCU TX -> RX).`);
        } else if (!mr.some((p) => p.f === "tx")) {
          ok = false;
          msg(id, "error", `${rx.n} not connected to MCU TX.`);
        } else if (port && mr.find((p) => p.f === "tx")?.port !== port) {
          ok = false;
          msg(id, "error", "TX and RX go to different MCU UART ports.");
        }
      }
      const baud = (av.baud || {})[id] || 115200;
      if (ok && def.baud && baud !== def.baud) {
        ok = false;
        msg(id, "error", `MCU UART at ${baud} baud, ${AV_SHORT[id]} expects ${def.baud} baud.`);
      }
      if (logic > 4 && (def.io ?? 5) < 4) {
        msg(id, "caution", "5 V TX into 3.4 V-max input (use level shifter).");
      }
      buses.uart.push({ id, port, baud, ok });
    } else if (def.bus === "gpio") {
      const f1 = mcuPins(K("FIRE1")).filter((p) => p.f === "gpio");
      const f2 = mcuPins(K("FIRE2")).filter((p) => p.f === "gpio");
      if (!f1.length) {
        ok = false;
        msg(id, "error", "FIRE1 not connected to an MCU GPIO.");
      }
      if (!f2.length) msg(id, "caution", "FIRE2 not connected.");
      if (f1.length && f2.length && f1[0].n === f2[0].n) {
        msg(id, "caution", "FIRE1 and FIRE2 share one GPIO.");
      }
      if (r.v && r.v < 3.6) {
        msg(id, "caution", "Pyro driver on a low rail (e-matches prefer battery voltage).");
      }
    } else if (def.bus === "can" && id === "can") {
      const hasCAN = Boolean(mcuDev && mcuDev.pins.some((p) => p.f === "ctx"));
      if (!hasCAN) {
        ok = false;
        msg(id, "error", "This MCU has no CAN controller (use STM32 or ESP32).");
      } else {
        const mt = mcuPins(K("TXD"));
        const mr = mcuPins(K("RXD"));
        if (mt.some((p) => p.f === "crx") || mr.some((p) => p.f === "ctx")) {
          ok = false;
          msg(id, "error", "TXD/RXD swapped between MCU CAN and transceiver.");
        } else {
          if (!mt.some((p) => p.f === "ctx")) {
            ok = false;
            msg(id, "error", "TXD not connected to MCU CAN_TX.");
          }
          if (!mr.some((p) => p.f === "crx")) {
            ok = false;
            msg(id, "error", "RXD not connected to MCU CAN_RX.");
          }
        }
      }
    }
    comm[id] = ok && !r.damaged;
    if (!comm[id] && r.level === "ok") r.level = "error";
  });

  const seen: Record<number, string[]> = {};
  buses.i2c.forEach((b) => {
    if (b.addr == null) return;
    (seen[b.addr] = seen[b.addr] || []).push(b.id);
  });
  Object.entries(seen).forEach(([a, ids]) => {
    if (ids.length > 1) {
      ids.forEach((id) => {
        comm[id] = false;
        msg(id, "error", `I2C address 0x${Number(a).toString(16)} conflicts with another sensor.`);
      });
    }
  });

  if (R.can) {
    const tA = Boolean(av.canTerm?.a);
    const tB = Boolean(av.canTerm?.b);
    const hh = same("can.CANH", "cannode.CANH");
    const ll = same("can.CANL", "cannode.CANL");
    const sw = same("can.CANH", "cannode.CANL") || same("can.CANL", "cannode.CANH");
    let busOK = hh && ll && !sw;
    if (sw) msg("can", "error", "CANH and CANL crossed.");
    else if (!hh || !ll) msg("can", "error", "CANH/CANL not connected to recovery node.");
    if (busOK && !(tA && tB)) {
      msg(
        "can",
        tA || tB ? "caution" : "error",
        tA || tB ? "Only one 120 ohm terminator fitted." : "No 120 ohm termination on CAN bus.",
      );
      if (!tA && !tB) busOK = false;
    }
    const nodeOK = Boolean(R.cannode && R.cannode.powered);
    buses.can = { ok: busOK && comm.can && nodeOK, term: [tA, tB], nodeOK };
    comm.can = buses.can.ok;
    if (!comm.can && R.can.level === "ok") R.can.level = "error";
    if (!nodeOK && R.cannode) msg("cannode", "error", "Recovery node not powered.");
    if (R.cannode && R.cannode.powered) R.cannode.level = buses.can.ok ? "ok" : "caution";
  }

  if (R.pmon && comm.pmon) {
    if (path === "ina219") msg("pmon", "ok", "High-side shunt active in battery line.");
    else if (path === "ina219-reversed") msg("pmon", "caution", "Shunt wired backwards.");
    else msg("pmon", "caution", "Not in power path (reads 0 A).");
  }

  devs.forEach((d) =>
    d.pins
      .filter((p) => p.f === "int")
      .forEach((p) => {
        const m = mcuPins(pkey(d.id, p.n));
        if (m.length && !m.some((q) => q.f === "gpio")) {
          msg(d.id, "caution", `${p.n} wired to non-interrupt pin ${m[0].n}.`);
        }
      }),
  );

  devs.forEach((d) => {
    const r = R[d.id];
    if (d.id !== "mcu" && d.id !== "bat" && r.powered && comm[d.id] && r.level !== "error") {
      r.ok = true;
    }
  });
  if (R.mcu) R.mcu.ok = R.mcu.powered;
  if (R.bat) R.bat.ok = live;

  const nErr = errors.length + Object.values(R).filter((r) => r.level === "error").length;
  return { R, comm, nets, P, errors, buses, live, path, devs, wires, nErr, find };
}

export function avStatus(D: RocketDesign): AvionicsStatusSummary {
  const av = D.av;
  const IC = ifCheck(D);
  const ok = (k: string) => Boolean(IC.R[k]?.ok);
  const integ = Boolean(av.integrated && !av.skipped);
  const power = IC.live && ok("mcu");
  let m = 0;
  let mA = 0;
  AV_KEYS.forEach((k) => {
    const p = avPart(D, k);
    if (p && av.mounted[k] != null) {
      m += p.m || 0;
      mA += p.mA || 0;
    }
  });
  const vc = D.vclass;
  const sled = vc === "hpr" ? 0.12 : vc === "model" ? 0.012 : 0.008;
  const mass = m + (Object.keys(av.mounted).length ? sled : 0) + (avPart(D, "can") ? 0.02 : 0);
  const bat = avPart(D, "bat");
  const enduranceH = bat?.mAh && mA ? (bat.mAh * 0.8) / mA : 0;
  const needH = av.padWait / 60 + 0.25;
  const budgetOK = enduranceH >= needH;
  const mcu = avPart(D, "mcu");
  const rate = Math.min(av.rate, mcu?.maxHz || 0);
  const rateLimited = Boolean(mcu && av.rate > (mcu.maxHz || 0));
  const mem = avPart(D, "mem");
  const logSec = mem?.MB ? (mem.MB * 1e6) / (64 * Math.max(1, rate)) : 0;
  const imu = power && ok("imu");
  const baro = power && ok("baro");
  const pyroGPIO = power && ok("pyro");
  const canLink = power && ok("can");
  const pyro = pyroGPIO || canLink;
  const functional = integ && power && budgetOK && (baro || imu);
  const canDeploy = functional && pyro;
  const imuPart = avPart(D, "imu");
  const baroPart = avPart(D, "baro");
  return {
    integ,
    IC,
    power,
    mcu: ok("mcu"),
    imu,
    baro,
    gps: power && ok("gps"),
    temp: power && ok("temp"),
    pmon: power && ok("pmon"),
    mem: power && ok("mem"),
    tlm: power && ok("tlm"),
    pyroGPIO,
    canLink,
    pyro,
    sled,
    mass,
    mA,
    enduranceH,
    needH,
    budgetOK,
    rate,
    rateLimited,
    logSec,
    functional,
    canDeploy,
    imuG: imu && imuPart?.gmax ? imuPart.gmax : 0,
    baroP: baro && baroPart ? { noise: baroPart.noise || 0.7, ceil: baroPart.ceil || 9000 } : null,
  };
}

export function referenceWiring(D: RocketDesign): [string, string][] {
  const devs = avDevices(D).filter(
    (d) => d.id === "mcu" || d.id === "bat" || d.remote || D.av.mounted[d.id] != null,
  );
  const ids = new Set(devs.map((d) => d.id));
  const W: [string, string][] = [];
  const w = (a: string, b: string) => W.push([a, b]);
  const mcu = avPart(D, "mcu");
  if (!mcu) return W;
  const M = MCU_PINS[mcu.id];
  const mp = (f: string) => M.left.concat(M.right).filter((p) => p.f === f).map((p) => `mcu.${p.n}`);
  const vin = mp("vin")[0];
  w("bat.BAT+", ids.has("pmon") ? "pmon.VIN+" : "bat.REG_IN");
  if (ids.has("pmon")) w("pmon.VIN-", "bat.REG_IN");
  w("bat.5V", vin);
  w("bat.GND", "mcu.GND");
  const cs = mp("cs");
  let ci = 0;
  const gp = mp("gpio");
  let gi = 0;
  const tx = mp("tx");
  const rx = mp("rx");
  let ui = 0;
  devs.forEach((d) => {
    if (d.id === "mcu" || d.id === "bat") return;
    const K = (n: string) => `${d.id}.${n}`;
    const vinP = d.pins.find((p) => p.f === "vin");
    const gndP = d.pins.find((p) => p.f === "gnd");
    if (vinP) {
      w(K(vinP.n), d.id === "pyro" ? "bat.BAT+" : d.id === "cannode" ? "bat.5V" : "bat.3V3");
    }
    if (gndP) w(K(gndP.n), "bat.GND");
    d.pins.forEach((p) => {
      if (p.f === "sda" && mp("sda")[0]) w(K(p.n), mp("sda")[0]);
      if (p.f === "scl" && mp("scl")[0]) w(K(p.n), mp("scl")[0]);
      if (p.f === "sck" && mp("sck")[0]) w(K(p.n), mp("sck")[0]);
      if (p.f === "mosi" && mp("mosi")[0]) w(K(p.n), mp("mosi")[0]);
      if (p.f === "miso" && mp("miso")[0]) w(K(p.n), mp("miso")[0]);
      if (p.f === "cs" && cs[ci]) w(K(p.n), cs[ci++]);
      if (p.f === "mode" && p.need === "gnd") w(K(p.n), "bat.GND");
      if (p.f === "hold") w(K(p.n), "bat.3V3");
      if (p.f === "addr" && d.id === "temp") w(K(p.n), "bat.GND");
      if (p.f === "fire" && gp[gi]) w(K(p.n), gp[gi++]);
      if (p.f === "rst" && gp[gi]) w(K(p.n), gp[gi++]);
      if (p.f === "txd") w(K(p.n), mp("ctx")[0] || "mcu.?");
      if (p.f === "rxd") w(K(p.n), mp("crx")[0] || "mcu.?");
    });
    if (d.def.bus === "uart" && tx[ui] && rx[ui]) {
      const txp = d.pins.find((p) => p.f === "tx");
      const rxp = d.pins.find((p) => p.f === "rx");
      if (txp) w(K(txp.n), rx[ui]);
      if (rxp) w(K(rxp.n), tx[ui]);
      ui++;
    }
    if (d.id === "cannode") {
      w("cannode.CANH", "can.CANH");
      w("cannode.CANL", "can.CANL");
    }
  });
  return W.filter(([, b]) => !b.endsWith("?"));
}

export interface DatasheetEntry {
  mfr: string;
  part: string;
  kv: [string, string][];
  regs?: [string, string, string][];
  notes?: string;
}

export const DATASHEET: Record<string, DatasheetEntry> = {
  stm32: {
    mfr: "STMicroelectronics",
    part: "STM32F405RG",
    kv: [
      ["Core", "Arm Cortex-M4F, 168 MHz"],
      ["Supply (VIN)", "3.6 - 6 V; on-board 3.3 V LDO"],
      ["I/O logic", "3.3 V (most pins 5 V-tolerant)"],
      ["Peripherals", "3 x I2C, 3 x SPI, 6 x UART, 2 x bxCAN"],
    ],
    notes: "bxCAN requires an external transceiver (SN65HVD230) to drive CANH/CANL.",
  },
  esp32: {
    mfr: "Espressif",
    part: "ESP32-S3",
    kv: [
      ["Core", "Dual Xtensa LX7, 240 MHz"],
      ["Supply (5V pin)", "4.5 - 5.5 V; on-board 3.3 V LDO"],
      ["I/O logic", "3.3 V (not 5 V-tolerant)"],
      ["Peripherals", "2 x I2C, 4 x SPI, 3 x UART, TWAI (CAN 2.0)"],
    ],
    notes: "TWAI requires an external 3.3 V CAN transceiver.",
  },
  avr: {
    mfr: "Microchip",
    part: "ATmega328P (Arduino Nano)",
    kv: [
      ["Core", "8-bit AVR, 16 MHz"],
      ["Supply (5V pin)", "4.5 - 5.5 V"],
      ["I/O logic", "5 V"],
      ["3V3 pin", "~50 mA limit"],
    ],
    notes: "5 V logic requires level shifting for 3.3 V SPI/UART devices.",
  },
  mpu6050: {
    mfr: "TDK InvenSense",
    part: "MPU-6050",
    kv: [
      ["Range", "±2/4/8/16 g accel, ±250..2000 deg/s gyro"],
      ["Supply", "3 - 5 V (GY-521 LDO)"],
      ["Interface", "I2C up to 400 kHz, 0x68 (AD0=0) / 0x69 (AD0=1)"],
    ],
    notes: "±16 g saturates during high-acceleration water rocket or solid motor boosts.",
  },
  icm: {
    mfr: "TDK / Analog Devices",
    part: "ICM-42688-P + ADXL375",
    kv: [
      ["Range", "IMU ±16 g + High-G ±200 g"],
      ["Supply", "3.0 - 3.6 V"],
      ["Interface", "SPI (CS_IMU + CS_HG)"],
    ],
  },
  bmp280: {
    mfr: "Bosch Sensortec",
    part: "BMP280",
    kv: [
      ["Pressure", "300 - 1100 hPa (~9 km ceiling)"],
      ["Supply", "1.71 - 3.6 V"],
      ["Address", "0x76 (SDO=0) or 0x77 (SDO=1)"],
    ],
  },
  ms5611: {
    mfr: "TE Connectivity",
    part: "MS5611-01BA03",
    kv: [
      ["Pressure", "10 - 1200 mbar (~30 km ceiling), 10 cm resolution"],
      ["Supply", "1.8 - 3.6 V"],
      ["Interface", "SPI (PS = GND) or I2C"],
    ],
  },
  tmp102: {
    mfr: "Texas Instruments",
    part: "TMP102",
    kv: [
      ["Temperature", "-40 to +125 C, ±0.5 C"],
      ["Supply", "1.4 - 3.6 V"],
      ["Address", "ADD0 pin sets 0x48..0x4B"],
    ],
  },
  ina219: {
    mfr: "Texas Instruments",
    part: "INA219",
    kv: [
      ["Monitors", "Shunt voltage, bus voltage (0 - 26 V), current"],
      ["Supply", "3 - 5.5 V"],
      ["Shunt", "0.1 ohm high-side sense"],
    ],
  },
  neom8n: {
    mfr: "u-blox",
    part: "NEO-M8N",
    kv: [
      ["Constellations", "GPS, GLONASS, Galileo, BeiDou"],
      ["Interface", "UART 9600 baud (NMEA/UBX)"],
      ["Limit", "CoCom 515 m/s / 18 km"],
    ],
  },
  rfm95: {
    mfr: "HopeRF / Semtech",
    part: "RFM95W",
    kv: [
      ["Radio", "LoRa 433 MHz up to +20 dBm"],
      ["Supply", "1.8 - 3.7 V"],
      ["Interface", "SPI + DIO0 IRQ"],
    ],
  },
  xbee: {
    mfr: "Digi",
    part: "XBee 900HP",
    kv: [
      ["Radio", "900 MHz transparent serial link"],
      ["Supply", "2.8 - 3.4 V"],
      ["Interface", "UART 9600 baud"],
    ],
  },
  w25q128: {
    mfr: "Winbond",
    part: "W25Q128JV",
    kv: [
      ["Capacity", "16 MB NOR flash"],
      ["Supply", "2.7 - 3.6 V"],
      ["Interface", "SPI (tie WP and HOLD to 3.3 V)"],
    ],
  },
  sd: {
    mfr: "SD Association",
    part: "microSD SPI Breakout",
    kv: [
      ["Capacity", "8 GB SDHC"],
      ["Supply", "3.3 - 5.5 V"],
      ["Interface", "SPI"],
    ],
  },
  pyro2: {
    mfr: "Avionics",
    part: "Dual MOSFET Pyro Driver",
    kv: [
      ["Inputs", "FIRE1, FIRE2 (active-high GPIO)"],
      ["Supply", "Battery voltage 3.5 - 9 V"],
      ["Drive", "~2 A pulse for e-match ignition"],
    ],
  },
  sn65: {
    mfr: "Texas Instruments",
    part: "SN65HVD230",
    kv: [
      ["Function", "3.3 V CAN transceiver"],
      ["Termination", "120 ohm on both bus ends"],
    ],
  },
  cannode: {
    mfr: "Avionics",
    part: "Recovery-Bay CAN Node",
    kv: [
      ["Function", "Remote DEPLOY CAN listener"],
      ["Supply", "4.5 - 9 V"],
    ],
  },
  s300: {
    mfr: "Power",
    part: "1S LiPo 300 mAh + Regulator",
    kv: [
      ["Battery", "4.2 V full / 3.7 V nominal"],
      ["Outputs", "5 V boost, 3.3 V LDO"],
    ],
  },
  s850: {
    mfr: "Power",
    part: "1S LiPo 850 mAh + Regulator",
    kv: [
      ["Battery", "4.2 V full / 3.7 V nominal"],
      ["Outputs", "5 V, 3.3 V"],
    ],
  },
  s2000: {
    mfr: "Power",
    part: "2S LiPo + Buck Regulator",
    kv: [
      ["Battery", "8.4 V full / 7.4 V nominal"],
      ["Outputs", "5 V buck, 3.3 V LDO"],
    ],
  },
};
