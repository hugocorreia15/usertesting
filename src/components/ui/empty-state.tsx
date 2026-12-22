import type { ReactNode } from "react";
import { HelpLink } from "@/components/help/help-link";
import type { HelpAnchor } from "@/lib/help-anchors";
import { cn } from "@/lib/utils";
import { SHAPE_PATHS, THING_COLOR, type ShapeName, type Thing } from "@/components/ui/shape-icon";

type Variant = "templates" | "participants" | "sessions" | "generic";

interface EmptyStateProps {
  variant?: Variant;
  title: string;
  description: string;
  action?: ReactNode;
  /** False where it already stands inside a card. */
  framed?: boolean;
  /** The help section about what is missing, linked by name under the actions. */
  help?: HelpAnchor;
}

const ROW: { thing: Thing; shape: ShapeName; x: number; y: number; size: number }[] = [
  { thing: "templates", shape: "hexagon", x: 4, y: 12, size: 36 },
  { thing: "participants", shape: "circle", x: 44, y: 4, size: 30 },
  { thing: "sessions", shape: "dots", x: 78, y: 14, size: 34 },
  { thing: "analytics", shape: "blob", x: 116, y: 6, size: 31 },
];

/** The four shapes, with the one this place is about in full colour. */
function Shapes({ variant }: { variant: Variant }) {
  return (
    <svg viewBox="0 0 150 52" width="225" height="78" aria-hidden="true">
      {ROW.map(({ thing, shape, x, y, size }) => (
        <path
          key={shape}
          d={SHAPE_PATHS[shape]}
          transform={`translate(${x} ${y}) scale(${size / 24})`}
          style={{ fill: THING_COLOR[thing].hue }}
          opacity={variant === "generic" || variant === thing ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}

export function EmptyState({ variant = "generic", title, description, action, framed = true, help }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-6 py-14 text-center",
        framed && "rounded-xl border bg-card shadow-sm",
      )}
    >
      <Shapes variant={variant} />
      <h3 className="mt-6 text-lg font-bold">{title}</h3>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-6 flex flex-wrap justify-center gap-2.5">{action}</div>}
      {help && (
        <div className="mt-4">
          <HelpLink section={help} />
        </div>
      )}
    </div>
  );
}
