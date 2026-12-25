/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class", // toggle via <html class="dark">
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // brand
        heliotrope: "#a880ff",
        affair: "#643f83",
        snuff: "#d6c7e1",
        // unified SpacePoint semantic surface tokens
        sp: {
          canvas: "var(--sp-canvas)",
          surface: "var(--sp-surface)",
          high: "var(--sp-surface-high)",
          ink: "var(--sp-ink)",
          muted: "var(--sp-ink-muted)",
          cta: "var(--sp-cta)",
          "cta-fg": "var(--sp-cta-fg)",
          accent: "var(--sp-accent)",
          control: "var(--sp-control-border)",
        },
        // instructors "space" theme palette (dark theme source values)
        space: {
          900: "#05030A",
          800: "#1A0F26",
          accent: "#A77DFF",
          hover: "#C0A0FF",
        },
        // semantic tokens (driven by CSS variables in src/index.css)
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
      },
      fontFamily: {
        sans: ["Inter Variable", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Outfit", "Inter Variable", "Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sp: "var(--sp-radius, 10px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
  plugins: [],
};
