/// <reference types="vite/client" />

// Side-effect-only CSS package (no types shipped).
declare module "@fontsource-variable/inter";

declare module "@/features/drone-bench/DroneBench.jsx" {
  import type { ComponentType } from "react";

  export interface DroneBenchProps {
    storageKey?: string;
    initial?: Record<string, unknown>;
    serverState?: Record<string, unknown> | null;
    serverActiveKit?: "aio" | "bl" | "br";
    serverPhase?: string;
    initialOpenStep?: string | null;
    includedSteps?: Record<string, boolean>;
    stepGates?: Record<string, boolean>;
    frozenSteps?: string[];
    confirmedSteps?: string[];
    stepsValid?: Record<string, boolean>;
    pcbWaived?: boolean;
    attemptStatus?: string;
    confirmingStep?: string | null;
    readOnly?: boolean;
    onStateChange?: (payload: {
      active_kit: "aio" | "bl" | "br";
      active_step: string;
      state: Record<string, unknown>;
      pcb_waived: boolean;
      points_earned: number;
    }) => void;
    onConfirmStep?: (stepKey: string) => void | Promise<void | boolean>;
    onWaivePcb?: () => void | Promise<void | boolean>;
    onRunComplete?: (result: Record<string, unknown>, run?: Record<string, unknown>) => void;
    matchRoom?: () => Promise<[unknown, unknown]>;
    cohorts?: Array<{ id: string; name: string; program_name?: string | null }>;
    cohortId?: string;
    className?: string;
    onActiveStepChange?: (stepKey: string) => void;
  }

  const DroneBench: ComponentType<DroneBenchProps>;
  export default DroneBench;
}

declare module "@/features/drone-bench/components/FlightSimulator.jsx" {
  import type { ComponentType } from "react";
  export interface FlightSimulatorProps {
    soccer?: Record<string, unknown> | object;
    kit?: string;
    mission?: string;
    assist?: string;
    speed?: string;
    handling?: string;
    sens?: number;
    wind?: string;
    camera?: string;
    coach?: boolean;
    showTouch?: boolean;
    compact?: boolean;
    onAnalyze?: () => void;
    onAssistChange?: (assist: string) => void;
    onCameraChange?: (camera: string) => void;
    onFinish?: (result: Record<string, unknown>, run?: Record<string, unknown>) => void;
    onStart?: (run?: Record<string, unknown>) => void;
    onExitMatch?: () => void;
    autoFocus?: boolean;
    className?: string;
    match?: unknown;
    startSignal?: number;
    tuning?: Record<string, unknown> | null;
    preds?: Record<string, unknown> | null;
    replayAt?: { t?: number; paused?: boolean } | null;
  }
  const FlightSimulator: ComponentType<FlightSimulatorProps>;
  export default FlightSimulator;
}

declare module "@/features/drone-bench/components/MatchLobby.jsx" {
  import type { ComponentType } from "react";
  export function useMatch(opts: {
    enabled: boolean;
    settings?: Record<string, unknown>;
    onSettings?: (s: Record<string, unknown>) => void;
    onLive?: (h: Record<string, unknown>) => void;
    onToast?: (t: string) => void;
    getRoom?: () => Promise<[unknown, unknown]>;
    cohorts?: Array<{ id: string; name: string; program_name?: string | null }>;
    cohortId?: string;
  }): {
    s: { code: string; team: string; role: string; nick: string };
    state: string;
    connecting: boolean;
    code: string;
    err: string;
    room: unknown;
    lobby: unknown;
    host: Record<string, unknown> | null;
    join: (code: string) => Promise<void>;
    createMatch: (opts?: {
      cohortId?: string;
      maxPerSide?: number;
      durationS?: number;
      title?: string;
      handling?: string;
      sensitivity?: number;
    }) => Promise<unknown>;
    startMatch: () => Promise<void>;
    endMatch: () => Promise<void>;
    resolveMatch: (action: "claim_win" | "cancel") => Promise<void>;
    leaveRoom: () => Promise<void>;
    saveSettings: (patch: Record<string, unknown>) => void;
    players: () => Array<{
      peer: string;
      sameTab?: boolean;
      presence: { spectator?: boolean; team?: string; role?: string; d?: { m?: number; l?: number }; fly?: { a?: number } };
    }>;
    name: (p: unknown) => string;
    maxPerSide: () => number;
    canManage: () => boolean;
    setDesign: (c: unknown) => void;
    canStart: () => string | null;
  } | null;
  const MatchLobby: ComponentType<{ match: unknown; locked?: boolean; cohortId?: string }>;
  export default MatchLobby;
}

declare module "@/features/drone-bench/components/Toasts.jsx" {
  import type { ComponentType, ReactNode } from "react";
  export const useToasts: () => (text: string, kind?: string, ms?: number) => void;
  export const ToastHost: ComponentType<{ children?: ReactNode }>;
}

declare module "@/features/drone-bench/engine/soccer.js" {
  export interface SoccerDesignSpec {
    cage: string;
    motor: string;
    bat: string;
    ring: string;
    level: string;
  }
  export interface SoccerCalcResult {
    mass: number;
    legal: boolean;
    T: number;
    tg: number;
    tw: number;
    Ihov: number;
    ft: number;
    checks: Array<{ s: string; t: string }>;
  }
  export const SOC_MASS_MAX: number;
  export const SOC_FIXED: number;
  export const SOC_DEFAULT: SoccerDesignSpec;
  export const SOC_PARTS: Record<string, Array<{ id: string; n: string; g?: number }>>;
  export function socCalc(d: SoccerDesignSpec): SoccerCalcResult;
}

declare module "@/features/drone-bench/components/HandlingPicker.jsx" {
  import type { ComponentType } from "react";
  export interface HandlingPickerProps {
    value?: string;
    sens?: number;
    speed?: string;
    onChange?: (next: { handling: string; sens: number }) => void;
    locked?: boolean;
    compact?: boolean;
  }
  const HandlingPicker: ComponentType<HandlingPickerProps>;
  export default HandlingPicker;
}

declare module "@/features/drone-bench/engine/handling.js" {
  export const HANDLING: Record<
    string,
    { name: string; tag: string; legacy?: boolean; assist: string; angle: boolean; d: string }
  >;
  export const HANDLING_ORDER: string[];
  export const SENS_MIN: number;
  export const SENS_MAX: number;
  export function handlingLabel(id: string, sens?: number): string;
}

declare module "@/features/drone-bench/engine/missions.js" {
  export const ASSIST: Record<string, { name: string; d: string }>;
  export const SPEED: Record<string, { name: string; d: string }>;
}

declare module "@/features/drone-bench/engine/match.js" {
  export const MP_TEAM: { A: { n: string; c: string }; B: { n: string; c: string } };
  export function mpClean(c: string): string;
}
