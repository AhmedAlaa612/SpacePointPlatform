import type { FormTheme } from "../../schema/types";

export interface FormThemePreset {
  id: string;
  name: string;
  theme: Partial<FormTheme>;
  swatches: [string, string, string];
}

export interface BuiltinLogoOption {
  id: "none" | "sp_original" | "sp_light" | "sp_dark";
  label: string;
  url: string | null;
  previewBg: string;
}

export const SPACEPOINT_SWATCHES: readonly string[] = [
  "#A880FF",
  "#653F84",
  "#2D203C",
  "#140D21",
  "#EDEAE6",
  "#F6F4F0",
  "#05030A",
  "#1A0F26",
  "#FFFFFF",
];

export const BUILTIN_LOGOS: readonly BuiltinLogoOption[] = [
  {
    id: "none",
    label: "No logo",
    url: null,
    previewBg: "transparent",
  },
  {
    id: "sp_original",
    label: "SpacePoint Original",
    url: "/nebula-logos/spacepoint-original.png",
    previewBg: "#EDEAE6",
  },
  {
    id: "sp_light",
    label: "SpacePoint Light",
    url: "/nebula-logos/spacepoint-light.png",
    previewBg: "#1A0F26",
  },
  {
    id: "sp_dark",
    label: "SpacePoint Dark",
    url: "/nebula-logos/spacepoint-dark.png",
    previewBg: "#F6F4F0",
  },
];

export const DEFAULT_SPACEPOINT_LOGO_URL = "/nebula-logos/spacepoint-original.png";

export const THEME_PRESETS: readonly FormThemePreset[] = [
  {
    id: "sp_light",
    name: "SpacePoint Light",
    swatches: ["#EDEAE6", "#F6F4F0", "#653F84"],
    theme: {
      dark_mode: "light",
      bg_color: "#EDEAE6",
      surface_color: "#F6F4F0",
      accent_color: "#653F84",
      text_color: "#1A1224",
    },
  },
  {
    id: "sp_midnight",
    name: "SpacePoint Midnight",
    swatches: ["#05030A", "#1A0F26", "#A880FF"],
    theme: {
      dark_mode: "dark",
      bg_color: "#05030A",
      surface_color: "#1A0F26",
      accent_color: "#A880FF",
      text_color: "#F5F2F8",
    },
  },
  {
    id: "minimal_paper",
    name: "Minimal Paper",
    swatches: ["#FFFFFF", "#F7F7F8", "#140D21"],
    theme: {
      dark_mode: "light",
      bg_color: "#FFFFFF",
      surface_color: "#F7F7F8",
      accent_color: "#140D21",
      text_color: "#140D21",
    },
  },
  {
    id: "obsidian_violet",
    name: "Obsidian Violet",
    swatches: ["#0C0A12", "#1C1528", "#D6C7E1"],
    theme: {
      dark_mode: "dark",
      bg_color: "#0C0A12",
      surface_color: "#1C1528",
      accent_color: "#D6C7E1",
      text_color: "#FAFAFA",
    },
  },
  {
    id: "warm_sand",
    name: "Warm Sand",
    swatches: ["#F4EFEA", "#FFFFFF", "#2D203C"],
    theme: {
      dark_mode: "light",
      bg_color: "#F4EFEA",
      surface_color: "#FFFFFF",
      accent_color: "#2D203C",
      text_color: "#231134",
    },
  },
];

export const FONT_OPTIONS_EN: readonly { value: NonNullable<FormTheme["font_family"]>; label: string }[] = [
  { value: "inter", label: "Inter" },
  { value: "outfit", label: "Outfit" },
  { value: "thmanyah", label: "Thmanyah Sans" },
  { value: "thmanyah_serif", label: "Thmanyah Serif" },
  { value: "system", label: "System" },
];

export const FONT_OPTIONS_AR: readonly { value: NonNullable<FormTheme["arabic_font_family"]>; label: string }[] = [
  { value: "thmanyah", label: "Thmanyah Sans" },
  { value: "thmanyah_serif", label: "Thmanyah Serif" },
  { value: "cairo", label: "Cairo" },
  { value: "inter", label: "Inter" },
  { value: "system", label: "System" },
];
