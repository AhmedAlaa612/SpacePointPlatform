export type ArcadeMode = "explorer" | "engineer";

export function getStandaloneSimPath(
  provider: string,
  simKey: string,
  mode: ArcadeMode = "explorer",
): string {
  if (provider === "arcade") {
    return `/arcade/index.html?game=${encodeURIComponent(simKey)}&mode=${mode}&locked=1`;
  }
  if (provider === "rocketlab") {
    return "/rocketlab/index.html";
  }
  if (provider === "figure3d") {
    return `/nebula-sims/${encodeURIComponent(simKey)}.html`;
  }
  return `/nebula/sim/${encodeURIComponent(provider)}/${encodeURIComponent(simKey)}`;
}

export function getStandaloneSimUrl(
  provider: string,
  simKey: string,
  mode: ArcadeMode = "explorer",
): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://portal.spacepoint.ae";
  return `${origin}${getStandaloneSimPath(provider, simKey, mode)}`;
}
