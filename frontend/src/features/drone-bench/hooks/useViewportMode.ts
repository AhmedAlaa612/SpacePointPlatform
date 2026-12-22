import { useEffect, useState } from "react";

export interface ViewportMode {
  isCompact: boolean;
  isShortLandscape: boolean;
  isCoarse: boolean;
}

function readViewportMode(): ViewportMode {
  if (typeof window === "undefined") {
    return { isCompact: false, isShortLandscape: false, isCoarse: false };
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isCoarse =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  return {
    isCompact: w <= 1024 || h <= 580,
    isShortLandscape: h <= 540 && w > h,
    isCoarse,
  };
}

export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(readViewportMode);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const update = () => {
      const next = readViewportMode();
      setMode((prev) =>
        prev.isCompact === next.isCompact &&
        prev.isShortLandscape === next.isShortLandscape &&
        prev.isCoarse === next.isCoarse
          ? prev
          : next,
      );
    };

    const mql =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)")
        : null;

    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    mql?.addEventListener?.("change", update);
    update();

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      mql?.removeEventListener?.("change", update);
    };
  }, []);

  return mode;
}
