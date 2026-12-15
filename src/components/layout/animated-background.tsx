import { useMemo, type CSSProperties } from "react";
import { SHAPE_PATHS, type ShapeName } from "@/components/ui/shape-icon";

const COLORS = [
  "text-indigo-500/[0.10] dark:text-indigo-400/[0.15]",
  "text-violet-400/[0.10] dark:text-violet-400/[0.15]",
  "text-teal-400/[0.10] dark:text-teal-400/[0.15]",
  "text-emerald-400/[0.10] dark:text-emerald-400/[0.15]",
];

const SHAPES: ShapeName[] = ["circle", "hexagon", "dots", "blob"];

const between = (min: number, max: number) => Math.random() * (max - min) + min;

/**
 * The shapes that drift behind the pages: the same four that name things in
 * the sidebar. The movement is written in index.css (.drifting-shape), so the
 * browser moves them by itself and the page is not redrawn for it.
 */
export function AnimatedBackground() {
  const shapes = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        name: SHAPES[i % SHAPES.length],
        color: COLORS[i % COLORS.length],
        size: between(60, 180),
        style: {
          left: `${between(0, 100)}%`,
          top: `${between(0, 100)}%`,
          opacity: 0.7,
          "--dx": `${between(-80, 80)}px`,
          "--dy": `${between(-80, 80)}px`,
          "--faint": between(0.5, 1),
          "--drift": `${between(15, 35)}s`,
          "--breath": `${between(3, 6)}s`,
          "--turn": `${between(40, 80)}s`,
        } as CSSProperties,
      })),
    [],
  );

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {shapes.map((shape, i) => (
        <div key={i} className={`drifting-shape absolute ${shape.color}`} style={shape.style}>
          {/* A circle that turns looks the same and costs as much. */}
          <svg
            width={shape.size}
            height={shape.size}
            viewBox="0 0 24 24"
            className={shape.name === "circle" ? undefined : "turning"}
          >
            <path d={SHAPE_PATHS[shape.name]} fill="currentColor" />
          </svg>
        </div>
      ))}
    </div>
  );
}
