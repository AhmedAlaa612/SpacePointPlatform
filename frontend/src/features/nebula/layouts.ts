import type { DeckFormat, NebulaCanvasElement } from "@/types/nebula";

export interface NebulaLayoutPreset {
  id: string;
  name: string;
  format: DeckFormat;
  category: string;
  bg?: string;
  elements_json: Array<Omit<NebulaCanvasElement, "id">>;
}

export function cloneLayoutElements(
  els: Array<Omit<NebulaCanvasElement, "id"> | NebulaCanvasElement>,
): NebulaCanvasElement[] {
  return els.map((el) => ({
    ...(JSON.parse(JSON.stringify(el)) as NebulaCanvasElement),
    id: `el_${Math.random().toString(36).slice(2, 9)}`,
  }));
}

export const BUILTIN_LAYOUTS: NebulaLayoutPreset[] = [
  // ── 16:9 Presentations ────────────────────────────────────────────────────
  {
    id: "builtin-title-cover",
    name: "Title Cover",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "SPACEPOINT", x: 96, y: 180, w: 230, h: 48, fill: "#653F84", color: "#FFFFFF", size: 20, b: true, al: "c" },
      { k: "text", text: "Mission Title Goes Here", x: 96, y: 260, w: 1200, h: 190, size: 84, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Subtitle, cohort name, or session date", x: 96, y: 470, w: 960, h: 80, size: 34, b: false, color: "#D6C7E1", al: "l" },
      { k: "shape", shape: "line", x: 96, y: 600, w: 320, h: 8, stroke: "#A880FF", sw: 6 },
      { k: "text", text: "Instructor Name", x: 96, y: 636, w: 500, h: 48, size: 26, b: true, color: "#A880FF", al: "l" },
    ],
  },
  {
    id: "builtin-section-divider",
    name: "Section Divider",
    format: "16:9",
    category: "Presentation",
    bg: "#1A0F26",
    elements_json: [
      { k: "shape", shape: "round", x: 96, y: 240, w: 16, h: 360, fill: "#A880FF", stroke: "#A880FF", sw: 0, radius: 8 },
      { k: "text", text: "SECTION 02", x: 148, y: 260, w: 420, h: 48, size: 26, b: true, color: "#A880FF", al: "l" },
      { k: "text", text: "Hands-On Lab Build", x: 148, y: 324, w: 1180, h: 160, size: 78, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Key goals and safety checkpoints for the next 30 minutes.", x: 148, y: 500, w: 980, h: 90, size: 32, b: false, color: "#D6C7E1", al: "l" },
    ],
  },
  {
    id: "builtin-two-column",
    name: "Two-Column Split",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "COMPARE", x: 96, y: 76, w: 180, h: 42, fill: "#653F84", color: "#FFFFFF", size: 18, b: true, al: "c" },
      { k: "text", text: "Side-by-Side Breakdown", x: 96, y: 136, w: 1400, h: 88, size: 56, b: true, color: "#FFFFFF", al: "l" },
      { k: "shape", shape: "round", x: 96, y: 256, w: 676, h: 520, fill: "#2D203C", stroke: "#653F84", sw: 2, radius: 16 },
      { k: "text", text: "Column A", x: 136, y: 296, w: 596, h: 58, size: 34, b: true, color: "#A880FF", al: "l" },
      { k: "text", text: "- Key observation one\n- Supporting evidence\n- Recommended action", x: 136, y: 374, w: 596, h: 340, size: 30, b: false, color: "#FFFFFF", al: "l" },
      { k: "shape", shape: "round", x: 828, y: 256, w: 676, h: 520, fill: "#2D203C", stroke: "#653F84", sw: 2, radius: 16 },
      { k: "text", text: "Column B", x: 868, y: 296, w: 596, h: 58, size: 34, b: true, color: "#A880FF", al: "l" },
      { k: "text", text: "- Alternative approach\n- Trade-off to consider\n- Expected outcome", x: 868, y: 374, w: 596, h: 340, size: 30, b: false, color: "#FFFFFF", al: "l" },
    ],
  },
  {
    id: "builtin-photo-caption",
    name: "Photo + Caption",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [
      { k: "image", x: 96, y: 112, w: 860, h: 660, label: "Upload mission photo", fit: "cover", radius: 16 },
      { k: "badge", text: "FIELD NOTE", x: 1016, y: 160, w: 200, h: 42, fill: "#653F84", color: "#FFFFFF", size: 18, b: true, al: "c" },
      { k: "text", text: "Visual Highlight", x: 1016, y: 228, w: 488, h: 120, size: 52, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Add context, hardware callouts, or observations students should notice inside the image.", x: 1016, y: 370, w: 488, h: 240, size: 30, b: false, color: "#D6C7E1", al: "l" },
      { k: "qr", x: 1016, y: 618, w: 150, h: 150, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" },
    ],
  },
  {
    id: "builtin-kpi-cards",
    name: "3 Metric KPI Cards",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "METRICS", x: 96, y: 84, w: 170, h: 42, fill: "#653F84", color: "#FFFFFF", size: 18, b: true, al: "c" },
      { k: "text", text: "Mission Telemetry Summary", x: 96, y: 146, w: 1400, h: 88, size: 56, b: true, color: "#FFFFFF", al: "l" },
      { k: "metric", text: "420 km", sub: "Target orbit altitude", x: 96, y: 290, w: 432, h: 320, fill: "#1A0F26", color: "#A880FF", size: 64 },
      { k: "metric", text: "98.4%", sub: "Packet delivery rate", x: 584, y: 290, w: 432, h: 320, fill: "#1A0F26", color: "#A880FF", size: 64 },
      { k: "metric", text: "1.3 kg", sub: "1U CubeSat mass limit", x: 1072, y: 290, w: 432, h: 320, fill: "#1A0F26", color: "#A880FF", size: 64 },
      { k: "text", text: "Double-click metrics or use the inspector to customize values and captions.", x: 96, y: 668, w: 1400, h: 64, size: 26, b: false, color: "#D6C7E1", al: "c" },
    ],
  },
  {
    id: "builtin-data-table",
    name: "Data Table",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "SCHEDULE", x: 96, y: 76, w: 180, h: 42, fill: "#653F84", color: "#FFFFFF", size: 18, b: true, al: "c" },
      { k: "text", text: "Subsystem Power Budget", x: 96, y: 136, w: 1400, h: 84, size: 54, b: true, color: "#FFFFFF", al: "l" },
      {
        k: "table",
        x: 96,
        y: 256,
        w: 1408,
        h: 440,
        headerBg: "#653F84",
        fill: "#1A0F26",
        color: "#FFFFFF",
        stroke: "#653F84",
        size: 24,
        rows: [
          ["Subsystem", "Peak Power", "Duty Cycle", "Owner"],
          ["OBC Flight Computer", "1.2 W", "100%", "Avionics"],
          ["S-Band Radio", "4.5 W", "15%", "Comms"],
          ["Camera Payload", "2.8 W", "25%", "Payload"],
          ["ADCS Reaction Wheels", "1.9 W", "40%", "Control"],
        ],
      },
    ],
  },
  {
    id: "builtin-quote",
    name: "Key Takeaway Quote",
    format: "16:9",
    category: "Presentation",
    bg: "#05030A",
    elements_json: [
      { k: "shape", shape: "round", x: 160, y: 180, w: 1280, h: 520, fill: "#1A0F26", stroke: "#653F84", sw: 2, radius: 16 },
      { k: "text", text: "Spaceflight rewards teams who test early, measure honestly, and document every iteration.", x: 240, y: 270, w: 1120, h: 240, size: 54, b: true, italic: true, color: "#FFFFFF", al: "c" },
      { k: "shape", shape: "line", x: 700, y: 540, w: 200, h: 8, stroke: "#A880FF", sw: 5 },
      { k: "text", text: "SpacePoint Engineering Principle", x: 240, y: 576, w: 1120, h: 60, size: 28, b: false, color: "#A880FF", al: "c" },
    ],
  },
  {
    id: "builtin-blank-16-9",
    name: "Blank Canvas",
    format: "16:9",
    category: "Presentation",
    bg: "#231134",
    elements_json: [],
  },

  // ── A4 Flyers & Mission Posters ───────────────────────────────────────────
  {
    id: "builtin-a4-flyer",
    name: "Event Flyer",
    format: "a4",
    category: "Flyer",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "WORKSHOP REGISTRATION", x: 96, y: 96, w: 360, h: 54, fill: "#653F84", color: "#FFFFFF", size: 22, b: true, al: "c" },
      { k: "text", text: "Build Your First CubeSat", x: 96, y: 188, w: 1048, h: 190, size: 84, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Hands-on space engineering bootcamp for students aged 14-18.", x: 96, y: 400, w: 1000, h: 110, size: 36, b: false, color: "#D6C7E1", al: "l" },
      { k: "image", x: 96, y: 550, w: 1048, h: 600, label: "Upload event photo", fit: "cover", radius: 16 },
      { k: "shape", shape: "round", x: 96, y: 1210, w: 680, h: 320, fill: "#1A0F26", stroke: "#653F84", sw: 2, radius: 16 },
      { k: "text", text: "Date: Saturday, 10 AM - 4 PM\nVenue: SpacePoint Lab, Abu Dhabi\nSeats: Limited to 30 teams", x: 140, y: 1264, w: 590, h: 220, size: 32, b: true, color: "#FFFFFF", al: "l" },
      { k: "qr", x: 844, y: 1210, w: 300, h: 300, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" },
      { k: "text", text: "Scan to register", x: 844, y: 1528, w: 300, h: 48, size: 26, b: true, color: "#A880FF", al: "c" },
    ],
  },
  {
    id: "builtin-mission-poster",
    name: "Mission Poster",
    format: "a4",
    category: "Poster",
    bg: "#1A0F26",
    elements_json: [
      { k: "badge", text: "TEAM MISSION POSTER", x: 96, y: 80, w: 340, h: 50, fill: "#A880FF", color: "#140D21", size: 20, b: true, al: "c" },
      { k: "text", text: "Team Name & Callsign", x: 96, y: 156, w: 1048, h: 120, size: 70, b: true, color: "#FFFFFF", al: "l" },
      { k: "shape", shape: "round", x: 96, y: 310, w: 1048, h: 210, fill: "#2D203C", stroke: "#653F84", sw: 2, radius: 14 },
      { k: "text", text: "MISSION OBJECTIVE", x: 136, y: 336, w: 500, h: 40, size: 22, b: true, color: "#A880FF", al: "l" },
      { k: "text", text: "Summarize the primary scientific or engineering goal of your mission in two sentences.", x: 136, y: 388, w: 968, h: 110, size: 28, b: false, color: "#FFFFFF", al: "l" },
      { k: "image", x: 96, y: 560, w: 1048, h: 500, label: "System architecture diagram", fit: "contain", radius: 14 },
      { k: "metric", text: "2.4 GHz", sub: "Comms Link", x: 96, y: 1100, w: 324, h: 220, fill: "#231134", color: "#A880FF", size: 52 },
      { k: "metric", text: "120 min", sub: "Battery Life", x: 458, y: 1100, w: 324, h: 220, fill: "#231134", color: "#A880FF", size: 52 },
      { k: "metric", text: "3 Sensors", sub: "Payload Suite", x: 820, y: 1100, w: 324, h: 220, fill: "#231134", color: "#A880FF", size: 52 },
      { k: "shape", shape: "round", x: 96, y: 1360, w: 1048, h: 260, fill: "#2D203C", stroke: "#653F84", sw: 2, radius: 14 },
      { k: "text", text: "KEY FINDINGS & NEXT STEPS", x: 136, y: 1388, w: 600, h: 40, size: 22, b: true, color: "#A880FF", al: "l" },
      { k: "text", text: "- Prototype passed bench testing\n- Weight reduced by 12% after frame revision\n- Ready for launch rehearsal", x: 136, y: 1440, w: 968, h: 160, size: 28, b: false, color: "#FFFFFF", al: "l" },
    ],
  },

  // ── Social Formats ────────────────────────────────────────────────────────
  {
    id: "builtin-social-square",
    name: "Square Social Post",
    format: "1:1",
    category: "Social",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "NEW COHORT OPEN", x: 80, y: 96, w: 300, h: 52, fill: "#A880FF", color: "#140D21", size: 22, b: true, al: "c" },
      { k: "text", text: "Launch Your Space Journey", x: 80, y: 190, w: 920, h: 240, size: 84, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Hands-on workshops for ambitious builders across the UAE.", x: 80, y: 470, w: 840, h: 130, size: 36, b: false, color: "#D6C7E1", al: "l" },
      { k: "shape", shape: "line", x: 80, y: 650, w: 220, h: 8, stroke: "#A880FF", sw: 6 },
      { k: "qr", x: 760, y: 740, w: 240, h: 240, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" },
      { k: "text", text: "spacepoint.ae", x: 80, y: 890, w: 480, h: 60, size: 34, b: true, color: "#A880FF", al: "l" },
    ],
  },
  {
    id: "builtin-social-portrait",
    name: "Portrait Social Post",
    format: "4:5",
    category: "Social",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "PROGRAM HIGHLIGHT", x: 80, y: 96, w: 330, h: 52, fill: "#653F84", color: "#FFFFFF", size: 20, b: true, al: "c" },
      { k: "text", text: "Engineering Tomorrow", x: 80, y: 186, w: 920, h: 220, size: 80, b: true, color: "#FFFFFF", al: "l" },
      { k: "image", x: 80, y: 440, w: 920, h: 560, label: "Upload feature image", fit: "cover", radius: 16 },
      { k: "text", text: "Join our next session and build working flight hardware.", x: 80, y: 1050, w: 920, h: 120, size: 34, b: false, color: "#D6C7E1", al: "l" },
      { k: "text", text: "Apply at spacepoint.ae", x: 80, y: 1200, w: 600, h: 60, size: 32, b: true, color: "#A880FF", al: "l" },
    ],
  },
  {
    id: "builtin-story-card",
    name: "Vertical Story Card",
    format: "9:16",
    category: "Social",
    bg: "#1A0F26",
    elements_json: [
      { k: "badge", text: "LIVE THIS WEEK", x: 80, y: 180, w: 280, h: 52, fill: "#A880FF", color: "#140D21", size: 22, b: true, al: "c" },
      { k: "text", text: "Ready for Liftoff?", x: 80, y: 290, w: 920, h: 240, size: 96, b: true, color: "#FFFFFF", al: "l" },
      { k: "image", x: 80, y: 580, w: 920, h: 720, label: "Upload vertical visual", fit: "cover", radius: 18 },
      { k: "text", text: "Tap the link or scan below to claim your seat.", x: 80, y: 1360, w: 920, h: 120, size: 36, b: false, color: "#D6C7E1", al: "c" },
      { k: "qr", x: 400, y: 1520, w: 280, h: 280, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" },
    ],
  },
  {
    id: "builtin-wide-banner",
    name: "Wide Banner",
    format: "wide",
    category: "Banner",
    bg: "#231134",
    elements_json: [
      { k: "badge", text: "ANNOUNCEMENT", x: 64, y: 96, w: 250, h: 44, fill: "#653F84", color: "#FFFFFF", size: 18, b: true, al: "c" },
      { k: "text", text: "SpacePoint Innovation Challenge", x: 64, y: 170, w: 760, h: 180, size: 60, b: true, color: "#FFFFFF", al: "l" },
      { k: "text", text: "Register your school team before the deadline.", x: 64, y: 380, w: 720, h: 80, size: 28, b: false, color: "#D6C7E1", al: "l" },
      { k: "qr", x: 896, y: 170, w: 240, h: 240, data: "https://spacepoint.ae", color: "#140D21", bg: "#FFFFFF", ecl: "M" },
      { k: "text", text: "Scan to apply", x: 896, y: 426, w: 240, h: 42, size: 22, b: true, color: "#A880FF", al: "c" },
    ],
  },
];
