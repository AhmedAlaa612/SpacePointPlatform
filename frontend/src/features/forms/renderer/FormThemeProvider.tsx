import { useState, type CSSProperties, type ReactNode } from "react";
import type { FormLang, FormTheme } from "../schema/types";
import { PortalContainerContext } from "@/lib/portalContainer";
import { getTextDir } from "../engine/bilingual";

export const FONT_STACKS: Record<NonNullable<FormTheme["font_family"]>, string> = {
  thmanyah: '"ThmanyahSans", "Inter Variable", Inter, system-ui, sans-serif',
  thmanyah_serif: '"ThmanyahSerifText", "ThmanyahSans", Georgia, serif',
  cairo: '"Cairo", "ThmanyahSans", system-ui, sans-serif',
  outfit: '"Outfit", "Inter Variable", system-ui, sans-serif',
  inter: '"Inter Variable", "Inter", system-ui, -apple-system, sans-serif',
  system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
};

function parseHexColor(hex: string | null | undefined): [number, number, number] | null {
  if (!hex || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim())) return null;
  let clean = hex.trim().slice(1);
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const value = parseInt(clean, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function hexToHslTriplet(hex: string | null | undefined): string | undefined {
  const rgb = parseHexColor(hex);
  if (!rgb) return undefined;
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

function isLightColor(hex: string | null | undefined): boolean {
  const rgb = parseHexColor(hex);
  if (!rgb) return false;
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return lum > 0.62;
}

export interface FormThemeProviderProps {
  theme?: FormTheme;
  lang: FormLang;
  className?: string;
  children: ReactNode;
}

/**
 * Scoped CSS-variable theme container for the public form renderer and studio
 * preview stage. Defaults to SpacePoint's exact solid flat palette while
 * letting partner organizations customize colors, typography, and radius
 * strictly inside the form container — never leaking into portal chrome.
 */
export function FormThemeProvider({
  theme = {},
  lang,
  className = "",
  children,
}: FormThemeProviderProps) {
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const dir = getTextDir(lang);
  const darkPref = theme.dark_mode ?? "auto";
  const isForcedDark = darkPref === "dark";
  const isForcedLight = darkPref === "light";

  const accent = theme.accent_color?.trim() || "#653F84";
  const accentFg = isLightColor(accent) ? "#140D21" : "#FFFFFF";
  const radius = "10px";
  const activeFontKey =
    lang === "ar"
      ? (theme.arabic_font_family ?? "thmanyah")
      : (theme.font_family ?? "inter");
  const fontFamily =
    FONT_STACKS[activeFontKey] ??
    (lang === "ar" ? FONT_STACKS.thmanyah : FONT_STACKS.inter);

  const resolvedBg =
    theme.bg_color?.trim() ||
    (isForcedDark ? "#05030A" : isForcedLight ? "#EDEAE6" : null);
  const resolvedSurface =
    theme.surface_color?.trim() ||
    (isForcedDark ? "#1A0F26" : isForcedLight ? "#F6F4F0" : null);
  const resolvedText =
    theme.text_color?.trim() ||
    (isForcedDark ? "#F5F2F8" : isForcedLight ? "#1A1224" : null);
  const resolvedMuted = isForcedDark ? "#B5A8C4" : isForcedLight ? "#5E5569" : null;
  const resolvedBorder = isForcedDark ? "#3A2B4C" : isForcedLight ? "#D7D2CB" : null;

  const vars: CSSProperties = {
    ["--sp-form-accent" as string]: accent,
    ["--sp-form-accent-fg" as string]: accentFg,
    ["--sp-form-radius" as string]: radius,
    ["--sp-form-font" as string]: fontFamily,
    ["--sp-form-bg" as string]: resolvedBg ?? "hsl(var(--background))",
    ["--sp-form-surface" as string]: resolvedSurface ?? "hsl(var(--card))",
    ["--sp-form-text" as string]: resolvedText ?? "hsl(var(--foreground))",
    ["--sp-form-muted" as string]: resolvedMuted ?? "hsl(var(--muted-foreground))",
    ["--sp-form-border" as string]: resolvedBorder ?? "hsl(var(--border))",
    fontFamily,
  };
  const setVar = (key: string, value: string) => {
    (vars as Record<string, string>)[key] = value;
  };

  // Keep the shared portal semantic tokens aligned with the form's own theme.
  // Without this, light form surfaces inside a dark portal inherit white text
  // from the app theme (and vice versa), making labels/options invisible.
  const bgTriplet = hexToHslTriplet(resolvedBg);
  const surfaceTriplet = hexToHslTriplet(resolvedSurface);
  const textTriplet = hexToHslTriplet(resolvedText);
  const mutedTriplet = hexToHslTriplet(resolvedMuted);
  const borderTriplet = hexToHslTriplet(resolvedBorder);
  const accentTriplet = hexToHslTriplet(accent);
  const accentFgTriplet = hexToHslTriplet(accentFg);

  if (bgTriplet) setVar("--background", bgTriplet);
  if (surfaceTriplet) {
    setVar("--card", surfaceTriplet);
    setVar("--popover", surfaceTriplet);
    setVar("--secondary", surfaceTriplet);
    setVar("--muted", surfaceTriplet);
  }
  if (textTriplet) {
    setVar("--foreground", textTriplet);
    setVar("--card-foreground", textTriplet);
    setVar("--popover-foreground", textTriplet);
    setVar("--secondary-foreground", textTriplet);
  }
  if (mutedTriplet) setVar("--muted-foreground", mutedTriplet);
  if (borderTriplet) {
    setVar("--border", borderTriplet);
    setVar("--input", borderTriplet);
  }
  if (accentTriplet) {
    setVar("--primary", accentTriplet);
    setVar("--ring", accentTriplet);
  }
  if (accentFgTriplet) setVar("--primary-foreground", accentFgTriplet);

  // Wireframe-global overrides inside the form scope too.
  if (resolvedSurface) {
    setVar("--sp-card-bg", resolvedSurface);
    setVar("--sp-surface", resolvedSurface);
  }
  if (resolvedBg) setVar("--sp-canvas", resolvedBg);
  if (resolvedText) {
    setVar("--sp-card-fg", resolvedText);
    setVar("--sp-card-input-fg", resolvedText);
    setVar("--sp-ink", resolvedText);
  }
  if (textTriplet) setVar("--sp-card-foreground-hsl", textTriplet);
  if (mutedTriplet) setVar("--sp-card-muted-hsl", mutedTriplet);
  if (resolvedMuted) setVar("--sp-ink-muted", resolvedMuted);
  if (resolvedBorder) {
    setVar("--sp-control-border", resolvedBorder);
    setVar("--sp-control-border-color", resolvedBorder);
  }
  setVar("--sp-cta-bg", accent);
  setVar("--sp-cta-fg", accentFg);
  setVar("--sp-control-selected-border-color", accent);

  const customSurfaceHex = theme.surface_color?.trim() || theme.bg_color?.trim() || null;
  const hasValidCustomSurface =
    Boolean(customSurfaceHex) && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(customSurfaceHex!);
  const colorScheme: CSSProperties["colorScheme"] = isForcedLight
    ? "light"
    : isForcedDark
      ? "dark"
      : hasValidCustomSurface
        ? isLightColor(customSurfaceHex)
          ? "light"
          : "dark"
        : undefined;

  return (
    <div
      ref={setPortalContainer}
      dir={dir}
      lang={lang}
      style={{
        ...vars,
        colorScheme,
        backgroundColor: "var(--sp-form-bg)",
        color: "var(--sp-form-text)",
      }}
      className={className}
    >
      <PortalContainerContext.Provider value={portalContainer}>
        {children}
      </PortalContainerContext.Provider>
    </div>
  );
}
