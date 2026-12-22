declare module "@/features/drone-bench/store.js" {
  export function useBenchStore(
    key?: string,
    overrides?: Record<string, unknown>,
  ): [Record<string, unknown>, (action: Record<string, unknown>) => void];
}

declare module "@/features/drone-bench/phases/FlightLab.jsx" {
  import type { ComponentType } from "react";
  const FlightLab: ComponentType<{ state: Record<string, unknown>; dispatch: (a: Record<string, unknown>) => void }>;
  export default FlightLab;
}

declare module "@/features/drone-bench/phases/Mechanical.jsx" {
  import type { ComponentType } from "react";
  const Mechanical: ComponentType<{ state: Record<string, unknown>; dispatch: (a: Record<string, unknown>) => void }>;
  export default Mechanical;
}

declare module "@/features/drone-bench/phases/Electrical.jsx" {
  import type { ComponentType } from "react";
  const Electrical: ComponentType<{ state: Record<string, unknown>; dispatch: (a: Record<string, unknown>) => void }>;
  export default Electrical;
}

declare module "@/features/drone-bench/phases/Software.jsx" {
  import type { ComponentType } from "react";
  const Software: ComponentType<{ state: Record<string, unknown>; dispatch: (a: Record<string, unknown>) => void }>;
  export default Software;
}

declare module "@/features/drone-bench/phases/PCB.jsx" {
  import type { ComponentType } from "react";
  const PCB: ComponentType<{ state: Record<string, unknown>; dispatch: (a: Record<string, unknown>) => void }>;
  export default PCB;
}

declare module "@/features/nebula/RoverMathSim" {
  import type { ComponentType } from "react";
  const RoverMathSim: ComponentType<{ simKey?: string }>;
  export default RoverMathSim;
}
