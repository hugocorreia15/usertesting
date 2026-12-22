import { loadFont as loadSans } from "@remotion/google-fonts/AtkinsonHyperlegibleNext";
import { loadFont as loadMono } from "@remotion/google-fonts/AtkinsonHyperlegibleMono";
import type { Part } from "./chapters";

const { fontFamily: sans } = loadSans("normal", {
  weights: ["400", "500", "600", "700", "800"],
  subsets: ["latin", "latin-ext"],
});

const { fontFamily: mono } = loadMono("normal", {
  weights: ["500", "700"],
  subsets: ["latin", "latin-ext"],
});

type PartColours = {
  /** Badge, beat dot, rail number and ring of a chapter about this kind of thing. */
  strong: string;
  /** The ground behind it. */
  soft: string;
  /** Text on that ground (the page's `secondary-foreground`). */
  ink: string;
  /** The shapes drifting behind the scene. */
  drift: readonly [string, string, string, string];
};

/** The page colours of the app (`[data-page]` in `src/index.css`), light theme. */
const part: Record<Part, PartColours> = {
  templates: { strong: "#4f46e5", soft: "#ecebf7", ink: "#3730a3", drift: ["#6366f1", "#818cf8", "#4f46e5", "#60a5fa"] },
  sessions: { strong: "#c2410c", soft: "#fdeee5", ink: "#8a2f0a", drift: ["#f97316", "#fb923c", "#ea580c", "#f59e0b"] },
  participants: { strong: "#0f766e", soft: "#ddf3f0", ink: "#115e59", drift: ["#14b8a6", "#2dd4bf", "#0d9488", "#34d399"] },
  analytics: { strong: "#7c3aed", soft: "#efe6fd", ink: "#5b21b6", drift: ["#8b5cf6", "#a78bfa", "#7c3aed", "#c084fc"] },
  neutral: { strong: "#4f46e5", soft: "#ecebf7", ink: "#3730a3", drift: ["#6366f1", "#a78bfa", "#14b8a6", "#f97316"] },
};

/**
 * Brand tokens lifted from the Avalux app (`src/index.css`) and `public/logo.svg`
 * so the videos read as the product rather than as a template.
 */
export const theme = {
  font: { sans, mono },

  color: {
    ground: "#f7f7fc",
    card: "#ffffff",
    sidebar: "#ffffff",
    ink: "#1b1a3a",
    inkMuted: "#5b5f7a",
    /** Strokes and arrows only: too pale to read as text. */
    inkSoft: "#94a3b8",
    primary: "#4f46e5",
    primaryInk: "#3730a3",
    primarySoft: "#ecebf7",
    border: "#e3e3f0",
    markError: "#c2410c",
    markHesitation: "#0d9488",
    success: "#16a34a",
    warning: "#f59e0b",
    /** Warnings written as text: `warning` itself is about 2 to 1 on white. */
    warningInk: "#b45309",
    danger: "#dc2626",
    /** `--color-destructive` and `--color-good`, where the app writes them as text. */
    destructive: "#c81e1e",
    good: "#0f766e",
    /** Grounds for white text, as on the cockpit's buttons in `task-navigator.tsx`. */
    button: { success: "#008236", partial: "#a65f00" },
    lamp: "#f5b841",
    white: "#ffffff",
  },

  part,

  radius: { sm: 8, md: 14, lg: 22, xl: 32, pill: 999 },

  shadow: {
    card: "0 18px 50px rgba(27, 26, 58, 0.10), 0 2px 8px rgba(27, 26, 58, 0.05)",
    lift: "0 34px 90px rgba(27, 26, 58, 0.18), 0 4px 12px rgba(27, 26, 58, 0.06)",
    glow: "0 0 40px rgba(79, 70, 229, 0.28), 0 0 14px rgba(79, 70, 229, 0.18)",
  },

  /** Type scale for a 1920px-wide composition. */
  size: {
    hero: 118,
    h1: 92,
    h2: 68,
    h3: 52,
    body: 44,
    small: 34,
    tiny: 27,
    micro: 22,
  },

  /** Keep key content inside this margin. */
  safe: { x: 150, y: 110 },
} as const;

/** Standard eased entry used across every scene. */
export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
