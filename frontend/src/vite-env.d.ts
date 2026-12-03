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
    onConfirmStep?: (stepKey: string) => void;
    onWaivePcb?: () => void;
    onRunComplete?: (result: Record<string, unknown>, run?: Record<string, unknown>) => void;
    matchRoom?: () => Promise<[unknown, unknown]>;
    teamMatchUrl?: string;
    className?: string;
    onActiveStepChange?: (stepKey: string) => void;
  }

  const DroneBench: ComponentType<DroneBenchProps>;
  export default DroneBench;
}
