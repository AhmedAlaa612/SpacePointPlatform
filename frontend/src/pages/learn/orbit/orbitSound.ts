/**
 * Web Audio sound effects ported directly from the original Orbit app.
 * Zero audio asset files required; respects `localStorage["orbit-sound"]`
 * (enabled by default unless set to `"off"`).
 */

const SOUND_KEY = "orbit-sound";

interface ToneSpec {
  f: number;
  t: number;
  d: number;
  type?: OscillatorType;
  v?: number;
  to?: number;
}

let audioCtx: AudioContext | null = null;

export function isOrbitSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setOrbitSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? "on" : "off");
  } catch {
    // ignore storage failures (private mode, quota, etc.)
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  audioCtx ??= new Ctor();
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTones(tones: ToneSpec[], gainLevel = 0.18): void {
  if (!isOrbitSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const master = ctx.createGain();
  master.gain.value = gainLevel;
  master.connect(ctx.destination);

  const now = ctx.currentTime + 0.01;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = tone.type ?? "sine";
    osc.frequency.setValueAtTime(tone.f, now + tone.t);
    if (tone.to) {
      osc.frequency.exponentialRampToValueAtTime(tone.to, now + tone.t + tone.d);
    }
    const peak = tone.v ?? 1;
    env.gain.setValueAtTime(1e-4, now + tone.t);
    env.gain.exponentialRampToValueAtTime(peak, now + tone.t + 0.012);
    env.gain.exponentialRampToValueAtTime(1e-4, now + tone.t + tone.d);
    osc.connect(env).connect(master);
    osc.start(now + tone.t);
    osc.stop(now + tone.t + tone.d + 0.05);
  }
}

function vibrate(pattern: number | number[]): void {
  try {
    if (isOrbitSoundEnabled()) {
      navigator.vibrate?.(pattern);
    }
  } catch {
    // ignore unsupported vibration API
  }
}

export const orbitSfx = {
  tap: () => playTones([{ f: 900, t: 0, d: 0.04, type: "triangle", v: 0.4 }], 0.12),
  correct: () =>
    playTones([
      { f: 880, t: 0, d: 0.12, type: "triangle" },
      { f: 1318.5, t: 0.09, d: 0.22, type: "triangle" },
      { f: 2637, t: 0.09, d: 0.18, v: 0.15 },
    ]),
  wrong: () => {
    playTones(
      [
        { f: 220, t: 0, d: 0.18, type: "square", v: 0.35, to: 140 },
        { f: 165, t: 0.12, d: 0.22, type: "triangle", v: 0.5, to: 110 },
      ],
      0.14,
    );
    vibrate(80);
  },
  fuel: () => playTones([{ f: 600, t: 0.25, d: 0.25, type: "sawtooth", v: 0.12, to: 200 }], 0.1),
  complete: () =>
    playTones([
      { f: 523.25, t: 0, d: 0.18, type: "triangle" },
      { f: 659.25, t: 0.1, d: 0.18, type: "triangle" },
      { f: 783.99, t: 0.2, d: 0.18, type: "triangle" },
      { f: 1046.5, t: 0.3, d: 0.45, type: "triangle" },
      { f: 2093, t: 0.3, d: 0.4, v: 0.12 },
    ]),
  empty: () => {
    playTones([
      { f: 392, t: 0, d: 0.22, type: "triangle" },
      { f: 311.13, t: 0.18, d: 0.22, type: "triangle" },
      { f: 196, t: 0.36, d: 0.5, type: "triangle", to: 130 },
    ]);
    vibrate([60, 40, 120]);
  },
  refuel: () =>
    playTones([
      { f: 300, t: 0, d: 0.35, type: "triangle", to: 1200 },
      { f: 1567.98, t: 0.3, d: 0.25, type: "triangle" },
    ]),
};
