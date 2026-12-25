export type MascotGender = "female" | "male";
export type MascotBodyVariant = "bust" | "full";

export interface MascotEntry {
  id: string;
  label: string;
  gender: MascotGender;
  hasBust: boolean;
  hasFull: boolean;
  directions: string;
  reactions: string;
  bustDirections: string;
  bustReactions: string;
}

function entry(
  id: string,
  label: string,
  gender: MascotGender,
  hasBust: boolean,
  hasFull: boolean,
): MascotEntry {
  const base = `/mascots/${id}`;
  const directions = `${base}-directions.webp`;
  const reactions = `${base}-reactions.webp`;
  const hasSeparateBustSheet = hasBust && hasFull;
  return {
    id,
    label,
    gender,
    hasBust,
    hasFull,
    directions,
    reactions,
    bustDirections: hasSeparateBustSheet ? `${base}-bust-directions.webp` : directions,
    bustReactions: hasSeparateBustSheet ? `${base}-bust-reactions.webp` : reactions,
  };
}

export const MASCOT_CATALOG: MascotEntry[] = [
  entry("emirati-astro-botanist", "Astro Botanist", "female", true, true),
  entry("emirati-helmet-astronaut-girl", "Helmet Astronaut", "female", true, true),
  entry("emirati-hijab-astronaut", "Hijab Astronaut", "female", true, true),
  entry("emirati-mars-pilot", "Mars Pilot", "female", true, true),
  entry("emirati-mission-commander", "Mission Commander", "female", true, true),
  entry("emirati-robotics-engineer", "Robotics Engineer", "female", true, true),
  entry("emirati-stargazer-girl", "Stargazer", "female", true, true),
  entry("emirati-white-hijab-cadet-girl", "Space Cadet", "female", true, true),
  entry("emirati-male-astro-botanist", "Astro Botanist", "male", true, true),
  entry("emirati-male-mars-pilot", "Mars Pilot", "male", true, true),
  entry("emirati-male-mission-commander", "Mission Commander", "male", true, true),
  entry("emirati-male-robotics-engineer", "Robotics Engineer", "male", true, true),
  entry("emirati-male-stargazer", "Stargazer", "male", true, true),
  entry("emirati-astronaut", "Astronaut", "male", true, false),
  entry("emirati-fullbody-astronaut", "Fullbody Astronaut", "male", false, true),
  entry("emirati-ghutra-astronaut", "Ghutra Astronaut", "male", false, true),
  entry("emirati-ghutra-cadet", "Ghutra Cadet", "male", true, false),
  entry("emirati-ghutra-kid", "Ghutra Kid", "male", true, false),
  entry("emirati-kid", "Space Kid", "male", true, false),
  entry("emirati-male-kandura-boy", "Kandura Explorer", "male", false, true),
];

export const DEFAULT_MASCOT_ID = "emirati-astro-botanist";

export function getMascotById(id?: string | null): MascotEntry | null {
  if (!id) return null;
  return MASCOT_CATALOG.find((m) => m.id === id) ?? null;
}

export function getMascotSheets(
  id?: string | null,
  variant: MascotBodyVariant = "full",
): { directions: string; reactions: string } {
  const m = getMascotById(id) ?? MASCOT_CATALOG[0];
  if (variant === "bust") {
    return { directions: m.bustDirections, reactions: m.bustReactions };
  }
  return { directions: m.directions, reactions: m.reactions };
}
