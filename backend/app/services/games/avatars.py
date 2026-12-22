"""Live games — avatar presets (world-class rework, avatar/nickname picker).

Supports SpacePoint's Emirati space mascot sprite sheets
(`frontend/public/mascots/<slug>-directions.webp`), both half-body (bust) and
full-body variants (excluding Ceremonial Bisht, Kandura Heritage, Tasa Princess,
and Mukhawar Heritage). Original lucide icon keys are kept silently in
`AVATAR_PRESETS` only so existing saved accounts never break on validation.
"""

ICON_AVATAR_PRESETS: frozenset[str] = frozenset({
    "rocket", "satellite", "telescope", "orbit", "star",
    "moon", "zap", "flame", "compass", "bot",
})

MASCOT_AVATAR_PRESETS: frozenset[str] = frozenset({
    # Original portal mascots (head + full body)
    "emirati-astronaut",
    "emirati-kid",
    "emirati-ghutra-astronaut",
    "emirati-ghutra-cadet",
    "emirati-ghutra-kid",
    "emirati-fullbody-astronaut",
    # Half-body (bust) — Female (excluding Tasa & Mukhawar)
    "emirati-hijab-astronaut-bust",
    "emirati-helmet-astronaut-girl-bust",
    "emirati-white-hijab-cadet-girl-bust",
    "emirati-mission-commander-bust",
    "emirati-mars-pilot-bust",
    "emirati-robotics-engineer-bust",
    "emirati-astro-botanist-bust",
    "emirati-stargazer-girl-bust",
    # Half-body (bust) — Male (excluding Bisht & Kandura)
    "emirati-male-mission-commander-bust",
    "emirati-male-mars-pilot-bust",
    "emirati-male-robotics-engineer-bust",
    "emirati-male-astro-botanist-bust",
    "emirati-male-stargazer-bust",
    # Full-body — Male (excluding Ceremonial Bisht)
    "emirati-male-mission-commander",
    "emirati-male-mars-pilot",
    "emirati-male-robotics-engineer",
    "emirati-male-astro-botanist",
    "emirati-male-stargazer",
    "emirati-male-kandura-boy",
    # Full-body — Female (excluding Tasa & Mukhawar)
    "emirati-hijab-astronaut",
    "emirati-helmet-astronaut-girl",
    "emirati-white-hijab-cadet-girl",
    "emirati-mission-commander",
    "emirati-mars-pilot",
    "emirati-robotics-engineer",
    "emirati-astro-botanist",
    "emirati-stargazer-girl",
})

AVATAR_PRESETS: frozenset[str] = ICON_AVATAR_PRESETS | MASCOT_AVATAR_PRESETS
