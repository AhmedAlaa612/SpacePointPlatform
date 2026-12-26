export type DeckFormat = "16:9" | "1:1" | "4:5" | "9:16" | "a4" | "wide";
export type DeckStatus = "draft" | "in_review" | "approved";
export type TeamAccess = "org_members" | "managers_only" | "private";
export type LogoPos = "bl" | "bc" | "tl" | "br";
export type ScopeType = "program" | "cohort" | "session";
export type InstructorAccess = "fixed" | "editable";

export interface NebulaFormatSpec {
  label: string;
  short: string;
  w: number;
  h: number;
}

export const NEBULA_FORMATS: Record<DeckFormat, NebulaFormatSpec> = {
  "16:9": { label: "16:9 Presentation", short: "16:9", w: 1600, h: 900 },
  "1:1": { label: "1:1 Square Post", short: "1:1", w: 1080, h: 1080 },
  "4:5": { label: "4:5 Portrait Post", short: "4:5", w: 1080, h: 1350 },
  "9:16": { label: "9:16 Story", short: "9:16", w: 1080, h: 1920 },
  a4: { label: "A4 Flyer / Poster", short: "A4", w: 1240, h: 1754 },
  wide: { label: "Wide Banner", short: "Wide", w: 1200, h: 628 },
};

export interface NebulaThemeTokens {
  name: string;
  bg: string;
  bgImage?: string;
  panel: string;
  deep: string;
  ink: string;
  muted: string;
  accent: string;
  cta: string;
  border: string;
}

export const NEBULA_THEMES: Record<string, NebulaThemeTokens> = {
  workshop: {
    name: "SpacePoint Workshop",
    bg: "#26222E",
    bgImage: "/nebula-themes/workshop-bg.webp",
    panel: "#3A3446",
    deep: "#292633",
    ink: "#FFFFFF",
    muted: "#CFC6DD",
    accent: "#B9A3F5",
    cta: "#653F84",
    border: "#653F84",
  },
  mission: {
    name: "Mission Blue",
    bg: "#0A2648",
    panel: "#11406F",
    deep: "#0C2F55",
    ink: "#FFFFFF",
    muted: "#BCD3EA",
    accent: "#8FD3FF",
    cta: "#1F5D93",
    border: "#2E6DA4",
  },
  night: {
    name: "SpacePoint Night",
    bg: "#1B0E2A",
    panel: "#2A1544",
    deep: "#24133A",
    ink: "#F6F0FC",
    muted: "#C9BDD8",
    accent: "#C09BE8",
    cta: "#653F84",
    border: "#4A2A70",
  },
  day: {
    name: "SpacePoint Day",
    bg: "#F3F0EC",
    panel: "#FFFFFF",
    deep: "#EBE5F2",
    ink: "#231134",
    muted: "#5D5068",
    accent: "#653F84",
    cta: "#653F84",
    border: "#D7D2CB",
  },
  // Aliases kept for existing saved decks
  light: {
    name: "SpacePoint Light",
    bg: "#FFFFFF",
    panel: "#F1EEF7",
    deep: "#E4DFF0",
    ink: "#140D21",
    muted: "#5B4D6B",
    accent: "#653F84",
    cta: "#653F84",
    border: "#D6C7E1",
  },
  midnight: {
    name: "Midnight Violet",
    bg: "#05030A",
    panel: "#1A0F26",
    deep: "#231134",
    ink: "#FFFFFF",
    muted: "#D6C7E1",
    accent: "#A880FF",
    cta: "#653F84",
    border: "#2E203C",
  },
};

export interface NebulaCanvasElement {
  id: string;
  k: "text" | "badge" | "shape" | "metric" | "image" | "qr" | "table" | "icon" | "chart";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  sub?: string;
  src?: string;
  label?: string;
  data?: string;
  size?: number;
  b?: boolean;
  italic?: boolean;
  al?: "l" | "c" | "r";
  dir?: "ltr" | "rtl";
  color?: string;
  fill?: string;
  stroke?: string;
  sw?: number;
  bg?: string;
  lock?: boolean;
  angle?: number;
  opacity?: number;
  shape?: "rect" | "round" | "circle" | "triangle" | "polygon" | "line" | "arrow";
  sides?: number;
  radius?: number;
  fit?: "cover" | "contain";
  ecl?: "L" | "M" | "Q" | "H";
  rows?: string[][];
  headerBg?: string;
  iconName?: string;
  iconId?: string;
  svg?: string;
  colorable?: boolean;
  chartType?: "bar" | "line" | "area" | "pie" | "donut";
  chartTitle?: string;
  chartLabels?: string[];
  chartValues?: number[];
  chartColors?: string[];
  chartUnit?: string;
}

export type NebulaQuestionKind =
  | "choice"
  | "thisorthat"
  | "number"
  | "match"
  | "order"
  | "words"
  | "rating"
  | "open";

export interface NebulaQuestionOption {
  text: string;
  correct?: boolean;
  pair?: string;
}

export interface NebulaSlide {
  id: string;
  type: "canvas" | "book" | "simulation" | "question" | "media" | "live_game" | "html" | "pdf";
  title: string;
  notes?: string;
  hidden?: boolean;
  bg?: string;
  bgImage?: string | null;
  themeId?: string | null;
  // canvas
  els?: NebulaCanvasElement[];
  // book
  book_id?: string;
  book_title?: string;
  chapter_key?: string;
  chapter_title?: string;
  spreads?: Array<{ spread: string; title_en: string; title_ar?: string | null }>;
  show_qr?: boolean;
  // simulation
  provider?: "arcade" | "rocketlab" | "drone" | "satkit" | "rover_math" | "rover" | "hardware" | "figure3d" | "book_sim";
  target_id?: string;
  sim_title?: string;
  // question
  kind?: NebulaQuestionKind;
  badge?: string;
  options?: NebulaQuestionOption[];
  answer?: number;
  unit?: string;
  tolerance?: number;
  explain?: string;
  // media
  media_kind?: "video" | "pdf";
  media_url?: string;
  caption?: string;
  // live_game
  game_id?: string;
  run_id?: string;
  join_code?: string;
  game_title?: string;
  // pdf / html
  imageUrl?: string;
  html?: string;
}

export interface NebulaBrandKit {
  id: string;
  organization_id: string | null;
  scope?: "spacepoint" | "organization";
  name: string;
  logo_url: string | null;
  tokens_json: Record<string, string | number>;
  is_default: boolean;
  can_manage?: boolean;
  created_at: string;
  updated_at: string;
}

export interface NebulaTheme {
  id: string;
  organization_id: string | null;
  scope: "spacepoint" | "organization";
  name: string;
  category: string;
  tokens_json: Record<string, string>;
  bg_image_url: string | null;
  is_default: boolean;
  can_manage: boolean;
  created_at: string;
  updated_at: string;
}

export interface NebulaIcon {
  id: string;
  organization_id: string | null;
  scope: "spacepoint" | "organization";
  name: string;
  category: string;
  tags: string[];
  mime_type: string;
  svg_content: string | null;
  url: string | null;
  colorable: boolean;
  can_manage: boolean;
  created_at: string;
  updated_at: string;
}

export interface NebulaFolder {
  id: string;
  organization_id: string | null;
  name: string;
  default_brand_kit_id: string | null;
  deck_count: number;
  created_at: string;
}

export interface NebulaAttachmentSummary {
  id: string;
  deck_id: string;
  scope_type: ScopeType;
  scope_label: string;
  program_id: string | null;
  cohort_id: string | null;
  session_id: string | null;
  instructor_access: InstructorAccess;
  sort_order: number;
  attached_at: string;
}

export interface NebulaDeckSummary {
  id: string;
  organization_id: string | null;
  organization_name: string | null;
  source_deck_id: string | null;
  folder_id: string | null;
  folder_name: string | null;
  brand_kit_id: string | null;
  brand_kit_name: string | null;
  title: string;
  description: string | null;
  format: DeckFormat;
  theme_key: string;
  show_logo: boolean;
  logo_pos: LogoPos;
  status: DeckStatus;
  is_locked: boolean;
  is_template: boolean;
  template_category: string | null;
  slide_count: number;
  version: number;
  team_access: TeamAccess;
  public_share_enabled: boolean;
  public_share_token: string | null;
  student_access_enabled: boolean;
  created_by: string | null;
  created_by_name: string | null;
  can_edit: boolean;
  can_delete: boolean;
  access_label: string;
  attachments: NebulaAttachmentSummary[];
  created_at: string;
  updated_at: string;
}

export interface NebulaDeckDetail extends NebulaDeckSummary {
  slides_json: NebulaSlide[];
  brand_kit: NebulaBrandKit | null;
  comments_count: number;
}

export interface NebulaAttachmentDetail extends NebulaAttachmentSummary {
  deck: NebulaDeckSummary;
  can_edit_deck: boolean;
  can_manage_attachment: boolean;
}

export interface NebulaAsset {
  id: string;
  organization_id: string | null;
  deck_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  url: string | null;
  created_at: string;
}

export interface NebulaComment {
  id: string;
  deck_id: string;
  slide_id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  is_resolved: boolean;
  created_at: string;
}

export interface NebulaEmbedBookChapter {
  key: string;
  title_en: string;
  title_ar: string | null;
  spreads: Array<{ spread: string; title_en: string; title_ar?: string | null }>;
}

export interface NebulaEmbedBook {
  id: string;
  slug: string;
  title: string;
  title_ar: string | null;
  chapters: NebulaEmbedBookChapter[];
}

export interface NebulaEmbedSim {
  provider: "arcade" | "rocketlab" | "drone" | "satkit" | "rover" | "hardware" | "figure3d" | "book_sim";
  key: string;
  title: string;
  module_name: string | null;
  blurb: string | null;
}

export interface NebulaEmbedGameTemplate {
  id: string;
  title: string;
  description: string | null;
  question_count: number;
}

export interface NebulaEmbedSession {
  id: string;
  title: string;
}

export interface NebulaEmbedGameRun {
  run_id: string;
  game_id: string;
  game_title: string;
  session_id: string;
  session_title: string;
  status: string;
  run_no: number;
}

export interface NebulaEmbeddables {
  books: NebulaEmbedBook[];
  simulations: NebulaEmbedSim[];
  game_runs?: NebulaEmbedGameRun[];
  game_templates?: NebulaEmbedGameTemplate[];
  sessions?: NebulaEmbedSession[];
}

export interface NebulaLayout {
  id: string;
  organization_id: string | null;
  name: string;
  format: DeckFormat;
  category: string;
  elements_json: NebulaCanvasElement[];
  bg: string | null;
  can_manage: boolean;
  created_at: string;
  updated_at: string;
}

export type NebulaPollStatus = "open" | "closed" | "revealed";

export interface NebulaPollResults {
  kind: NebulaQuestionKind;
  total_votes: number;
  options?: Array<{ index: number; text: string; correct: boolean; count: number; pct: number }>;
  buckets?: Array<{ value: number; count: number; pct: number }>;
  average?: number | null;
  words?: Array<{ word: string; count: number }>;
  answers?: Array<{ id: string; voter_name: string; text: string; created_at: string | null }>;
  count?: number;
  min?: number | null;
  max?: number | null;
  median?: number | null;
  within_tolerance_count?: number;
  within_tolerance_pct?: number;
  histogram?: Array<{ label: string; count: number }>;
  exact_count?: number;
  exact_pct?: number;
  pairs?: Array<{ prompt: string; expected: string; correct_count: number; pct: number }>;
  items?: Array<{ text: string; expected_pos: number; exact_count: number; pct: number }>;
}

export interface NebulaPoll {
  id: string;
  deck_id: string;
  slide_id: string;
  join_code: string;
  status: NebulaPollStatus;
  question: NebulaSlide & { pair_choices?: string[] };
  total_votes: number;
  results: NebulaPollResults;
  created_at: string;
  updated_at: string;
}

export interface NebulaPublicPoll {
  join_code: string;
  status: NebulaPollStatus;
  question: NebulaSlide & { pair_choices?: string[] };
  total_votes: number;
  results: NebulaPollResults | null;
}
