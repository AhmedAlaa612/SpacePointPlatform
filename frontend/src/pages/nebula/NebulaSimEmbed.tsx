import { Suspense, lazy, useEffect, useState } from "react";
import { useParams } from "@tanstack/react-router";
import { SatkitAssembly } from "@/components/satkit/SatkitAssembly";
import { apiBaseUrl } from "@/api/client";
import { createBookReaderSession } from "@/api/lms_books";
import type { ContentLab } from "@/api/lms";

const DroneStandaloneSim = lazy(() => import("@/features/nebula/DroneStandaloneSim"));
const RoverMathSim = lazy(() => import("@/features/nebula/RoverMathSim"));
const HardwareLabBlock = lazy(() =>
  import("@/components/lms/interactive/HardwareLabBlock").then((m) => ({
    default: m.HardwareLabBlock,
  })),
);

const HARDWARE_LAB_TYPES = new Set<ContentLab["lab_type"]>(["uart", "i2c", "can", "spi"]);

function SimLoader() {
  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[#05030A] text-[#D6C7E1] text-sm font-medium">
      Loading simulation...
    </div>
  );
}

function BookSandboxEmbed({ simKey }: { simKey: string }) {
  const [bundleUrl, setBundleUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const decoded = decodeURIComponent(simKey || "");
    const sepIdx = decoded.indexOf(":");
    const bookId = sepIdx > -1 ? decoded.slice(0, sepIdx) : "";
    const spread = sepIdx > -1 ? decoded.slice(sepIdx + 1) : "";
    if (!bookId || !spread) {
      setError("Invalid book sandbox reference.");
      return;
    }

    let active = true;
    setBundleUrl(null);
    setError(null);
    createBookReaderSession(bookId, {
      spread,
      spreads: spread,
      standalone: true,
    })
      .then((res) => {
        if (active) setBundleUrl(`${apiBaseUrl}${res.bundle_url}`);
      })
      .catch(() => {
        if (active) setError("Sign in with book access to open this interactive sandbox.");
      });

    return () => {
      active = false;
    };
  }, [simKey]);

  if (error) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#05030A] text-[#D6C7E1] text-sm px-6 text-center">
        {error}
      </div>
    );
  }

  if (!bundleUrl) {
    return <SimLoader />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
      <iframe
        src={bundleUrl}
        title="Book Sandbox"
        className="w-full h-full border-0 block"
        allow="fullscreen"
      />
    </div>
  );
}

export default function NebulaSimEmbed() {
  const { provider = "", simKey = "" } = useParams({ strict: false }) as {
    provider?: string;
    simKey?: string;
  };

  if (provider === "rover") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
        <Suspense fallback={<SimLoader />}>
          <RoverMathSim simKey={simKey} />
        </Suspense>
      </div>
    );
  }

  if (provider === "figure3d") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
        <iframe
          src={`/nebula-sims/${encodeURIComponent(simKey)}.html`}
          title={simKey}
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />
      </div>
    );
  }

  if (provider === "book_sim") {
    return <BookSandboxEmbed simKey={simKey} />;
  }

  if (provider === "satkit") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A] flex items-center justify-center">
        <SatkitAssembly controls={true} height="100%" className="w-full h-full block" />
      </div>
    );
  }

  if (provider === "drone") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
        <Suspense fallback={<SimLoader />}>
          <DroneStandaloneSim simKey={simKey} />
        </Suspense>
      </div>
    );
  }

  if (provider === "hardware") {
    const labType = HARDWARE_LAB_TYPES.has(simKey as ContentLab["lab_type"])
      ? (simKey as ContentLab["lab_type"])
      : "uart";
    return (
      <div className="h-screen w-screen overflow-y-auto bg-[#05030A] p-6">
        <div className="max-w-5xl mx-auto">
          <Suspense fallback={<SimLoader />}>
            <HardwareLabBlock
              content={{
                lab_type: labType,
                title: `${labType.toUpperCase()} Interactive Lab`,
                config: {},
              }}
              onComplete={() => {}}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  if (provider === "arcade") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
        <iframe
          src={`/arcade/index.html?game=${encodeURIComponent(simKey)}&mode=explorer&locked=1`}
          title={simKey}
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />
      </div>
    );
  }

  if (provider === "rocketlab") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#05030A]">
        <iframe
          src="/rocketlab/index.html"
          title="RocketLab 3D"
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-[#05030A] text-[#D6C7E1] text-sm">
      Simulation not found
    </div>
  );
}
