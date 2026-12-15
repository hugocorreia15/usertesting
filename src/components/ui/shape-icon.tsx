import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** The four shapes of Avalux, drawn in a box of 24 by 24. */
export const SHAPE_PATHS = {
  circle: circle(12, 12, 11),
  hexagon: "M12 .8l9.8 5.6v11.2L12 23.2l-9.8-5.6V6.4z",
  dots:
    circle(5, 5, 2.4) + circle(12.4, 3.8, 1.7) + circle(19.6, 6, 2) + circle(7.4, 12.2, 1.5) +
    circle(16, 13.4, 2.7) + circle(11, 19.6, 2) + circle(18.5, 19.4, 1.7),
  blob: "M13 1.8c5.5 0 9.5 3.4 9.2 8.8-.3 4.6-3.2 5.4-4.6 8.2-1.2 2.5-3.6 4-7 3.6C4.8 21.7 1.5 17.5 2 12.3 2.5 6.8 7.3 1.8 13 1.8z",
} as const;
export type ShapeName = keyof typeof SHAPE_PATHS;

export type Thing =
  | "dashboard"
  | "templates"
  | "sessions"
  | "participants"
  | "analytics"
  | "organizations"
  | "help";

/** The hue of each thing, for grounds and marks beside its icon. */
export const THING_COLOR: Record<Thing, { hue: string; soft: string }> = {
  dashboard: { hue: "var(--color-foreground)", soft: "var(--color-sidebar-accent)" },
  templates: { hue: "var(--color-templates)", soft: "var(--color-templates-soft)" },
  sessions: { hue: "var(--color-sessions)", soft: "var(--color-sessions-soft)" },
  participants: { hue: "var(--color-participants)", soft: "var(--color-participants-soft)" },
  analytics: { hue: "var(--color-analytics)", soft: "var(--color-analytics-soft)" },
  organizations: { hue: "var(--color-neutral-shape)", soft: "var(--color-sidebar-accent)" },
  help: { hue: "var(--color-neutral-shape)", soft: "var(--color-sidebar-accent)" },
};

const LINES = {
  fill: "none",
  stroke: "var(--ground)",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** What is cut out of each shape, so that it reads without its colour too. */
function Drawing({ thing }: { thing: Thing }) {
  switch (thing) {
    case "dashboard":
      return (
        <path
          fill="currentColor"
          d={circle(6.5, 6.5, 4.5) + "M14 2h8v8h-8zM2 14h8v8H2z" + circle(17.5, 17.5, 4.5)}
        />
      );
    case "templates":
      return (
        <>
          <path fill="currentColor" d={SHAPE_PATHS.hexagon} />
          <path {...LINES} d="M8 9h8M8 12.5h8M8 16h4.5" />
        </>
      );
    case "sessions":
      return (
        <>
          <path
            fill="currentColor"
            d={circle(10, 13, 9) + circle(20.6, 5.5, 2.8) + circle(21.3, 13, 1.7) + circle(14, 2.2, 1.5)}
          />
          <path fill="var(--ground)" stroke="var(--ground)" strokeLinejoin="round" d="M7.6 9.2v7.6l6.2-3.8z" />
        </>
      );
    case "participants":
      return (
        <>
          <path fill="currentColor" d={SHAPE_PATHS.circle} />
          <path
            fill="var(--ground)"
            d={circle(12, 9, 3) + "M6 18c.6-3.2 3-4.8 6-4.8s5.4 1.6 6 4.8c-1.6 1.4-3.7 2.2-6 2.2S7.6 19.4 6 18z"}
          />
        </>
      );
    case "analytics":
      return (
        <>
          <path fill="currentColor" d={SHAPE_PATHS.blob} />
          <path {...LINES} d="M8 16v-3.5M12 16V8M16 16v-6" />
        </>
      );
    case "organizations":
      return (
        <>
          <path fill="currentColor" d={circle(8.5, 14.5, 7.5)} />
          <path fill="currentColor" stroke="var(--ground)" strokeWidth={2} d={circle(17, 7.5, 5.8)} />
        </>
      );
    case "help":
      return (
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          d={circle(12, 12, 10) + "M9.3 9.4a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.8M12 17v.01"}
        />
      );
  }
}

/**
 * The icon of a kind of thing: hexagon for a template, dots for a session, a
 * circle for a person, a blob for analytics. Its name always stands beside it,
 * so it is hidden from screen readers.
 */
export function ShapeIcon({
  thing,
  ground = "var(--color-card)",
  className,
}: {
  thing: Thing;
  /** The colour behind the icon, which shows through what is cut out of it. */
  ground?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cn("size-[26px] shrink-0 overflow-visible", className)}
      style={{ color: THING_COLOR[thing].hue, "--ground": ground } as CSSProperties}
    >
      <Drawing thing={thing} />
    </svg>
  );
}
