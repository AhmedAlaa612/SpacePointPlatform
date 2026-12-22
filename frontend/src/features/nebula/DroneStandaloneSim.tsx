import "@/features/drone-bench/styles.css";
import { useBenchStore } from "@/features/drone-bench/store.js";
import { ToastHost } from "@/features/drone-bench/components/Toasts.jsx";
import FlightLab from "@/features/drone-bench/phases/FlightLab.jsx";
import Mechanical from "@/features/drone-bench/phases/Mechanical.jsx";
import Electrical from "@/features/drone-bench/phases/Electrical.jsx";
import Software from "@/features/drone-bench/phases/Software.jsx";
import PCB from "@/features/drone-bench/phases/PCB.jsx";

export default function DroneStandaloneSim({ simKey }: { simKey: string }) {
  const isPcb = simKey === "drone-pcb";
  const [state, dispatch] = useBenchStore(
    isPcb ? "nebula-drone-pcb-v1" : "nebula-drone-sim-v1",
    isPcb ? { kit: "bl" } : undefined,
  );

  return (
    <ToastHost>
      <div className="db-app h-screen w-screen overflow-hidden flex flex-col">
        {simKey === "drone-mechanical" ? (
          <Mechanical state={state} dispatch={dispatch} />
        ) : simKey === "drone-electrical" ? (
          <Electrical state={state} dispatch={dispatch} />
        ) : simKey === "drone-software" ? (
          <Software state={state} dispatch={dispatch} />
        ) : simKey === "drone-pcb" ? (
          <PCB state={state} dispatch={dispatch} />
        ) : (
          <FlightLab state={state} dispatch={dispatch} />
        )}
      </div>
    </ToastHost>
  );
}
