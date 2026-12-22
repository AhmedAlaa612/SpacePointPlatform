import { Bot, Compass, Flame, Moon, Orbit, Rocket, Satellite, Star, Telescope, Zap, type LucideIcon } from "lucide-react"

/** Legacy icon presets kept strictly for rendering old saved avatars —
 * the picker shows mascots only. */
export const AVATAR_PRESETS: { key: string; icon: LucideIcon; label: string }[] = [
  { key: "rocket", icon: Rocket, label: "Rocket" },
  { key: "satellite", icon: Satellite, label: "Satellite" },
  { key: "telescope", icon: Telescope, label: "Telescope" },
  { key: "orbit", icon: Orbit, label: "Orbit" },
  { key: "star", icon: Star, label: "Star" },
  { key: "moon", icon: Moon, label: "Moon" },
  { key: "zap", icon: Zap, label: "Lightning" },
  { key: "flame", icon: Flame, label: "Flame" },
  { key: "compass", icon: Compass, label: "Compass" },
  { key: "bot", icon: Bot, label: "Bot" },
]

export interface MascotAvatarPreset {
  key: string
  label: string
  gender: "male" | "female"
  form: "bust" | "full"
  scale?: number
  directions: string
  reactions: string
}

const m = (
  key: string,
  label: string,
  gender: MascotAvatarPreset["gender"],
  form: MascotAvatarPreset["form"],
  scale?: number,
): MascotAvatarPreset => ({
  key,
  label,
  gender,
  form,
  scale,
  directions: `/mascots/${key}-directions.webp?v=2`,
  reactions: `/mascots/${key}-reactions.webp?v=2`,
})

/** Mirrors `backend/app/services/games/avatars.py::MASCOT_AVATAR_PRESETS`.
 * Includes both half-body (bust) and full-body variants, excluding
 * Ceremonial Bisht, Kandura Heritage, Tasa Princess, and Mukhawar Heritage. */
export const MASCOT_PRESETS: MascotAvatarPreset[] = [
  // Male — half-body / portrait
  m("emirati-astronaut", "Astronaut", "male", "bust", 1.08),
  m("emirati-kid", "Cadet", "male", "bust"),
  m("emirati-ghutra-cadet", "Ghutra Cadet", "male", "bust"),
  m("emirati-ghutra-kid", "Ghutra Kid", "male", "bust"),
  m("emirati-male-mission-commander-bust", "Commander", "male", "bust", 1.18),
  m("emirati-male-mars-pilot-bust", "Mars Pilot", "male", "bust", 1.18),
  m("emirati-male-robotics-engineer-bust", "Robotics Engineer", "male", "bust", 1.18),
  m("emirati-male-astro-botanist-bust", "Astro Botanist", "male", "bust", 1.18),
  m("emirati-male-stargazer-bust", "Stargazer", "male", "bust", 1.18),
  // Male — full-body
  m("emirati-ghutra-astronaut", "Ghutra Astronaut", "male", "full"),
  m("emirati-fullbody-astronaut", "Astronaut (Full)", "male", "full", 1.18),
  m("emirati-male-mission-commander", "Commander (Full)", "male", "full"),
  m("emirati-male-mars-pilot", "Mars Pilot (Full)", "male", "full"),
  m("emirati-male-robotics-engineer", "Robotics Engineer (Full)", "male", "full"),
  m("emirati-male-astro-botanist", "Astro Botanist (Full)", "male", "full"),
  m("emirati-male-stargazer", "Stargazer (Full)", "male", "full"),
  m("emirati-male-kandura-boy", "Kandura Boy (Full)", "male", "full"),
  // Female — half-body / portrait
  m("emirati-hijab-astronaut-bust", "Hijab Astronaut", "female", "bust", 1.24),
  m("emirati-helmet-astronaut-girl-bust", "Helmet Astronaut", "female", "bust", 1.18),
  m("emirati-white-hijab-cadet-girl-bust", "Cadet", "female", "bust", 1.18),
  m("emirati-mission-commander-bust", "Commander", "female", "bust", 1.18),
  m("emirati-mars-pilot-bust", "Mars Pilot", "female", "bust", 1.18),
  m("emirati-robotics-engineer-bust", "Robotics Engineer", "female", "bust", 1.18),
  m("emirati-astro-botanist-bust", "Astro Botanist", "female", "bust", 1.18),
  m("emirati-stargazer-girl-bust", "Stargazer", "female", "bust", 1.18),
  // Female — full-body
  m("emirati-hijab-astronaut", "Hijab Astronaut (Full)", "female", "full"),
  m("emirati-helmet-astronaut-girl", "Helmet Astronaut (Full)", "female", "full"),
  m("emirati-white-hijab-cadet-girl", "Cadet (Full)", "female", "full"),
  m("emirati-mission-commander", "Commander (Full)", "female", "full"),
  m("emirati-mars-pilot", "Mars Pilot (Full)", "female", "full"),
  m("emirati-robotics-engineer", "Robotics Engineer (Full)", "female", "full"),
  m("emirati-astro-botanist", "Astro Botanist (Full)", "female", "full"),
  m("emirati-stargazer-girl", "Stargazer (Full)", "female", "full"),
]

export const AVATAR_ICON_BY_KEY: Record<string, LucideIcon> = Object.fromEntries(
  AVATAR_PRESETS.map((p) => [p.key, p.icon]),
)

export const MASCOT_BY_KEY: Record<string, MascotAvatarPreset> = Object.fromEntries(
  MASCOT_PRESETS.map((p) => [p.key, p]),
)
